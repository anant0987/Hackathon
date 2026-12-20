"""
Unit & Integration Tests for CivicPulse J&K Risk Engine & ML Pipeline
"""

import sys
sys.dont_write_bytecode = True

import unittest
from datetime import datetime
import os

# Add parent directory to path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from risk_engine import RiskEngine
from ml_model_bridge import RoadRiskMLBridge

class TestRiskEngine(unittest.TestCase):
    def setUp(self):
        self.engine = RiskEngine()
        self.bridge = RoadRiskMLBridge()

    def test_pothole_risk_high_segment(self):
        """Test that a heavily worn road segment with repeat failures yields High Risk"""
        high_risk_segment = {
            "id": "SEG-TEST-001",
            "name": "NH-44 Sinking Stretch",
            "last_repair_date": "2023-01-01",  # > 40 months ago
            "previous_pothole_reports_count": 22,
            "repeated_damage_count": 6,
            "rainfall_7d_mm": 95.0,
            "drainage_condition": "Poor"
        }
        result = self.engine.evaluate_pothole_risk(high_risk_segment)
        self.assertGreaterEqual(result["score"], 70.0)
        self.assertEqual(result["category"], "High")
        self.assertTrue(result["is_recurrence_hotspot"])
        self.assertIn("P1", result["priority"])
        self.assertEqual(result["model_type"], "RULE_BASED_DEMO_ASSESSMENT")
        self.assertEqual(len(result["factors"]), 5)

    def test_pothole_risk_low_segment(self):
        """Test that a freshly resurfaced road with good drainage yields Low Risk"""
        low_risk_segment = {
            "id": "SEG-TEST-002",
            "name": "Smooth Valley Bypass",
            "last_repair_date": "2026-08-01",  # ~2 months ago
            "previous_pothole_reports_count": 1,
            "repeated_damage_count": 0,
            "rainfall_7d_mm": 10.0,
            "drainage_condition": "Good"
        }
        result = self.engine.evaluate_pothole_risk(low_risk_segment)
        self.assertLess(result["score"], 40.0)
        self.assertEqual(result["category"], "Low")
        self.assertFalse(result["is_recurrence_hotspot"])
        self.assertIn("P3", result["priority"])

    def test_landslide_susceptibility_high_corridor(self):
        """Test that steep mountain slope + high rainfall + fragile shale triggers High Risk"""
        steep_corridor = {
            "id": "SEG-TEST-003",
            "name": "Panthyal Rockfall Corridor",
            "slope_angle": 52.0,
            "geological_susceptibility_rating": 90,
            "rainfall_24h_mm": 45.0,
            "rainfall_7d_mm": 110.0,
            "soil_moisture_idx": 88,
            "previous_road_blockages": 10,
            "geological_formation": "Fractured Ramban Shale"
        }
        result = self.engine.evaluate_landslide_risk(steep_corridor)
        self.assertGreaterEqual(result["score"], 70.0)
        self.assertEqual(result["category"], "High")
        self.assertIn("Immediate", result["inspection_urgency"])
        self.assertIn("Susceptibility assessment", result["model_disclaimer"])
        self.assertEqual(len(result["factors"]), 5)

    def test_landslide_low_risk_flat_terrain(self):
        """Test that flat urban terrain has Low landslide hazard"""
        flat_segment = {
            "id": "SEG-TEST-004",
            "name": "Urban Flat Avenue",
            "slope_angle": 3.0,
            "geological_susceptibility_rating": 10,
            "rainfall_24h_mm": 5.0,
            "rainfall_7d_mm": 15.0,
            "soil_moisture_idx": 40,
            "previous_road_blockages": 0,
            "geological_formation": "Alluvial Terrace"
        }
        result = self.engine.evaluate_landslide_risk(flat_segment)
        self.assertLess(result["score"], 42.0)
        self.assertEqual(result["category"], "Low")

    def test_ml_bridge_feature_schema(self):
        """Test that ML bridge extracts valid numerical feature vector"""
        segment = {
            "months_since_repair": 14,
            "previous_pothole_reports_count": 8,
            "repeated_damage_count": 2,
            "rainfall_7d_mm": 35.0,
            "traffic_load_pcu": 15000,
            "pci_score": 55,
            "drainage_condition": "Moderate",
            "slope_angle": 38.0,
            "geological_susceptibility_rating": 70,
            "rainfall_24h_mm": 18.0,
            "soil_moisture_idx": 65,
            "previous_road_blockages": 4
        }
        p_features = self.bridge.extract_pothole_features(segment)
        self.assertIn("months_since_last_repair", p_features)
        self.assertEqual(p_features["months_since_last_repair"], 14.0)
        self.assertEqual(p_features["drainage_quality_encoded"], 1.0)

        l_features = self.bridge.extract_landslide_features(segment)
        self.assertEqual(l_features["slope_gradient_degrees"], 38.0)
        self.assertEqual(l_features["seismic_zone_factor"], 0.36)

if __name__ == '__main__':
    unittest.main()
