# CivicPulse J&K

## Run setup

Prerequisites: Python 3.9 or later and a modern web browser.

```powershell
cd Civicpulse
```

Install the Python dependencies:

```powershell
python -m pip install -r requirements.txt
```

In PowerShell, configure the initial administrator and a secret key, then start the server:

```powershell
$env:CIVICPULSE_SECRET_KEY = python -c "import secrets; print(secrets.token_urlsafe(48))"
$env:CIVICPULSE_BOOTSTRAP_ADMIN_EMAIL = "admin@example.com"
$env:CIVICPULSE_BOOTSTRAP_ADMIN_PASSWORD = "replace-with-a-unique-password"
python -B server.py --open
```

The portal opens at `http://127.0.0.1:8080` by default. The bootstrap administrator is created only when the database has no administrator. Configure the bootstrap email and password together; the password must be 12-72 UTF-8 bytes. Keep the generated secret key private and reuse it across restarts. If it is not configured, a temporary key is generated and existing sessions expire when the server restarts.

## Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `CIVICPULSE_PORT` | `8080` | Port used by the local HTTP server. |
| `CIVICPULSE_DATA_DIR` | `<project>/data` | Directory for SQLite databases, report photos, and the model cache. |
| `CIVICPULSE_SECRET_KEY` | Random per process | Session security key. When set, it must be at least 32 bytes. Keep it private and persistent. |
| `CIVICPULSE_BOOTSTRAP_ADMIN_EMAIL` | Unset | Email for creating the initial administrator. Set together with the password below. |
| `CIVICPULSE_BOOTSTRAP_ADMIN_PASSWORD` | Unset | Password for the initial administrator; must be 12-72 UTF-8 bytes. |
| `CIVICPULSE_COOKIE_SECURE` | `false` | Set to `true` when the portal is served over HTTPS. |
| `CIVICPULSE_ROAD_MODEL_PATH` | Auto-discovered | Optional path to the local RF-DETR checkpoint. If unset, the detector searches the model cache. |
| `CIVICPULSE_TEST_ADMIN_EMAIL` | Bootstrap administrator email | Existing administrator account used by API and privacy tests. |
| `CIVICPULSE_TEST_ADMIN_PASSWORD` | Bootstrap administrator password | Existing administrator password used by API and privacy tests. |

## Test command

The API and privacy tests require the server to be running and valid credentials for an existing administrator. Start the server in one terminal. In a second PowerShell terminal, configure the test credentials and run the complete suite:

```powershell
$env:CIVICPULSE_TEST_ADMIN_EMAIL = "admin@example.com"
$env:CIVICPULSE_TEST_ADMIN_PASSWORD = "the-existing-admin-password"
python -B -m unittest discover -s tests -p "test_*.py"
```

If the server uses a non-default port, set `CIVICPULSE_PORT` to the same value in both terminals.

## Architecture

- `server.py` serves the web application and REST API, enforces authentication and permissions, and coordinates persistent storage.
- `road_damage_detector.py` validates road images and runs the local RF-DETR damage detector when its runtime and checkpoint are available.
- `risk_engine.py` calculates rule-based pothole and landslide risk scores.
- `ml_model_bridge.py` maps corridor data to model feature schemas and delegates risk scoring to the rule-based engine.
- `corridors_data.py` supplies the initial corridor dataset.
- `public/` contains the HTML pages, stylesheets, and browser-side JavaScript for maps, dashboards, authentication, and reporting.
- `data/` stores runtime SQLite databases, report photos, and the local model cache.
- `tests/` contains unit tests and API and authentication integration tests.
