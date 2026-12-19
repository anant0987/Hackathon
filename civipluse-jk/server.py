import sys
# Disable Python bytecode cache files (__pycache__ / *.pyc) before importing local modules
sys.dont_write_bytecode = True

import http.server
import socketserver
import base64
import binascii
import json
import math
import os
import shutil
import sqlite3
import threading
import urllib.parse
import urllib.request
import webbrowser
import uuid
from contextlib import closing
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

PORT = int(os.environ.get("CIVICPULSE_PORT", 8080))
PUBLIC_DIR = Path(__file__).parent / "public"
DATA_DIR = Path(os.environ.get("CIVICPULSE_DATA_DIR", Path(__file__).parent / "data")).resolve()
REPORT_PHOTO_DIR = DATA_DIR / "road-report-photos"
AUTO_REPORT_DB_PATH = DATA_DIR / "automatic_reports.sqlite3"
MAX_REQUEST_BODY_BYTES = 3 * 1024 * 1024
MAX_REPORT_PHOTO_BYTES = 2 * 1024 * 1024

risk_engine = RiskEngine()
ml_bridge = RoadRiskMLBridge()
IN_MEMORY_STORE = get_initial_store()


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


def get_weather_multiplier(query_params):
    weather = (query_params.get("weather", ["monsoon"])[0] or "monsoon").lower()
    return 0.45 if weather == "dry" else 1.0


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
        query = urllib.parse.parse_qs(parsed_url.query)
        weather_mult = get_weather_multiplier(query)

        if path.startswith("/api/report-photos/"):
            filename = urllib.parse.unquote(path.rsplit("/", 1)[-1])
            if filename != Path(filename).name or not filename.endswith(".jpg"):
                self.send_json_response(404, {"error": "Report photo not found."})
                return
            photo_path = REPORT_PHOTO_DIR / filename
            if not photo_path.is_file():
                self.send_json_response(404, {"error": "Report photo not found."})
                return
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
            self.send_json_response(200, {
                "active_model": "RULE_BASED_DEMO_ASSESSMENT",
                "swappable_ml_ready": True,
                "supported_formats": [".pkl", ".onnx", ".joblib"],
                "notice": "Simulated predictions for hackathon demo. Not certified government forecasts."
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
            predictions = []
            for seg in IN_MEMORY_STORE["segments"]:
                eval_res = ml_bridge.predict(seg, task="pothole", weather_multiplier=weather_mult)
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
                "weather_scenario": "dry" if weather_mult < 1.0 else "monsoon",
                "weather_multiplier": weather_mult,
                "count": len(predictions),
                "high_risk_count": sum(1 for p in predictions if p["category"] == "High"),
                "predictions": predictions,
            })
            return

        elif path == "/api/landslide-risks":
            corridors = [s for s in IN_MEMORY_STORE["segments"] if s.get("slope_angle", 0) >= 10]
            assessments = []
            for seg in corridors:
                eval_res = ml_bridge.predict(seg, task="landslide", weather_multiplier=weather_mult)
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
                "weather_scenario": "dry" if weather_mult < 1.0 else "monsoon",
                "weather_multiplier": weather_mult,
                "count": len(assessments),
                "high_risk_count": sum(1 for a in assessments if a["category"] == "High"),
                "assessments": assessments,
            })
            return

        elif path == "/api/reports":
            self.send_json_response(200, {
                "count": len(IN_MEMORY_STORE["citizen_reports"]),
                "reports": IN_MEMORY_STORE["citizen_reports"],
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

            seg, dist_km = find_nearest_segment(lat, lon)
            pothole = ml_bridge.predict(seg, task="pothole", weather_multiplier=weather_mult)
            landslide = ml_bridge.predict(seg, task="landslide", weather_multiplier=weather_mult)
            self.send_json_response(200, {
                "query": {"lat": lat, "lon": lon},
                "distance_km": dist_km,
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
                }
            })
            return

        elif path == "/api/geocode":
            q = (query.get("q", [""])[0] or "").strip()
            if not q:
                self.send_json_response(400, {"error": "Query parameter 'q' is required."})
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

            nearest, dist_km = find_nearest_segment(lat, lon)
            nom_rev = query_nominatim("reverse", {
                "lat": lat,
                "lon": lon,
                "format": "jsonv2",
                "zoom": 14,
            })

            if isinstance(nom_rev, dict) and nom_rev.get("display_name"):
                place_name = nom_rev["display_name"]
                addr = nom_rev.get("address", {})
                district = addr.get("state_district") or addr.get("county") or nearest["district"]
                source = "nominatim_osm"
            else:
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

        # Serve static files from public/ directory
        super().do_GET()

    def do_POST(self):
        parsed_url = urllib.parse.urlparse(self.path)
        path = parsed_url.path

        try:
            content_length = int(self.headers.get("Content-Length", 0))
            if content_length < 0:
                self.send_json_response(400, {"error": "Invalid Content-Length."})
                return
            if content_length > MAX_REQUEST_BODY_BYTES:
                self.send_json_response(413, {"error": "Request body exceeds the 3 MB limit."})
                return
            raw_body = self.rfile.read(content_length) if content_length > 0 else b"{}"
            payload = json.loads(raw_body.decode("utf-8"))
        except Exception:
            self.send_json_response(400, {"error": "Invalid JSON request body."})
            return

        if path == "/api/predict":
            weather_mult = float(payload.get("weather_multiplier", 1.0))
            pothole = ml_bridge.predict(payload, task="pothole", weather_multiplier=weather_mult)
            landslide = ml_bridge.predict(payload, task="landslide", weather_multiplier=weather_mult)
            self.send_json_response(200, {
                "pothole_prediction": pothole,
                "landslide_susceptibility": landslide,
            })
            return

        elif path == "/api/reports":
            title = str(payload.get("title", "")).strip()
            description = str(payload.get("description", "")).strip()
            if not title or not description:
                self.send_json_response(400, {"error": "Both 'title' and 'description' are required."})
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
            damage_type = str(payload.get("type", "Pothole / Road Damage"))[:80]
            if auto_detected:
                if not location:
                    self.send_json_response(400, {"error": "Automatic reports require GPS coordinates."})
                    return
                if not isinstance(detection, dict):
                    self.send_json_response(400, {"error": "Automatic reports require detection metadata."})
                    return
                signal_score = detection.get("signal_score")
                if (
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
                    except sqlite3.Error as error:
                        self.send_json_response(500, {"error": f"Could not update duplicate report: {error}"})
                        return
                    self.send_json_response(200, {
                        "duplicate": True,
                        "report": duplicate,
                    })
                    return

            seg_id = payload.get("road_segment_id", "SEG-JK-001")
            linked = next((s for s in IN_MEMORY_STORE["segments"] if s["id"] == seg_id), IN_MEMORY_STORE["segments"][0])
            if auto_detected and location:
                linked, _ = find_nearest_segment(location["latitude"], location["longitude"])
            is_repeat = bool(payload.get("is_repeat_damage", False))

            ticket_id = (
                f"JK-AUTO-{uuid.uuid4().hex[:10].upper()}"
                if auto_detected
                else str(payload.get("id", "")).strip()
                or f"JK-PWD-2026-{1051 + len(IN_MEMORY_STORE['citizen_reports'])}"
            )
            assigned_to = (
                f"{linked['district']} R&B Divisional Unit"
                if auto_detected
                else str(payload.get("assigned_to", f"{linked['district']} R&B Divisional Unit"))[:120]
            )
            report = {
                "id": ticket_id,
                "title": title,
                "type": damage_type,
                "district": linked["district"] if auto_detected else payload.get("district", linked["district"]),
                "road_segment_id": linked["id"],
                "road_name": linked["name"],
                "area_name": str(payload.get("area_name", f"{linked.get('short_name', linked['name'])}, {linked['district']}"))[:160],
                "chainage": payload.get("chainage", "Reported Location"),
                "coordinates": location["coordinates"] if location else None,
                "latitude": location["latitude"] if location else None,
                "longitude": location["longitude"] if location else None,
                "location_accuracy_m": location["accuracy_m"] if location else None,
                "location_captured_at": location["captured_at"] if location else None,
                "severity": payload.get("severity", "Moderate"),
                "status": "Active",
                "reported_date": detected_at if auto_detected else datetime.now().isoformat(),
                "citizen_name": str(payload.get("citizen_name", "")).strip() or "Anonymous Citizen",
                "description": description,
                "is_repeat_damage": is_repeat,
                "upvotes": 1,
                "assigned_to": assigned_to,
            }
            if auto_detected and location:
                report.update({
                    "auto_detected": True,
                    "detection_method": "simulated_visual_heuristic",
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
                if (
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
                except sqlite3.Error as error:
                    if report.get("photo_url"):
                        (REPORT_PHOTO_DIR / Path(report["photo_url"]).name).unlink(missing_ok=True)
                    self.send_json_response(500, {"error": f"Could not save automatic report: {error}"})
                    return
            IN_MEMORY_STORE["citizen_reports"].insert(0, report)
            linked["previous_pothole_reports_count"] = linked.get("previous_pothole_reports_count", 0) + 1
            if is_repeat:
                linked["repeated_damage_count"] = linked.get("repeated_damage_count", 0) + 1
                linked["is_recurrence_hotspot"] = True

            updated_pothole = ml_bridge.predict(linked, task="pothole")
            self.send_json_response(201, {
                "report": report,
                "updated_segment_risk": {
                    "segment_id": linked["id"],
                    "pothole_score": updated_pothole["score"],
                    "category": updated_pothole["category"],
                }
            })
            return

        elif path.startswith("/api/reports/") and path.endswith("/upvote"):
            report_id = path.split("/")[3]
            report = next((r for r in IN_MEMORY_STORE["citizen_reports"] if r["id"] == report_id), None)
            if not report:
                self.send_json_response(404, {"error": f"Report not found: {report_id}"})
                return
            report["upvotes"] = report.get("upvotes", 0) + 1
            self.send_json_response(200, {"report": report})
            return

        elif path.startswith("/api/alerts/") and path.endswith("/acknowledge"):
            alert_id = path.split("/")[3]
            alert = next((a for a in IN_MEMORY_STORE["warning_alerts"] if a["id"] == alert_id), None)
            if not alert:
                self.send_json_response(404, {"error": f"Alert not found: {alert_id}"})
                return
            alert["status"] = "Under Review"
            alert["acknowledged_by"] = payload.get("acknowledged_by") or f"Admin ACK ({datetime.now().strftime('%H:%M')})"
            self.send_json_response(200, {"alert": alert})
            return

        elif path.startswith("/api/alerts/") and path.endswith("/resolve"):
            alert_id = path.split("/")[3]
            alert = next((a for a in IN_MEMORY_STORE["warning_alerts"] if a["id"] == alert_id), None)
            if not alert:
                self.send_json_response(404, {"error": f"Alert not found: {alert_id}"})
                return
            alert["status"] = "Resolved"
            alert["resolved_at"] = datetime.now().isoformat()
            alert["resolution_notes"] = payload.get("resolution_notes") or "Remediation completed by district road maintenance team."
            self.send_json_response(200, {"alert": alert})
            return

        self.send_json_response(404, {"error": f"Unknown endpoint: {path}"})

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
    print("REST Endpoints: /api/health, /api/model-status, /api/segments, /api/pothole-predictions, /api/landslide-risks, /api/reports, /api/predict")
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
