# CivicPulse J&K — AI-Assisted Pothole Prediction & Landslide Early Warning Portal

**HackWithAditya 2026 Submission (Aditya University)**  
**Track:** *Smart Infrastructure and Water* &bull; *Artificial Intelligence (AI for Bharat)*  
**Target Agencies:** *Public Works Department (R&B) &bull; J&K Disaster Management Authority (JKDMA) &bull; J&K Traffic Police*

A unified, data-driven geospatial intelligence dashboard and citizen grievance management platform designed for highway corridors across Jammu & Kashmir (NH-44 Jammu-Srinagar, Mughal Road, NH-244 Chenab Gorge, and Srinagar-Leh NH-1).

> See [HACKWITHADITYA.md](HACKWITHADITYA.md) for the complete HackWithAditya 2026 compliance checklist, team roster template (4–6 student members), judging rubric mapping, and 48-hour Level 2 enhancement roadmap.

---

## ⚠️ Hackathon Prototype & Data Governance Notice

> **IMPORTANT DISCLAIMER:**  
> This application is a hackathon prototype. All predictive algorithms, landslide hazard indices, and telemetry feeds operate on **transparent heuristic engineering rules** and **simulated demonstration datasets**.  
> - Predictions are prominently labeled as **DEMO / SIMULATED**.  
> - Susceptibility assessments are scientific hazard classifications, not certified real-time evacuation orders.  
> - No fake emergency notifications are broadcast to the general public.  
> - For live highway status, travelers must consult the **J&K Traffic Police Highway Control Room (Ramban TCU: 9419993745)**.

---

## 🌟 Key Features Implemented

### 1. AI-Assisted Pothole Prediction Module
Estimates road segment degradation risk and flags chronic failure zones before major surface failure occurs.
- **Input Factors Modeled:**
  - **Time Elapsed Since Last Repair** (months elapsed vs asphalt binder oxidation curve)
  - **Prior Verified Citizen Reports** (frequency and complaint density)
  - **Chronic Recurrence History** (locations where potholes repeatedly return despite patching)
  - **Cumulative Precipitation & Moisture Infiltration** (water ingress stripping bitumen under load)
  - **Roadside Drainage Quality** (unpaved/blocked side drains accelerating sub-base saturation)
  - **Traffic Volume & Commercial Axle Load** (PCU density)
- **Features:**
  - Low, Moderate, and High risk classifications with color-coded badges
  - **"Why Flagged?" Factor Breakdown**: Transparent bar charts showing the exact % contribution of each variable
  - **Chronic Recurrence Hotspot Detection**: Flags locations with $\ge 3$ repeat failures within 12 months
  - **Recommended Inspection Priorities**: P1 Urgent (24-48h dispatch), P2 Scheduled (7 days), P3 Routine
  - Historical maintenance timeline and contractor audit logs

### 2. Landslide Risk Prediction & Mountain Road Monitoring
Monitors high-altitude J&K mountain road corridors for slope instability and debris blockages.
- **Corridors Monitored:**
  - **NH-44:** Panthyal to Khooni Nallah (Steep gorge, fractured shale, shooting stones)
  - **NH-44:** Cafeteria Morh to Mehar (Active sinking slump, mudflow zone)
  - **Mughal Road:** Peer Ki Gali to Bafliaz (High alpine pass, snowmelt seepage)
  - **NH-244:** Batote to Assar (Chenab canyon, weathered schist)
  - **NH-1:** Gagangeer to Sonamarg / Zojila Foot (Glacial melt, scree slopes)
- **Input Factors Modeled:**
  - **Terrain Slope Gradient** ($>40^\circ$ critical cut slope)
  - **Geological Lithology Fragility** (Murree sandstone, sheared Ramban shale)
  - **Antecedent Rainfall Threshold** (Caine empirical trigger curve: $24\text{h}$ and $72\text{h}$ accumulation)
  - **Soil Moisture Saturation Index** (% pore water pressure)
  - **Historical Road Blockage Frequency** (past closure events and debris volume)
  - **Official Agency Alerts Reference** (IMD Srinagar, GSI Landslide Warning, JKDMA)
- **Features:**
  - Interactive corridor cards with live slope, rainfall, and moisture gauges
  - Antecedent Rainfall vs Historical Blockage correlation chart
  - Historical Landslide Timeline with date, debris volume ($\text{m}^3$), and road clearance hours
  - Actionable Geotechnical Inspection Queue with one-click crew dispatch simulation

