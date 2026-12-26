# CivicPulse J&K — AI-Assisted Pothole Prediction & Landslide Early Warning Portal

## 🚀 Quick Start Guide

### Requirements
- **Python 3.9+**
- Python dependency: **bcrypt**
- Any modern web browser (Edge, Chrome, Firefox, Safari)

The citizen report form includes optional local-only photo triage. The pothole dashboard also includes an opt-in automatic camera monitor for browser-visible webcams or UVC dashcams. It samples frames locally and automatically submits a JPEG only when the demo brightness/texture heuristic triggers, along with a fresh GPS fix. This is not a trained road-damage model: detections can be false positives and require engineer review. Automatic photos and report metadata are saved by the local server; manual form photos remain local.

Automatic monitoring requires camera and location permission, HTTPS or localhost, and an open foreground browser tab. Connect and start the monitor before travel; never use or adjust the screen while driving. Consumer browser pages may not be able to access proprietary dashcams or continue operating when closed or backgrounded.

### First-time setup and run
Install the password-hashing dependency:
```powershell
python -m pip install -r requirements.txt
```

Before the first run, configure an initial administrator account and a persistent secret in PowerShell. Use a unique password of at least 12 characters:
```powershell
$env:CIVICPULSE_SECRET_KEY = python -c "import secrets; print(secrets.token_urlsafe(48))"
$env:CIVICPULSE_BOOTSTRAP_ADMIN_EMAIL = "admin@example.com"
$env:CIVICPULSE_BOOTSTRAP_ADMIN_PASSWORD = "replace-with-a-unique-strong-password"
python -B server.py --open
```

The bootstrap administrator is created only when the database has no admin account. Keep these environment values private; do not put them in source control. If no secret key is configured, the server creates an in-memory random key and existing sessions will be invalidated after restart. Citizen accounts can self-register. Employee/Engineer and additional Admin accounts are created from the Admin Console.

On Windows, `start_portal.bat` can also be used after setting those variables in the launching environment. Open `http://127.0.0.1:8080`.

### Authentication and roles
- **Citizen:** Can register and view, submit, and track only reports owned by that account.
- **Employee / Engineer:** Accounts are provisioned by an administrator. Employees can view all reports, reporter details, photos, and precise coordinates, and manage operational alerts.
- **Admin:** Can access all reports, create and manage accounts, and view audit logs at `admin.html`.
- Passwords are bcrypt-hashed. Sessions use random server-side tokens in HttpOnly, SameSite cookies; authenticated state-changing requests require a CSRF token. Use HTTPS and set `CIVICPULSE_COOKIE_SECURE=true` when deployed behind a trusted HTTPS endpoint.
- Report, photo, account-management, and audit APIs enforce permissions on the server. Report data is not embedded in public JavaScript. Login attempts and API requests are rate-limited; throttled requests return HTTP 429.
- Audit entries store user ID, role, action, timestamp, and limited non-sensitive references—not report descriptions, credentials, or GPS coordinates.
- Reverse geocoding uses the local corridor dataset so exact incident coordinates are not sent to an external geocoding service.

### REST API access
`GET /api/health`, `GET /api/model-status`, and `GET /api/hackathon-compliance` are public. Authentication is required for application data and reports. Sign in through `POST /api/auth/login` or create a Citizen account with `POST /api/auth/register`; `GET /api/auth/me` returns the authenticated user and current CSRF token. `GET /api/reports` returns only owned reports for Citizens and all reports for Employees/Admins. `GET /api/report-photos/<filename>` applies the same ownership/role checks.

### Run Automated Tests
Start the server with the bootstrap credentials configured above. In a second PowerShell window, set the same admin values (or `CIVICPULSE_TEST_ADMIN_EMAIL` / `CIVICPULSE_TEST_ADMIN_PASSWORD`) and run:
```powershell
python -B -m unittest tests/test_risk_engine.py
python -B -m unittest tests/test_api_endpoints.py
python -B -m unittest tests/test_auth_and_privacy.py
python -B -m unittest tests/test_automatic_reports.py
```


## 🤖 AI Tool Usage Disclosure (HackWithAditya Rule)
Per HackWithAditya 2026 guidelines, AI coding assistants were used to help accelerate frontend layout refinements, accessibility scaffolding, and test boilerplate. All civil engineering heuristic weights, feature schemas, data models, and system architecture are transparently documented in `risk_engine.py`, `ml_model_bridge.py`, and `HACKWITHADITYA.md`, and verified by automated tests.

---

## 📁 Project Structure

```
civicpulse-jk/
├── server.py                  # Native Python HTTP & REST API server
├── risk_engine.py             # Transparent rule-based risk prediction engine
├── ml_model_bridge.py         # Swappable ML pipeline & feature extraction contract
├── requirements.txt           # bcrypt runtime dependency
├── public/
│   ├── index.html             # Redirect entry point
│   ├── map.html               # Unified road risk map
│   ├── potholes.html          # Pothole prediction dashboard
│   ├── landslide.html         # Landslide and mountain roads
│   ├── warnings.html          # Early warning centre
│   ├── citizen.html           # Citizen reporting and tracking
│   ├── architecture.html      # Architecture and AI disclosure
│   ├── login.html              # Authenticated sign-in and Citizen registration
│   ├── admin.html              # Admin-only user, report, and audit console
│   ├── css/
│   │   └── custom.css         # Government theme, pulse animations, high-contrast styles
│   └── js/
│       ├── data.js            # Public corridor/alert data (no private citizen reports)
│       ├── riskEngine.js      # Client-side risk calculation engine
│       ├── i18n.js            # Persistent English, Hindi, and Telugu translations
│       ├── login.js           # Login and Citizen registration flows
│       ├── admin.js           # Admin Console user/report/audit interactions
│       └── app.js             # UI controller, Leaflet maps, and Chart.js integration
├── data/                       # Local security/report SQLite stores and evidence (gitignored)
├── tests/
│   ├── test_risk_engine.py    # Unit tests for scoring, factors & ML features
│   ├── test_api_endpoints.py  # Authenticated server integration tests
│   ├── test_automatic_reports.py # Automatic report persistence and duplicate tests
│   └── test_auth_and_privacy.py # Role isolation and access-control tests
└── README.md                  # Comprehensive system documentation
```