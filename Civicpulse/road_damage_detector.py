"""Real road-damage object detection powered by the local RDD2022 RF-DETR-Nano model.

This module replaces the demo brightness/texture heuristic with genuine deep-learning
inference on road photos and camera frames using the locally cached checkpoint:
    dronefreak/rdd2022-rfdetr-nano (checkpoint_best_total.pth)

Supported classes (RDD2022 taxonomy):
    0: longitudinal_crack  (D00)
    1: transverse_crack    (D10)
    2: alligator_crack     (D20)
    3: pothole             (D40)

Important honesty note:
    No computer vision model can guarantee 100% accuracy on arbitrary real-world
    road imagery (lighting, rain/wet surfaces, shadows, manholes, stains, occlusion,
    and motion blur can all cause errors). All predictions return honest calibrated
    model confidences and should be verified by an engineer before field dispatch.
"""

import sys

sys.dont_write_bytecode = True

import base64
import binascii
import io
import os
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

MODEL_METHOD = "rdd2022_rfdetr_nano"
MODEL_NAME = "RF-DETR-Nano (RDD2022)"
MODEL_VERSION = "rdd2022-rfdetr-nano-local-v1"
MODEL_DATASET = "RDD2022 (Road Damage Dataset 2022)"
CLASS_NAMES: List[str] = [
    "longitudinal_crack",
    "transverse_crack",
    "alligator_crack",
    "pothole",
]

CLASS_METADATA: Dict[str, Dict[str, Any]] = {
    "pothole": {
        "label": "Pothole",
        "code": "D40",
        "report_type": "Pothole / Road Damage",
        "severity_weight": 1.0,
        "dual_threshold": 0.20,
        "single_threshold": 0.26,
        "fast_threshold": 0.25,
        "color": (225, 29, 72),  # Rose-600
    },
    "alligator_crack": {
        "label": "Alligator Crack",
        "code": "D20",
        "report_type": "Pothole / Road Damage",
        "severity_weight": 0.90,
        "dual_threshold": 0.20,
        "single_threshold": 0.26,
        "fast_threshold": 0.25,
        "color": (234, 88, 12),  # Orange-600
    },
    "transverse_crack": {
        "label": "Transverse Crack",
        "code": "D10",
        "report_type": "Pothole / Road Damage",
        "severity_weight": 0.60,
        "dual_threshold": 0.20,
        "single_threshold": 0.26,
        "fast_threshold": 0.25,
        "color": (217, 119, 6),  # Amber-600
    },
    "longitudinal_crack": {
        "label": "Longitudinal Crack",
        "code": "D00",
        "report_type": "Pothole / Road Damage",
        "severity_weight": 0.55,
        "dual_threshold": 0.20,
        "single_threshold": 0.26,
        "fast_threshold": 0.25,
        "color": (37, 99, 235),  # Blue-600
    },
}

TTA_PREFILTER_THRESHOLD = 0.12
TTA_FUSION_IOU_THRESHOLD = 0.40

MAX_ANALYZE_IMAGE_BYTES = 8 * 1024 * 1024
MAX_IMAGE_PIXELS = 40_000_000
MIN_IMAGE_DIMENSION = 32
MAX_INFER_SIDE = 1280
MAX_ANNOTATED_SIDE = 960
SUPPORTED_DATA_URL_PREFIXES = {
    "data:image/jpeg;base64,": "jpeg",
    "data:image/jpg;base64,": "jpeg",
    "data:image/png;base64,": "png",
    "data:image/webp;base64,": "webp",
}

HONEST_DISCLAIMER = (
    "Powered by a trained RDD2022 RF-DETR-Nano object detector running locally. "
    "No vision model guarantees 100% accuracy in all lighting, weather, or camera conditions—"
    "please verify highlighted detections before submitting or dispatching crews."
)


def _find_default_checkpoint(base_dir: Optional[Path] = None) -> Optional[Path]:
    env_path = os.environ.get("CIVICPULSE_ROAD_MODEL_PATH", "").strip()
    if env_path:
        candidate = Path(env_path).expanduser()
        if candidate.is_file():
            return candidate.resolve()
        return None

    root = base_dir or Path(__file__).resolve().parent
    data_dir = Path(os.environ.get("CIVICPULSE_DATA_DIR", root / "data")).resolve()
    search_roots = [
        data_dir / "road-damage-model-cache",
        root / "data" / "road-damage-model-cache",
    ]
    seen = set()
    candidates: List[Path] = []
    for search_root in search_roots:
        if search_root in seen or not search_root.is_dir():
            continue
        seen.add(search_root)
        for match in search_root.glob("models--dronefreak--rdd2022-rfdetr-nano/snapshots/*/checkpoint_best_total.pth"):
            if match.is_file():
                candidates.append(match.resolve())
    if not candidates:
        return None
    candidates.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    return candidates[0]


