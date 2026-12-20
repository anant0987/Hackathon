/**
 * CivicPulse J&K - Frontend Risk Engine (Transparent Heuristic Assessment)
 * ----------------------------------------------------------------------
 * Matches Python `risk_engine.py` exactly.
 * Calculates:
 * 1. Pothole Damage Risk (0-100) & Factor Contributions
 * 2. Landslide Susceptibility & Trigger Score (0-100) & Factor Contributions
 * 3. Inspection Priority Assignment (P1 Urgent, P2 Scheduled, P3 Routine)
 * 4. Chronic Recurrence Hotspot Detection
 */

class CivicRiskEngine {
  constructor() {
    this.POTHOLE_WEIGHTS = {
      time_since_repair: 0.25,
      historical_reports: 0.20,
      recurrence_history: 0.25,
      rainfall_impact: 0.15,
      surface_drainage: 0.15
    };

    this.LANDSLIDE_WEIGHTS = {
      terrain_slope: 0.25,
      geological_fragility: 0.20,
      rainfall_threshold: 0.25,
      soil_moisture: 0.15,
      blockage_history: 0.15
    };
  }

  calculateMonthsSince(dateStr) {
    if (!dateStr) return 12;
    const repairDate = new Date(dateStr);
    const now = new Date(2026, 9, 18); // Simulated baseline date Oct 2026
    const diffMonths = (now.getFullYear() - repairDate.getFullYear()) * 12 + (now.getMonth() - repairDate.getMonth());
    return Math.max(0, diffMonths);
  }

  evaluatePotholeRisk(segment, weatherMultiplier = 1.0) {
    const monthsElapsed = this.calculateMonthsSince(segment.last_repair_date);
    
    // 1. Time since repair score (0-100)
    const repairAgeScore = Math.min(100, (monthsElapsed / 24.0) * 100);

    // 2. Historical citizen/inspector report density (0-100)
    const reportsScore = Math.min(100, ((segment.previous_pothole_reports_count || 0) / 15.0) * 100);

    // 3. Chronic recurrence score (0-100)
    const repeatedCount = segment.repeated_damage_count || 0;
    const recurrenceScore = Math.min(100, (repeatedCount / 6.0) * 100);

    // 4. Rainfall impact score (0-100) with dynamic weather scenario multiplier
    const effectiveRain = (segment.rainfall_7d_mm || 20.0) * weatherMultiplier;
    const rainScore = Math.min(100, (effectiveRain / 120.0) * 100);

    // 5. Drainage & surface condition score (0-100)
    const drainage = (segment.drainage_condition || "Moderate").toLowerCase();
    let drainageScore = 50;
    if (drainage === "poor") drainageScore = 90;
    else if (drainage === "good") drainageScore = 15;

    // Composite Weighted Score
    let compositeScore = 
      repairAgeScore * this.POTHOLE_WEIGHTS.time_since_repair +
      reportsScore * this.POTHOLE_WEIGHTS.historical_reports +
      recurrenceScore * this.POTHOLE_WEIGHTS.recurrence_history +
      rainScore * this.POTHOLE_WEIGHTS.rainfall_impact +
      drainageScore * this.POTHOLE_WEIGHTS.surface_drainage;

    compositeScore = Math.round(compositeScore * 10) / 10;

    let category = "Low";
    let priority = "P3 - Routine Monitoring";
    let badgeColor = "bg-emerald-500/10 text-emerald-600 border-emerald-500/20";
    let colorHex = "#10b981";

    if (compositeScore >= 70) {
      category = "High";
      priority = "P1 - Urgent Inspection (Within 24-48h)";
      badgeColor = "bg-rose-500/10 text-rose-600 border-rose-500/20";
      colorHex = "#ef4444";
    } else if (compositeScore >= 40) {
      category = "Moderate";
      priority = "P2 - Scheduled Inspection (Within 7 Days)";
      badgeColor = "bg-amber-500/10 text-amber-600 border-amber-500/20";
      colorHex = "#f59e0b";
    }

    const isRecurrenceHotspot = repeatedCount >= 3;

    const factors = [
      {
        name: "Time Elapsed Since Last Repair",
        weight: "25%",
        contribution: Math.round((repairAgeScore * this.POTHOLE_WEIGHTS.time_since_repair / compositeScore) * 100) || 0,
        rawValue: `${monthsElapsed} months ago (${segment.last_repair_date})`,
        status: monthsElapsed > 18 ? "Critical" : (monthsElapsed > 10 ? "Moderate" : "Normal"),
        detail: "Bitumen binder oxidation and loss of cohesive strength over freeze-thaw cycles."
      },
      {
        name: "Chronic Repeat Damage History",
        weight: "25%",
        contribution: Math.round((recurrenceScore * this.POTHOLE_WEIGHTS.recurrence_history / compositeScore) * 100) || 0,
        rawValue: `${repeatedCount} recurring repair cycles`,
        status: repeatedCount >= 4 ? "Critical" : (repeatedCount >= 2 ? "Moderate" : "Normal"),
        detail: "Sub-base compaction deficit causing repeated surfacing failure at this chainage."
      },
      {
        name: "Prior Verified Citizen Reports",
        weight: "20%",
        contribution: Math.round((reportsScore * this.POTHOLE_WEIGHTS.historical_reports / compositeScore) * 100) || 0,
        rawValue: `${segment.previous_pothole_reports_count || 0} logged complaints`,
        status: (segment.previous_pothole_reports_count || 0) > 10 ? "Critical" : "Moderate",
        detail: "Verified reports submitted by motorists, taxi unions, and route inspectors."
      },
      {
        name: "7-Day Cumulative Precipitation",
        weight: "15%",
        contribution: Math.round((rainScore * this.POTHOLE_WEIGHTS.rainfall_impact / compositeScore) * 100) || 0,
        rawValue: `${effectiveRain.toFixed(1)} mm rainfall`,
        status: effectiveRain > 75 ? "Critical" : (effectiveRain > 40 ? "Moderate" : "Normal"),
        detail: "Water intrusion into micro-fissures strips asphalt binder under wheel pressure."
      },
      {
        name: "Roadside Drainage Quality",
        weight: "15%",
        contribution: Math.round((drainageScore * this.POTHOLE_WEIGHTS.surface_drainage / compositeScore) * 100) || 0,
        rawValue: `${segment.drainage_condition || "Moderate"} Drainage`,
        status: drainage === "poor" ? "Critical" : (drainage === "moderate" ? "Moderate" : "Normal"),
        detail: "Shoulder water ponding accelerates sub-grade saturation and asphalt peeling."
      }
    ];

    return {
      score: compositeScore,
      category,
      priority,
      badgeColor,
      colorHex,
      isRecurrenceHotspot,
      monthsElapsed,
      factors,
      recommendedAction: category === "High" 
        ? "Deploy Quick Response Road Crew for deep milling, sub-base re-compaction, and hot-mix patching."
        : (category === "Moderate"
          ? "Schedule mobile pothole inspection van with laser profilometer for shoulder leveling."
          : "Maintain standard bi-weekly highway patrol observation."),
      modelNotice: "DEMO / SIMULATED RISK ASSESSMENT (Transparent Rule-based Heuristic)"
    };
  }

