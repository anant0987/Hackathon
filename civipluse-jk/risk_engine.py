"""
CivicPulse J&K - Risk Prediction Engine (Demo Prototype)
=========================================================
NOTE ON METHODOLOGY & DATA GOVERNANCE:
This module implements a transparent, rule-based risk evaluation framework 
for road infrastructure degradation (potholes) and mountain-road landslide susceptibility 
across Jammu & Kashmir highway corridors.

DISCLAIMER:
All predictions produced by this module are DEMO / SIMULATED assessments for hackathon
evaluation. They are based on heuristic engineering weights combining historical records,
road age, terrain slope, drainage condition, and antecedent rainfall indices.
They MUST NOT be construed as certified real-time disaster alerts or official government forecasts.
"""

from datetime import datetime, date
import math

class RiskEngine:
    def __init__(self):
        # Weights for Pothole Damage Risk Calculation
        self.POTHOLE_WEIGHTS = {
            "time_since_repair": 0.25,    # Age degradation curve
            "historical_reports": 0.20,   # Prior citizen/inspection reports density
            "recurrence_history": 0.25,   # Repeated failure at same chainage
            "rainfall_impact": 0.15,      # Freeze-thaw / waterlogging saturation
            "surface_drainage": 0.15      # Poor drainage accelerates sub-base washout
        }

        # Weights for Landslide Susceptibility Calculation
        self.LANDSLIDE_WEIGHTS = {
            "terrain_slope": 0.25,        # Slope gradient steepness (>35 deg high hazard)
            "geological_fragility": 0.20, # Fractured shale, shear zones, weathered siltstone
            "rainfall_threshold": 0.25,   # 72h cumulative precipitation vs trigger threshold
            "soil_moisture": 0.15,        # Antecedent moisture saturation %
            "blockage_history": 0.15      # Frequency of previous slide events
        }

    def calculate_months_between(self, start_date_str, reference_date=None):
        if not reference_date:
            reference_date = datetime.now()
        try:
            d = datetime.strptime(start_date_str, "%Y-%m-%d")
            months = (reference_date.year - d.year) * 12 + (reference_date.month - d.month)
            return max(0, months)
        except Exception:
            return 12

    def evaluate_pothole_risk(self, segment, weather_multiplier=1.0):
        """
        Calculates heuristic pothole degradation risk score (0-100)
        and returns risk category, score, and factor breakdown.
        """
        months_elapsed = self.calculate_months_between(segment.get("last_repair_date", "2025-01-01"))
        
        # 1. Time since repair score (0 - 100)
        # Normal asphalt lifespan without heavy sealing in hilly/snow terrain is ~18-24 months
        repair_age_score = min(100, (months_elapsed / 24.0) * 100)

        # 2. Historical report density (0 - 100)
        reports_count = segment.get("previous_pothole_reports_count", 0)
        reports_score = min(100, (reports_count / 15.0) * 100)

        # 3. Recurrence score (chronic repeat damage within 12 months)
        repeated_count = segment.get("repeated_damage_count", 0)
        recurrence_score = min(100, (repeated_count / 6.0) * 100)

        # 4. Rainfall / Moisture score (0 - 100)
        rain_7d = segment.get("rainfall_7d_mm", 20.0) * weather_multiplier
        rain_score = min(100, (rain_7d / 120.0) * 100)

        # 5. Drainage & Surface condition score (0 - 100)
        drainage = segment.get("drainage_condition", "Moderate").lower()
        if drainage == "poor":
            drainage_score = 90
        elif drainage == "moderate":
            drainage_score = 50
        else:
            drainage_score = 15

        # Weighted Composite Score
        composite_score = (
            repair_age_score * self.POTHOLE_WEIGHTS["time_since_repair"] +
            reports_score * self.POTHOLE_WEIGHTS["historical_reports"] +
            recurrence_score * self.POTHOLE_WEIGHTS["recurrence_history"] +
            rain_score * self.POTHOLE_WEIGHTS["rainfall_impact"] +
            drainage_score * self.POTHOLE_WEIGHTS["surface_drainage"]
        )

        composite_score = round(composite_score, 1)

        # Categorize Risk
        if composite_score >= 70:
            category = "High"
            priority = "P1 - Urgent Inspection (Within 24-48 Hours)"
        elif composite_score >= 40:
            category = "Moderate"
            priority = "P2 - Scheduled Inspection (Within 7 Days)"
        else:
            category = "Low"
            priority = "P3 - Routine Monitoring (Next Cycle)"

        # Factor explanations for transparency
        factors_breakdown = [
            {
                "factor": "Time Elapsed Since Last Repair",
                "contribution_pct": round(repair_age_score * self.POTHOLE_WEIGHTS["time_since_repair"] / composite_score * 100, 1) if composite_score > 0 else 0,
                "raw_value": f"{months_elapsed} months ago ({segment.get('last_repair_date')})",
                "impact": "High" if months_elapsed > 18 else ("Medium" if months_elapsed > 10 else "Low"),
                "detail": f"Asphalt surface binder oxidizes and loses elastic flexibility after 12-18 months of freeze-thaw cycles."
            },
            {
                "factor": "Chronic Recurrence & Repeat Damage",
                "contribution_pct": round(recurrence_score * self.POTHOLE_WEIGHTS["recurrence_history"] / composite_score * 100, 1) if composite_score > 0 else 0,
                "raw_value": f"{repeated_count} recurring pothole cycles",
                "impact": "High" if repeated_count >= 4 else ("Medium" if repeated_count >= 2 else "Low"),
                "detail": "Sub-base subsidence or inadequate compaction causing repeated asphalt breakout at this specific chainage."
            },
            {
                "factor": "Prior Incident & Citizen Reports",
                "contribution_pct": round(reports_score * self.POTHOLE_WEIGHTS["historical_reports"] / composite_score * 100, 1) if composite_score > 0 else 0,
                "raw_value": f"{reports_count} verified citizen reports",
                "impact": "High" if reports_count > 10 else ("Medium" if reports_count > 4 else "Low"),
                "detail": "Corroborated by historical complaints from motorists, transport unions, and field patrols."
            },
            {
                "factor": "Precipitation & Water Ingress",
                "contribution_pct": round(rain_score * self.POTHOLE_WEIGHTS["rainfall_impact"] / composite_score * 100, 1) if composite_score > 0 else 0,
                "raw_value": f"{rain_7d} mm (7-day cumulative)",
                "impact": "High" if rain_7d > 80 else ("Medium" if rain_7d > 40 else "Low"),
                "detail": "Hydrodynamic pore pressure from wheel loads strips bitumen film when water saturates micro-cracks."
            },
            {
                "factor": "Drainage Condition & Shoulder Washout",
                "contribution_pct": round(drainage_score * self.POTHOLE_WEIGHTS["surface_drainage"] / composite_score * 100, 1) if composite_score > 0 else 0,
                "raw_value": f"{segment.get('drainage_condition', 'Moderate')} drainage",
                "impact": "High" if drainage == "poor" else ("Medium" if drainage == "moderate" else "Low"),
                "detail": "Clogged roadside drains or missing side drains allow storm runoff to pond directly on carriage-way."
            }
        ]

        return {
            "score": composite_score,
            "category": category,
            "priority": priority,
            "is_recurrence_hotspot": repeated_count >= 3,
            "factors": factors_breakdown,
            "recommended_action": (
                "Deploy Quick Response Road Crew for deep milling, sub-base re-compaction, and hot-mix patching."
                if category == "High" else (
                    "Schedule mobile pothole inspection van with laser profilometer for shoulder leveling."
                    if category == "Moderate" else
                    "Maintain standard bi-weekly highway patrol observation."
                )
            ),
            "model_type": "RULE_BASED_DEMO_ASSESSMENT",
            "model_confidence": "Simulated Heuristic (Non-certified demo)"
        }

    def evaluate_landslide_risk(self, segment, weather_multiplier=1.0):
        """
        Calculates mountain-road landslide susceptibility and short-term trigger risk (0-100).
        Distinguishes intrinsic geological susceptibility from weather-induced trigger risk.
        """
        # 1. Slope Gradient Score (0 - 100)
        # Critical slope angle in Himalayan geomorphology is >= 35 to 55 degrees
        slope = segment.get("slope_angle", 30.0)
        if slope >= 50:
            slope_score = 95
        elif slope >= 40:
            slope_score = 75
        elif slope >= 30:
            slope_score = 50
        else:
            slope_score = 25

        # 2. Geological Fragility Score (0 - 100)
        geo_rating = segment.get("geological_susceptibility_rating", 60) # 0 to 100
        geo_score = min(100, max(0, geo_rating))

        # 3. Rainfall Trigger Index (0 - 100)
        # Caine (1980) / J&K Geological Survey empirical rainfall trigger threshold
        rain_24h = segment.get("rainfall_24h_mm", 10.0) * weather_multiplier
        rain_72h = (segment.get("rainfall_7d_mm", 30.0) * 0.65) * weather_multiplier  # approx 72h
        
        # In J&K, >50mm in 24h or >100mm in 72h on steep shale slopes creates immediate mudflow/rockfall
        rain_score = min(100, (rain_24h / 50.0) * 55 + (rain_72h / 100.0) * 45)

        # 4. Soil Moisture Index (0 - 100) scaled consistently with weather_multiplier
        raw_moisture = segment.get("soil_moisture_idx", 50)
        moisture_scale = 1.15 if weather_multiplier > 1.0 else (0.65 + 0.35 * weather_multiplier)
        moisture = round(min(100, max(0, raw_moisture * moisture_scale)), 1)
        moisture_score = moisture

        # 5. Historical Blockage Frequency
        blockages = segment.get("previous_road_blockages", 0)
        history_score = min(100, (blockages / 8.0) * 100)

        # Composite Susceptibility & Trigger Score
        composite_score = (
            slope_score * self.LANDSLIDE_WEIGHTS["terrain_slope"] +
            geo_score * self.LANDSLIDE_WEIGHTS["geological_fragility"] +
            rain_score * self.LANDSLIDE_WEIGHTS["rainfall_threshold"] +
            moisture_score * self.LANDSLIDE_WEIGHTS["soil_moisture"] +
            history_score * self.LANDSLIDE_WEIGHTS["blockage_history"]
        )

        composite_score = round(composite_score, 1)

        if composite_score >= 70:
            category = "High"
            inspection_urgency = "Immediate Geotechnical Inspection & Pre-positioning of Heavy Earthmovers"
        elif composite_score >= 42:
            category = "Moderate"
            inspection_urgency = "Field Geologist Survey & Rock-Trap Netting Verification within 48 Hours"
        else:
            category = "Low"
            inspection_urgency = "Standard Corridor Slope Monitoring"

        factors_breakdown = [
            {
                "factor": "Rainfall Infiltration & Trigger Threshold",
                "contribution_pct": round(rain_score * self.LANDSLIDE_WEIGHTS["rainfall_threshold"] / composite_score * 100, 1) if composite_score > 0 else 0,
                "raw_value": f"{rain_24h:.1f} mm (24h) / {rain_72h:.1f} mm (72h)",
                "impact": "High" if rain_24h > 35 else ("Medium" if rain_24h > 15 else "Low"),
                "detail": "Hydro-static pore pressure builds along slip planes when cumulative precipitation exceeds 45mm."
            },
            {
                "factor": "Terrain Slope Angle",
                "contribution_pct": round(slope_score * self.LANDSLIDE_WEIGHTS["terrain_slope"] / composite_score * 100, 1) if composite_score > 0 else 0,
                "raw_value": f"{slope}° Slope Gradient",
                "impact": "High" if slope >= 42 else ("Medium" if slope >= 32 else "Low"),
                "detail": "Steep cut slopes created during highway widening exceed natural angle of repose of weathered rock."
            },
            {
                "factor": "Geological Formation & Rock Mass Fragility",
                "contribution_pct": round(geo_score * self.LANDSLIDE_WEIGHTS["geological_fragility"] / composite_score * 100, 1) if composite_score > 0 else 0,
                "raw_value": segment.get("geological_formation", "Fractured Shale & Murree Beds"),
                "impact": "High" if geo_score > 70 else ("Medium" if geo_score > 40 else "Low"),
                "detail": "Intensively folded and sheared rock strata vulnerable to toe erosion, wedge failure, and rockfall."
            },
            {
                "factor": "Soil Moisture Saturation Index",
                "contribution_pct": round(moisture_score * self.LANDSLIDE_WEIGHTS["soil_moisture"] / composite_score * 100, 1) if composite_score > 0 else 0,
                "raw_value": f"{moisture}% Saturation",
                "impact": "High" if moisture >= 75 else ("Medium" if moisture >= 55 else "Low"),
                "detail": "High antecedent soil saturation reduces internal shear strength and cohesive resistance."
            },
            {
                "factor": "Historical Landslide & Blockage Frequency",
                "contribution_pct": round(history_score * self.LANDSLIDE_WEIGHTS["blockage_history"] / composite_score * 100, 1) if composite_score > 0 else 0,
                "raw_value": f"{blockages} previous slide/blockage events",
                "impact": "High" if blockages >= 4 else ("Medium" if blockages >= 2 else "Low"),
                "detail": "Active chronic shooting stone and mud-debris zone documented in J&K Traffic Police and BRO logs."
            }
        ]

        return {
            "score": composite_score,
            "category": category,
            "inspection_urgency": inspection_urgency,
            "slope_angle": slope,
            "geological_formation": segment.get("geological_formation", "Fractured Shale"),
            "rainfall_status": f"{rain_24h} mm in 24h",
            "soil_moisture_pct": moisture,
            "factors": factors_breakdown,
            "recommended_action": (
                "Issue temporary heavy-vehicle halt advisory, pre-position JCB excavators at chainage, and deploy slope watchers."
                if category == "High" else (
                    "Inspect roadside wire-mesh catchment nets, clear uphill culvert debris, and maintain patrol alert."
                    if category == "Moderate" else
                    "Maintain normal highway traffic transit with digital variable-message caution signs."
                )
            ),
            "official_alert_reference": segment.get("official_alert_reference", "IMD Srinagar Agro-Met Advisory / J&K Traffic Police Travel Bulletin"),
            "model_type": "SUSCEPTIBILITY_HEURISTIC_DEMO",
            "model_disclaimer": "Susceptibility assessment, not an exact time-of-failure forecast. Demo data simulation."
        }
