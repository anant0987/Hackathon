import sys
# Disable Python bytecode cache files (__pycache__ / *.pyc) before importing local modules
sys.dont_write_bytecode = True

import http.server
import socketserver
import base64
import bcrypt
import binascii
import gzip
import json
import hashlib
import hmac
import math
import os
import re
import secrets
import shutil
import sqlite3
import threading
import time
import urllib.parse
import urllib.request
import webbrowser
import uuid
from collections import defaultdict, deque
from contextlib import closing
from http.cookies import SimpleCookie
from pathlib import Path

# Ensure UTF-8 output on Windows console
if sys.stdout.encoding != 'utf-8':
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass

from datetime import datetime
from risk_engine import RiskEngine
from ml_model_bridge import RoadRiskMLBridge
from corridors_data import get_initial_store
from road_damage_detector import (
    MAX_ANALYZE_IMAGE_BYTES,
    MODEL_METHOD as ROAD_DAMAGE_MODEL_METHOD,
    decode_image_data_url,
    get_road_damage_detector,
)

PORT = int(os.environ.get("CIVICPULSE_PORT", 8080))
PUBLIC_DIR = Path(__file__).parent / "public"
DATA_DIR = Path(os.environ.get("CIVICPULSE_DATA_DIR", Path(__file__).parent / "data")).resolve()
REPORT_PHOTO_DIR = DATA_DIR / "road-report-photos"
AUTO_REPORT_DB_PATH = DATA_DIR / "automatic_reports.sqlite3"
SECURITY_DB_PATH = DATA_DIR / "civicpulse_security.sqlite3"
MAX_REQUEST_BODY_BYTES = 3 * 1024 * 1024
MAX_ANALYZE_REQUEST_BODY_BYTES = 12 * 1024 * 1024
MAX_REPORT_PHOTO_BYTES = 2 * 1024 * 1024
SESSION_TTL_SECONDS = 12 * 60 * 60
COOKIE_SECURE = os.environ.get("CIVICPULSE_COOKIE_SECURE", "").lower() == "true"
_secret_setting = os.environ.get("CIVICPULSE_SECRET_KEY")
if _secret_setting and len(_secret_setting.encode("utf-8")) < 32:
    raise RuntimeError("CIVICPULSE_SECRET_KEY must contain at least 32 bytes.")
AUTH_SECRET = _secret_setting.encode("utf-8") if _secret_setting else secrets.token_bytes(32)
_DUMMY_PASSWORD_HASH = bcrypt.hashpw(b"civicpulse-dummy", bcrypt.gensalt(rounds=12))
_rate_limit_buckets = defaultdict(deque)
_rate_limit_lock = threading.Lock()

risk_engine = RiskEngine()
ml_bridge = RoadRiskMLBridge()
IN_MEMORY_STORE = get_initial_store()