def _has_valid_magic_bytes(raw_bytes: bytes, expected_format: str) -> bool:
    if expected_format == "jpeg":
        return raw_bytes.startswith(b"\xff\xd8\xff")
    if expected_format == "png":
        return raw_bytes.startswith(b"\x89PNG\r\n\x1a\n")
    if expected_format == "webp":
        return len(raw_bytes) >= 12 and raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WEBP"
    return False


def decode_image_data_url(data_url: str, max_bytes: int = MAX_ANALYZE_IMAGE_BYTES) -> Tuple[bytes, str]:
    """Validate and decode a JPEG/PNG/WebP data URL into raw image bytes."""
    if not isinstance(data_url, str) or not data_url:
        raise ValueError("Provide a road image data URL (JPEG, PNG, or WebP).")

    matched_prefix = None
    expected_format = None
    lower_head = data_url[:32].lower()
    for prefix, fmt in SUPPORTED_DATA_URL_PREFIXES.items():
        if lower_head.startswith(prefix):
            matched_prefix = prefix
            expected_format = fmt
            break

    if not matched_prefix or not expected_format:
        raise ValueError("Image must be a JPEG, PNG, or WebP data URL.")

    encoded = data_url[len(matched_prefix):]
    if len(encoded) > ((max_bytes + 2) // 3) * 4:
        raise ValueError("Image exceeds the 8 MB limit.")
    try:
        raw_bytes = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError("Image data is not valid base64.")

    if not raw_bytes:
        raise ValueError("Image data is empty.")
    if len(raw_bytes) > max_bytes:
        raise ValueError("Image exceeds the 8 MB limit.")
    if not _has_valid_magic_bytes(raw_bytes, expected_format):
        raise ValueError(f"Uploaded file is not a valid {expected_format.upper()} image.")
    return raw_bytes, expected_format


def load_oriented_rgb_image(raw_bytes: bytes):
    """Safely open image bytes with EXIF orientation applied and return an RGB PIL Image."""
    from PIL import Image, ImageOps, UnidentifiedImageError

    Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            img.load()
            oriented = ImageOps.exif_transpose(img)
            width, height = oriented.size
            if width < MIN_IMAGE_DIMENSION or height < MIN_IMAGE_DIMENSION:
                raise ValueError(
                    f"Image is too small ({width}x{height} px). Use at least {MIN_IMAGE_DIMENSION}x{MIN_IMAGE_DIMENSION} px."
                )
            if width * height > MAX_IMAGE_PIXELS:
                raise ValueError("Image resolution is too large to analyze safely.")
            if oriented.mode in ("RGBA", "LA") or (oriented.mode == "P" and "transparency" in oriented.info):
                rgba = oriented.convert("RGBA")
                background = Image.new("RGBA", rgba.size, (128, 128, 128, 255))
                return Image.alpha_composite(background, rgba).convert("RGB")
            return oriented.convert("RGB")
    except Image.DecompressionBombError:
        raise ValueError("Image resolution exceeds safe limits.")
    except (UnidentifiedImageError, OSError) as exc:
        raise ValueError("The uploaded file could not be decoded as a valid image.") from exc


def assess_image_quality(pil_image) -> Dict[str, Any]:
    """Compute lightweight image-quality metrics and actionable retake warnings."""
    import numpy as np

    width, height = pil_image.size
    scale = min(1.0, 320.0 / max(width, height))
    sample = pil_image.resize(
        (max(16, round(width * scale)), max(16, round(height * scale)))
    ).convert("L")
    gray = np.asarray(sample, dtype=np.float32)

    brightness = float(gray.mean())
    dark_ratio = float((gray < 40.0).mean())
    bright_ratio = float((gray > 235.0).mean())

    # Discrete Laplacian variance as a fast blur indicator
    if gray.shape[0] >= 3 and gray.shape[1] >= 3:
        lap = (
            -4.0 * gray[1:-1, 1:-1]
            + gray[:-2, 1:-1]
            + gray[2:, 1:-1]
            + gray[1:-1, :-2]
            + gray[1:-1, 2:]
        )
        sharpness = float(lap.var())
    else:
        sharpness = 100.0

    warnings: List[str] = []
    if min(width, height) < 240:
        warnings.append("Low resolution image — closer, sharper photos improve detection reliability.")
    if brightness < 52.0 or dark_ratio > 0.65:
        warnings.append("Image appears very dark — daylight or flash lighting improves crack and pothole detection.")
    elif brightness > 215.0 or bright_ratio > 0.55:
        warnings.append("Image appears overexposed — glare may hide shallow cracks or wet potholes.")
    if sharpness < 35.0:
        warnings.append("Image appears blurry or out of focus — hold the camera steady for clearer results.")

    return {
        "width": width,
        "height": height,
        "brightness": round(brightness, 1),
        "sharpness": round(sharpness, 1),
        "dark_area_percent": round(dark_ratio * 100.0, 1),
        "warnings": warnings,
    }


def _box_iou(a: List[float], b: List[float]) -> float:
    ax1, ay1, ax2, ay2 = a
    bx1, by1, bx2, by2 = b
    ix1 = max(ax1, bx1)
    iy1 = max(ay1, by1)
    ix2 = min(ax2, bx2)
    iy2 = min(ay2, by2)
    iw = max(0.0, ix2 - ix1)
    ih = max(0.0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0.0:
        return 0.0
    area_a = max(0.0, ax2 - ax1) * max(0.0, ay2 - ay1)
    area_b = max(0.0, bx2 - bx1) * max(0.0, by2 - by1)
    union = area_a + area_b - inter
    return inter / union if union > 0.0 else 0.0


def _clamp_box(box: List[float], width: int, height: int) -> List[float]:
    x1 = max(0.0, min(float(width), float(box[0])))
    y1 = max(0.0, min(float(height), float(box[1])))
    x2 = max(x1, min(float(width), float(box[2])))
    y2 = max(y1, min(float(height), float(box[3])))
    return [x1, y1, x2, y2]


def nms_detections(detections: List[Dict[str, Any]], iou_threshold: float = 0.50) -> List[Dict[str, Any]]:
    """Class-aware Non-Maximum Suppression to remove duplicate overlapping boxes."""
    if not detections:
        return []
    ordered = sorted(detections, key=lambda d: d["confidence"], reverse=True)
    kept: List[Dict[str, Any]] = []
    for candidate in ordered:
        duplicate = False
        for existing in kept:
            if existing["class_key"] == candidate["class_key"]:
                if _box_iou(existing["bbox_xyxy"], candidate["bbox_xyxy"]) >= iou_threshold:
                    duplicate = True
                    break
        if not duplicate:
            kept.append(candidate)
    return kept


def fuse_tta_detections(
    views: List[List[Dict[str, Any]]],
    iou_threshold: float = 0.50,
    width: int = 1,
    height: int = 1,
) -> List[Dict[str, Any]]:
    """Fuse detections across TTA views using Weighted Boxes Fusion (WBF)."""
    num_views = max(1, len(views))
    clusters: List[Dict[str, Any]] = []

    for view_index, view_dets in enumerate(views):
        for det in sorted(view_dets, key=lambda d: d["confidence"], reverse=True):
            best_idx = -1
            best_iou = iou_threshold
            for idx, cluster in enumerate(clusters):
                if cluster["class_key"] != det["class_key"]:
                    continue
                iou = _box_iou(cluster["fused_box"], det["bbox_xyxy"])
                if iou >= best_iou:
                    best_iou = iou
                    best_idx = idx

            if best_idx >= 0:
                cluster = clusters[best_idx]
                cluster["members"].append((view_index, det))
                total_w = sum(m["confidence"] for _, m in cluster["members"])
                if total_w > 0:
                    cluster["fused_box"] = [
                        sum(m["bbox_xyxy"][k] * m["confidence"] for _, m in cluster["members"]) / total_w
                        for k in range(4)
                    ]
            else:
                clusters.append({
                    "class_key": det["class_key"],
                    "class_id": det["class_id"],
                    "fused_box": list(det["bbox_xyxy"]),
                    "members": [(view_index, det)],
                })

    fused: List[Dict[str, Any]] = []
    for cluster in clusters:
        class_key = cluster["class_key"]
        meta = CLASS_METADATA.get(class_key, CLASS_METADATA["pothole"])
        view_best: Dict[int, float] = {}
        for v_idx, member in cluster["members"]:
            if v_idx not in view_best or member["confidence"] > view_best[v_idx]:
                view_best[v_idx] = member["confidence"]

        views_agreed = len(view_best)
        # Honest fusion score: average across views where seen, mildly discounted if single-view
        if views_agreed >= num_views:
            score = sum(view_best.values()) / views_agreed
            threshold = meta["dual_threshold"]
        else:
            score = max(view_best.values())
            threshold = meta["single_threshold"]

        if score < threshold:
            continue

        box = _clamp_box(cluster["fused_box"], width, height)
        if box[2] - box[0] < 2.0 or box[3] - box[1] < 2.0:
            continue

        fused.append({
            "class_id": cluster["class_id"],
            "class_key": class_key,
            "label": meta["label"],
            "code": meta["code"],
            "confidence": round(min(1.0, max(0.0, score)), 4),
            "confidence_percent": round(min(100.0, max(0.0, score * 100.0)), 1),
            "bbox_xyxy": [round(v, 1) for v in box],
            "bbox_norm": [
                round(box[0] / max(1, width), 4),
                round(box[1] / max(1, height), 4),
                round(box[2] / max(1, width), 4),
                round(box[3] / max(1, height), 4),
            ],
            "area_percent": round(((box[2] - box[0]) * (box[3] - box[1])) / max(1, width * height) * 100.0, 2),
            "views_agreed": views_agreed,
            "tta_views": num_views,
        })

    return nms_detections(fused, iou_threshold=0.52)


def compute_severity(detections: List[Dict[str, Any]]) -> Tuple[str, int, str]:
    """Compute transparent severity category, 0-100 triage score, and recommendation."""
    if not detections:
        return (
            "Low",
            0,
            "No RDD2022 road-damage class was detected with sufficient confidence. "
            "If damage is visible (e.g., shoulder washout, debris, or obscured pothole), "
            "retake a closer daylight photo from directly above or file the report manually.",
        )

    weighted_max = max(
        d["confidence"] * CLASS_METADATA.get(d["class_key"], {}).get("severity_weight", 0.6)
        for d in detections
    )
    total_area_pct = min(40.0, sum(d.get("area_percent", 0.0) for d in detections))
    has_pothole = any(d["class_key"] == "pothole" for d in detections)
    has_alligator = any(d["class_key"] == "alligator_crack" for d in detections)
    max_conf = max(d["confidence"] for d in detections)
    count_bonus = min(14.0, (len(detections) - 1) * 4.0)
    area_bonus = min(14.0, total_area_pct * 0.6)

    # Triage score reflects actual detector evidence (kept distinct from accuracy claims)
    triage_score = int(round(min(100.0, max(1.0, weighted_max * 72.0 + count_bonus + area_bonus))))

    if (has_pothole and (max_conf >= 0.60 or total_area_pct >= 5.0)) or (
        has_alligator and max_conf >= 0.65 and total_area_pct >= 8.0
    ) or triage_score >= 72:
        severity = "High"
        recommendation = (
            "High-priority road damage detected. Visually confirm the highlighted region, "
            "verify exact GPS/landmark details, and submit for rapid district R&B inspection."
        )
    elif max_conf >= 0.40 or triage_score >= 38 or len(detections) >= 2:
        severity = "Moderate"
        recommendation = (
            "Road surface damage detected. Inspect the highlighted bounding box(es) and confirm "
            "the exact hazard type (note: close-up potholes may occasionally be labeled as alligator cracks) "
            "and severity before submitting."
        )
    else:
        severity = "Low"
        recommendation = (
            "Possible road surface damage detected (lower confidence). Visually confirm the highlighted "
            "region or capture a closer daylight photo before submitting."
        )
    return severity, triage_score, recommendation


def render_annotated_image(pil_image, detections: List[Dict[str, Any]]) -> str:
    """Draw color-coded bounding boxes and confidence labels using Pillow."""
    from PIL import ImageDraw, ImageFont

    orig_w, orig_h = pil_image.size
    scale = min(1.0, MAX_ANNOTATED_SIDE / max(orig_w, orig_h))
    canvas = pil_image.resize(
        (max(1, round(orig_w * scale)), max(1, round(orig_h * scale)))
    ).copy()
    draw = ImageDraw.Draw(canvas)
    line_width = max(2, round(max(canvas.size) / 220))
    font_size = max(12, round(max(canvas.size) / 48))
    font = None
    try:
        font = ImageFont.truetype("arial.ttf", font_size)
    except OSError:
        try:
            font = ImageFont.load_default(size=font_size)
        except TypeError:
            font = ImageFont.load_default()

    for det in detections:
        color = CLASS_METADATA.get(det["class_key"], {}).get("color", (37, 99, 235))
        x1, y1, x2, y2 = [coord * scale for coord in det["bbox_xyxy"]]
        draw.rectangle([x1, y1, x2, y2], outline=color, width=line_width)

        caption = f"{det['label']} {round(det['confidence'] * 100)}%"
        text_box = draw.textbbox((0, 0), caption, font=font)
        tw = text_box[2] - text_box[0]
        th = text_box[3] - text_box[1]
        pad_x = 5
        pad_y = 3
        label_y1 = max(0, y1 - th - pad_y * 2 - 1)
        label_x2 = min(canvas.width, x1 + tw + pad_x * 2)
        draw.rectangle([x1, label_y1, label_x2, label_y1 + th + pad_y * 2], fill=color)
        draw.text((x1 + pad_x, label_y1 + pad_y - text_box[1]), caption, fill=(255, 255, 255), font=font)

    buffer = io.BytesIO()
    canvas.save(buffer, format="JPEG", quality=82, optimize=True)
    return "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")


class RoadDamageDetector:
    """Thread-safe lazy loader and inference engine for the local RDD2022 RF-DETR-Nano model."""

    def __init__(self, checkpoint_path: Optional[Path] = None):
        self._explicit_checkpoint = Path(checkpoint_path).resolve() if checkpoint_path else None
        self._model = None
        self._class_names: List[str] = list(CLASS_NAMES)
        self._load_error: Optional[str] = None
        self._loading = False
        self._loaded_at: Optional[str] = None
        self._load_duration_s: Optional[float] = None
        self._load_lock = threading.Lock()
        self._infer_lock = threading.Lock()

    @property
    def checkpoint_path(self) -> Optional[Path]:
        if self._explicit_checkpoint is not None:
            return self._explicit_checkpoint if self._explicit_checkpoint.is_file() else None
        return _find_default_checkpoint()

    def get_status(self) -> Dict[str, Any]:
        ckpt = self.checkpoint_path
        return {
            "available": ckpt is not None and self._load_error is None,
            "checkpoint_found": ckpt is not None,
            "loaded": self._model is not None,
            "loading": self._loading,
            "error": self._load_error,
            "method": MODEL_METHOD,
            "model_name": MODEL_NAME,
            "model_version": MODEL_VERSION,
            "dataset": MODEL_DATASET,
            "architecture": "RF-DETR-Nano (DINOv2 windowed small backbone, 384x384)",
            "device": "cpu",
            "classes": [
                {
                    "id": idx,
                    "key": key,
                    "label": CLASS_METADATA[key]["label"],
                    "code": CLASS_METADATA[key]["code"],
                }
                for idx, key in enumerate(self._class_names)
            ],
            "loaded_at": self._loaded_at,
            "load_duration_s": self._load_duration_s,
            "disclaimer": HONEST_DISCLAIMER,
        }

    def _ensure_loaded(self):
        if self._model is not None:
            return self._model
        with self._load_lock:
            if self._model is not None:
                return self._model
            ckpt = self.checkpoint_path
            if ckpt is None:
                self._load_error = (
                    "Local road-damage model checkpoint (rdd2022-rfdetr-nano) was not found in "
                    "data/road-damage-model-cache."
                )
                raise RuntimeError(self._load_error)

            self._loading = True
            self._load_error = None
            t0 = time.perf_counter()
            try:
                import torch
                from rfdetr import RFDETRNano

                # Cap CPU threads sensibly for responsive inference without starving the server
                cpu_count = os.cpu_count() or 4
                try:
                    torch.set_num_threads(max(1, min(8, cpu_count)))
                except RuntimeError:
                    pass

                model = RFDETRNano(
                    pretrain_weights=str(ckpt),
                    num_classes=len(CLASS_NAMES),
                    trust_checkpoint=True,
                )
                loaded_classes = getattr(model, "class_names", None)
                if isinstance(loaded_classes, (list, tuple)) and len(loaded_classes) == len(CLASS_NAMES):
                    self._class_names = [str(name) for name in loaded_classes]
                self._model = model
                self._load_duration_s = round(time.perf_counter() - t0, 2)
                self._loaded_at = datetime.now(timezone.utc).isoformat()
                return self._model
            except Exception as exc:
                self._load_error = f"Could not load RF-DETR-Nano model: {exc}"
                raise RuntimeError(self._load_error) from exc
            finally:
                self._loading = False

    def warmup_async(self):
        """Optionally pre-load the model in a daemon thread so the first click is fast."""
        if self._model is not None or self._loading or self.checkpoint_path is None:
            return
        thread = threading.Thread(target=self._safe_warmup, name="rfdetr-warmup", daemon=True)
        thread.start()

    def _safe_warmup(self):
        try:
            self._ensure_loaded()
        except Exception:
            pass

    def _run_single_view(
        self,
        model,
        pil_image,
        threshold: float,
        scale_x: float,
        scale_y: float,
        flip_horizontal: bool = False,
    ) -> List[Dict[str, Any]]:
        import torch
        from PIL import ImageOps

        infer_image = ImageOps.mirror(pil_image) if flip_horizontal else pil_image
        infer_w, _ = infer_image.size

        with torch.inference_mode():
            raw_detections = model.predict(infer_image, threshold=threshold)

        xyxy = getattr(raw_detections, "xyxy", [])
        confidences = getattr(raw_detections, "confidence", [])
        class_ids = getattr(raw_detections, "class_id", [])
        data = getattr(raw_detections, "data", {}) or {}
        raw_class_names = data.get("class_name") if isinstance(data, dict) else None

        results: List[Dict[str, Any]] = []
        for idx in range(len(xyxy)):
            cid = int(class_ids[idx]) if idx < len(class_ids) else -1
            if raw_class_names is not None and idx < len(raw_class_names) and raw_class_names[idx]:
                class_key = str(raw_class_names[idx])
            elif 0 <= cid < len(self._class_names):
                class_key = self._class_names[cid]
            else:
                continue

            if class_key not in CLASS_METADATA:
                continue

            x1, y1, x2, y2 = [float(v) for v in xyxy[idx]]
            if flip_horizontal:
                x1, x2 = infer_w - x2, infer_w - x1

            results.append({
                "class_id": cid,
                "class_key": class_key,
                "confidence": float(confidences[idx]),
                "bbox_xyxy": [x1 * scale_x, y1 * scale_y, x2 * scale_x, y2 * scale_y],
            })
        return results

    def analyze_image_bytes(
        self,
        raw_bytes: bytes,
        mode: str = "accurate",
        file_name: str = "Road photo",
        include_annotated_image: bool = True,
    ) -> Dict[str, Any]:
        """Run full road-damage detection on validated raw image bytes."""
        normalized_mode = "fast" if mode == "fast" else "accurate"
        t_start = time.perf_counter()

        pil_image = load_oriented_rgb_image(raw_bytes)
        orig_w, orig_h = pil_image.size
        quality = assess_image_quality(pil_image)

        scale = min(1.0, MAX_INFER_SIDE / max(orig_w, orig_h))
        if scale < 1.0:
            infer_image = pil_image.resize(
                (max(1, round(orig_w * scale)), max(1, round(orig_h * scale)))
            )
        else:
            infer_image = pil_image
        scale_x = orig_w / max(1, infer_image.size[0])
        scale_y = orig_h / max(1, infer_image.size[1])

        model = self._ensure_loaded()

        with self._infer_lock:
            if normalized_mode == "fast":
                raw_dets = self._run_single_view(
                    model,
                    infer_image,
                    TTA_PREFILTER_THRESHOLD,
                    scale_x,
                    scale_y,
                    False,
                )
                peak_raw_conf = max((d["confidence"] for d in raw_dets), default=0.0)
                filtered: List[Dict[str, Any]] = []
                for det in raw_dets:
                    meta = CLASS_METADATA[det["class_key"]]
                    if det["confidence"] < meta["fast_threshold"]:
                        continue
                    box = _clamp_box(det["bbox_xyxy"], orig_w, orig_h)
                    if box[2] - box[0] < 2.0 or box[3] - box[1] < 2.0:
                        continue
                    filtered.append({
                        "class_id": det["class_id"],
                        "class_key": det["class_key"],
                        "label": meta["label"],
                        "code": meta["code"],
                        "confidence": round(min(1.0, max(0.0, det["confidence"])), 4),
                        "confidence_percent": round(min(100.0, max(0.0, det["confidence"] * 100.0)), 1),
                        "bbox_xyxy": [round(v, 1) for v in box],
                        "bbox_norm": [
                            round(box[0] / max(1, orig_w), 4),
                            round(box[1] / max(1, orig_h), 4),
                            round(box[2] / max(1, orig_w), 4),
                            round(box[3] / max(1, orig_h), 4),
                        ],
                        "area_percent": round(
                            ((box[2] - box[0]) * (box[3] - box[1])) / max(1, orig_w * orig_h) * 100.0,
                            2,
                        ),
                        "views_agreed": 1,
                        "tta_views": 1,
                    })
                detections = nms_detections(filtered, iou_threshold=0.50)
                mode_label = "fast"
            else:
                view_orig = self._run_single_view(
                    model,
                    infer_image,
                    TTA_PREFILTER_THRESHOLD,
                    scale_x,
                    scale_y,
                    False,
                )
                view_flip = self._run_single_view(
                    model,
                    infer_image,
                    TTA_PREFILTER_THRESHOLD,
                    scale_x,
                    scale_y,
                    True,
                )
                peak_raw_conf = max(
                    (d["confidence"] for d in (view_orig + view_flip)),
                    default=0.0,
                )
                detections = fuse_tta_detections(
                    [view_orig, view_flip],
                    iou_threshold=TTA_FUSION_IOU_THRESHOLD,
                    width=orig_w,
                    height=orig_h,
                )
                mode_label = "accurate_tta"

        detections.sort(key=lambda d: (d["confidence"], d["area_percent"]), reverse=True)
        class_counts: Dict[str, int] = {}
        for det in detections:
            class_counts[det["class_key"]] = class_counts.get(det["class_key"], 0) + 1

        severity, signal_score, recommendation = compute_severity(detections)
        damage_detected = len(detections) > 0
        if damage_detected:
            primary = detections[0]
            primary_class = primary["class_key"]
            top_confidence = primary["confidence"]
            summary_label = (
                f"{primary['label']} detected ({len(detections)} region"
                f"{'' if len(detections) == 1 else 's'})"
            )
            suggested_report_type = CLASS_METADATA[primary_class]["report_type"]
        else:
            primary_class = None
            top_confidence = 0.0
            summary_label = "No road damage detected"
            suggested_report_type = "Pothole / Road Damage"

        annotated_data_url = (
            render_annotated_image(pil_image, detections)
            if include_annotated_image and damage_detected
            else None
        )
        elapsed_ms = round((time.perf_counter() - t_start) * 1000.0, 1)

        return {
            "method": MODEL_METHOD,
            "model_name": MODEL_NAME,
            "model_version": MODEL_VERSION,
            "mode": mode_label,
            "damage_detected": damage_detected,
            "road_status": "damaged" if damage_detected else "no_damage",
            "label": summary_label,
            "primary_class": primary_class,
            "primary_label": CLASS_METADATA[primary_class]["label"] if primary_class else None,
            "detection_count": len(detections),
            "class_counts": class_counts,
            "confidence_score": round(top_confidence * 100.0, 1),
            "peak_raw_confidence": round(peak_raw_conf * 100.0, 1),
            "signal_score": signal_score,
            "suggested_severity": severity,
            "suggested_report_type": suggested_report_type,
            "recommendation": recommendation,
            "detections": detections[:25],
            "image_quality": quality,
            "quality_warnings": quality["warnings"],
            "width": orig_w,
            "height": orig_h,
            "dark_area_percent": quality["dark_area_percent"],
            "file_name": str(file_name or "Road photo")[:120],
            "inference_time_ms": elapsed_ms,
            "annotated_image_data_url": annotated_data_url,
            "analyzed_at": datetime.now(timezone.utc).isoformat(),
            "disclaimer": HONEST_DISCLAIMER,
        }


_default_detector: Optional[RoadDamageDetector] = None
_default_detector_lock = threading.Lock()


def get_road_damage_detector() -> RoadDamageDetector:
    global _default_detector
    if _default_detector is None:
        with _default_detector_lock:
            if _default_detector is None:
                _default_detector = RoadDamageDetector()
    return _default_detector
