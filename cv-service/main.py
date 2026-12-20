"""Clean Connect — AI Visual Waste Detection Inference Service (FastAPI + YOLO + OpenCV).

This service runs REAL object detection / instance segmentation using a trained Ultralytics YOLO
checkpoint configured via CV_MODEL_PATH. If no checkpoint is configured or loaded, endpoints
return HTTP 503 honestly instead of generating fake detections or fabricated confidence scores.
"""

from __future__ import annotations

import base64
import json
import os
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import cv2
import httpx
import numpy as np
from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, HttpUrl

from category_mapping import (
    CANONICAL_CATEGORIES,
    CATEGORY_COLORS_BGR,
    CATEGORY_DISPLAY_NAMES,
    analyze_model_coverage,
    is_coco_general_model,
    map_label_to_category,
)


def _load_dotenv_file(env_path: Path) -> None:
    """Zero-dependency .env loader so uvicorn picks up cv-service/.env automatically."""
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = val


_load_dotenv_file(Path(__file__).resolve().parent / ".env")

MODEL_PATH = os.getenv("CV_MODEL_PATH", "").strip()
MODEL_NAME = os.getenv("CV_MODEL_NAME", "unconfigured").strip() or "unconfigured"
MODEL_VERSION = os.getenv("CV_MODEL_VERSION", "0.0.0").strip() or "0.0.0"
API_KEY = os.getenv("CV_API_KEY", "").strip()
DEFAULT_CONF = float(os.getenv("CV_CONF_THRESHOLD", "0.25"))
DEFAULT_IOU = float(os.getenv("CV_IOU_THRESHOLD", "0.45"))
MAX_IMAGE_BYTES = int(os.getenv("CV_MAX_IMAGE_BYTES", str(12 * 1024 * 1024)))
CUSTOM_MAPPING_RAW = os.getenv("CV_CATEGORY_MAPPING_JSON", "").strip()
CUSTOM_MAPPING: dict[str, str] | None = (
    json.loads(CUSTOM_MAPPING_RAW) if CUSTOM_MAPPING_RAW else None
)


class ModelState:
    model: Any = None
    architecture: str = "unconfigured"
    supports_segmentation: bool = False
    coco_general: bool = False
    supported_categories: list[str] = []
    missing_categories: list[str] = list(CANONICAL_CATEGORIES)
    load_error: str | None = None


state = ModelState()


def load_model() -> None:
    if not MODEL_PATH:
        state.load_error = (
            "CV_MODEL_PATH is not configured. Provide a trained waste-detection YOLO checkpoint (.pt)."
        )
        return
    path = Path(MODEL_PATH)
    if not path.is_absolute():
        path = Path(__file__).resolve().parent / path
    if not path.is_file():
        state.load_error = f"Model checkpoint not found at CV_MODEL_PATH='{MODEL_PATH}'."
        return
    try:
        from ultralytics import YOLO  # imported lazily so /health works even without torch

        model = YOLO(str(path))
        task = getattr(model, "task", "detect")
        names: dict[int, str] = getattr(model, "names", {}) or {}
        coco_general = is_coco_general_model(names)
        supported, missing = analyze_model_coverage(names, CUSTOM_MAPPING, coco_general)

        state.model = model
        state.supports_segmentation = task == "segment"
        state.coco_general = coco_general
        state.architecture = (
            f"YOLO ({task}, COCO waste-filtered)" if coco_general else f"YOLO ({task})"
        )
        state.supported_categories = supported
        state.missing_categories = missing
        state.load_error = None
    except Exception as exc:  # pragma: no cover - surfaced via /health
        state.model = None
        state.load_error = f"Failed to load YOLO model: {exc}"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    load_model()
    yield


app = FastAPI(
    title="Clean Connect CV Waste Detection Service",
    version="1.0.0",
    lifespan=lifespan,
)

allowed_origins = [o.strip() for o in os.getenv("CV_ALLOWED_ORIGINS", "").split(",") if o.strip()]
if allowed_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type", "X-API-Key"],
    )


def verify_api_key(x_api_key: str | None = Header(default=None)) -> None:
    if API_KEY and x_api_key != API_KEY:
        raise HTTPException(status_code=401, detail="Invalid or missing X-API-Key header.")


