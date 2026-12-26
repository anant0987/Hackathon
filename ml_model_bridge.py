import sys

sys.dont_write_bytecode = True

import json
import os
import threading
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

# Standard Feature Schema for Pothole Damage Prediction
POTHOLE_FEATURE_COLUMNS = [
    "months_since_last_repair",       # Integer (months)
    "previous_citizen_reports_count", # Integer count
    "chronic_recurrence_cycles",      # Integer count
    "cumulative_rainfall_7d_mm",      # Float (mm)
    "daily_traffic_pcu",              # Float (Passenger Car Units)
    "pavement_condition_index_pci",   # Float (0 - 100)
    "drainage_quality_encoded",       # 0 = Good, 1 = Moderate, 2 = Poor
]

# Standard Feature Schema for Landslide Susceptibility Assessment
LANDSLIDE_FEATURE_COLUMNS = [
    "slope_gradient_degrees",         # Float (degrees)
    "geological_fragility_score",     # Float (0 - 100)
    "antecedent_rainfall_24h_mm",     # Float (mm)
    "antecedent_rainfall_72h_mm",     # Float (mm)
    "soil_moisture_saturation_pct",   # Float (0 - 100%)
    "historical_blockages_count",     # Integer count
    "seismic_zone_factor",            # Zone IV (0.24) or Zone V (0.36 in J&K)
]

SUPPORTED_MODES = ("rule_based", "random_forest", "gradient_boosting", "ensemble")


def _categorize_pothole(score: float):
    if score >= 70.0:
        return "High", "P1 - Urgent Inspection (Within 24-48 Hours)"
    if score >= 40.0:
        return "Moderate", "P2 - Scheduled Inspection (Within 7 Days)"
    return "Low", "P3 - Routine Monitoring (Next Cycle)"


def _categorize_landslide(score: float):
    if score >= 70.0:
        return "High", "Immediate Geotechnical Inspection & Pre-positioning of Heavy Earthmovers"
    if score >= 42.0:
        return "Moderate", "Field Geologist Survey & Rock-Trap Netting Verification within 48 Hours"
    return "Low", "Standard Corridor Slope Monitoring"