def security_connection():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(SECURITY_DB_PATH, timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA busy_timeout = 10000")
    return connection


def secret_digest(value):
    return hmac.new(AUTH_SECRET, value.encode("utf-8"), hashlib.sha256).hexdigest()


def validate_password(password):
    if not isinstance(password, str):
        raise ValueError("Password must be between 12 and 72 UTF-8 bytes.")
    try:
        password_length = len(password.encode("utf-8"))
    except UnicodeEncodeError:
        raise ValueError("Password contains invalid characters.")
    if not 12 <= password_length <= 72:
        raise ValueError("Password must be between 12 and 72 UTF-8 bytes.")


def validate_text(value, label, max_length, required=True):
    if not isinstance(value, str):
        raise ValueError(f"{label} must be text.")
    value = value.strip()
    if required and not value:
        raise ValueError(f"{label} is required.")
    if len(value) > max_length:
        raise ValueError(f"{label} must be {max_length} characters or fewer.")
    try:
        value.encode("utf-8")
    except UnicodeEncodeError:
        raise ValueError(f"{label} contains invalid characters.")
    return value


def normalize_email(email):
    if not isinstance(email, str):
        raise ValueError("A valid email address is required.")
    normalized = email.strip().lower()
    try:
        normalized.encode("utf-8")
    except UnicodeEncodeError:
        raise ValueError("A valid email address is required.")
    if len(normalized) > 254 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", normalized):
        raise ValueError("A valid email address is required.")
    return normalized


def public_user(user):
    return {
        "id": user["id"],
        "email": user["email"],
        "display_name": user["display_name"],
        "role": user["role"],
        "active": bool(user["active"]),
        "created_at": user["created_at"],
    }


def initialize_security_store():
    bootstrap_email = os.environ.get("CIVICPULSE_BOOTSTRAP_ADMIN_EMAIL")
    bootstrap_password = os.environ.get("CIVICPULSE_BOOTSTRAP_ADMIN_PASSWORD")
    if bool(bootstrap_email) != bool(bootstrap_password):
        raise RuntimeError("Set both bootstrap admin environment variables or neither.")
    if bootstrap_password:
        validate_password(bootstrap_password)
        bootstrap_email = normalize_email(bootstrap_email)

    with closing(security_connection()) as connection:
        with connection:
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY,
                    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                    display_name TEXT NOT NULL,
                    password_hash BLOB NOT NULL,
                    role TEXT NOT NULL CHECK (role IN ('citizen', 'employee', 'admin')),
                    active INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS sessions (
                    token_hash TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL REFERENCES users(id),
                    csrf_hash TEXT NOT NULL,
                    expires_at REAL NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS audit_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    action TEXT NOT NULL,
                    timestamp TEXT NOT NULL,
                    details_json TEXT NOT NULL DEFAULT '{}'
                );
                CREATE TABLE IF NOT EXISTS user_reports (
                    id TEXT PRIMARY KEY,
                    payload TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS alert_states (
                    alert_id TEXT PRIMARY KEY,
                    status TEXT NOT NULL CHECK (status IN ('Active', 'Under Review', 'Resolved')),
                    acknowledged_by TEXT,
                    resolved_at TEXT,
                    resolution_notes TEXT,
                    updated_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
                CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON audit_logs(timestamp);
                """
            )
            if bootstrap_email:
                existing_admin = connection.execute(
                    "SELECT id FROM users WHERE role = 'admin' LIMIT 1"
                ).fetchone()
                if not existing_admin:
                    connection.execute(
                        """
                        INSERT INTO users (id, email, display_name, password_hash, role, created_at)
                        VALUES (?, ?, ?, ?, 'admin', ?)
                        """,
                        (
                            uuid.uuid4().hex,
                            bootstrap_email,
                            "CivicPulse Administrator",
                            bcrypt.hashpw(bootstrap_password.encode("utf-8"), bcrypt.gensalt(rounds=12)),
                            datetime.now().astimezone().isoformat(),
                        ),
                    )


def persist_alert_state(alert):
    with closing(security_connection()) as connection:
        with connection:
            connection.execute(
                """
                INSERT INTO alert_states (alert_id, status, acknowledged_by, resolved_at, resolution_notes, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(alert_id) DO UPDATE SET
                    status = excluded.status,
                    acknowledged_by = excluded.acknowledged_by,
                    resolved_at = excluded.resolved_at,
                    resolution_notes = excluded.resolution_notes,
                    updated_at = excluded.updated_at
                """,
                (
                    alert["id"],
                    alert["status"],
                    alert.get("acknowledged_by"),
                    alert.get("resolved_at"),
                    alert.get("resolution_notes"),
                    datetime.now().astimezone().isoformat(),
                ),
            )


def load_persisted_alert_states():
    with closing(security_connection()) as connection:
        rows = connection.execute(
            "SELECT alert_id, status, acknowledged_by, resolved_at, resolution_notes FROM alert_states"
        ).fetchall()
    by_id = {alert["id"]: alert for alert in IN_MEMORY_STORE["warning_alerts"]}
    for row in rows:
        alert = by_id.get(row["alert_id"])
        if alert:
            alert["status"] = row["status"]
            if row["acknowledged_by"]:
                alert["acknowledged_by"] = row["acknowledged_by"]
            if row["resolved_at"]:
                alert["resolved_at"] = row["resolved_at"]
            if row["resolution_notes"]:
                alert["resolution_notes"] = row["resolution_notes"]


def persist_user_report(report):
    with closing(security_connection()) as connection:
        with connection:
            connection.execute(
                """
                INSERT INTO user_reports (id, payload, created_at) VALUES (?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET payload = excluded.payload
                """,
                (report["id"], json.dumps(report, ensure_ascii=False), datetime.now().astimezone().isoformat()),
            )


def load_persisted_user_reports():
    with closing(security_connection()) as connection:
        stored_reports = connection.execute(
            "SELECT payload FROM user_reports ORDER BY rowid DESC"
        ).fetchall()
    existing_ids = {report["id"] for report in IN_MEMORY_STORE["citizen_reports"]}
    for (serialized_report,) in stored_reports:
        report = json.loads(serialized_report)
        if report["id"] not in existing_ids:
            IN_MEMORY_STORE["citizen_reports"].insert(0, report)
            existing_ids.add(report["id"])


def write_audit_entry(user, action, details=None):
    with closing(security_connection()) as connection:
        with connection:
            connection.execute(
                """
                INSERT INTO audit_logs (user_id, role, action, timestamp, details_json)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    user["id"],
                    user["role"],
                    action,
                    datetime.now().astimezone().isoformat(),
                    json.dumps(details or {}, separators=(",", ":")),
                ),
            )


def rate_limit_key(key, limit, window_seconds, record=True):
    now = time.monotonic()
    with _rate_limit_lock:
        bucket = _rate_limit_buckets[key]
        while bucket and now - bucket[0] >= window_seconds:
            bucket.popleft()
        if len(bucket) >= limit:
            return max(1, int(window_seconds - (now - bucket[0])))
        if record:
            bucket.append(now)
        return 0


def load_persisted_automatic_reports():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(AUTO_REPORT_DB_PATH)) as connection:
        with connection:
            connection.execute(
                "CREATE TABLE IF NOT EXISTS automatic_reports (id TEXT PRIMARY KEY, payload TEXT NOT NULL)"
            )
            stored_reports = connection.execute(
                "SELECT payload FROM automatic_reports ORDER BY rowid DESC"
            ).fetchall()
    existing_ids = {report["id"] for report in IN_MEMORY_STORE["citizen_reports"]}
    for (serialized_report,) in stored_reports:
        report = json.loads(serialized_report)
        if report["id"] not in existing_ids:
            IN_MEMORY_STORE["citizen_reports"].insert(0, report)
            existing_ids.add(report["id"])


def persist_automatic_report(report):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(AUTO_REPORT_DB_PATH)) as connection:
        with connection:
            connection.execute(
                "CREATE TABLE IF NOT EXISTS automatic_reports (id TEXT PRIMARY KEY, payload TEXT NOT NULL)"
            )
            connection.execute(
                """
                INSERT INTO automatic_reports (id, payload) VALUES (?, ?)
                ON CONFLICT(id) DO UPDATE SET payload = excluded.payload
                """,
                (report["id"], json.dumps(report, ensure_ascii=False)),
            )


def decode_report_photo(data_url):
    prefix = "data:image/jpeg;base64,"
    if not isinstance(data_url, str) or not data_url.startswith(prefix):
        raise ValueError("Automatic report photo must be a JPEG data URL.")
    encoded = data_url[len(prefix):]
    if len(encoded) > ((MAX_REPORT_PHOTO_BYTES + 2) // 3) * 4:
        raise ValueError("Automatic report photo exceeds the 2 MB limit.")
    try:
        image_bytes = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError("Automatic report photo is not valid base64.")
    if len(image_bytes) > MAX_REPORT_PHOTO_BYTES:
        raise ValueError("Automatic report photo exceeds the 2 MB limit.")
    if not image_bytes.startswith(b"\xff\xd8\xff"):
        raise ValueError("Automatic report photo is not a valid JPEG.")
    return image_bytes


def save_report_photo(image_bytes):
    REPORT_PHOTO_DIR.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid.uuid4().hex}.jpg"
    (REPORT_PHOTO_DIR / filename).write_bytes(image_bytes)
    return f"/api/report-photos/{filename}"


def find_duplicate_automatic_report(location, damage_type, detected_at):
    detection_time = datetime.fromisoformat(detected_at.replace("Z", "+00:00"))
    for report in IN_MEMORY_STORE["citizen_reports"]:
        if not report.get("auto_detected") or report.get("type") != damage_type:
            continue
        if report.get("status") == "Resolved":
            continue
        coordinates = report.get("coordinates")
        if not isinstance(coordinates, list) or len(coordinates) != 2:
            continue
        try:
            prior_time = datetime.fromisoformat(str(report["reported_date"]).replace("Z", "+00:00"))
        except (KeyError, ValueError):
            continue
        if abs(detection_time - prior_time).total_seconds() > 7 * 24 * 60 * 60:
            continue
        prior_accuracy = report.get("location_accuracy_m") or 0
        current_accuracy = location.get("accuracy_m") or 0
        radius_m = max(25, min(75, prior_accuracy + current_accuracy))
        distance_m = haversine_km(
            location["latitude"], location["longitude"], coordinates[0], coordinates[1]
        ) * 1000
        if distance_m <= radius_m:
            return report
    return None


load_persisted_automatic_reports()
initialize_security_store()
load_persisted_user_reports()
load_persisted_alert_states()


def get_weather_multiplier(query_params):
    weather = (query_params.get("weather", ["monsoon"])[0] or "monsoon").lower()
    if weather == "dry":
        return 0.45
    if weather in ("cloudburst", "extreme"):
        return 1.45
    return 1.0


def get_weather_label(weather_mult):
    if weather_mult < 0.8:
        return "dry"
    if weather_mult > 1.2:
        return "cloudburst"
    return "monsoon"


def get_model_mode(query_params):
    mode = (query_params.get("model", ["rule_based"])[0] or "rule_based").lower().strip()
    if mode in ("rule_based", "random_forest", "gradient_boosting", "ensemble"):
        return mode
    return "rule_based"


def haversine_km(lat1, lon1, lat2, lon2):
    """Calculate great-circle distance in kilometers between two GPS points."""
    r = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lon = math.radians(lon2 - lon1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(d_lon / 2) ** 2
    )
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def find_nearest_segment(lat, lon):
    best_seg = None
    best_dist = float("inf")
    for seg in IN_MEMORY_STORE["segments"]:
        c_lat, c_lon = seg["center"]
        dist = haversine_km(lat, lon, c_lat, c_lon)
        if dist < best_dist:
            best_dist = dist
            best_seg = seg
    return best_seg, round(best_dist, 2)


def parse_report_location(payload):
    coordinates = payload.get("coordinates")
    if coordinates is None and (
        payload.get("latitude") is not None or payload.get("longitude") is not None
    ):
        coordinates = [payload.get("latitude"), payload.get("longitude")]
    if coordinates is None:
        return None
    if not isinstance(coordinates, (list, tuple)) or len(coordinates) != 2:
        raise ValueError("'coordinates' must contain latitude and longitude.")

    latitude, longitude = coordinates
    if isinstance(latitude, bool) or isinstance(longitude, bool):
        raise ValueError("Coordinates must be valid numeric latitude and longitude.")
    try:
        latitude = float(latitude)
        longitude = float(longitude)
    except (TypeError, ValueError):
        raise ValueError("Coordinates must be valid numeric latitude and longitude.")
    if (
        not math.isfinite(latitude)
        or not math.isfinite(longitude)
        or not -90 <= latitude <= 90
        or not -180 <= longitude <= 180
    ):
        raise ValueError("Coordinates are outside valid latitude/longitude ranges.")

    accuracy = payload.get("location_accuracy_m")
    if accuracy is not None:
        if isinstance(accuracy, bool):
            raise ValueError("'location_accuracy_m' must be a non-negative number.")
        try:
            accuracy = float(accuracy)
        except (TypeError, ValueError):
            raise ValueError("'location_accuracy_m' must be a non-negative number.")
        if not math.isfinite(accuracy) or accuracy < 0:
            raise ValueError("'location_accuracy_m' must be a non-negative number.")

    return {
        "coordinates": [latitude, longitude],
        "latitude": latitude,
        "longitude": longitude,
        "accuracy_m": accuracy,
        "captured_at": str(payload.get("location_captured_at", ""))[:40] or None,
        "source": str(payload.get("photo_location", {}).get("source", "device"))[:20]
        if isinstance(payload.get("photo_location"), dict)
        else "device",
    }


def query_nominatim(endpoint, params):
    """Query OpenStreetMap Nominatim API with short timeout; return None if offline."""
    qs = urllib.parse.urlencode(params)
    url = f"https://nominatim.openstreetmap.org/{endpoint}?{qs}"
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "CivicPulse-JK-RoadRiskPortal/1.0 (Hackathon Prototype)"}
    )
    try:
        with urllib.request.urlopen(req, timeout=3.5) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None