class AnalyzeUrlRequest(BaseModel):
    image_url: HttpUrl
    confidence_threshold: float = Field(default=DEFAULT_CONF, ge=0.05, le=0.95)
    iou_threshold: float = Field(default=DEFAULT_IOU, ge=0.1, le=0.9)


def decode_image(raw_bytes: bytes) -> np.ndarray:
    if len(raw_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image exceeds maximum allowed size.")
    arr = np.frombuffer(raw_bytes, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(status_code=400, detail="Uploaded file could not be decoded as an image.")
    return img


def annotate_image(
    image: np.ndarray,
    detections: list[dict[str, Any]],
) -> tuple[str, str]:
    """Draws category-colored segmentation masks (when available) or bounding boxes + labels."""
    canvas = image.copy()
    h, w = canvas.shape[:2]
    overlay = canvas.copy()

    # Draw translucent segmentation masks first so labels remain legible.
    has_masks = False
    for det in detections:
        color = CATEGORY_COLORS_BGR.get(det["category"], CATEGORY_COLORS_BGR["other"])
        polygons = det.get("segmentation") or []
        for poly in polygons:
            pts = np.array([[int(px * w), int(py * h)] for px, py in poly], dtype=np.int32)
            if len(pts) >= 3:
                cv2.fillPoly(overlay, [pts], color)
                cv2.polylines(canvas, [pts], isClosed=True, color=color, thickness=2)
                has_masks = True

    if has_masks:
        cv2.addWeighted(overlay, 0.30, canvas, 0.70, 0, canvas)

    font = cv2.FONT_HERSHEY_SIMPLEX
    font_scale = max(0.45, min(0.85, w / 1200.0))
    thickness = max(1, int(round(w / 450.0)))

    for det in detections:
        color = CATEGORY_COLORS_BGR.get(det["category"], CATEGORY_COLORS_BGR["other"])
        x1_n, y1_n, x2_n, y2_n = det["bbox"]
        x1, y1 = int(x1_n * w), int(y1_n * h)
        x2, y2 = int(x2_n * w), int(y2_n * h)
        low_conf = det["confidence"] < 0.5

        if low_conf:
            # Dashed outline to visually separate uncertain predictions.
            dash = 10
            for x in range(x1, x2, dash * 2):
                cv2.line(canvas, (x, y1), (min(x + dash, x2), y1), color, thickness)
                cv2.line(canvas, (x, y2), (min(x + dash, x2), y2), color, thickness)
            for y in range(y1, y2, dash * 2):
                cv2.line(canvas, (x1, y), (x1, min(y + dash, y2)), color, thickness)
                cv2.line(canvas, (x2, y), (x2, min(y + dash, y2)), color, thickness)
        else:
            cv2.rectangle(canvas, (x1, y1), (x2, y2), color, thickness)

        label_text = f"{CATEGORY_DISPLAY_NAMES.get(det['category'], det['category'])} {int(round(det['confidence'] * 100))}%"
        if low_conf:
            label_text += " (low)"
        (tw, th), baseline = cv2.getTextSize(label_text, font, font_scale, max(1, thickness - 1))
        top_y = max(y1, th + baseline + 6)
        cv2.rectangle(canvas, (x1, top_y - th - baseline - 6), (min(w - 1, x1 + tw + 10), top_y), color, -1)
        cv2.putText(
            canvas,
            label_text,
            (x1 + 5, top_y - baseline - 3),
            font,
            font_scale,
            (255, 255, 255),
            max(1, thickness - 1),
            cv2.LINE_AA,
        )

    ok, buf = cv2.imencode(".jpg", canvas, [int(cv2.IMWRITE_JPEG_QUALITY), 88])
    if not ok:
        raise HTTPException(status_code=500, detail="Failed to encode annotated image.")
    return base64.b64encode(buf.tobytes()).decode("ascii"), "image/jpeg"


def run_yolo_inference(
    image: np.ndarray,
    conf_threshold: float,
    iou_threshold: float,
) -> dict[str, Any]:
    if state.model is None:
        raise HTTPException(
            status_code=503,
            detail=state.load_error or "No trained waste detection model is loaded.",
        )

    h, w = image.shape[:2]
    started = time.perf_counter()
    results = state.model.predict(
        source=image,
        conf=conf_threshold,
        iou=iou_threshold,
        verbose=False,
    )
    elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)

    detections: list[dict[str, Any]] = []
    if results:
        result = results[0]
        names: dict[int, str] = result.names or {}
        boxes = result.boxes
        masks = getattr(result, "masks", None)

        if boxes is not None and len(boxes) > 0:
            xyxyn = boxes.xyxyn.cpu().numpy()
            confs = boxes.conf.cpu().numpy()
            clss = boxes.cls.cpu().numpy().astype(int)
            mask_xyn = masks.xyn if masks is not None and getattr(masks, "xyn", None) is not None else None

            for idx in range(len(xyxyn)):
                raw_label = str(names.get(int(clss[idx]), "unknown"))
                category = map_label_to_category(raw_label, CUSTOM_MAPPING, state.coco_general)
                if category is None:
                    continue
                x1, y1, x2, y2 = [float(np.clip(v, 0.0, 1.0)) for v in xyxyn[idx]]
                det: dict[str, Any] = {
                    "id": f"det-{uuid.uuid4().hex[:10]}",
                    "category": category,
                    "rawLabel": raw_label,
                    "confidence": float(np.clip(confs[idx], 0.0, 1.0)),
                    "bbox": [x1, y1, x2, y2],
                }
                if mask_xyn is not None and idx < len(mask_xyn):
                    poly = mask_xyn[idx]
                    if len(poly) >= 3:
                        det["segmentation"] = [
                            [[float(np.clip(px, 0.0, 1.0)), float(np.clip(py, 0.0, 1.0))] for px, py in poly]
                        ]
                detections.append(det)

    annotated_b64, annotated_mime = annotate_image(image, detections)
    return {
        "model_name": MODEL_NAME,
        "model_version": MODEL_VERSION,
        "model_architecture": state.architecture,
        "supports_segmentation": state.supports_segmentation,
        "supported_categories": state.supported_categories,
        "missing_categories": state.missing_categories,
        "image_width": int(w),
        "image_height": int(h),
        "inference_ms": elapsed_ms,
        "confidence_threshold": conf_threshold,
        "detections": detections,
        "annotated_image_base64": annotated_b64,
        "annotated_image_mime": annotated_mime,
    }


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok" if state.model is not None else "model_not_loaded",
        "model_loaded": state.model is not None,
        "model_name": MODEL_NAME,
        "model_version": MODEL_VERSION,
        "model_architecture": state.architecture,
        "supports_segmentation": state.supports_segmentation,
        "supported_categories": state.supported_categories,
        "missing_categories": state.missing_categories,
        "error": state.load_error,
    }


