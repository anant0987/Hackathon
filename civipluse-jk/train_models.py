"""Train and serialize CivicPulse J&K tabular ML models (scikit-learn).

IMPORTANT HONESTY NOTE:
These models are trained on a reproducible, domain-calibrated SYNTHETIC dataset
anchored to published civil/geotechnical engineering physics (AASHTO/IRC asphalt
oxidation & freeze-thaw fatigue curves, and Caine 1980 empirical rainfall-trigger
thresholds for Himalayan cut slopes). They demonstrate a genuine end-to-end
scikit-learn training, evaluation, persistence, and inference pipeline inside
`ml_model_bridge.py`. They are NOT validated against official PWD/JKDMA/BRO
historical field failure logs and must be treated as decision-support demo models.
"""

import sys

sys.dont_write_bytecode = True

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Tuple

import joblib
import numpy as np
from sklearn.ensemble import GradientBoostingRegressor, RandomForestClassifier, RandomForestRegressor
from sklearn.metrics import accuracy_score, f1_score, mean_absolute_error, r2_score, root_mean_squared_error
from sklearn.model_selection import train_test_split

from ml_model_bridge import LANDSLIDE_FEATURE_COLUMNS, POTHOLE_FEATURE_COLUMNS

MODELS_DIR = Path(__file__).resolve().parent / "data" / "models"


def generate_pothole_dataset(n_samples: int = 3600, seed: int = 42) -> Tuple[np.ndarray, np.ndarray]:
    """Generate physics-anchored synthetic road-segment pothole degradation samples."""
    rng = np.random.default_rng(seed)

    months = rng.uniform(0, 48, n_samples)
    prev_reports = rng.poisson(lam=8.0, size=n_samples).clip(0, 40).astype(float)
    chronic_cycles = np.clip(
        np.round(0.22 * prev_reports + rng.normal(0.5, 1.4, n_samples)), 0, 12
    )
    rain_7d = rng.gamma(shape=2.4, scale=22.0, size=n_samples).clip(0, 180)
    traffic_pcu = rng.uniform(1500, 38000, n_samples)
    drainage = rng.choice([0.0, 1.0, 2.0], size=n_samples, p=[0.28, 0.36, 0.36])

    # Pavement Condition Index (PCI) inversely correlated with age, cycles, and traffic
    pci = np.clip(
        96.0
        - 1.05 * months
        - 4.2 * chronic_cycles
        - 0.00055 * traffic_pcu
        - 5.5 * drainage
        + rng.normal(0, 5.5, n_samples),
        10.0,
        100.0,
    )

    # Non-linear engineering fatigue + water-ingress interaction target (0-100)
    age_term = np.clip(months / 24.0, 0, 1.0) * 24.0
    reports_term = np.clip(prev_reports / 15.0, 0, 1.0) * 18.0
    recur_term = np.clip(chronic_cycles / 6.0, 0, 1.0) * 24.0
    rain_term = np.clip(rain_7d / 120.0, 0, 1.0) * 14.0
    drain_map_score = np.where(drainage == 2.0, 13.5, np.where(drainage == 1.0, 7.5, 2.2))
    pci_penalty = np.clip((100.0 - pci) / 100.0, 0, 1.0) * 10.0
    traffic_rain_interaction = (
        np.clip(traffic_pcu / 30000.0, 0, 1.0)
        * np.clip(rain_7d / 100.0, 0, 1.0)
        * (1.0 + 0.35 * drainage)
        * 9.5
    )

    noise = rng.normal(0, 2.6, n_samples)
    target = np.clip(
        age_term + reports_term + recur_term + rain_term + drain_map_score + pci_penalty + traffic_rain_interaction - 4.0 + noise,
        2.0,
        99.5,
    )

    X = np.column_stack([
        months,
        prev_reports,
        chronic_cycles,
        rain_7d,
        traffic_pcu,
        pci,
        drainage,
    ])
    return X, target


