import base64
import io
import unittest

from PIL import Image

import road_damage_detector as rdd


def _make_data_url(image: Image.Image, fmt: str = "JPEG") -> str:
    buf = io.BytesIO()
    image.save(buf, format=fmt)
    mime = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}[fmt]
    return f"data:{mime};base64," + base64.b64encode(buf.getvalue()).decode("ascii")


class TestRoadDamageDetectorUnits(unittest.TestCase):
    def test_decodes_valid_jpeg_png_and_rejects_bad_inputs(self):
        img = Image.new("RGB", (120, 80), (100, 110, 120))
        jpeg_bytes, jpeg_fmt = rdd.decode_image_data_url(_make_data_url(img, "JPEG"))
        self.assertEqual(jpeg_fmt, "jpeg")
        self.assertTrue(jpeg_bytes.startswith(b"\xff\xd8\xff"))

        png_bytes, png_fmt = rdd.decode_image_data_url(_make_data_url(img, "PNG"))
        self.assertEqual(png_fmt, "png")
        self.assertTrue(png_bytes.startswith(b"\x89PNG\r\n\x1a\n"))

        with self.assertRaises(ValueError):
            rdd.decode_image_data_url("data:image/jpeg;base64," + base64.b64encode(b"fake").decode("ascii"))
        with self.assertRaises(ValueError):
            rdd.decode_image_data_url("data:image/gif;base64,R0lGODlh")

    def test_applies_exif_orientation_and_rejects_tiny_images(self):
        img = Image.new("RGB", (100, 50), (90, 90, 90))
        exif = img.getexif()
        exif[274] = 6  # Rotate 90 degrees clockwise -> 50x100 after exif_transpose
        buf = io.BytesIO()
        img.save(buf, format="JPEG", exif=exif)
        oriented = rdd.load_oriented_rgb_image(buf.getvalue())
        self.assertEqual(oriented.size, (50, 100))

        tiny = Image.new("RGB", (16, 16), (90, 90, 90))
        tiny_buf = io.BytesIO()
        tiny.save(tiny_buf, format="PNG")
        with self.assertRaisesRegex(ValueError, "too small"):
            rdd.load_oriented_rgb_image(tiny_buf.getvalue())

    def test_image_quality_flags_dark_and_blurry_images(self):
        dark = Image.new("RGB", (320, 240), (15, 15, 15))
        quality = rdd.assess_image_quality(dark)
        self.assertTrue(any("dark" in w.lower() for w in quality["warnings"]))
        self.assertTrue(any("blurry" in w.lower() for w in quality["warnings"]))

    def test_fuse_tta_rewards_view_agreement_and_suppresses_weak_single_view(self):
        view_orig = [
            {"class_id": 3, "class_key": "pothole", "confidence": 0.22, "bbox_xyxy": [100, 100, 200, 200]},
            {"class_id": 0, "class_key": "longitudinal_crack", "confidence": 0.19, "bbox_xyxy": [10, 10, 40, 120]},
        ]
        view_flip = [
            {"class_id": 3, "class_key": "pothole", "confidence": 0.26, "bbox_xyxy": [104, 98, 202, 202]},
        ]
        fused = rdd.fuse_tta_detections([view_orig, view_flip], iou_threshold=0.40, width=400, height=300)
        self.assertEqual(len(fused), 1)
        self.assertEqual(fused[0]["class_key"], "pothole")
        self.assertEqual(fused[0]["views_agreed"], 2)
        self.assertEqual(fused[0]["tta_views"], 2)
        self.assertAlmostEqual(fused[0]["confidence"], 0.24, places=2)

    def test_nms_removes_overlapping_same_class_only(self):
        dets = [
            {"class_key": "pothole", "confidence": 0.85, "bbox_xyxy": [50, 50, 150, 150]},
            {"class_key": "pothole", "confidence": 0.62, "bbox_xyxy": [54, 52, 148, 152]},
            {"class_key": "alligator_crack", "confidence": 0.70, "bbox_xyxy": [50, 50, 150, 150]},
        ]
        kept = rdd.nms_detections(dets, iou_threshold=0.5)
        self.assertEqual(len(kept), 2)
        self.assertEqual({d["class_key"] for d in kept}, {"pothole", "alligator_crack"})

    def test_compute_severity_and_annotation_render(self):
        none_sev, none_score, _ = rdd.compute_severity([])
        self.assertEqual((none_sev, none_score), ("Low", 0))

        dets = [
            {
                "class_key": "pothole",
                "label": "Pothole",
                "confidence": 0.82,
                "area_percent": 9.5,
                "bbox_xyxy": [80.0, 90.0, 240.0, 210.0],
            }
        ]
        sev, score, _ = rdd.compute_severity(dets)
        self.assertEqual(sev, "High")
        self.assertGreaterEqual(score, 60)

        img = Image.new("RGB", (320, 240), (110, 110, 110))
        annotated = rdd.render_annotated_image(img, dets)
        self.assertTrue(annotated.startswith("data:image/jpeg;base64,"))
        raw, fmt = rdd.decode_image_data_url(annotated)
        self.assertEqual(fmt, "jpeg")
        self.assertGreater(len(raw), 500)

    def test_detector_checkpoint_discovered(self):
        detector = rdd.RoadDamageDetector()
        status = detector.get_status()
        self.assertTrue(status["checkpoint_found"], "Expected local rdd2022-rfdetr-nano checkpoint to exist.")
        self.assertEqual(len(status["classes"]), 4)


if __name__ == "__main__":
    unittest.main()