COMPRESSIBLE_EXTENSIONS = {".html", ".js", ".css", ".json", ".svg", ".txt"}


def _client_accepts_gzip(headers):
    return "gzip" in (headers.get("Accept-Encoding", "") or "").lower()


class CivicPulseAPIHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC_DIR), **kwargs)

    def _send_gzipped_static_if_supported(self, path):
        if not _client_accepts_gzip(self.headers):
            return False
        fs_path = Path(self.translate_path(path))
        if not fs_path.is_file():
            return False
        ext = fs_path.suffix.lower()
        if ext not in COMPRESSIBLE_EXTENSIONS:
            return False
        try:
            raw = fs_path.read_bytes()
        except OSError:
            return False
        if len(raw) < 1024:
            return False
        mime = self.guess_type(str(fs_path))
        compressed = gzip.compress(raw, compresslevel=5)
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Encoding", "gzip")
        self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(compressed)))
        self.end_headers()
        self.wfile.write(compressed)
        return True

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(405)
        self.end_headers()

    def log_message(self, _format_string, *_args):
        # Never log query strings, which can contain exact GPS coordinates.
        del _format_string, _args
        path = urllib.parse.urlparse(self.path).path
        sys.stderr.write(f"{self.log_date_time_string()} {path}\n")

    def apply_api_rate_limit(self, key_suffix="general", limit=300, window=60):
        client = self.client_address[0] if self.client_address else "unknown"
        retry_after = rate_limit_key(f"{key_suffix}:{client}", limit, window)
        if retry_after:
            self.send_json_response(
                429,
                {"error": "Too many requests. Please retry later."},
                {"Retry-After": str(retry_after)},
            )
            return False
        return True

    def get_authenticated_user(self):
        cookie = SimpleCookie()
        try:
            cookie.load(self.headers.get("Cookie", ""))
        except Exception:
            return None
        morsel = cookie.get("civicpulse_session")
        if not morsel or not morsel.value or len(morsel.value) > 256:
            return None

        with closing(security_connection()) as connection:
            row = connection.execute(
                """
                SELECT users.id, users.email, users.display_name, users.role, users.active,
                       users.created_at, sessions.csrf_hash
                FROM sessions JOIN users ON users.id = sessions.user_id
                WHERE sessions.token_hash = ? AND sessions.expires_at > ?
                """,
                (secret_digest(morsel.value), time.time()),
            ).fetchone()
        if not row or not row["active"]:
            return None

        csrf_token = secret_digest("csrf:" + morsel.value)
        return {
            "id": row["id"],
            "email": row["email"],
            "display_name": row["display_name"],
            "role": row["role"],
            "active": bool(row["active"]),
            "created_at": row["created_at"],
            "csrf_hash": row["csrf_hash"],
            "csrf_token": csrf_token,
            "session_token": morsel.value,
        }

    def require_user(self, roles=None, csrf=False):
        user = self.get_authenticated_user()
        if not user:
            self.send_json_response(401, {"error": "Authentication required."})
            return None
        if roles and user["role"] not in roles:
            self.send_json_response(403, {"error": "You are not authorized to perform this action."})
            return None
        if csrf:
            if not self.is_same_origin():
                self.send_json_response(403, {"error": "Cross-origin request rejected."})
                return None
            supplied_token = self.headers.get("X-CSRF-Token", "")
            if not supplied_token or not hmac.compare_digest(
                secret_digest(supplied_token), user["csrf_hash"]
            ):
                self.send_json_response(403, {"error": "Valid CSRF token required."})
                return None
        return user

    def is_same_origin(self):
        origin = self.headers.get("Origin")
        if not origin:
            return True
        scheme = "https" if COOKIE_SECURE else "http"
        expected_origin = f"{scheme}://{self.headers.get('Host', '')}"
        return hmac.compare_digest(origin.rstrip("/"), expected_origin)

    def session_cookie_header(self, token, max_age):
        cookie = f"civicpulse_session={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age}"
        if COOKIE_SECURE:
            cookie += "; Secure"
        return cookie

    def do_GET(self):
        parsed_url = urllib.parse.urlparse(self.path)
        path = parsed_url.path
        query = urllib.parse.parse_qs(parsed_url.query)
        weather_mult = get_weather_multiplier(query)

        if path.startswith("/api/") and not self.apply_api_rate_limit():
            return

        if path == "/api/auth/me":
            user = self.require_user()
            if user:
                self.send_json_response(200, {
                    "user": public_user(user),
                    "csrf_token": user["csrf_token"],
                })
            return

        if path not in {
            "/api/health",
            "/api/model-status",
            "/api/hackathon-compliance",
        } and path.startswith("/api/"):
            required_roles = ("admin",) if path == "/api/users" or path == "/api/audit-logs" else None
            user = self.require_user(roles=required_roles)
            if not user:
                return

        if path.startswith("/api/report-photos/"):
            user = self.require_user()
            if not user:
                return
            filename = urllib.parse.unquote(path.rsplit("/", 1)[-1])
            if filename != Path(filename).name or not filename.endswith(".jpg"):
                self.send_json_response(404, {"error": "Report photo not found."})
                return
            report = next(
                (
                    item
                    for item in IN_MEMORY_STORE["citizen_reports"]
                    if item.get("photo_url") == f"/api/report-photos/{filename}"
                ),
                None,
            )
            if not report:
                self.send_json_response(404, {"error": "Report photo not found."})
                return
            if user["role"] == "citizen" and report.get("owner_user_id") != user["id"]:
                self.send_json_response(403, {"error": "You are not authorized to view this report photo."})
                return
            photo_path = REPORT_PHOTO_DIR / filename
            if not photo_path.is_file():
                self.send_json_response(404, {"error": "Report photo not found."})
                return
            if user["role"] in ("employee", "admin"):
                write_audit_entry(user, "report.photo_view", {"report_id": report["id"]})
            photo_bytes = photo_path.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Content-Length", str(len(photo_bytes)))
            self.end_headers()
            self.wfile.write(photo_bytes)
            return

        if path == "/":
            self.send_response(302)
            self.send_header("Location", "/login.html")
            self.end_headers()
            return

        if path == "/api/health":
            self.send_json_response(200, {
                "status": "online",
                "system": "CivicPulse J&K Hackathon Server",
                "python_runtime": f"Python {sys.version.split()[0]}",
                "risk_engine": "Rule-based Transparent Heuristic",
                "hackathon": "HackWithAditya 2026 (Aditya University)",
                "disclaimer": "All predictions are demo/simulated assessments."
            })
            return

        elif path == "/api/model-status":
            ml_status = ml_bridge.get_ml_status()
            vision_status = get_road_damage_detector().get_status()
            total_ready = 1 + ml_status["loaded_count"] + (1 if vision_status["checkpoint_found"] else 0)
            self.send_json_response(200, {
                "active_model": "RULE_BASED_DEMO_ASSESSMENT",
                "swappable_ml_ready": True,
                "supported_formats": [".pkl", ".onnx", ".joblib"],
                "total_models_available": total_ready,
                "tabular_ml_suite": ml_status,
                "road_damage_detector": vision_status,
                "notice": (
                    "Full multi-model suite active: Rule-Based Heuristic + scikit-learn Random Forest & "
                    "Gradient Boosting (physics-calibrated demo) + local RDD2022 RF-DETR-Nano vision detector."
                ),
            })
            return

        elif path == "/api/segments":
            self.send_json_response(200, {
                "count": len(IN_MEMORY_STORE["segments"]),
                "segments": IN_MEMORY_STORE["segments"],
                "mode": "DEMO / SIMULATED"
            })
            return

        elif path == "/api/pothole-predictions":
            model_mode = get_model_mode(query)
            predictions = []
            for seg in IN_MEMORY_STORE["segments"]:
                eval_res = ml_bridge.predict(seg, task="pothole", weather_multiplier=weather_mult, model_mode=model_mode)
                predictions.append({
                    "segment_id": seg["id"],
                    "name": seg["name"],
                    "district": seg["district"],
                    "highway": seg["highway"],
                    "chainage_km": seg["chainage_km"],
                    "last_repair_date": seg["last_repair_date"],
                    "repeated_damage_count": seg["repeated_damage_count"],
                    **eval_res
                })
            predictions.sort(key=lambda item: item["score"], reverse=True)
            self.send_json_response(200, {
                "weather_scenario": get_weather_label(weather_mult),
                "weather_multiplier": weather_mult,
                "model_mode": model_mode,
                "count": len(predictions),
                "high_risk_count": sum(1 for p in predictions if p["category"] == "High"),
                "predictions": predictions,
            })
            return

        elif path == "/api/landslide-risks":
            model_mode = get_model_mode(query)
            corridors = [s for s in IN_MEMORY_STORE["segments"] if s.get("slope_angle", 0) >= 10]
            assessments = []
            for seg in corridors:
                eval_res = ml_bridge.predict(seg, task="landslide", weather_multiplier=weather_mult, model_mode=model_mode)
                assessments.append({
                    "segment_id": seg["id"],
                    "name": seg["name"],
                    "district": seg["district"],
                    "highway": seg["highway"],
                    "chainage_km": seg["chainage_km"],
                    **eval_res
                })
            assessments.sort(key=lambda item: item["score"], reverse=True)
            self.send_json_response(200, {
                "weather_scenario": get_weather_label(weather_mult),
                "weather_multiplier": weather_mult,
                "model_mode": model_mode,
                "count": len(assessments),
                "high_risk_count": sum(1 for a in assessments if a["category"] == "High"),
                "assessments": assessments,
            })
            return

        elif path == "/api/export/corridors-csv":
            import csv
            import io
            buf = io.StringIO()
            writer = csv.writer(buf)
            writer.writerow([
                "Segment ID", "Corridor Name", "District", "Highway", "Chainage",
                "Weather", "Pothole Rule Score", "Pothole RF Score", "Pothole GB Score",
                "Pothole Ensemble Score", "Pothole Category",
                "Landslide Rule Score", "Landslide RF Score", "Landslide GB Score",
                "Landslide Ensemble Score", "Landslide Category",
            ])
            weather_name = get_weather_label(weather_mult)
            for seg in IN_MEMORY_STORE["segments"]:
                p = ml_bridge.predict(seg, task="pothole", weather_multiplier=weather_mult, model_mode="ensemble")
                l = ml_bridge.predict(seg, task="landslide", weather_multiplier=weather_mult, model_mode="ensemble")
                pc = p.get("model_comparison", {})
                lc = l.get("model_comparison", {})
                writer.writerow([
                    seg["id"], seg["name"], seg["district"], seg["highway"], seg["chainage_km"],
                    weather_name,
                    pc.get("rule_based", {}).get("score", ""),
                    pc.get("random_forest", {}).get("score", ""),
                    pc.get("gradient_boosting", {}).get("score", ""),
                    pc.get("ensemble", {}).get("score", p["score"]),
                    p["category"],
                    lc.get("rule_based", {}).get("score", ""),
                    lc.get("random_forest", {}).get("score", ""),
                    lc.get("gradient_boosting", {}).get("score", ""),
                    lc.get("ensemble", {}).get("score", l["score"]),
                    l["category"],
                ])
            csv_bytes = buf.getvalue().encode("utf-8-sig")
            self.send_response(200)
            self.send_header("Content-Type", "text/csv; charset=utf-8")
            self.send_header("Content-Disposition", f'attachment; filename="civicpulse_jk_corridors_{weather_name}.csv"')
            self.send_header("Content-Length", str(len(csv_bytes)))
            self.end_headers()
            self.wfile.write(csv_bytes)
            return

        elif path == "/api/reports":
            if user["role"] == "citizen":
                reports = [
                    report for report in IN_MEMORY_STORE["citizen_reports"]
                    if report.get("owner_user_id") == user["id"]
                ]
                reports = [
                    {key: value for key, value in report.items() if key not in ("owner_user_id", "reporter_email")}
                    for report in reports
                ]
            else:
                reports = IN_MEMORY_STORE["citizen_reports"]
                if not rate_limit_key(f"audit-reports-list:{user['id']}", 1, 60):
                    write_audit_entry(user, "reports.list")
            self.send_json_response(200, {
                "count": len(reports),
                "reports": reports,
            })
            return

        elif path == "/api/users":
            write_audit_entry(user, "user.list")
            with closing(security_connection()) as connection:
                rows = connection.execute(
                    "SELECT id, email, display_name, role, active, created_at FROM users ORDER BY created_at DESC"
                ).fetchall()
            self.send_json_response(200, {"users": [public_user(row) for row in rows]})
            return

        elif path == "/api/audit-logs":
            write_audit_entry(user, "audit.view")
            with closing(security_connection()) as connection:
                rows = connection.execute(
                    """
                    SELECT user_id, role, action, timestamp, details_json
                    FROM audit_logs ORDER BY id DESC LIMIT 500
                    """
                ).fetchall()
            self.send_json_response(200, {
                "logs": [
                    {
                        "user_id": row["user_id"],
                        "role": row["role"],
                        "action": row["action"],
                        "timestamp": row["timestamp"],
                        "details": json.loads(row["details_json"]),
                    }
                    for row in rows
                ]
            })
            return

        elif path == "/api/alerts":
            self.send_json_response(200, {
                "count": len(IN_MEMORY_STORE["warning_alerts"]),
                "active_count": sum(1 for a in IN_MEMORY_STORE["warning_alerts"] if a["status"] == "Active"),
                "alerts": IN_MEMORY_STORE["warning_alerts"],
            })
            return

        elif path == "/api/nearest-corridor":
            try:
                lat = float(query.get("lat", [None])[0])
                lon = float(query.get("lon", [None])[0])
            except (TypeError, ValueError):
                self.send_json_response(400, {"error": "Valid numeric 'lat' and 'lon' query parameters are required."})
                return
            if not math.isfinite(lat) or not math.isfinite(lon) or not -90 <= lat <= 90 or not -180 <= lon <= 180:
                self.send_json_response(400, {"error": "Coordinates are outside valid latitude/longitude ranges."})
                return

            seg, dist_km = find_nearest_segment(lat, lon)
            model_mode = get_model_mode(query)
            pothole = ml_bridge.predict(seg, task="pothole", weather_multiplier=weather_mult, model_mode=model_mode)
            landslide = ml_bridge.predict(seg, task="landslide", weather_multiplier=weather_mult, model_mode=model_mode)
            self.send_json_response(200, {
                "query": {"lat": lat, "lon": lon},
                "distance_km": dist_km,
                "model_mode": model_mode,
                "corridor": {
                    "id": seg["id"],
                    "name": seg["name"],
                    "district": seg["district"],
                    "highway": seg["highway"],
                    "chainage_km": seg["chainage_km"],
                    "center": seg["center"],
                    "pothole_score": pothole["score"],
                    "pothole_category": pothole["category"],
                    "landslide_score": landslide["score"],
                    "landslide_category": landslide["category"],
                    "pothole_models": pothole.get("model_comparison", {}),
                    "landslide_models": landslide.get("model_comparison", {}),
                }
            })
            return

        elif path == "/api/geocode":
            q = (query.get("q", [""])[0] or "").strip()
            if not q or len(q) > 120:
                self.send_json_response(400, {"error": "Query parameter 'q' must contain 1 to 120 characters."})
                return

            # 1. Try live OpenStreetMap Nominatim scoped to Jammu & Kashmir / India
            nom_results = query_nominatim("search", {
                "q": f"{q}, Jammu and Kashmir, India",
                "format": "jsonv2",
                "limit": 5,
                "countrycodes": "in",
                "viewbox": "72.5,37.2,80.5,32.2",
            })

            results = []
            source = "nominatim_osm"
            if isinstance(nom_results, list) and len(nom_results) > 0:
                for item in nom_results:
                    lat = float(item["lat"])
                    lon = float(item["lon"])
                    nearest, dist_km = find_nearest_segment(lat, lon)
                    results.append({
                        "display_name": item.get("display_name", q),
                        "lat": lat,
                        "lon": lon,
                        "type": item.get("type", "place"),
                        "nearest_corridor_id": nearest["id"],
                        "nearest_corridor_name": nearest["short_name"],
                        "nearest_distance_km": dist_km,
                    })
            else:
                # 2. Offline / fallback match against J&K monitored corridors
                source = "local_corridor_fallback"
                q_lower = q.lower()
                for seg in IN_MEMORY_STORE["segments"]:
                    hay = f"{seg['name']} {seg['short_name']} {seg['district']} {seg['highway']} {seg['chainage_km']}".lower()
                    if q_lower in hay:
                        results.append({
                            "display_name": f"{seg['name']} ({seg['district']}, J&K)",
                            "lat": seg["center"][0],
                            "lon": seg["center"][1],
                            "type": "highway_corridor",
                            "nearest_corridor_id": seg["id"],
                            "nearest_corridor_name": seg["short_name"],
                            "nearest_distance_km": 0.0,
                        })

            self.send_json_response(200, {
                "query": q,
                "source": source,
                "count": len(results),
                "results": results,
            })
            return

        elif path == "/api/reverse-geocode":
            try:
                lat = float(query.get("lat", [None])[0])
                lon = float(query.get("lon", [None])[0])
            except (TypeError, ValueError):
                self.send_json_response(400, {"error": "Valid numeric 'lat' and 'lon' query parameters are required."})
                return
            if not math.isfinite(lat) or not math.isfinite(lon) or not -90 <= lat <= 90 or not -180 <= lon <= 180:
                self.send_json_response(400, {"error": "Coordinates are outside valid latitude/longitude ranges."})
                return

            nearest, dist_km = find_nearest_segment(lat, lon)
            place_name = f"Near {nearest['short_name']} ({nearest['district']} District)"
            district = nearest["district"]
            source = "local_corridor_fallback"

            self.send_json_response(200, {
                "lat": lat,
                "lon": lon,
                "source": source,
                "display_name": place_name,
                "district_hint": district,
                "nearest_corridor": {
                    "id": nearest["id"],
                    "name": nearest["name"],
                    "district": nearest["district"],
                    "distance_km": dist_km,
                }
            })
            return

        elif path == "/api/hackathon-compliance":
            self.send_json_response(200, {
                "event": "HackWithAditya 2026 (Aditya University, Andhra Pradesh)",
                "format": "Prototype-First Hybrid (Level 1 Screening + 48-Hour Level 2 Finale)",
                "primary_track": "Smart Infrastructure and Water",
                "secondary_track": "Artificial Intelligence (AI for Bharat)",
                "team_size_rule": "4 to 6 college/university students (inter-college permitted)",
                "ai_disclosure": {
                    "ai_assistance_used": True,
                    "disclosed_in_docs": True,
                    "note": "AI coding assistants were used for UI prototyping and boilerplate; domain weights, GIS data model, and scoring architecture are transparently documented and verified via automated tests."
                },
                "prototype_mode": "DEMO / SIMULATED"
            })
            return

        if path.endswith(".html") and path != "/login.html":
            page_user = self.require_user()
            if not page_user:
                return
            if path == "/admin.html" and page_user["role"] != "admin":
                self.send_json_response(403, {"error": "Admin access required."})
                return
            if path == "/warnings.html" and page_user["role"] == "citizen":
                self.send_json_response(403, {"error": "Employee or Admin access required."})
                return

        # Serve static files from public/ directory (with gzip compression when accepted)
        if self._send_gzipped_static_if_supported(path):
            return
        super().do_GET()

    def do_POST(self):
        parsed_url = urllib.parse.urlparse(self.path)
        path = parsed_url.path

        if path.startswith("/api/") and not self.apply_api_rate_limit():
            return
        if path in ("/api/auth/login", "/api/auth/register"):
            if not self.is_same_origin():
                self.send_json_response(403, {"error": "Cross-origin request rejected."})
                return
            client = self.client_address[0] if self.client_address else "unknown"
            limit, window, suffix = (60, 900, "auth-login-ip") if path.endswith("/login") else (8, 3600, "auth-register-ip")
            retry_after = rate_limit_key(f"{suffix}:{client}", limit, window)
            if retry_after:
                self.send_json_response(
                    429,
                    {"error": "Too many authentication attempts. Please retry later."},
                    {"Retry-After": str(retry_after)},
                )
                return

        try:
            if self.headers.get("Content-Type", "").split(";", 1)[0].strip().lower() != "application/json":
                self.send_json_response(415, {"error": "Content-Type must be application/json."})
                return
            content_length = int(self.headers.get("Content-Length", 0))
            if content_length < 0:
                self.send_json_response(400, {"error": "Invalid Content-Length."})
                return
            max_body_bytes = (
                MAX_ANALYZE_REQUEST_BODY_BYTES
                if path == "/api/analyze-road-photo"
                else MAX_REQUEST_BODY_BYTES
            )
            if content_length > max_body_bytes:
                limit_mb = max_body_bytes // (1024 * 1024)
                self.send_json_response(413, {"error": f"Request body exceeds the {limit_mb} MB limit."})
                return
            raw_body = self.rfile.read(content_length) if content_length > 0 else b"{}"
            payload = json.loads(raw_body.decode("utf-8"))
            if not isinstance(payload, dict):
                raise ValueError("JSON request body must be an object.")
        except (ValueError, UnicodeDecodeError, json.JSONDecodeError):
            self.send_json_response(400, {"error": "Invalid JSON request body."})
            return

        if path == "/api/auth/login":
            client = self.client_address[0] if self.client_address else "unknown"
            try:
                email = normalize_email(payload.get("email"))
            except ValueError:
                email = "invalid"
            email_limit_key = f"auth-login-email:{client}:{email}"
            retry_after = rate_limit_key(email_limit_key, 8, 900, record=False)
            if retry_after:
                self.send_json_response(
                    429,
                    {"error": "Too many authentication attempts. Please retry later."},
                    {"Retry-After": str(retry_after)},
                )
                return

            password = payload.get("password")
            try:
                password_length = len(password.encode("utf-8")) if isinstance(password, str) else 0
            except UnicodeEncodeError:
                password_length = 257
            if not isinstance(password, str) or password_length > 72:
                password = ""
            with closing(security_connection()) as connection:
                account = connection.execute(
                    "SELECT * FROM users WHERE email = ? COLLATE NOCASE",
                    (email,),
                ).fetchone()
            password_hash = account["password_hash"] if account else _DUMMY_PASSWORD_HASH
            password_matches = bcrypt.checkpw(password.encode("utf-8"), password_hash)
            if not account or not account["active"] or not password_matches:
                rate_limit_key(email_limit_key, 8, 900)
                self.send_json_response(401, {"error": "Invalid email or password."})
                return
            with _rate_limit_lock:
                _rate_limit_buckets.pop(email_limit_key, None)

            session_token = secrets.token_urlsafe(32)
            csrf_token = secret_digest("csrf:" + session_token)
            expires_at = time.time() + SESSION_TTL_SECONDS
            with closing(security_connection()) as connection:
                with connection:
                    connection.execute("DELETE FROM sessions WHERE expires_at <= ?", (time.time(),))
                    connection.execute(
                        """
                        INSERT INTO sessions (token_hash, user_id, csrf_hash, expires_at, created_at)
                        VALUES (?, ?, ?, ?, ?)
                        """,
                        (
                            secret_digest(session_token),
                            account["id"],
                            secret_digest(csrf_token),
                            expires_at,
                            datetime.now().astimezone().isoformat(),
                        ),
                    )
            user = {
                "id": account["id"],
                "role": account["role"],
            }
            write_audit_entry(user, "auth.login")
            self.send_json_response(
                200,
                {
                    "user": public_user(account),
                    "csrf_token": csrf_token,
                },
                {"Set-Cookie": self.session_cookie_header(session_token, SESSION_TTL_SECONDS)},
            )
            return

        if path == "/api/auth/register":
            name = payload.get("display_name")
            password = payload.get("password")
            try:
                email = normalize_email(payload.get("email"))
                name = validate_text(name, "Name", 100)
                validate_password(password)
            except ValueError as error:
                self.send_json_response(400, {"error": str(error)})
                return
            if payload.get("role") not in (None, "citizen"):
                self.send_json_response(403, {"error": "Public registration is limited to Citizen accounts."})
                return
            user_id = uuid.uuid4().hex
            created_at = datetime.now().astimezone().isoformat()
            try:
                with closing(security_connection()) as connection:
                    with connection:
                        connection.execute(
                            """
                            INSERT INTO users (id, email, display_name, password_hash, role, created_at)
                            VALUES (?, ?, ?, ?, 'citizen', ?)
                            """,
                            (
                                user_id,
                                email,
                                name,
                                bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(rounds=12)),
                                created_at,
                            ),
                        )
            except sqlite3.IntegrityError:
                self.send_json_response(409, {"error": "An account with that email already exists."})
                return

            session_token = secrets.token_urlsafe(32)
            csrf_token = secret_digest("csrf:" + session_token)
            with closing(security_connection()) as connection:
                with connection:
                    connection.execute(
                        """
                        INSERT INTO sessions (token_hash, user_id, csrf_hash, expires_at, created_at)
                        VALUES (?, ?, ?, ?, ?)
                        """,
                        (
                            secret_digest(session_token),
                            user_id,
                            secret_digest(csrf_token),
                            time.time() + SESSION_TTL_SECONDS,
                            created_at,
                        ),
                    )
            user = {
                "id": user_id,
                "email": email,
                "display_name": name,
                "role": "citizen",
                "active": True,
                "created_at": created_at,
            }
            write_audit_entry(user, "auth.register")
            self.send_json_response(
                201,
                {"user": public_user(user), "csrf_token": csrf_token},
                {"Set-Cookie": self.session_cookie_header(session_token, SESSION_TTL_SECONDS)},
            )
            return

        if path == "/api/auth/logout":
            user = self.require_user(csrf=True)
            if not user:
                return
            with closing(security_connection()) as connection:
                with connection:
                    connection.execute(
                        "DELETE FROM sessions WHERE token_hash = ?",
                        (secret_digest(user["session_token"]),),
                    )
            write_audit_entry(user, "auth.logout")
            self.send_json_response(
                200,
                {"ok": True},
                {"Set-Cookie": self.session_cookie_header("", 0)},
            )
            return

        if path == "/api/users":
            user = self.require_user(roles=("admin",), csrf=True)
            if not user:
                return
            name = payload.get("display_name")
            password = payload.get("password")
            role = payload.get("role")
            try:
                email = normalize_email(payload.get("email"))
                name = validate_text(name, "Name", 100)
                validate_password(password)
                if role not in ("citizen", "employee", "admin"):
                    raise ValueError("Role must be Citizen, Employee, or Admin.")
            except ValueError as error:
                self.send_json_response(400, {"error": str(error)})
                return
            user_id = uuid.uuid4().hex
            created_at = datetime.now().astimezone().isoformat()
            try:
                with closing(security_connection()) as connection:
                    with connection:
                        connection.execute(
                            """
                            INSERT INTO users (id, email, display_name, password_hash, role, created_at)
                            VALUES (?, ?, ?, ?, ?, ?)
                            """,
                            (
                                user_id,
                                email,
                                name,
                                bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(rounds=12)),
                                role,
                                created_at,
                            ),
                        )
            except sqlite3.IntegrityError:
                self.send_json_response(409, {"error": "An account with that email already exists."})
                return
            write_audit_entry(user, "user.create", {"target_user_id": user_id, "target_role": role})
            self.send_json_response(
                201,
                {
                    "user": {
                        "id": user_id,
                        "email": email,
                        "display_name": name,
                        "role": role,
                        "active": True,
                        "created_at": created_at,
                    }
                },
            )
            return

        if path.startswith("/api/users/"):
            user = self.require_user(roles=("admin",), csrf=True)
            if not user:
                return
            target_id = urllib.parse.unquote(path.rsplit("/", 1)[-1])
            if not re.fullmatch(r"[a-f0-9]{32}", target_id):
                self.send_json_response(404, {"error": "User not found."})
                return
            with closing(security_connection()) as connection:
                target = connection.execute(
                    "SELECT id, email, display_name, role, active, created_at FROM users WHERE id = ?",
                    (target_id,),
                ).fetchone()
            if not target:
                self.send_json_response(404, {"error": "User not found."})
                return
            updates = {}
            if "active" in payload:
                if not isinstance(payload["active"], bool):
                    self.send_json_response(400, {"error": "'active' must be a boolean."})
                    return
                updates["active"] = int(payload["active"])
            if "role" in payload:
                if payload["role"] not in ("citizen", "employee", "admin"):
                    self.send_json_response(400, {"error": "Role must be Citizen, Employee, or Admin."})
                    return
                updates["role"] = payload["role"]
            if not updates:
                self.send_json_response(400, {"error": "Provide an active or role update."})
                return
            removes_admin = target["role"] == "admin" and (
                updates.get("role", "admin") != "admin" or updates.get("active", 1) == 0
            )
            if removes_admin:
                with closing(security_connection()) as connection:
                    active_admin_count = connection.execute(
                        "SELECT COUNT(*) FROM users WHERE role = 'admin' AND active = 1"
                    ).fetchone()[0]
                if active_admin_count <= 1:
                    self.send_json_response(409, {"error": "The last active admin cannot be disabled or demoted."})
                    return
            assignments = ", ".join(f"{key} = ?" for key in updates)
            with closing(security_connection()) as connection:
                with connection:
                    connection.execute(
                        f"UPDATE users SET {assignments} WHERE id = ?",
                        tuple(updates.values()) + (target_id,),
                    )
                    if updates.get("active") == 0:
                        connection.execute("DELETE FROM sessions WHERE user_id = ?", (target_id,))
            write_audit_entry(
                user,
                "user.update",
                {"target_user_id": target_id, "changed_fields": sorted(updates.keys())},
            )
            with closing(security_connection()) as connection:
                updated = connection.execute(
                    "SELECT id, email, display_name, role, active, created_at FROM users WHERE id = ?",
                    (target_id,),
                ).fetchone()
            self.send_json_response(200, {"user": public_user(updated)})
            return

        if path == "/api/analyze-road-photo":
            user = self.require_user(csrf=True)
            if not user:
                return
            retry_after = rate_limit_key(f"analyze-photo:{user['id']}", 60, 60)
            if retry_after:
                self.send_json_response(
                    429,
                    {"error": "Too many photo analysis requests. Please wait a moment."},
                    {"Retry-After": str(retry_after)},
                )
                return
            try:
                image_bytes, _ = decode_image_data_url(
                    payload.get("image_data_url"),
                    max_bytes=MAX_ANALYZE_IMAGE_BYTES,
                )
            except ValueError as error:
                self.send_json_response(400, {"error": str(error)})
                return
            mode = payload.get("mode", "accurate")
            if mode not in ("accurate", "fast"):
                mode = "accurate"
            file_name = str(payload.get("file_name", "Road photo"))[:120]
            include_annotated = payload.get("include_annotated_image", True) is not False
            detector = get_road_damage_detector()
            try:
                result = detector.analyze_image_bytes(
                    image_bytes,
                    mode=mode,
                    file_name=file_name,
                    include_annotated_image=include_annotated,
                )
            except ValueError as error:
                self.send_json_response(400, {"error": str(error)})
                return
            except RuntimeError as error:
                self.send_json_response(503, {"error": str(error)})
                return
            except Exception as error:
                self.send_json_response(500, {"error": f"Road-damage analysis failed: {error}"})
                return
            write_audit_entry(
                user,
                "photo.analyze",
                {
                    "method": result["method"],
                    "mode": result["mode"],
                    "detection_count": result["detection_count"],
                    "damage_detected": result["damage_detected"],
                },
            )
            self.send_json_response(200, result)
            return

        if path in ("/api/reports",) or path.startswith("/api/reports/"):
            user = self.require_user(csrf=True)
            if not user:
                return
        elif path.startswith("/api/alerts/"):
            user = self.require_user(roles=("employee", "admin"), csrf=True)
            if not user:
                return
        elif path == "/api/predict":
            user = self.require_user(roles=("employee", "admin"), csrf=True)
            if not user:
                return
        elif path == "/api/simulate-risk":
            user = self.require_user(csrf=True)
            if not user:
                return

        if path in ("/api/predict", "/api/simulate-risk"):
            weather_value = payload.get("weather_multiplier", 1.0)
            if (
                isinstance(weather_value, bool)
                or not isinstance(weather_value, (int, float))
                or not math.isfinite(weather_value)
                or weather_value <= 0
                or weather_value > 5
            ):
                self.send_json_response(400, {"error": "'weather_multiplier' must be a number greater than 0 and at most 5."})
                return
            weather_mult = float(weather_value)
            model_mode = str(payload.get("model_mode", "ensemble" if path == "/api/simulate-risk" else "rule_based")).lower()
            pothole = ml_bridge.predict(payload, task="pothole", weather_multiplier=weather_mult, model_mode=model_mode)
            landslide = ml_bridge.predict(payload, task="landslide", weather_multiplier=weather_mult, model_mode=model_mode)
            self.send_json_response(200, {
                "model_mode": pothole.get("selected_model", model_mode),
                "weather_multiplier": weather_mult,
                "pothole_prediction": pothole,
                "landslide_susceptibility": landslide,
            })
            return

        elif path == "/api/reports":
            try:
                title = validate_text(payload.get("title"), "Title", 160)
                description = validate_text(payload.get("description"), "Description", 3000)
            except ValueError as error:
                self.send_json_response(400, {"error": str(error)})
                return
            try:
                location = parse_report_location(payload)
            except ValueError as error:
                self.send_json_response(400, {"error": str(error)})
                return

            auto_detected = payload.get("auto_detected") is True
            photo_bytes = None
            detection = payload.get("photo_detection")
            detected_at = str(payload.get("detected_at", ""))[:40]
            try:
                damage_type = validate_text(
                    payload.get("type", "Pothole / Road Damage"),
                    "Damage type",
                    80,
                )
            except ValueError as error:
                self.send_json_response(400, {"error": str(error)})
                return
            if auto_detected:
                if not location:
                    self.send_json_response(400, {"error": "Automatic reports require GPS coordinates."})
                    return
                if not isinstance(detection, dict):
                    self.send_json_response(400, {"error": "Automatic reports require detection metadata."})
                    return
                is_real_detector = detection.get("method") == ROAD_DAMAGE_MODEL_METHOD
                signal_score = detection.get("signal_score")
                if is_real_detector:
                    det_count = detection.get("detection_count", 0)
                    conf_score = detection.get("confidence_score", 0)
                    valid_real = (
                        isinstance(det_count, int)
                        and not isinstance(det_count, bool)
                        and det_count >= 1
                        and isinstance(conf_score, (int, float))
                        and not isinstance(conf_score, bool)
                        and math.isfinite(conf_score)
                        and conf_score >= 25
                    )
                    if not valid_real:
                        self.send_json_response(400, {"error": "Automatic reports require a model detection with at least 25% confidence."})
                        return
                    if (
                        not isinstance(signal_score, (int, float))
                        or isinstance(signal_score, bool)
                        or not math.isfinite(signal_score)
                    ):
                        signal_score = conf_score
                elif (
                    not isinstance(signal_score, (int, float))
                    or isinstance(signal_score, bool)
                    or not math.isfinite(signal_score)
                    or signal_score < 72
                ):
                    self.send_json_response(400, {"error": "Automatic report signal must be at least 72/100."})
                    return
                try:
                    datetime.fromisoformat(detected_at.replace("Z", "+00:00"))
                    photo_bytes = decode_report_photo(payload.get("photo_data_url"))
                except (ValueError, TypeError) as error:
                    self.send_json_response(400, {"error": str(error) or "Invalid detection time."})
                    return
                duplicate = find_duplicate_automatic_report(location, damage_type, detected_at)
                if duplicate:
                    duplicate["sightings_count"] = duplicate.get("sightings_count", 1) + 1
                    duplicate["last_seen_at"] = detected_at
                    duplicate["last_seen_coordinates"] = location["coordinates"]
                    duplicate["last_detection_signal_score"] = round(signal_score)
                    if location["accuracy_m"] is not None:
                        previous_accuracy = duplicate.get("location_accuracy_m")
                        if previous_accuracy is None or location["accuracy_m"] < previous_accuracy:
                            duplicate["location_accuracy_m"] = location["accuracy_m"]
                    try:
                        persist_automatic_report(duplicate)
                        persist_user_report(duplicate)
                    except sqlite3.Error as error:
                        self.send_json_response(500, {"error": f"Could not update duplicate report: {error}"})
                        return
                    write_audit_entry(user, "report.duplicate_detected", {"report_id": duplicate["id"]})
                    if user["role"] == "citizen" and duplicate.get("owner_user_id") != user["id"]:
                        duplicate_result = {
                            "id": duplicate["id"],
                            "title": "Possible duplicate detected",
                            "type": damage_type,
                            "status": duplicate.get("status", "Active"),
                            "reported_date": detected_at,
                        }
                    else:
                        duplicate_result = duplicate
                    self.send_json_response(200, {
                        "duplicate": True,
                        "report": duplicate_result,
                    })
                    return

            seg_id = payload.get("road_segment_id", "SEG-JK-001")
            linked = next((s for s in IN_MEMORY_STORE["segments"] if s["id"] == seg_id), None)
            if not linked and not auto_detected:
                self.send_json_response(400, {"error": "Select a valid monitored road segment."})
                return
            linked = linked or IN_MEMORY_STORE["segments"][0]
            if auto_detected and location:
                linked, _ = find_nearest_segment(location["latitude"], location["longitude"])
            try:
                district = linked["district"] if auto_detected else validate_text(
                    payload.get("district", linked["district"]),
                    "District",
                    80,
                )
                area_name = validate_text(
                    payload.get("area_name", f"{linked.get('short_name', linked['name'])}, {district}"),
                    "Area name",
                    160,
                    required=False,
                ) or f"{linked.get('short_name', linked['name'])}, {district}"
                chainage = validate_text(
                    payload.get("chainage", "Reported Location"),
                    "Chainage",
                    120,
                    required=False,
                ) or "Reported Location"
            except ValueError as error:
                self.send_json_response(400, {"error": str(error)})
                return
            allowed_districts = {segment["district"] for segment in IN_MEMORY_STORE["segments"]}
            if district not in allowed_districts:
                self.send_json_response(400, {"error": "Select a valid monitored district."})
                return
            raw_severity = payload.get("severity", "Moderate")
            if not isinstance(raw_severity, str):
                self.send_json_response(400, {"error": "Severity must be Low, Moderate, or High."})
                return
            severity = raw_severity.title()
            if severity not in ("Low", "Moderate", "High"):
                self.send_json_response(400, {"error": "Severity must be Low, Moderate, or High."})
                return
            is_repeat = payload.get("is_repeat_damage", False)
            if not isinstance(is_repeat, bool):
                self.send_json_response(400, {"error": "'is_repeat_damage' must be a boolean."})
                return

            ticket_id = (
                f"JK-AUTO-{uuid.uuid4().hex[:10].upper()}"
                if auto_detected
                else f"JK-PWD-{datetime.now().year}-{uuid.uuid4().hex[:8].upper()}"
            )
            assigned_to = f"{district} R&B Divisional Unit"
            report = {
                "id": ticket_id,
                "title": title,
                "type": damage_type,
                "district": district,
                "road_segment_id": linked["id"],
                "road_name": linked["name"],
                "area_name": area_name,
                "chainage": chainage,
                "coordinates": location["coordinates"] if location else None,
                "latitude": location["latitude"] if location else None,
                "longitude": location["longitude"] if location else None,
                "location_accuracy_m": location["accuracy_m"] if location else None,
                "location_captured_at": location["captured_at"] if location else None,
                "severity": severity,
                "status": "Active",
                "reported_date": detected_at if auto_detected else datetime.now().isoformat(),
                "citizen_name": user["display_name"],
                "reporter_email": user["email"],
                "owner_user_id": user["id"],
                "description": description,
                "is_repeat_damage": is_repeat,
                "upvotes": 1,
                "assigned_to": assigned_to,
            }
            if auto_detected and location:
                is_real_auto = isinstance(detection, dict) and detection.get("method") == ROAD_DAMAGE_MODEL_METHOD
                report.update({
                    "auto_detected": True,
                    "detection_method": ROAD_DAMAGE_MODEL_METHOD if is_real_auto else "simulated_visual_heuristic",
                    "sightings_count": 1,
                    "last_seen_at": detected_at,
                    "assignment_reason": "Routed by GPS to the nearest monitored corridor and district R&B division.",
                })
            if auto_detected and photo_bytes:
                try:
                    report["photo_url"] = save_report_photo(photo_bytes)
                except OSError as error:
                    self.send_json_response(500, {"error": f"Could not save report photo: {error}"})
                    return
            if location and payload.get("photo_location"):
                report["photo_location"] = location
            photo_detection = detection
            if isinstance(photo_detection, dict):
                signal_score = photo_detection.get("signal_score")
                if photo_detection.get("method") == ROAD_DAMAGE_MODEL_METHOD:
                    conf_score = photo_detection.get("confidence_score")
                    if (
                        isinstance(conf_score, (int, float))
                        and not isinstance(conf_score, bool)
                        and math.isfinite(conf_score)
                        and 0 <= conf_score <= 100
                    ):
                        safe_signal = (
                            round(signal_score)
                            if isinstance(signal_score, (int, float)) and not isinstance(signal_score, bool) and 0 <= signal_score <= 100
                            else round(conf_score)
                        )
                        raw_counts = photo_detection.get("class_counts")
                        safe_counts = {}
                        if isinstance(raw_counts, dict):
                            for key, val in raw_counts.items():
                                if isinstance(key, str) and isinstance(val, int) and not isinstance(val, bool) and val >= 0:
                                    safe_counts[key[:40]] = min(val, 500)
                        det_count = photo_detection.get("detection_count", 0)
                        if not isinstance(det_count, int) or isinstance(det_count, bool) or det_count < 0:
                            det_count = 0
                        report["photo_detection"] = {
                            "method": ROAD_DAMAGE_MODEL_METHOD,
                            "model_version": str(photo_detection.get("model_version", ""))[:60],
                            "mode": str(photo_detection.get("mode", ""))[:24],
                            "label": str(photo_detection.get("label", "Road damage detection"))[:120],
                            "primary_class": str(photo_detection.get("primary_class", ""))[:40] or None,
                            "primary_label": str(photo_detection.get("primary_label", ""))[:60] or None,
                            "detection_count": min(det_count, 500),
                            "class_counts": safe_counts,
                            "confidence_score": round(float(conf_score), 1),
                            "signal_score": safe_signal,
                            "analyzed_at": str(photo_detection.get("analyzed_at", ""))[:40],
                        }
                elif (
                    isinstance(signal_score, (int, float))
                    and not isinstance(signal_score, bool)
                    and 0 <= signal_score <= 100
                ):
                    report["photo_detection"] = {
                        "method": "simulated_visual_heuristic",
                        "label": str(photo_detection.get("label", "Photo triage result"))[:80],
                        "signal_score": round(signal_score),
                        "analyzed_at": str(photo_detection.get("analyzed_at", ""))[:40],
                    }
            if auto_detected:
                try:
                    persist_automatic_report(report)
                    persist_user_report(report)
                except sqlite3.Error as error:
                    if report.get("photo_url"):
                        (REPORT_PHOTO_DIR / Path(report["photo_url"]).name).unlink(missing_ok=True)
                    self.send_json_response(500, {"error": f"Could not save automatic report: {error}"})
                    return
            else:
                try:
                    persist_user_report(report)
                except sqlite3.Error as error:
                    self.send_json_response(500, {"error": "Could not save report. Please retry."})
                    return
            IN_MEMORY_STORE["citizen_reports"].insert(0, report)
            linked["previous_pothole_reports_count"] = linked.get("previous_pothole_reports_count", 0) + 1
            if is_repeat:
                linked["repeated_damage_count"] = linked.get("repeated_damage_count", 0) + 1
                linked["is_recurrence_hotspot"] = True

            updated_pothole = ml_bridge.predict(linked, task="pothole")
            write_audit_entry(user, "report.create", {"report_id": report["id"], "auto_detected": auto_detected})
            self.send_json_response(201, {
                "report": report,
                "updated_segment_risk": {
                    "segment_id": linked["id"],
                    "pothole_score": updated_pothole["score"],
                    "category": updated_pothole["category"],
                }
            })
            return

        elif path.startswith("/api/reports/") and path.endswith("/status"):
            if user["role"] not in ("employee", "admin"):
                self.send_json_response(403, {"error": "Only Employees or Admins can update report status."})
                return
            report_id = path.split("/")[3]
            report = next((r for r in IN_MEMORY_STORE["citizen_reports"] if r["id"] == report_id), None)
            if not report:
                self.send_json_response(404, {"error": "Report not found."})
                return
            new_status = payload.get("status")
            if new_status not in ("Active", "Under Review", "Resolved"):
                self.send_json_response(400, {"error": "Status must be Active, Under Review, or Resolved."})
                return
            try:
                notes = validate_text(payload.get("resolution_notes", ""), "Resolution notes", 1000, required=False)
            except ValueError as error:
                self.send_json_response(400, {"error": str(error)})
                return
            report["status"] = new_status
            report["status_updated_by"] = user["display_name"]
            report["status_updated_at"] = datetime.now().astimezone().isoformat()
            if notes:
                report["resolution_notes"] = notes
            persist_user_report(report)
            if report.get("auto_detected"):
                persist_automatic_report(report)
            write_audit_entry(user, "report.status_update", {"report_id": report_id, "status": new_status})
            self.send_json_response(200, {"report": report})
            return

        elif path.startswith("/api/reports/") and path.endswith("/upvote"):
            report_id = path.split("/")[3]
            report = next((r for r in IN_MEMORY_STORE["citizen_reports"] if r["id"] == report_id), None)
            if not report:
                self.send_json_response(404, {"error": "Report not found."})
                return
            if user["role"] == "citizen" and report.get("owner_user_id") != user["id"]:
                self.send_json_response(403, {"error": "You are not authorized to update this report."})
                return
            report["upvotes"] = report.get("upvotes", 0) + 1
            persist_user_report(report)
            write_audit_entry(user, "report.upvote", {"report_id": report_id})
            response_report = report
            if user["role"] == "citizen":
                response_report = {
                    key: value for key, value in report.items()
                    if key not in ("owner_user_id", "reporter_email")
                }
            self.send_json_response(200, {"report": response_report})
            return

        elif path.startswith("/api/alerts/") and path.endswith("/acknowledge"):
            alert_id = path.split("/")[3]
            alert = next((a for a in IN_MEMORY_STORE["warning_alerts"] if a["id"] == alert_id), None)
            if not alert:
                self.send_json_response(404, {"error": f"Alert not found: {alert_id}"})
                return
            alert["status"] = "Under Review"
            alert["acknowledged_by"] = user["display_name"]
            persist_alert_state(alert)
            write_audit_entry(user, "alert.acknowledge", {"alert_id": alert_id})
            self.send_json_response(200, {"alert": alert})
            return

        elif path.startswith("/api/alerts/") and path.endswith("/resolve"):
            alert_id = path.split("/")[3]
            alert = next((a for a in IN_MEMORY_STORE["warning_alerts"] if a["id"] == alert_id), None)
            if not alert:
                self.send_json_response(404, {"error": f"Alert not found: {alert_id}"})
                return
            try:
                resolution_notes = validate_text(
                    payload.get("resolution_notes", ""),
                    "Resolution notes",
                    1000,
                    required=False,
                )
            except ValueError as error:
                self.send_json_response(400, {"error": str(error)})
                return
            alert["status"] = "Resolved"
            alert["resolved_at"] = datetime.now().isoformat()
            alert["resolution_notes"] = resolution_notes or "Remediation completed by district road maintenance team."
            persist_alert_state(alert)
            write_audit_entry(user, "alert.resolve", {"alert_id": alert_id})
            self.send_json_response(200, {"alert": alert})
            return

        self.send_json_response(404, {"error": f"Unknown endpoint: {path}"})

    def send_json_response(self, status_code, data, headers=None):
        self.send_response(status_code)
        self.send_header('Content-Type', 'application/json')
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        if len(body) >= 1024 and _client_accepts_gzip(self.headers):
            body = gzip.compress(body, compresslevel=5)
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(body)))
        for header_name, header_value in (headers or {}).items():
            self.send_header(header_name, header_value)
        self.end_headers()
        self.wfile.write(body)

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
    print("REST Endpoints: /api/health, /api/model-status, /api/analyze-road-photo, /api/segments, /api/pothole-predictions, /api/landslide-risks, /api/reports, /api/predict")
    detector = get_road_damage_detector()
    ml_status = ml_bridge.get_ml_status()
    print(f"Tabular ML models loaded: {ml_status['loaded_count']}/{ml_status['expected_count']} (dataset: {ml_status['dataset_type']})")
    if detector.checkpoint_path is not None:
        if os.environ.get("CIVICPULSE_PRELOAD_VISION", "").lower() in ("1", "true", "yes"):
            print(f"Road-damage ML model found: {detector.checkpoint_path.name} (preloading in background...)")
            detector.warmup_async()
        else:
            print(f"Road-damage ML model found: {detector.checkpoint_path.name} (lazy-loads on first photo analysis)")
    else:
        print("Road-damage ML model checkpoint not found; photo analysis will return 503 until weights are present.")
    print("Cache system disabled: __pycache__ cleaned, no-store headers active.")
    print("Press Ctrl+C to stop the server.")
    print("=" * 60)

    if "--open" in sys.argv:
        threading.Timer(0.6, lambda: webbrowser.open(f"http://127.0.0.1:{PORT}")).start()

    # Allow immediate address reuse and handle concurrent requests during CPU inference
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    socketserver.ThreadingTCPServer.daemon_threads = True
    with socketserver.ThreadingTCPServer(("", PORT), CivicPulseAPIHandler) as httpd:
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down server gracefully...")
            httpd.server_close()

if __name__ == "__main__":
    run_server()
