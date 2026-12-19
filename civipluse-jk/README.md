# CivicPulse J&K — AI-Assisted Pothole Prediction & Landslide Early Warning Portal

## 🚀 Quick Start Guide

### Requirements
- **Python 3.8+** (Uses Python Standard Library; **no external pip packages needed to run!**)
- Any modern web browser (Edge, Chrome, Firefox, Safari)

The citizen report form includes optional local-only photo triage. The pothole dashboard also includes an opt-in automatic camera monitor for browser-visible webcams or UVC dashcams. It samples frames locally and automatically submits a JPEG only when the demo brightness/texture heuristic triggers, along with a fresh GPS fix. This is not a trained road-damage model: detections can be false positives and require engineer review. Automatic photos and report metadata are saved by the local server; manual form photos remain local.

Automatic monitoring requires camera and location permission, HTTPS or localhost, and an open foreground browser tab. Connect and start the monitor before travel; never use or adjust the screen while driving. Consumer browser pages may not be able to access proprietary dashcams or continue operating when closed or backgrounded.

### Run the Server (1-Click or CLI, No Cache Files)
On Windows, double-click `start_portal.bat` to launch the server and open your browser automatically, or run from the project folder:
```powershell
python -B server.py --open
```

Open your browser and navigate to:
```
http://127.0.0.1:8080
```

### Live REST API Endpoints
- `GET /api/health` — Server status & disclaimer metadata
- `GET /api/model-status` — Active model & swappable ML readiness
- `GET /api/segments` — Monitored J&K highway corridors
- `GET /api/pothole-predictions?weather=monsoon|dry` — Ranked pothole risk predictions
- `GET /api/landslide-risks?weather=monsoon|dry` — Mountain corridor landslide susceptibility
- `GET /api/reports` & `POST /api/reports` — Citizen grievance store & live risk recalculation
- `GET /api/report-photos/<filename>` — Locally stored automatic-detection JPEG evidence
- `POST /api/predict` — Evaluate any custom corridor JSON payload
- `GET /api/hackathon-compliance` — HackWithAditya 2026 track & AI disclosure metadata

### Run Automated Tests
```powershell
python -B -m unittest tests/test_risk_engine.py
python -B -m unittest tests/test_api_endpoints.py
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
├── public/
│   ├── index.html             # Redirect entry point
│   ├── map.html               # Unified road risk map
│   ├── potholes.html          # Pothole prediction dashboard
│   ├── landslide.html         # Landslide and mountain roads
│   ├── warnings.html          # Early warning centre
│   ├── citizen.html           # Citizen reporting and tracking
│   ├── architecture.html      # Architecture and AI disclosure
│   ├── login.html              # Clearly labeled demo sign-in flow (no authentication)
│   ├── css/
│   │   └── custom.css         # Government theme, pulse animations, high-contrast styles
│   └── js/
│       ├── data.js            # Shared database (segments, citizen reports, alerts)
│       ├── riskEngine.js      # Client-side risk calculation engine
│       ├── i18n.js            # Persistent English, Hindi, and Telugu translations
│       ├── login.js           # Demo role selection and sign-in preview
│       └── app.js             # UI controller, Leaflet maps, and Chart.js integration
├── data/                       # Local automatic-report SQLite store and captured evidence (gitignored)
├── tests/
│   ├── test_risk_engine.py    # Unit tests for scoring, factors & ML features
│   └── test_api_endpoints.py  # Server integration tests
└── README.md                  # Comprehensive system documentation
```