class RoadRiskMLBridge:
    def __init__(self, mode: str = "ensemble", models_dir: Optional[Path] = None):
        self.mode = mode
        self.model_version = "v1.0.0-multi-model-suite"
        self.is_validated_ml = False  # Synthetic physics-calibrated, not field-certified
        self._models_dir = Path(
            models_dir or os.environ.get("CIVICPULSE_MODELS_DIR", Path(__file__).resolve().parent / "data" / "models")
        ).resolve()
        self._models: Dict[str, Any] = {}
        self._registry: Optional[Dict[str, Any]] = None
        self._load_error: Optional[str] = None
        self._lock = threading.Lock()
        self._load_models()

    def _load_models(self):
        with self._lock:
            registry_path = self._models_dir / "model_registry.json"
            if not registry_path.is_file():
                self._models = {}
                self._registry = None
                self._load_error = "Trained tabular ML artifacts not found yet (run train_models.py)."
                return
            try:
                import joblib

                registry = json.loads(registry_path.read_text(encoding="utf-8"))
                loaded = {}
                for model_key, meta in registry.get("models", {}).items():
                    model_path = self._models_dir / meta["file"]
                    if model_path.is_file():
                        loaded[model_key] = joblib.load(model_path)
                self._models = loaded
                self._registry = registry
                self._load_error = None if len(loaded) == 4 else f"Only {len(loaded)}/4 ML artifacts loaded."
            except Exception as exc:
                self._models = {}
                self._registry = None
                self._load_error = f"Could not load tabular ML models: {exc}"

    def reload_models(self):
        self._load_models()

    def get_ml_status(self) -> Dict[str, Any]:
        models_info = (self._registry or {}).get("models", {})
        return {
            "loaded_count": len(self._models),
            "expected_count": 4,
            "all_loaded": len(self._models) == 4,
            "ensemble_ready": len(self._models) == 4,
            "dataset_type": (self._registry or {}).get("dataset_type", "NOT_TRAINED"),
            "validated_on_field_data": False,
            "trained_at": (self._registry or {}).get("trained_at"),
            "error": self._load_error,
            "supported_modes": list(SUPPORTED_MODES),
            "disclaimer": (self._registry or {}).get(
                "disclaimer",
                "Tabular ML models use physics-anchored synthetic data for demonstration until field PWD/JKDMA logs are supplied.",
            ),
            "models": {
                key: {
                    "loaded": key in self._models,
                    "task": meta.get("task"),
                    "algorithm": meta.get("algorithm"),
                    "metrics": meta.get("metrics", {}),
                    "samples_total": meta.get("samples_total"),
                    "feature_importances_pct": meta.get("feature_importances_pct", {}),
                }
                for key, meta in models_info.items()
            },
        }

    def _compute_months_since_repair(self, segment: Dict[str, Any]) -> float:
        if segment.get("months_since_repair") is not None:
            try:
                return max(0.0, float(segment["months_since_repair"]))
            except (TypeError, ValueError):
                pass
        date_str = segment.get("last_repair_date")
        if date_str:
            try:
                d = datetime.strptime(str(date_str), "%Y-%m-%d")
                now = datetime.now()
                return float(max(0, (now.year - d.year) * 12 + (now.month - d.month)))
            except Exception:
                pass
        return 12.0

    def extract_pothole_features(self, segment: Dict[str, Any], weather_multiplier: float = 1.0) -> Dict[str, float]:
        """Maps segment metadata to normalized ML feature vector."""
        drainage_map = {"good": 0, "moderate": 1, "poor": 2}
        return {
            "months_since_last_repair": self._compute_months_since_repair(segment),
            "previous_citizen_reports_count": float(segment.get("previous_pothole_reports_count", 0)),
            "chronic_recurrence_cycles": float(segment.get("repeated_damage_count", 0)),
            "cumulative_rainfall_7d_mm": float(segment.get("rainfall_7d_mm", 15.0)) * float(weather_multiplier),
            "daily_traffic_pcu": float(segment.get("traffic_load_pcu", 10000)),
            "pavement_condition_index_pci": float(segment.get("pci_score", 65)),
            "drainage_quality_encoded": float(
                drainage_map.get(str(segment.get("drainage_condition", "moderate")).lower(), 1)
            ),
        }

    def extract_landslide_features(self, segment: Dict[str, Any], weather_multiplier: float = 1.0) -> Dict[str, float]:
        """Maps corridor geodata to normalized Landslide ML feature vector."""
        raw_moisture = float(segment.get("soil_moisture_idx", 50.0))
        moisture_scale = 1.15 if weather_multiplier > 1.0 else (0.65 + 0.35 * weather_multiplier)
        moisture = min(100.0, max(0.0, raw_moisture * moisture_scale))
        return {
            "slope_gradient_degrees": float(segment.get("slope_angle", 35.0)),
            "geological_fragility_score": float(segment.get("geological_susceptibility_rating", 60.0)),
            "antecedent_rainfall_24h_mm": float(segment.get("rainfall_24h_mm", 12.0)) * float(weather_multiplier),
            "antecedent_rainfall_72h_mm": float(segment.get("rainfall_7d_mm", 30.0)) * 0.65 * float(weather_multiplier),
            "soil_moisture_saturation_pct": moisture,
            "historical_blockages_count": float(segment.get("previous_road_blockages", 2)),
            "seismic_zone_factor": float(segment.get("seismic_zone_factor", 0.36)),  # J&K High Seismic Zone IV/V
        }

    def _run_ml_models(self, segment: Dict[str, Any], task: str, weather_multiplier: float) -> Dict[str, Any]:
        outputs: Dict[str, Any] = {}
        if not self._models:
            return outputs

        if task == "pothole":
            feat_map = self.extract_pothole_features(segment, weather_multiplier=weather_multiplier)
            vec = [[feat_map[col] for col in POTHOLE_FEATURE_COLUMNS]]
            if "pothole_gradient_boosting" in self._models:
                gb_score = round(float(max(0.0, min(100.0, self._models["pothole_gradient_boosting"].predict(vec)[0]))), 1)
                outputs["gradient_boosting"] = {"score": gb_score, "category": _categorize_pothole(gb_score)[0]}
            if "pothole_random_forest" in self._models:
                rf_score = round(float(max(0.0, min(100.0, self._models["pothole_random_forest"].predict(vec)[0]))), 1)
                outputs["random_forest"] = {"score": rf_score, "category": _categorize_pothole(rf_score)[0]}
        else:
            feat_map = self.extract_landslide_features(segment, weather_multiplier=weather_multiplier)
            vec = [[feat_map[col] for col in LANDSLIDE_FEATURE_COLUMNS]]
            if "landslide_gradient_boosting" in self._models:
                gb_score = round(float(max(0.0, min(100.0, self._models["landslide_gradient_boosting"].predict(vec)[0]))), 1)
                outputs["gradient_boosting"] = {"score": gb_score, "category": _categorize_landslide(gb_score)[0]}
            if "landslide_random_forest" in self._models:
                rf_model = self._models["landslide_random_forest"]
                probs = rf_model.predict_proba(vec)[0]
                class_names = ["Low", "Moderate", "High"]
                prob_dict = {name: round(float(p) * 100.0, 1) for name, p in zip(class_names, probs)}
                rf_score = round(float(probs[0] * 22.0 + probs[1] * 56.0 + probs[2] * 88.0), 1)
                pred_cls = class_names[int(probs.argmax())]
                outputs["random_forest"] = {
                    "score": rf_score,
                    "category": pred_cls,
                    "probabilities_pct": prob_dict,
                }
        return outputs

    def predict(
        self,
        segment: Dict[str, Any],
        task: str = "pothole",
        weather_multiplier: float = 1.0,
        model_mode: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Unified multi-model prediction entry point."""
        from risk_engine import RiskEngine

        engine = RiskEngine()
        requested_mode = (model_mode or "rule_based").lower().strip()
        if requested_mode not in SUPPORTED_MODES:
            requested_mode = "rule_based"

        if task == "pothole":
            heuristic_result = engine.evaluate_pothole_risk(segment, weather_multiplier=weather_multiplier)
        else:
            heuristic_result = engine.evaluate_landslide_risk(segment, weather_multiplier=weather_multiplier)

        ml_outputs = self._run_ml_models(segment, task=task, weather_multiplier=weather_multiplier)
        rule_score = float(heuristic_result["score"])
        model_comparison = {
            "rule_based": {
                "score": rule_score,
                "category": heuristic_result["category"],
            },
            **ml_outputs,
        }

        result = dict(heuristic_result)
        active_mode = requested_mode

        if ml_outputs:
            gb_score = ml_outputs.get("gradient_boosting", {}).get("score")
            rf_score = ml_outputs.get("random_forest", {}).get("score")

            scores_for_ensemble = [rule_score]
            weights = [0.40]
            if gb_score is not None:
                scores_for_ensemble.append(gb_score)
                weights.append(0.35)
            if rf_score is not None:
                scores_for_ensemble.append(rf_score)
                weights.append(0.25)
            ensemble_score = round(sum(s * w for s, w in zip(scores_for_ensemble, weights)) / sum(weights), 1)
            model_comparison["ensemble"] = {
                "score": ensemble_score,
                "category": (
                    _categorize_pothole(ensemble_score)[0]
                    if task == "pothole"
                    else _categorize_landslide(ensemble_score)[0]
                ),
            }

            if requested_mode == "gradient_boosting" and gb_score is not None:
                chosen_score = gb_score
                result["model_type"] = "SCIKIT_LEARN_GRADIENT_BOOSTING_DEMO"
            elif requested_mode == "random_forest" and rf_score is not None:
                chosen_score = rf_score
                result["model_type"] = "SCIKIT_LEARN_RANDOM_FOREST_DEMO"
            elif requested_mode == "ensemble":
                chosen_score = ensemble_score
                result["model_type"] = "MULTI_MODEL_ENSEMBLE_DEMO"
            else:
                chosen_score = rule_score
                active_mode = "rule_based"

            result["score"] = chosen_score
            if task == "pothole":
                cat, prio = _categorize_pothole(chosen_score)
                result["category"] = cat
                result["priority"] = prio
            else:
                cat, urgency = _categorize_landslide(chosen_score)
                result["category"] = cat
                result["inspection_urgency"] = urgency
                if "probabilities_pct" in ml_outputs.get("random_forest", {}):
                    result["class_probabilities_pct"] = ml_outputs["random_forest"]["probabilities_pct"]
        else:
            active_mode = "rule_based"

        result["selected_model"] = active_mode
        result["model_comparison"] = model_comparison
        result["ml_pipeline_status"] = {
            "mode": active_mode,
            "loaded_ml_models": sorted(self._models.keys()),
            "validated_training_data_available": False,
            "architecture_ready_for_weights": True,
            "target_model_framework": "Scikit-Learn (RF + GB) & RF-DETR-Nano Vision",
            "dataset_type": (self._registry or {}).get("dataset_type", "RULE_BASED_ONLY"),
            "feature_columns": POTHOLE_FEATURE_COLUMNS if task == "pothole" else LANDSLIDE_FEATURE_COLUMNS,
        }
        return result


if __name__ == "__main__":
    bridge = RoadRiskMLBridge()
    dummy_segment = {
        "id": "NH44-RAMBAN-TEST",
        "name": "NH-44 Ramban Sector",
        "last_repair_date": "2024-06-15",
        "previous_pothole_reports_count": 8,
        "repeated_damage_count": 3,
        "rainfall_7d_mm": 64.0,
        "drainage_condition": "Poor",
        "slope_angle": 44.0,
        "geological_susceptibility_rating": 82,
        "rainfall_24h_mm": 28.5,
        "soil_moisture_idx": 76,
        "previous_road_blockages": 5,
    }

    print("=== CIVICPULSE J&K MULTI-MODEL BRIDGE TEST ===")
    for mode in SUPPORTED_MODES:
        p = bridge.predict(dummy_segment, "pothole", model_mode=mode)
        l = bridge.predict(dummy_segment, "landslide", model_mode=mode)
        print(f"[{mode.upper()}] Pothole: {p['score']} ({p['category']}) | Landslide: {l['score']} ({l['category']})")
