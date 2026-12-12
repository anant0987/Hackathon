# HackWithAditya 2026 — Submission & Compliance Guide

**Event:** HackWithAditya 2026 (National-Level Prototype-First Hackathon)  
**Host:** Aditya University, Andhra Pradesh (in association with Oracle Academy & OpenAI Student Collective)  
**Project:** **CivicPulse J&K** — AI-Assisted Pothole Prediction, Mountain Landslide Risk & Citizen Grievance Portal  
**Primary Track:** `Smart Infrastructure and Water`  
**Secondary / Cross-Cutting Track:** `Artificial Intelligence (AI for Bharat)`

---

## 1. Team Eligibility & Roster (Required: 4 to 6 Student Members)

Per HackWithAditya 2026 rules:
- Team size must be **4 to 6 members** (solo submissions and corporate entities are not eligible; inter-college student teams are allowed).
- Registration must be completed on both the official portal (`hackathon.adityauniversity.in`) and Devpost before the Level 1 freeze deadline.

> **Fill in your team details below before final submission:**

| # | Full Name | Role | College / University | Year & Branch | Email / GitHub |
|---|-----------|------|----------------------|---------------|----------------|
| 1 | *[Team Lead Name]* | Full-Stack & Architecture | *[College Name]* | *[e.g. 3rd Year CSE]* | *[handle]* |
| 2 | *[Member 2 Name]* | Risk Engine & ML Bridge | *[College Name]* | *[Branch]* | *[handle]* |
| 3 | *[Member 3 Name]* | GIS Map & Frontend UX | *[College Name]* | *[Branch]* | *[handle]* |
| 4 | *[Member 4 Name]* | Testing, Data & Presentation | *[College Name]* | *[Branch]* | *[handle]* |
| 5 | *[Optional Member 5]* | *[Role]* | *[College Name]* | *[Branch]* | *[handle]* |
| 6 | *[Optional Member 6]* | *[Role]* | *[College Name]* | *[Branch]* | *[handle]* |

---

## 2. Alignment with HackWithAditya Judging Criteria

| Judging Pillar | How CivicPulse J&K Satisfies It |
|---|---|
| **Problem Relevance** | Addresses chronic road damage, recurring potholes, and mountain landslide blockages on critical J&K corridors (`NH-44`, `NH-244`, `NH-1`, `Mughal Road`). |
| **Prototype Credibility** | Fully runnable zero-dependency Python REST server (`server.py`), live risk scoring (`risk_engine.py`), ML bridge (`ml_model_bridge.py`), interactive Leaflet GIS map, Chart.js analytics, and citizen reporting/ticket tracking. |
| **Technical Clarity** | Identical feature schemas and heuristic weights across Python (`risk_engine.py`) and JS (`public/js/riskEngine.js`), live REST endpoints (`/api/pothole-predictions`, `/api/landslide-risks`, `/api/predict`, `/api/reports`), no-cache headers, and automated unit + API integration tests. |
| **48-Hour Feasibility & Scalability** | Designed for the Level 2 on-campus enhancement challenge: swappable `RoadRiskMLBridge` accepts `.pkl`/`.onnx` models without UI rewrites, and zero external Python packages make local/cloud deployment frictionless. |
| **Originality & Innovation** | Combines **chronic pothole recurrence detection** + **mountain landslide susceptibility** in one unified GIS cockpit with transparent **"Why Flagged?"** factor contributions and citizen feedback loop. |

---

## 3. Mandatory AI Tool Usage Disclosure

In strict compliance with HackWithAditya 2026 & OpenAI Student Collective rules:
- **AI Assistance Disclosed:** AI coding assistants were used during development to help structure UI components, accessibility patterns (`<dialog>`, ARIA live regions), documentation, and test scaffolding.
- **Human / Team Ownership:**
  - The domain problem framing (J&K highway corridors, NH-44 Ramban sinking zones, Caine rainfall threshold, MoRTH/JKDMA alignment) and transparent engineering formulas (`POTHOLE_WEIGHTS`, `LANDSLIDE_WEIGHTS`) are explicitly authored, inspectable, and verified via unit tests in `tests/test_risk_engine.py`.
  - All simulated datasets are clearly tagged `DEMO / SIMULATED`, and no unverified ML accuracy or fake live government warnings are claimed.

---

## 4. Level 2 (48-Hour On-Campus) Enhancement Roadmap

If shortlisted for the 48-hour finale at Aditya University, the architecture is ready to add:
1. **Trained ML Model Weights:** Train an XGBoost / Random Forest model using `POTHOLE_FEATURE_COLUMNS` and `LANDSLIDE_FEATURE_COLUMNS` in `ml_model_bridge.py` and flip `bridge.is_validated_ml = True`.
2. **Live Weather & Telemetry Ingestion:** Connect `/api/pothole-predictions` and `/api/landslide-risks` to real-time IMD / Open-Meteo precipitation feeds.
3. **Photo + Geo-Tagged Citizen Uploads:** Add image attachment and duplicate-cluster merging on `POST /api/reports`.
4. **Role-Based Field Engineer Dispatch:** Persist PWD work orders and CAP-compliant alert dispatches to SQLite/PostgreSQL.