def generate_landslide_dataset(n_samples: int = 3600, seed: int = 123) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Generate Caine (1980)-anchored synthetic Himalayan slope susceptibility samples."""
    rng = np.random.default_rng(seed)

    slope_deg = rng.uniform(2.0, 62.0, n_samples)
    geo_fragility = np.clip(slope_deg * 1.15 + rng.normal(12.0, 18.0, n_samples), 5.0, 98.0)
    rain_24h = rng.gamma(shape=1.9, scale=14.0, size=n_samples).clip(0, 120)
    rain_72h = np.clip(rain_24h * rng.uniform(1.4, 3.0, n_samples) + rng.normal(4, 6, n_samples), 0, 260)
    soil_moisture = np.clip(
        28.0 + 0.25 * rain_72h + 0.35 * rain_24h + rng.normal(0, 10.0, n_samples), 15.0, 99.0
    )
    blockages = rng.poisson(lam=np.clip((slope_deg - 10.0) / 10.0 + geo_fragility / 45.0, 0.1, 8.0)).clip(0, 18).astype(float)
    seismic_factor = rng.choice([0.24, 0.36], size=n_samples, p=[0.35, 0.65])

    # Stepwise + smooth steepness curve inspired by Himalayan angle of repose
    slope_term = np.where(
        slope_deg >= 50,
        24.0,
        np.where(slope_deg >= 40, 19.0, np.where(slope_deg >= 30, 12.5, 5.5)),
    ) + np.clip(slope_deg / 60.0, 0, 1.0) * 4.0
    geo_term = (geo_fragility / 100.0) * 19.0
    rain_trigger = np.clip((rain_24h / 50.0) * 0.55 + (rain_72h / 100.0) * 0.45, 0, 1.2) * 23.0
    moisture_term = (soil_moisture / 100.0) * 15.0
    hist_term = np.clip(blockages / 8.0, 0, 1.0) * 14.0

    # Non-linear Caine threshold surge when intense rain hits steep, saturated, fragile slopes
    surge = np.where(
        (slope_deg >= 38.0) & (rain_24h >= 30.0) & (soil_moisture >= 65.0),
        7.5 * (seismic_factor / 0.36),
        0.0,
    )
    noise = rng.normal(0, 2.4, n_samples)
    score = np.clip(slope_term + geo_term + rain_trigger + moisture_term + hist_term + surge - 2.0 + noise, 2.0, 99.5)

    # 0 = Low (<42), 1 = Moderate (42-69.9), 2 = High (>=70)
    labels = np.where(score >= 70.0, 2, np.where(score >= 42.0, 1, 0))

    X = np.column_stack([
        slope_deg,
        geo_fragility,
        rain_24h,
        rain_72h,
        soil_moisture,
        blockages,
        seismic_factor,
    ])
    return X, score, labels


def _importance_dict(feature_names, importances) -> Dict[str, float]:
    pairs = sorted(
        ((name, round(float(val) * 100.0, 2)) for name, val in zip(feature_names, importances)),
        key=lambda item: item[1],
        reverse=True,
    )
    return dict(pairs)


def train_all_models(output_dir: Path = MODELS_DIR) -> Dict[str, Any]:
    output_dir.mkdir(parents=True, exist_ok=True)
    trained_at = datetime.now(timezone.utc).isoformat()

    # 1. Pothole Damage Prediction Models (GB + RF Regressors)
    Xp, yp = generate_pothole_dataset()
    Xp_tr, Xp_te, yp_tr, yp_te = train_test_split(Xp, yp, test_size=0.2, random_state=42)

    pothole_gb = GradientBoostingRegressor(
        n_estimators=140, learning_rate=0.07, max_depth=4, random_state=42
    )
    pothole_gb.fit(Xp_tr, yp_tr)
    p_gb_pred = pothole_gb.predict(Xp_te)

    pothole_rf = RandomForestRegressor(
        n_estimators=120, max_depth=12, min_samples_leaf=3, random_state=42, n_jobs=-1
    )
    pothole_rf.fit(Xp_tr, yp_tr)
    p_rf_pred = pothole_rf.predict(Xp_te)

    joblib.dump(pothole_gb, output_dir / "pothole_gb_v1.joblib")
    joblib.dump(pothole_rf, output_dir / "pothole_rf_v1.joblib")

    # 2. Landslide Susceptibility Models (GB Regressor + RF Classifier)
    Xl, yl_score, yl_cls = generate_landslide_dataset()
    Xl_tr, Xl_te, yls_tr, yls_te, ylc_tr, ylc_te = train_test_split(
        Xl, yl_score, yl_cls, test_size=0.2, random_state=123, stratify=yl_cls
    )

    landslide_gb = GradientBoostingRegressor(
        n_estimators=150, learning_rate=0.07, max_depth=4, random_state=123
    )
    landslide_gb.fit(Xl_tr, yls_tr)
    l_gb_pred = landslide_gb.predict(Xl_te)

    landslide_rf = RandomForestClassifier(
        n_estimators=140, max_depth=12, min_samples_leaf=2, random_state=123, n_jobs=-1
    )
    landslide_rf.fit(Xl_tr, ylc_tr)
    l_rf_pred = landslide_rf.predict(Xl_te)

    joblib.dump(landslide_gb, output_dir / "landslide_gb_v1.joblib")
    joblib.dump(landslide_rf, output_dir / "landslide_rf_v1.joblib")

    registry = {
        "trained_at": trained_at,
        "dataset_type": "SYNTHETIC_PHYSICS_CALIBRATED_DEMO",
        "disclaimer": (
            "Models are trained on reproducible physics-anchored synthetic data (AASHTO/IRC fatigue "
            "& Caine 1980 rainfall thresholds). Holdout metrics reflect fit to the synthetic generator, "
            "not certified real-world field accuracy. Always verify with PWD/JKDMA/BRO engineers."
        ),
        "models": {
            "pothole_gradient_boosting": {
                "file": "pothole_gb_v1.joblib",
                "task": "pothole",
                "algorithm": "GradientBoostingRegressor (scikit-learn)",
                "samples_total": int(len(Xp)),
                "samples_test": int(len(Xp_te)),
                "features": POTHOLE_FEATURE_COLUMNS,
                "metrics": {
                    "r2": round(float(r2_score(yp_te, p_gb_pred)), 4),
                    "mae": round(float(mean_absolute_error(yp_te, p_gb_pred)), 2),
                    "rmse": round(float(root_mean_squared_error(yp_te, p_gb_pred)), 2),
                },
                "feature_importances_pct": _importance_dict(POTHOLE_FEATURE_COLUMNS, pothole_gb.feature_importances_),
            },
            "pothole_random_forest": {
                "file": "pothole_rf_v1.joblib",
                "task": "pothole",
                "algorithm": "RandomForestRegressor (scikit-learn)",
                "samples_total": int(len(Xp)),
                "samples_test": int(len(Xp_te)),
                "features": POTHOLE_FEATURE_COLUMNS,
                "metrics": {
                    "r2": round(float(r2_score(yp_te, p_rf_pred)), 4),
                    "mae": round(float(mean_absolute_error(yp_te, p_rf_pred)), 2),
                    "rmse": round(float(root_mean_squared_error(yp_te, p_rf_pred)), 2),
                },
                "feature_importances_pct": _importance_dict(POTHOLE_FEATURE_COLUMNS, pothole_rf.feature_importances_),
            },
            "landslide_gradient_boosting": {
                "file": "landslide_gb_v1.joblib",
                "task": "landslide",
                "algorithm": "GradientBoostingRegressor (scikit-learn)",
                "samples_total": int(len(Xl)),
                "samples_test": int(len(Xl_te)),
                "features": LANDSLIDE_FEATURE_COLUMNS,
                "metrics": {
                    "r2": round(float(r2_score(yls_te, l_gb_pred)), 4),
                    "mae": round(float(mean_absolute_error(yls_te, l_gb_pred)), 2),
                    "rmse": round(float(root_mean_squared_error(yls_te, l_gb_pred)), 2),
                },
                "feature_importances_pct": _importance_dict(LANDSLIDE_FEATURE_COLUMNS, landslide_gb.feature_importances_),
            },
            "landslide_random_forest": {
                "file": "landslide_rf_v1.joblib",
                "task": "landslide",
                "algorithm": "RandomForestClassifier (scikit-learn)",
                "classes": ["Low", "Moderate", "High"],
                "samples_total": int(len(Xl)),
                "samples_test": int(len(Xl_te)),
                "features": LANDSLIDE_FEATURE_COLUMNS,
                "metrics": {
                    "accuracy": round(float(accuracy_score(ylc_te, l_rf_pred)), 4),
                    "macro_f1": round(float(f1_score(ylc_te, l_rf_pred, average="macro")), 4),
                },
                "feature_importances_pct": _importance_dict(LANDSLIDE_FEATURE_COLUMNS, landslide_rf.feature_importances_),
            },
        },
    }

    (output_dir / "model_registry.json").write_text(json.dumps(registry, indent=2), encoding="utf-8")
    return registry


if __name__ == "__main__":
    summary = train_all_models()
    print(f"Trained and saved {len(summary['models'])} models to {MODELS_DIR}:")
    for name, info in summary["models"].items():
        print(f"  - {name}: {info['algorithm']} | metrics={info['metrics']}")
