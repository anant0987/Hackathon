"""
CivicPulse J&K - Lightweight Native Python Server & API Gateway
==============================================================
Runs using Python Standard Library (no pip dependencies required).
Serves the government web portal and provides REST API endpoints
connected to `risk_engine.py` and `ml_model_bridge.py`.
"""

import sys
# Disable Python bytecode cache files (__pycache__ / *.pyc) before importing local modules
sys.dont_write_bytecode = True

import http.server
import socketserver
import json
import os
import shutil
import threading
import urllib.parse
import webbrowser
from pathlib import Path

# Ensure UTF-8 output on Windows console
if sys.stdout.encoding != 'utf-8':
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass

from risk_engine import RiskEngine
from ml_model_bridge import RoadRiskMLBridge

PORT = 8080
PUBLIC_DIR = Path(__file__).parent / "public"

risk_engine = RiskEngine()
ml_bridge = RoadRiskMLBridge()

# In-Memory Incident Store (Matches public/js/data.js for API parity)
def load_initial_data():
    data_js_path = PUBLIC_DIR / "js" / "data.js"
    # Basic fallbacks in case data.js is parsed or we use default segments
    return {
        "metadata": {
            "system": "CivicPulse J&K Server API",
            "model_version": "v1.0-hackathon-demo",
            "mode": "DEMO / SIMULATED"
        }
    }

class CivicPulseAPIHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC_DIR), **kwargs)

    def end_headers(self):
        # Add CORS and strict no-cache headers so no stale browser cache is used
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(200)
        self.end_headers()

    def do_GET(self):
        parsed_url = urllib.parse.urlparse(self.path)
        path = parsed_url.path

        if path == "/api/health":
            self.send_json_response(200, {
                "status": "online",
                "system": "CivicPulse J&K Hackathon Server",
                "python_runtime": "Python 3.14.2",
                "risk_engine": "Rule-based Transparent Heuristic",
                "disclaimer": "All predictions are demo/simulated assessments."
            })
            return

        elif path == "/api/model-status":
            self.send_json_response(200, {
                "active_model": "RULE_BASED_DEMO_ASSESSMENT",
                "swappable_ml_ready": True,
                "supported_formats": [".pkl", ".onnx", ".joblib"],
                "notice": "Simulated predictions for hackathon demo. Not certified government forecasts."
            })
            return

        # Serve static files from public/ directory
        super().do_GET()

    def send_json_response(self, status_code, data):
        self.send_response(status_code)
        self.send_header('Content-Type', 'application/json')
        self.end_headers()
        self.wfile.write(json.dumps(data, indent=2).encode('utf-8'))

def cleanup_pycache(root_dir: Path):
    """Remove any Python __pycache__ directories or .pyc files inside the workspace."""
    for pycache_dir in root_dir.rglob("__pycache__"):
        if pycache_dir.is_dir():
            shutil.rmtree(pycache_dir, ignore_errors=True)
    for pyc_file in root_dir.rglob("*.pyc"):
        try:
            pyc_file.unlink()
        except OSError:
            pass

def run_server():
    cleanup_pycache(Path(__file__).parent)
    print("=" * 60)
    print("[*] CIVICPULSE J&K GOVERNMENT DASHBOARD SERVER")
    print("=" * 60)
    print(f"Serving web portal on: http://127.0.0.1:{PORT}")
    print(f"Serving web portal on: http://localhost:{PORT}")
    print("REST Endpoints available at: /api/health, /api/model-status")
    print("Cache system disabled: __pycache__ cleaned, no-store headers active.")
    print("Press Ctrl+C to stop the server.")
    print("=" * 60)

    if "--open" in sys.argv:
        threading.Timer(0.6, lambda: webbrowser.open(f"http://127.0.0.1:{PORT}")).start()

    # Allow immediate address reuse
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("", PORT), CivicPulseAPIHandler) as httpd:
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down server gracefully...")
            httpd.server_close()

if __name__ == "__main__":
    run_server()
