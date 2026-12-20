FROM python:3.11-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    libglib2.0-0 libgl1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install CPU-only PyTorch first to keep the container image small and fast to deploy.
RUN pip install --no-cache-dir torch torchvision --index-url https://download.pytorch.org/whl/cpu

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY category_mapping.py main.py ./
RUN mkdir -p /app/models

# Pre-download official Ultralytics yolo11n.pt so the container boots with a working
# COCO waste-filtered detector even if no custom checkpoint volume is mounted yet.
# Replace /app/models/yolo11n.pt (or override CV_MODEL_PATH) with your fine-tuned waste model.
RUN python -c "from ultralytics import YOLO; YOLO('/app/models/yolo11n.pt')"

ENV CV_MODEL_PATH=/app/models/yolo11n.pt
ENV CV_MODEL_NAME=yolo11n-coco-waste-filtered
ENV CV_MODEL_VERSION=11.0.0
ENV PORT=8001

EXPOSE 8001
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-8001}"]