### 3. Early Warning System (Warning Centre)
Real-time hazard triage queue for administrative engineers and emergency response officers.
- **Features:**
  - High-priority road hazard alerts (Active, Under Review, Resolved)
  - Automated heavy rainfall alerts triggered by simulated meteorological feeds
  - Reported active landslides, rockfalls, and carriageway subsidence
  - Repeat-damage cluster alerts
  - **Alert Lifecycle Management:**
    - Administrator can **Acknowledge Alert** (stamps official ID and timestamp, moves to Under Review)
    - Administrator can **Mark Resolved** (records mitigation completion notes)
  - **High-Priority Emergency Banner**: Sticky top alert ticker broadcasting critical corridor warnings across all pages

### 4. Unified Risk Map (Geospatial Intelligence)
Interactive Leaflet GIS canvas combining all hazards and citizen data into a single operational picture.
- **Interactive Multi-Filters:**
  - **District:** Ramban, Srinagar, Jammu, Poonch, Doda, Baramulla, Ganderbal, Udhampur, Anantnag
  - **Road Segment:** Individual highway corridors
  - **Issue Type:** Pothole Risk, Landslide Slopes, Citizen Reports, Recurrence Hotspots
  - **Risk Category:** High, Moderate, Low
  - **Alert Status:** Active, Under Review, Resolved
- **Corridor Inspection Drawer:**
  - Clicking any road segment or incident marker opens an audit drawer displaying 7-day rainfall sparklines, repair logs, factor breakdown, and quick action buttons.

### 5. Citizen Grievance Portal & Community Feedback
- File new road damage complaints with GPS coordinates, district selector, severity rating, description, and repeat-damage flag.
- **Shared Incident Database:** Citizen reports immediately feed into the AI risk calculations and show up on the Unified Map!
- **Ticket Status Tracker:** Search by reference ID (e.g. `JK-PWD-2026-1042`) with 4-stage lifecycle stepper.
- Upvote system for prioritizing high-impact community issues.

### 6. Swappable Machine Learning Model Architecture
- **Clean Interface Contract (`ml_model_bridge.py`):**
  Defines standard numerical feature schemas for both pothole degradation and landslide susceptibility.
- **Zero-Friction ML Upgrade:**
  The frontend consumes standard REST JSON structures (`/api/pothole-predictions`, `/api/landslide-risks`). When trained machine learning model weights (`.pkl`, `.onnx`) are deployed, they swap in with zero frontend rewrites!
- **Live Scenario Simulator:**
  Toggle between **Monsoon Infiltration Window** ($1.0\times$ rainfall) and **Dry Season Baseline** ($0.45\times$ rainfall) to observe real-time dynamic re-scoring of all highway corridors.

---

## 🚀 Quick Start Guide

### Requirements
- **Python 3.8+** (Uses Python Standard Library; **no external pip packages needed to run!**)
- Any modern web browser (Edge, Chrome, Firefox, Safari)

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
- `POST /api/predict` — Evaluate any custom corridor JSON payload
- `GET /api/hackathon-compliance` — HackWithAditya 2026 track & AI disclosure metadata

### Run Automated Tests
```powershell
python -B -m unittest tests/test_risk_engine.py
python -B -m unittest tests/test_api_endpoints.py
```
Both unit tests and HTTP server integration tests run in under $0.2\text{s}$ with bytecode cache files disabled (`sys.dont_write_bytecode = True`).

---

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
│   ├── index.html             # Main single-page application dashboard
│   ├── css/
│   │   └── custom.css         # Government theme, pulse animations, high-contrast styles
│   └── js/
│       ├── data.js            # Shared database (segments, citizen reports, alerts)
│       ├── riskEngine.js      # Client-side risk calculation engine
│       └── app.js             # UI controller, Leaflet maps, and Chart.js integration
├── tests/
│   ├── test_risk_engine.py    # Unit tests for scoring, factors & ML features
│   └── test_api_endpoints.py  # Server integration tests
└── README.md                  # Comprehensive system documentation
```

---

## 🏛️ Official References & Data Sources
- **J&K Public Works Department (R&B):** Standard Specifications for Road and Bridge Works (MoRTH 5th Revision)
- **Geological Survey of India (GSI):** Regional Landslide Susceptibility Mapping Guidelines
- **India Meteorological Department (IMD Srinagar):** Rainfall threshold indices for Western Himalayas
- **J&K Disaster Management Authority (JKDMA):** Disaster risk reduction and mitigation guidelines
