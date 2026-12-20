"""
Integration Tests for CivicPulse J&K Local HTTP REST Server
"""

import sys
sys.dont_write_bytecode = True

import os
import unittest
import urllib.request
import urllib.error
import json
import http.cookiejar

SERVER_PORT = int(os.environ.get("CIVICPULSE_PORT", "8080"))
SERVER_BASE = f"http://127.0.0.1:{SERVER_PORT}"

class TestServerEndpoints(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        )
        cls.admin_email = os.environ.get("CIVICPULSE_TEST_ADMIN_EMAIL") or os.environ.get(
            "CIVICPULSE_BOOTSTRAP_ADMIN_EMAIL"
        )
        cls.admin_password = os.environ.get("CIVICPULSE_TEST_ADMIN_PASSWORD") or os.environ.get(
            "CIVICPULSE_BOOTSTRAP_ADMIN_PASSWORD"
        )
        if not cls.admin_email or not cls.admin_password:
            raise RuntimeError("Set the bootstrap or test admin credentials before running API tests.")
        request = urllib.request.Request(
            f"{SERVER_BASE}/api/auth/login",
            data=json.dumps({
                "email": cls.admin_email,
                "password": cls.admin_password,
            }).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with cls.opener.open(request, timeout=5) as response:
            login_data = json.loads(response.read().decode("utf-8"))
        cls.csrf_token = login_data["csrf_token"]

    @classmethod
    def api_request(cls, path, data=None, method=None):
        headers = {}
        if data is not None:
            headers["Content-Type"] = "application/json"
            headers["X-CSRF-Token"] = cls.csrf_token
            headers["Origin"] = SERVER_BASE
            data = json.dumps(data).encode("utf-8")
        request = urllib.request.Request(
            f"{SERVER_BASE}{path}",
            data=data,
            headers=headers,
            method=method or ("POST" if data is not None else "GET"),
        )
        return cls.opener.open(request, timeout=8)

    def test_health_endpoint(self):
        req = urllib.request.urlopen(f"{SERVER_BASE}/api/health", timeout=5)
        self.assertEqual(req.getcode(), 200)
        data = json.loads(req.read().decode('utf-8'))
        self.assertEqual(data["status"], "online")
        self.assertIn("Python ", data["python_runtime"])
        self.assertIn("demo/simulated", data["disclaimer"])

    def test_model_status_endpoint(self):
        req = urllib.request.urlopen(f"{SERVER_BASE}/api/model-status", timeout=5)
        self.assertEqual(req.getcode(), 200)
        data = json.loads(req.read().decode('utf-8'))
        self.assertEqual(data["active_model"], "RULE_BASED_DEMO_ASSESSMENT")
        self.assertTrue(data["swappable_ml_ready"])

    def test_static_index_html(self):
        req = self.api_request("/index.html")
        self.assertEqual(req.getcode(), 200)
        content = req.read().decode('utf-8')
        self.assertIn("CivicPulse J&K", content)
        self.assertIn("POTHOLE PREDICTION", content.upper())
        self.assertIn("LANDSLIDE", content.upper())
        self.assertIn("DEMO PROTOTYPE", content)

    def test_root_redirects_to_demo_login(self):
        req = urllib.request.urlopen(f"{SERVER_BASE}/", timeout=5)
        self.assertEqual(req.getcode(), 200)
        self.assertTrue(req.geturl().endswith("/login.html"))
        content = req.read().decode("utf-8")
        self.assertIn("Your account role is verified by the CivicPulse server.", content)

    def test_static_js_assets(self):
        for script in ["data.js", "riskEngine.js", "app.js", "login.js"]:
            req = urllib.request.urlopen(f"{SERVER_BASE}/js/{script}", timeout=5)
            self.assertEqual(req.getcode(), 200, f"Failed to fetch {script}")
            if script == "data.js":
                content = req.read().decode("utf-8")
                self.assertIn("citizen_reports: []", content)
                self.assertNotIn("Ghulam Mohammad Wani", content)

    def test_no_cache_headers(self):
        req = self.api_request("/index.html")
        self.assertIn("no-store", req.headers.get("Cache-Control", ""))
        self.assertEqual(req.headers.get("Pragma"), "no-cache")
        self.assertEqual(req.headers.get("Expires"), "0")

    def test_pothole_and_landslide_prediction_endpoints(self):
        p_req = self.api_request("/api/pothole-predictions?weather=monsoon")
        self.assertEqual(p_req.getcode(), 200)
        p_data = json.loads(p_req.read().decode("utf-8"))
        self.assertEqual(p_data["count"], 10)
        self.assertGreaterEqual(p_data["high_risk_count"], 1)

        l_req = self.api_request("/api/landslide-risks?weather=dry")
        self.assertEqual(l_req.getcode(), 200)
        l_data = json.loads(l_req.read().decode("utf-8"))
        self.assertEqual(l_data["weather_scenario"], "dry")
        self.assertGreaterEqual(l_data["count"], 5)

    def test_hackathon_compliance_endpoint(self):
        req = urllib.request.urlopen(f"{SERVER_BASE}/api/hackathon-compliance", timeout=5)
        self.assertEqual(req.getcode(), 200)
        data = json.loads(req.read().decode("utf-8"))
        self.assertIn("HackWithAditya", data["event"])
        self.assertTrue(data["ai_disclosure"]["ai_assistance_used"])
        self.assertTrue(data["ai_disclosure"]["disclosed_in_docs"])

    def test_post_predict_and_reports_endpoints(self):
        predict_payload = json.dumps({
            "last_repair_date": "2023-01-01",
            "previous_pothole_reports_count": 15,
            "repeated_damage_count": 5,
            "rainfall_7d_mm": 90.0,
            "drainage_condition": "Poor",
            "slope_angle": 50.0,
            "geological_susceptibility_rating": 85,
            "rainfall_24h_mm": 40.0,
            "soil_moisture_idx": 80,
            "previous_road_blockages": 7
        }).encode("utf-8")
        req = urllib.request.Request(
            f"{SERVER_BASE}/api/predict",
            data=predict_payload,
            headers={
                "Content-Type": "application/json",
                "X-CSRF-Token": self.csrf_token,
                "Origin": SERVER_BASE,
            },
            method="POST"
        )
        res = self.opener.open(req, timeout=5)
        self.assertEqual(res.getcode(), 200)
        data = json.loads(res.read().decode("utf-8"))
        self.assertEqual(data["pothole_prediction"]["category"], "High")
        self.assertEqual(data["landslide_susceptibility"]["category"], "High")

        report_payload = json.dumps({
            "title": "Test pothole report",
            "description": "Deep crater on highway shoulder",
            "district": "Ramban",
            "road_segment_id": "SEG-JK-001",
            "coordinates": [33.258, 75.242],
            "latitude": 33.258,
            "longitude": 75.242,
            "location_accuracy_m": 8.5,
            "location_captured_at": "2026-12-19T12:00:00Z",
            "photo_location": {
                "latitude": 33.258,
                "longitude": 75.242,
                "accuracy_m": 8.5,
                "captured_at": "2026-12-19T12:00:00Z",
                "source": "photo"
            },
            "severity": "High",
            "is_repeat_damage": True,
            "photo_detection": {
                "label": "Possible surface damage",
                "signal_score": 74,
                "analyzed_at": "2026-12-18T12:00:00Z"
            }
        }).encode("utf-8")
        rep_req = urllib.request.Request(
            f"{SERVER_BASE}/api/reports",
            data=report_payload,
            headers={"Content-Type": "application/json", "X-CSRF-Token": self.csrf_token, "Origin": SERVER_BASE},
            method="POST"
        )
        rep_res = self.opener.open(rep_req, timeout=5)
        self.assertEqual(rep_res.getcode(), 201)
        rep_data = json.loads(rep_res.read().decode("utf-8"))
        self.assertEqual(rep_data["report"]["district"], "Ramban")
        self.assertIn("pothole_score", rep_data["updated_segment_risk"])
        self.assertEqual(rep_data["report"]["photo_detection"]["signal_score"], 74)
        self.assertEqual(rep_data["report"]["photo_detection"]["method"], "simulated_visual_heuristic")
        self.assertEqual(rep_data["report"]["coordinates"], [33.258, 75.242])
        self.assertEqual(rep_data["report"]["latitude"], 33.258)
        self.assertEqual(rep_data["report"]["longitude"], 75.242)
        self.assertEqual(rep_data["report"]["location_accuracy_m"], 8.5)
        self.assertEqual(rep_data["report"]["photo_location"]["source"], "photo")
        rep_id = rep_data["report"]["id"]
        list_req = self.api_request("/api/reports")
        listed_reports = json.loads(list_req.read().decode("utf-8"))["reports"]
        listed_report = next(report for report in listed_reports if report["id"] == rep_id)
        self.assertEqual(listed_report["photo_location"]["coordinates"], [33.258, 75.242])

        invalid_location_payload = json.dumps({
            "title": "Invalid location report",
            "description": "Coordinates out of range",
            "coordinates": [91, 75]
        }).encode("utf-8")
        invalid_req = urllib.request.Request(
            f"{SERVER_BASE}/api/reports",
            data=invalid_location_payload,
            headers={"Content-Type": "application/json", "X-CSRF-Token": self.csrf_token, "Origin": SERVER_BASE},
            method="POST"
        )
        with self.assertRaises(urllib.error.HTTPError) as error:
            self.opener.open(invalid_req, timeout=5)
        self.assertEqual(error.exception.code, 400)
        error.exception.close()

        no_location_payload = json.dumps({
            "title": "Report without GPS",
            "description": "Location permission unavailable"
        }).encode("utf-8")
        no_location_req = urllib.request.Request(
            f"{SERVER_BASE}/api/reports",
            data=no_location_payload,
            headers={"Content-Type": "application/json", "X-CSRF-Token": self.csrf_token, "Origin": SERVER_BASE},
            method="POST"
        )
        no_location_res = self.opener.open(no_location_req, timeout=5)
        no_location_report = json.loads(no_location_res.read().decode("utf-8"))["report"]
        self.assertIsNone(no_location_report["coordinates"])
        self.assertIsNone(no_location_report["latitude"])

        # Upvote the newly created report
        upvote_req = urllib.request.Request(
            f"{SERVER_BASE}/api/reports/{rep_id}/upvote",
            data=b"{}",
            headers={"Content-Type": "application/json", "X-CSRF-Token": self.csrf_token, "Origin": SERVER_BASE},
            method="POST"
        )
        upvote_res = self.opener.open(upvote_req, timeout=5)
        self.assertEqual(upvote_res.getcode(), 200)
        self.assertEqual(json.loads(upvote_res.read().decode("utf-8"))["report"]["upvotes"], 2)

    def test_alerts_lifecycle_endpoints(self):
        alerts_req = self.api_request("/api/alerts")
        self.assertEqual(alerts_req.getcode(), 200)
        alerts_data = json.loads(alerts_req.read().decode("utf-8"))
        self.assertGreaterEqual(alerts_data["count"], 6)

        ack_req = urllib.request.Request(
            f"{SERVER_BASE}/api/alerts/ALT-JK-2026-801/acknowledge",
            data=json.dumps({"acknowledged_by": "Er. Test Officer"}).encode("utf-8"),
            headers={"Content-Type": "application/json", "X-CSRF-Token": self.csrf_token, "Origin": SERVER_BASE},
            method="POST"
        )
        ack_res = self.opener.open(ack_req, timeout=5)
        self.assertEqual(ack_res.getcode(), 200)
        self.assertEqual(json.loads(ack_res.read().decode("utf-8"))["alert"]["status"], "Under Review")

        res_req = urllib.request.Request(
            f"{SERVER_BASE}/api/alerts/ALT-JK-2026-801/resolve",
            data=b"{}",
            headers={"Content-Type": "application/json", "X-CSRF-Token": self.csrf_token, "Origin": SERVER_BASE},
            method="POST"
        )
        res_out = self.opener.open(res_req, timeout=5)
        self.assertEqual(res_out.getcode(), 200)
        self.assertEqual(json.loads(res_out.read().decode("utf-8"))["alert"]["status"], "Resolved")

    def test_map_geocode_and_nearest_corridor_endpoints(self):
        near_req = self.api_request("/api/nearest-corridor?lat=33.258&lon=75.242")
        self.assertEqual(near_req.getcode(), 200)
        near_data = json.loads(near_req.read().decode("utf-8"))
        self.assertEqual(near_data["corridor"]["id"], "SEG-JK-001")
        self.assertLess(near_data["distance_km"], 1.0)

        geo_req = self.api_request("/api/geocode?q=Ramban")
        self.assertEqual(geo_req.getcode(), 200)
        geo_data = json.loads(geo_req.read().decode("utf-8"))
        self.assertGreaterEqual(geo_data["count"], 1)
        self.assertIn("nearest_corridor_id", geo_data["results"][0])

        rev_req = self.api_request("/api/reverse-geocode?lat=33.258&lon=75.242")
        self.assertEqual(rev_req.getcode(), 200)
        rev_data = json.loads(rev_req.read().decode("utf-8"))
        self.assertEqual(rev_data["nearest_corridor"]["id"], "SEG-JK-001")
        self.assertTrue(len(rev_data["display_name"]) > 0)

if __name__ == '__main__':
    unittest.main()
