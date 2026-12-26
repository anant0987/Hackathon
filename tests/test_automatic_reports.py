import base64
import tempfile
import unittest
from pathlib import Path
from contextlib import ExitStack
from unittest.mock import patch

import server


class TestAutomaticReports(unittest.TestCase):
    def test_decodes_only_small_jpeg_data_urls(self):
        image = b"\xff\xd8\xff\xd9"
        data_url = "data:image/jpeg;base64," + base64.b64encode(image).decode("ascii")
        self.assertEqual(server.decode_report_photo(data_url), image)

        with self.assertRaisesRegex(ValueError, "valid JPEG"):
            server.decode_report_photo(
                "data:image/jpeg;base64," + base64.b64encode(b"not jpeg").decode("ascii")
            )

    def test_merges_nearby_recent_automatic_reports(self):
        report = {
            "id": "JK-AUTO-TEST",
            "auto_detected": True,
            "type": "Road Surface Damage (Unclassified)",
            "status": "Active",
            "coordinates": [33.258, 75.242],
            "location_accuracy_m": 8,
            "reported_date": "2026-12-19T12:00:00+00:00",
            "sightings_count": 1,
        }
        location = {
            "latitude": 33.25801,
            "longitude": 75.242,
            "accuracy_m": 8,
        }
        with patch.dict(
            server.IN_MEMORY_STORE,
            {"citizen_reports": [report]},
        ):
            duplicate = server.find_duplicate_automatic_report(
                location,
                "Road Surface Damage (Unclassified)",
                "2026-12-19T12:01:00+00:00",
            )
            distant = server.find_duplicate_automatic_report(
                {**location, "latitude": 33.27},
                "Road Surface Damage (Unclassified)",
                "2026-12-19T12:01:00+00:00",
            )

        self.assertIs(duplicate, report)
        self.assertIsNone(distant)

    def test_persists_automatic_report_metadata_and_photo(self):
        image = b"\xff\xd8\xff\xd9"
        report = {"id": "JK-AUTO-PERSIST-TEST", "auto_detected": True, "photo_url": "/api/report-photos/test.jpg"}
        with tempfile.TemporaryDirectory() as temp_dir:
            data_dir = Path(temp_dir)
            with ExitStack() as stack:
                stack.enter_context(patch.object(server, "DATA_DIR", data_dir))
                stack.enter_context(patch.object(server, "AUTO_REPORT_DB_PATH", data_dir / "automatic_reports.sqlite3"))
                stack.enter_context(patch.object(server, "REPORT_PHOTO_DIR", data_dir / "road-report-photos"))
                stack.enter_context(patch.dict(server.IN_MEMORY_STORE, {"citizen_reports": []}))
                report["photo_url"] = server.save_report_photo(image)
                server.persist_automatic_report(report)
                server.load_persisted_automatic_reports()
                loaded = server.IN_MEMORY_STORE["citizen_reports"][0]
                restored_photo = (data_dir / "road-report-photos" / Path(loaded["photo_url"]).name).read_bytes()

        self.assertEqual(loaded, report)
        self.assertEqual(restored_photo, image)


if __name__ == "__main__":
    unittest.main()