@app.post("/api/v1/analyze", dependencies=[Depends(verify_api_key)])
async def analyze_by_url(payload: AnalyzeUrlRequest) -> dict[str, Any]:
    if state.model is None:
        raise HTTPException(
            status_code=503,
            detail=state.load_error or "No trained waste detection model is loaded.",
        )
    async with httpx.AsyncClient(timeout=20.0, follow_redirects=True) as client:
        resp = await client.get(str(payload.image_url))
    if resp.status_code != 200:
        raise HTTPException(status_code=400, detail=f"Could not fetch image_url (HTTP {resp.status_code}).")
    image = decode_image(resp.content)
    return run_yolo_inference(image, payload.confidence_threshold, payload.iou_threshold)


@app.post("/api/v1/analyze-upload", dependencies=[Depends(verify_api_key)])
async def analyze_by_upload(
    file: UploadFile = File(...),
    confidence_threshold: float = DEFAULT_CONF,
    iou_threshold: float = DEFAULT_IOU,
) -> dict[str, Any]:
    if state.model is None:
        raise HTTPException(
            status_code=503,
            detail=state.load_error or "No trained waste detection model is loaded.",
        )
    raw = await file.read()
    image = decode_image(raw)
    return run_yolo_inference(image, confidence_threshold, iou_threshold)
