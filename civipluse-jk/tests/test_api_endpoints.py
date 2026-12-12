"""
Integration Tests for CivicPulse J&K Local HTTP REST Server
"""

import sys
sys.dont_write_bytecode = True

import unittest
import urllib.request
import json

SERVER_BASE = "http://127.0.0.1:8080"

class TestServerEndpoints(unittest.TestCase):
    def test_health_endpoint(self):
        req = urllib.request.urlopen(f"{SERVER_BASE}/api/health", timeout=5)
        self.assertEqual(req.getcode(), 200)
        data = json.loads(req.read().decode('utf-8'))
        self.assertEqual(data["status"], "online")
        self.assertIn("Python 3.14", data["python_runtime"])
        self.assertIn("demo/simulated", data["disclaimer"])

    def test_model_status_endpoint(self):
        req = urllib.request.urlopen(f"{SERVER_BASE}/api/model-status", timeout=5)
        self.assertEqual(req.getcode(), 200)
        data = json.loads(req.read().decode('utf-8'))
        self.assertEqual(data["active_model"], "RULE_BASED_DEMO_ASSESSMENT")
        self.assertTrue(data["swappable_ml_ready"])

    def test_static_index_html(self):
        req = urllib.request.urlopen(f"{SERVER_BASE}/index.html", timeout=5)
        self.assertEqual(req.getcode(), 200)
        content = req.read().decode('utf-8')
        self.assertIn("CivicPulse J&K", content)
        self.assertIn("POTHOLE PREDICTION", content.upper())
        self.assertIn("LANDSLIDE", content.upper())
        self.assertIn("DEMO PROTOTYPE", content)

    def test_static_js_assets(self):
        for script in ["data.js", "riskEngine.js", "app.js"]:
            req = urllib.request.urlopen(f"{SERVER_BASE}/js/{script}", timeout=5)
            self.assertEqual(req.getcode(), 200, f"Failed to fetch {script}")

    def test_no_cache_headers(self):
        req = urllib.request.urlopen(f"{SERVER_BASE}/index.html", timeout=5)
        self.assertIn("no-store", req.headers.get("Cache-Control", ""))
        self.assertEqual(req.headers.get("Pragma"), "no-cache")
        self.assertEqual(req.headers.get("Expires"), "0")

if __name__ == '__main__':
    unittest.main()