  evaluateLandslideRisk(segment, weatherMultiplier = 1.0) {
    // 1. Slope Gradient Score (0-100)
    const slope = segment.slope_angle || 30.0;
    let slopeScore = 25;
    if (slope >= 50) slopeScore = 95;
    else if (slope >= 40) slopeScore = 75;
    else if (slope >= 30) slopeScore = 50;

    // 2. Geological Fragility Score (0-100)
    const geoScore = Math.min(100, Math.max(0, segment.geological_susceptibility_rating || 50));

    // 3. Rainfall Trigger Index (0-100)
    const rain24 = (segment.rainfall_24h_mm || 10.0) * weatherMultiplier;
    const rain72 = ((segment.rainfall_7d_mm || 30.0) * 0.65) * weatherMultiplier;
    const rainScore = Math.min(100, (rain24 / 50.0) * 55 + (rain72 / 100.0) * 45);

    // 4. Soil Moisture Index (0-100) scaled consistently with Python RiskEngine
    const rawMoisture = segment.soil_moisture_idx || 50;
    const moistureScale = weatherMultiplier > 1.0 ? 1.15 : (0.65 + 0.35 * weatherMultiplier);
    const moisture = Math.min(100, Math.max(0, rawMoisture * moistureScale));
    const moistureScore = moisture;

    // 5. Blockage History (0-100)
    const blockages = segment.previous_road_blockages || 0;
    const historyScore = Math.min(100, (blockages / 8.0) * 100);

    // Composite Weighted Score
    let compositeScore = 
      slopeScore * this.LANDSLIDE_WEIGHTS.terrain_slope +
      geoScore * this.LANDSLIDE_WEIGHTS.geological_fragility +
      rainScore * this.LANDSLIDE_WEIGHTS.rainfall_threshold +
      moistureScore * this.LANDSLIDE_WEIGHTS.soil_moisture +
      historyScore * this.LANDSLIDE_WEIGHTS.blockage_history;

    compositeScore = Math.round(compositeScore * 10) / 10;

    let category = "Low";
    let inspectionUrgency = "Standard Corridor Slope Monitoring";
    let badgeColor = "bg-emerald-500/10 text-emerald-600 border-emerald-500/20";
    let colorHex = "#10b981";

    if (compositeScore >= 70) {
      category = "High";
      inspectionUrgency = "Immediate Geotechnical Inspection & Pre-positioning of Heavy Earthmovers";
      badgeColor = "bg-rose-500/10 text-rose-600 border-rose-500/20";
      colorHex = "#ef4444";
    } else if (compositeScore >= 42) {
      category = "Moderate";
      inspectionUrgency = "Field Geologist Survey & Rock-Trap Netting Verification within 48 Hours";
      badgeColor = "bg-amber-500/10 text-amber-600 border-amber-500/20";
      colorHex = "#f59e0b";
    }

    const factors = [
      {
        name: "Rainfall Infiltration & Trigger Threshold",
        weight: "25%",
        contribution: Math.round((rainScore * this.LANDSLIDE_WEIGHTS.rainfall_threshold / compositeScore) * 100) || 0,
        rawValue: `${rain24.toFixed(1)} mm (24h) / ${rain72.toFixed(1)} mm (72h)`,
        status: rain24 > 35 ? "Critical" : (rain24 > 15 ? "Moderate" : "Normal"),
        detail: "Build-up of pore water pressure along shear planes destabilizing weathered rock mass."
      },
      {
        name: "Terrain Slope Gradient",
        weight: "25%",
        contribution: Math.round((slopeScore * this.LANDSLIDE_WEIGHTS.terrain_slope / compositeScore) * 100) || 0,
        rawValue: `${slope}° Slope Angle`,
        status: slope >= 42 ? "Critical" : (slope >= 32 ? "Moderate" : "Normal"),
        detail: "Over-steepened road cut slopes exceeding natural angle of repose in fragile formations."
      },
      {
        name: "Geological Lithology & Fragility",
        weight: "20%",
        contribution: Math.round((geoScore * this.LANDSLIDE_WEIGHTS.geological_fragility / compositeScore) * 100) || 0,
        rawValue: segment.geological_formation || "Fractured Shale",
        status: geoScore > 75 ? "Critical" : (geoScore > 40 ? "Moderate" : "Normal"),
        detail: "Crushed, folded, and sheared lithology susceptible to sliding and wedge failures."
      },
      {
        name: "Soil Moisture Saturation Index",
        weight: "15%",
        contribution: Math.round((moistureScore * this.LANDSLIDE_WEIGHTS.soil_moisture / compositeScore) * 100) || 0,
        rawValue: `${Math.round(moisture)}% Moisture Saturation`,
        status: moisture >= 75 ? "Critical" : (moisture >= 55 ? "Moderate" : "Normal"),
        detail: "High antecedent soil saturation reduces internal shear strength and cohesive resistance."
      },
      {
        name: "Historical Blockage & Slide Frequency",
        weight: "15%",
        contribution: Math.round((historyScore * this.LANDSLIDE_WEIGHTS.blockage_history / compositeScore) * 100) || 0,
        rawValue: `${blockages} previous slide/blockage events`,
        status: blockages >= 4 ? "Critical" : (blockages >= 2 ? "Moderate" : "Normal"),
        detail: "Documented history of repeated debris flows and shooting stone blockages in highway logs."
      }
    ];

    return {
      score: compositeScore,
      category,
      inspectionUrgency,
      badgeColor,
      colorHex,
      slope,
      rain24,
      rain72,
      moisture: Math.round(moisture),
      factors,
      recommendedAction: category === "High"
        ? "Issue temporary heavy-vehicle halt advisory, pre-position JCB excavators at chainage, and deploy slope watchers."
        : (category === "Moderate"
          ? "Inspect roadside wire-mesh catchment nets, clear uphill culvert debris, and maintain patrol alert."
          : "Maintain normal highway traffic transit with digital variable-message caution signs."),
      officialAlertReference: segment.official_alert_reference,
      modelNotice: "DEMO DATA & SUSCEPTIBILITY ASSESSMENT (Heuristic Mountain Model - Not an exact time forecast)"
    };
  }
}

window.CivicRiskEngine = CivicRiskEngine;
