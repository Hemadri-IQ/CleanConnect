# Clean Connect — Computer Vision Waste Detection Service

Standalone FastAPI + Ultralytics YOLO + OpenCV inference service for real object-level waste detection (bounding boxes and optional instance segmentation masks).

## Important Model Honesty Note

Standard COCO-pretrained YOLO checkpoints (`yolov8n.pt`, `yolo11n.pt`) **do NOT** cover all 10 waste categories (`e_waste`, `textile`, `cardboard`, `organic`, `mixed`, etc.). Do **not** present generic COCO predictions as a complete waste detector.

Recommended datasets for fine-tuning / pretrained checkpoints:
- **TACO** (Trash Annotations in Context — bounding boxes & instance segmentation masks for real-world litter)
- **Roboflow Universe** waste detection datasets (verify license, class list, and mAP before deployment)
- **Campus-specific dataset** (collect real campus photographs covering poor lighting, tiny objects, plastic-only, paper-only, mixed waste, and zero-waste negative samples)

This service reports `supported_categories` and `missing_categories` honestly from the loaded model's `model.names` on both `/health` and every `/api/v1/analyze` response. If `CV_MODEL_PATH` is missing or invalid, `/api/v1/analyze` returns **HTTP 503** rather than fake detections.

## Canonical Category Color Mapping

| Category | Color | Hex |
| --- | --- | --- |
| Plastic | Blue | `#2563eb` |
| Paper | Yellow | `#eab308` |
| Cardboard | Orange | `#f97316` |
| Glass | Cyan | `#06b6d4` |
| Metal | Purple | `#9333ea` |
| Organic / Biodegradable | Green | `#16a34a` |
| E-waste | Red | `#dc2626` |
| Textile | Pink | `#ec4899` |
| Mixed Waste | Grey | `#6b7280` |
| Other / Unknown | Slate | `#475569` |

## Setup (Python 3.11 or 3.12 recommended)

> Note: PyTorch / Ultralytics binary wheels often lag behind cutting-edge Python 3.15. Use a Python 3.11 or 3.12 virtual environment or the included `Dockerfile`.

```bash
cd cv-service
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
# Place your trained .pt checkpoint at ./models/waste-yolo.pt (or set CV_MODEL_PATH)
uvicorn main:app --host 0.0.0.0 --port 8001
```

Or with Docker:

```bash
docker build -t clean-connect-cv ./cv-service
docker run -p 8001:8001 \
  -v $(pwd)/models:/app/models \
  -e CV_MODEL_PATH=/app/models/waste-yolo.pt \
  -e CV_MODEL_NAME=yolo11s-waste \
  -e CV_MODEL_VERSION=1.0.0 \
  -e CV_API_KEY=your-secret-key \
  clean-connect-cv
```

## Connect to Clean Connect (Server-Side Only)

Set these **server-side** environment variables (never prefix with `VITE_`):

```env
WASTE_CV_SERVICE_URL=http://localhost:8001
WASTE_CV_API_KEY=your-secret-key
WASTE_CV_TIMEOUT_MS=30000
```

## API Endpoints

- `GET /health` — Model load status, architecture (`detect` vs `segment`), supported & missing categories.
- `POST /api/v1/analyze` — JSON `{ "image_url": "...", "confidence_threshold": 0.25, "iou_threshold": 0.45 }` (Header: `X-API-Key`).
- `POST /api/v1/analyze-upload` — Multipart image file upload (Header: `X-API-Key`).

## Evaluation Checklist

Test your trained checkpoint against all 7 required scenarios before production sign-off:
1. Only plastic waste
2. Only paper waste
3. Multiple waste categories
4. Mixed waste pile
5. Very small waste objects (consider higher `imgsz` like 960/1280 or tiling)
6. Poor lighting / shadows
7. Clean scenes with zero waste (confirm `detections: []` and no false positives)
