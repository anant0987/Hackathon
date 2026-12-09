/**
 * CivicPulse J&K - Core Shared Database & Incident Store
 * ----------------------------------------------------
 * IMPORTANT HACKATHON DISCLAIMER:
 * All incident records, telemetry, road condition assessments, and alerts 
 * contained herein are DEMO / SIMULATED DATASETS designed to demonstrate
 * the functionality of the CivicPulse J&K prototype.
 * None of these alerts represent official government emergency broadcasts.
 */

window.CIVIC_DATA = {
  metadata: {
    state: "Jammu & Kashmir (UT)",
    nodal_departments: [
      "Public Works Department (R&B)",
      "J&K Disaster Management Authority (JKDMA)",
      "Traffic Police Jammu & Kashmir",
      "Border Roads Organisation (Beacon / Sampark)"
    ],
    last_updated: "2026-10-18T21:15:00+05:30",
    environment_mode: "HACKATHON_PROTOTYPE_DEMO",
    weather_scenario: "MONSOON_VULNERABILITY_WINDOW" // Can be switched to 'DRY_SEASON'
  },

  // 1. Monitored Road Segments (Covers NH-44, Mughal Road, Ring Road, NH-244, etc.)
  segments: [
    {
      id: "SEG-JK-001",
      name: "NH-44: Panthyal to Khooni Nallah Stretch",
      short_name: "NH-44 Panthyal - Khooni Nallah",
      district: "Ramban",
      highway: "NH-44 (Jammu-Srinagar)",
      chainage_km: "KM 148.5 - KM 154.2",
      length_km: 5.7,
      terrain_type: "Steep Mountain Gorge",
      coordinates: [
        [33.2450, 75.2280],
        [33.2510, 75.2340],
        [33.2580, 75.2420],
        [33.2650, 75.2490],
        [33.2720, 75.2550]
      ],
      center: [33.2580, 75.2420],
      slope_angle: 51.5, // High slope gradient
      geological_formation: "Highly Fractured Ramban Shale & Crushed Siltstone",
      geological_susceptibility_rating: 88, // 0 - 100
      soil_moisture_idx: 84, // %
      pavement_type: "Dense Bituminous Macadam (DBM)",
      pci_score: 38, // Poor Pavement Condition Index
      last_repair_date: "2024-04-10",
      repair_contractor: "NHAI / Project Beacon",
      repair_type: "Emergency Cold Mix Patching & Rock Shed Maintenance",
      traffic_load_pcu: 16500, // Heavy freight trucks
      drainage_condition: "Poor",
      previous_pothole_reports_count: 14,
      repeated_damage_count: 5, // Chronic recurrence hotspot
      is_recurrence_hotspot: true,
      previous_road_blockages: 9,
      rainfall_24h_mm: 36.4,
      rainfall_7d_mm: 98.2,
      official_alert_reference: "JKDMA Orange Advisory #JK-2026-441 / IMD Banihal AWS",
      inspection_priority_level: "P1",
      history_timeline: [
        { date: "2026-09-28", type: "Landslide", event: "Shooting stone slide triggered 4.5h highway closure at Khooni Nallah.", volume_m3: 380, source: "J&K Traffic Police Log" },
        { date: "2026-08-14", type: "Pothole Cluster", event: "Sub-base crater breakout (1.2m diameter) after torrential downpour.", source: "Citizen Report #JK-1042" },
        { date: "2026-06-20", type: "Repair", event: "Temporary cold-asphalt infill and stone masonry toe wall repair by Beacon.", source: "PWD R&B Work Order #412" },
        { date: "2026-03-12", type: "Landslide", event: "Debris flow from upper scree slope following winter snowmelt.", source: "NHAI Control Room" }
      ],
      recent_repairs: [
        { date: "2024-04-10", type: "Emergency Patching", contractor: "Beacon Engineering", cost_inr: "₹ 14.5 Lakhs", status_audit: "Premature failure observed in 3 months" },
        { date: "2023-09-05", type: "Steel Catch Netting", contractor: "Geotech Infrasol", cost_inr: "₹ 48.0 Lakhs", status_audit: "Functional, secondary debris retention" }
      ],
      rainfall_7d_series: [12.0, 8.5, 15.2, 22.0, 18.1, 26.0, 36.4]
    },

    {
      id: "SEG-JK-002",
      name: "NH-44: Cafeteria Morh to Mehar Sinking Zone",
      short_name: "NH-44 Cafeteria Morh - Mehar",
      district: "Ramban",
      highway: "NH-44 (Jammu-Srinagar)",
      chainage_km: "KM 142.0 - KM 146.3",
      length_km: 4.3,
      terrain_type: "Active Sinking Slump",
      coordinates: [
        [33.2280, 75.2150],
        [33.2340, 75.2210],
        [33.2390, 75.2280],
        [33.2430, 75.2340]
      ],
      center: [33.2360, 75.2250],
      slope_angle: 44.0,
      geological_formation: "Sheared Silt-Clay Bed with High Hydro-Plasticity",
      geological_susceptibility_rating: 92,
      soil_moisture_idx: 89,
      pavement_type: "Flexible Asphalt Surface",
      pci_score: 32,
      last_repair_date: "2024-07-22",
      repair_contractor: "Ramban PWD Division",
      repair_type: "Graded Aggregate Overlay & Drainage Cut",
      traffic_load_pcu: 17200,
      drainage_condition: "Poor",
      previous_pothole_reports_count: 19,
      repeated_damage_count: 6,
      is_recurrence_hotspot: true,
      previous_road_blockages: 11,
      rainfall_24h_mm: 31.0,
      rainfall_7d_mm: 92.5,
      official_alert_reference: "JKDMA Red Warning Bulletin / GSI Landslide Inventory",
      inspection_priority_level: "P1",
      history_timeline: [
        { date: "2026-10-02", type: "Subsidence", event: "Road surface sank 35cm overnight due to groundwater saturation.", source: "Highway Patrol Report" },
        { date: "2026-08-30", type: "Blockage", event: "Mud slurry accumulation blocked single tube for 8 hours.", source: "Traffic Police J&K" },
        { date: "2026-07-22", type: "Repair", event: "Leveling with dry lean concrete and 50mm bitumen binder course.", source: "PWD Contractor Log" }
      ],
      recent_repairs: [
        { date: "2024-07-22", type: "Bituminous Overlay", contractor: "J&K R&B Sub-Division", cost_inr: "₹ 21.0 Lakhs", status_audit: "Subsidence recurred at KM 143.8" }
      ],
      rainfall_7d_series: [10.5, 9.0, 14.0, 18.5, 17.0, 22.5, 31.0]
    },

    {
      id: "SEG-JK-003",
      name: "Mughal Road: Peer Ki Gali to Bafliaz Sector",
      short_name: "Mughal Road: Peer Ki Gali",
      district: "Poonch",
      highway: "Mughal Road (Shopian-Poonch Corridor)",
      chainage_km: "KM 38.0 - KM 47.5",
      length_km: 9.5,
      terrain_type: "Alpine High Mountain Pass (Elevation 3,485m)",
      coordinates: [
        [33.6200, 74.5100],
        [33.6310, 74.5350],
        [33.6400, 74.5600],
        [33.6480, 74.5850]
      ],
      center: [33.6350, 74.5480],
      slope_angle: 46.0,
      geological_formation: "Panjal Traps & Jointed Volcanic Agglomerate",
      geological_susceptibility_rating: 68,
      soil_moisture_idx: 72,
      pavement_type: "Bituminous Macadam with Anti-Freeze Sealer",
      pci_score: 52,
      last_repair_date: "2024-05-18",
      repair_contractor: "Mughal Road Project Division",
      repair_type: "Premix Carpet & Culvert Desilting",
      traffic_load_pcu: 4800,
      drainage_condition: "Moderate",
      previous_pothole_reports_count: 9,
      repeated_damage_count: 3,
      is_recurrence_hotspot: true,
      previous_road_blockages: 5,
      rainfall_24h_mm: 19.5,
      rainfall_7d_mm: 58.0,
      official_alert_reference: "District Magistrate Poonch Snow/Slip Advisory",
      inspection_priority_level: "P2",
      history_timeline: [
        { date: "2026-09-18", type: "Rockfall", event: "Boulders rolled down near Poshana checkpost, clearance took 3h.", source: "Mughal Road Taskforce" },
        { date: "2026-07-04", type: "Pothole", event: "Frost heave pothole cluster near Peer Pass summit.", source: "Citizen Report #JK-1077" }
      ],
      recent_repairs: [
        { date: "2024-05-18", type: "Premix Carpet Repair", contractor: "JK PWD (R&B)", cost_inr: "₹ 34.0 Lakhs", status_audit: "Satisfactory with minor edge spalling" }
      ],
      rainfall_7d_series: [4.0, 6.2, 8.0, 11.5, 9.8, 14.0, 19.5]
    },

    {
      id: "SEG-JK-004",
      name: "Srinagar Arterial: Pantha Chowk to Nowgam Bypass",
      short_name: "Srinagar Bypass: Pantha Chowk - Nowgam",
      district: "Srinagar",
      highway: "NH-44 Urban Bypass / Ring Corridor",
      chainage_km: "KM 278.0 - KM 283.4",
      length_km: 5.4,
      terrain_type: "Urban Flat Valley / High Traffic Corridor",
      coordinates: [
        [34.0320, 74.8510],
        [34.0380, 74.8350],
        [34.0430, 74.8190],
        [34.0490, 74.8020]
      ],
      center: [34.0400, 74.8260],
      slope_angle: 3.5, // Flat urban road
      geological_formation: "Karewa Lacustrine Alluvium (Stable Bedrock)",
      geological_susceptibility_rating: 12, // Extremely low landslide risk
      soil_moisture_idx: 64,
      pavement_type: "Bituminous Concrete (BC)",
      pci_score: 41, // Damaged surface with potholes
      last_repair_date: "2023-08-15", // ~38 months ago! High wear
      repair_contractor: "Srinagar Development Authority (SDA) / PWD R&B",
      repair_type: "Dense Bituminous Overlay",
      traffic_load_pcu: 32000, // Very heavy multi-axle & passenger vehicles
      drainage_condition: "Poor", // Blocked city drains create ponding
      previous_pothole_reports_count: 24, // High citizen reports
      repeated_damage_count: 7, // Chronic recurrence hotspot
      is_recurrence_hotspot: true,
      previous_road_blockages: 0,
      rainfall_24h_mm: 14.0,
      rainfall_7d_mm: 42.0,
      official_alert_reference: "Srinagar Municipal Corporation Road Maintenance Notice",
      inspection_priority_level: "P1",
      history_timeline: [
        { date: "2026-10-10", type: "Pothole Cluster", event: "Multiple edge craters reported near Nowgam Railway station crossing.", source: "Citizen Report #JK-1089" },
        { date: "2026-09-02", type: "Ponding", event: "Water stagnation 20cm deep during brief storm caused asphalt peeling.", source: "SMC Traffic Division" },
        { date: "2023-08-15", type: "Resurfacing", event: "Full 40mm BC overlay completed.", source: "Contractor Completion Cert" }
      ],
      recent_repairs: [
        { date: "2023-08-15", type: "Dense Bituminous Overlay", contractor: "Valley Infra Works", cost_inr: "₹ 82.0 Lakhs", status_audit: "Severely degraded, sub-base rutting" }
      ],
      rainfall_7d_series: [3.0, 5.0, 6.0, 8.5, 7.5, 9.0, 14.0]
    },

    {
      id: "SEG-JK-005",
      name: "NH-244: Batote to Assar Gorge Corridor",
      short_name: "NH-244 Batote - Assar",
      district: "Doda",
      highway: "NH-244 (Batote-Kishtwar Highway)",
      chainage_km: "KM 12.0 - KM 21.0",
      length_km: 9.0,
      terrain_type: "River Canyon Slopes (Chenab Basin)",
      coordinates: [
        [33.1250, 75.3400],
        [33.1360, 75.3650],
        [33.1480, 75.3900],
        [33.1590, 75.4150]
      ],
      center: [33.1420, 75.3780],
      slope_angle: 48.0,
      geological_formation: "Weathered Quartzite-Mica Schist & Gneiss",
      geological_susceptibility_rating: 81,
      soil_moisture_idx: 76,
      pavement_type: "Bituminous Macadam",
      pci_score: 56,
      last_repair_date: "2024-02-14",
      repair_contractor: "NHIDCL Project Unit Doda",
      repair_type: "Gabion Retaining Wall & Shoulder Patching",
      traffic_load_pcu: 6200,
      drainage_condition: "Moderate",
      previous_pothole_reports_count: 8,
      repeated_damage_count: 2,
      is_recurrence_hotspot: false,
      previous_road_blockages: 6,
      rainfall_24h_mm: 24.5,
      rainfall_7d_mm: 71.0,
      official_alert_reference: "DC Doda Monsoon Travel Advisory #DOD-88",
      inspection_priority_level: "P2",
      history_timeline: [
        { date: "2026-08-22", type: "Landslide", event: "Minor slip near Khellani tunnel approach, one-way traffic regulated.", source: "J&K Traffic Police" },
        { date: "2026-05-11", type: "Pothole", event: "Patching carried out on 3km distressed section.", source: "PWD Sub-Division" }
      ],
      recent_repairs: [
        { date: "2024-02-14", type: "Retaining Wall & Patching", contractor: "Chenab Valley Builders", cost_inr: "₹ 55.0 Lakhs", status_audit: "Retaining structures holding steady" }
      ],
      rainfall_7d_series: [8.0, 7.0, 11.0, 14.5, 12.0, 16.0, 24.5]
    },

    {
      id: "SEG-JK-006",
      name: "NH-144A: Jammu to Akhnoor (Muthi to Domana Section)",
      short_name: "Jammu-Akhnoor NH-144A (Muthi)",
      district: "Jammu",
      highway: "NH-144A (Jammu-Poonch Highway)",
      chainage_km: "KM 6.5 - KM 14.0",
      length_km: 7.5,
      terrain_type: "Plains / Semi-Urban Artery",
      coordinates: [
        [32.7480, 74.8100],
        [32.7600, 74.7920],
        [32.7720, 74.7750],
        [32.7850, 74.7580]
      ],
      center: [32.7660, 74.7840],
      slope_angle: 2.0,
      geological_formation: "Alluvial Sandy Silt & Terrace Gravels",
      geological_susceptibility_rating: 10,
      soil_moisture_idx: 48,
      pavement_type: "Bituminous Concrete (4-Lane Expressway)",
      pci_score: 68,
      last_repair_date: "2024-09-01",
      repair_contractor: "NHIDCL / Tarmac Infra",
      repair_type: "Routine Seal Coating",
      traffic_load_pcu: 24500,
      drainage_condition: "Moderate",
      previous_pothole_reports_count: 5,
      repeated_damage_count: 1,
      is_recurrence_hotspot: false,
      previous_road_blockages: 0,
      rainfall_24h_mm: 8.0,
      rainfall_7d_mm: 22.0,
      official_alert_reference: "Jammu Smart City Traffic Command Advisory",
      inspection_priority_level: "P3",
      history_timeline: [
        { date: "2026-09-01", type: "Maintenance", event: "Routine crack sealing and thermoplast marking.", source: "NHIDCL Inspection Log" }
      ],
      recent_repairs: [
        { date: "2024-09-01", type: "Seal Coat", contractor: "Tarmac Infra", cost_inr: "₹ 18.0 Lakhs", status_audit: "Good surface smoothness" }
      ],
      rainfall_7d_series: [2.0, 1.5, 3.0, 4.5, 3.0, 5.0, 8.0]
    },

    {
      id: "SEG-JK-007",
      name: "NH-1: Srinagar to Baramulla (Pattan Stretch)",
      short_name: "NH-1 Pattan to Sangrama",
      district: "Baramulla",
      highway: "NH-1 (Srinagar-Uri Corridor)",
      chainage_km: "KM 26.0 - KM 35.0",
      length_km: 9.0,
      terrain_type: "Valley Terrace & Orchard Corridor",
      coordinates: [
        [34.1550, 74.5700],
        [34.1680, 74.5300],
        [34.1780, 74.4900],
        [34.1850, 74.4500]
      ],
      center: [34.1700, 74.5100],
      slope_angle: 5.0,
      geological_formation: "Pleistocene Karewa Silt and Clay",
      geological_susceptibility_rating: 15,
      soil_moisture_idx: 62,
      pavement_type: "Dense Bituminous Macadam",
      pci_score: 51,
      last_repair_date: "2023-11-20",
      repair_contractor: "R&B Division Baramulla",
      repair_type: "Patching & Leveling Course",
      traffic_load_pcu: 18900,
      drainage_condition: "Moderate",
      previous_pothole_reports_count: 11,
      repeated_damage_count: 3,
      is_recurrence_hotspot: true,
      previous_road_blockages: 0,
      rainfall_24h_mm: 12.0,
      rainfall_7d_mm: 38.0,
      official_alert_reference: "Baramulla District Administration Road Bulletin",
      inspection_priority_level: "P2",
      history_timeline: [
        { date: "2026-08-19", type: "Pothole", event: "Multiple depressions near Mirgund caused slow freight movement.", source: "Citizen Report #JK-1065" }
      ],
      recent_repairs: [
        { date: "2023-11-20", type: "Patch Repair", contractor: "Northern Civil Works", cost_inr: "₹ 16.5 Lakhs", status_audit: "Surface fatigue cracking appearing" }
      ],
      rainfall_7d_series: [3.5, 4.0, 5.5, 7.0, 6.0, 9.0, 12.0]
    },

    {
      id: "SEG-JK-008",
      name: "NH-44: Udhampur to Samroli Hill Climb",
      short_name: "NH-44 Udhampur - Samroli",
      district: "Udhampur",
      highway: "NH-44 (Jammu-Srinagar)",
      chainage_km: "KM 68.0 - KM 75.5",
      length_km: 7.5,
      terrain_type: "Rolling Siwalik Foothills",
      coordinates: [
        [32.9600, 75.1400],
        [32.9780, 75.1620],
        [32.9950, 75.1850],
        [33.0120, 75.2050]
      ],
      center: [32.9850, 75.1720],
      slope_angle: 34.0,
      geological_formation: "Siwalik Sandstone, Red Mudstone & Clay Shales",
      geological_susceptibility_rating: 64,
      soil_moisture_idx: 68,
      pavement_type: "Bituminous Concrete",
      pci_score: 58,
      last_repair_date: "2024-03-30",
      repair_contractor: "NHAI Project Implementation Unit Udhampur",
      repair_type: "Microsurfacing & Slope Shotcreting",
      traffic_load_pcu: 19500,
      drainage_condition: "Good",
      previous_pothole_reports_count: 7,
      repeated_damage_count: 2,
      is_recurrence_hotspot: false,
      previous_road_blockages: 3,
      rainfall_24h_mm: 18.0,
      rainfall_7d_mm: 52.0,
      official_alert_reference: "Udhampur Traffic Control Advisory",
      inspection_priority_level: "P2",
      history_timeline: [
        { date: "2026-07-15", type: "Slope Debris", event: "Mud slip cleared from shoulder within 40 minutes.", source: "NHAI Patrol" }
      ],
      recent_repairs: [
        { date: "2024-03-30", type: "Microsurfacing", contractor: "Shivalik Highway Builders", cost_inr: "₹ 42.0 Lakhs", status_audit: "Good skid resistance maintained" }
      ],
      rainfall_7d_series: [5.0, 6.0, 8.0, 10.5, 9.0, 12.0, 18.0]
    },

    {
      id: "SEG-JK-009",
      name: "KP Road: Khanabal to Mattan - Pahalgam Corridor",
      short_name: "KP Road: Khanabal - Mattan",
      district: "Anantnag",
      highway: "KP Road (Pahalgam Tourism Route)",
      chainage_km: "KM 0.0 - KM 12.0",
      length_km: 12.0,
      terrain_type: "Lidder Valley Sub-Montane",
      coordinates: [
        [33.7350, 75.1550],
        [33.7550, 75.1850],
        [33.7780, 75.2150],
        [33.8050, 75.2500]
      ],
      center: [33.7700, 75.2000],
      slope_angle: 8.0,
      geological_formation: "Fluvio-Glacial Gravel & Compact Clay",
      geological_susceptibility_rating: 18,
      soil_moisture_idx: 55,
      pavement_type: "Asphalt Concrete",
      pci_score: 74,
      last_repair_date: "2024-06-10",
      repair_contractor: "PWD R&B Anantnag Special Division",
      repair_type: "Complete Hot Mix Resurfacing",
      traffic_load_pcu: 11200,
      drainage_condition: "Good",
      previous_pothole_reports_count: 3,
      repeated_damage_count: 0,
      is_recurrence_hotspot: false,
      previous_road_blockages: 0,
      rainfall_24h_mm: 9.0,
      rainfall_7d_mm: 31.0,
      official_alert_reference: "Anantnag Tourism & District Administration Advisory",
      inspection_priority_level: "P3",
      history_timeline: [
        { date: "2024-06-10", type: "Resurfacing", event: "Amarnath Yatra preparatory road overhaul completed.", source: "PWD Notice" }
      ],
      recent_repairs: [
        { date: "2024-06-10", type: "Hot Mix Overlay", contractor: "Lidder Valley Infra", cost_inr: "₹ 62.0 Lakhs", status_audit: "Excellent condition" }
      ],
      rainfall_7d_series: [2.5, 3.0, 4.5, 6.0, 5.0, 8.0, 9.0]
    },

    {
      id: "SEG-JK-010",
      name: "NH-1: Gagangeer to Sonamarg - Zojila Foot",
      short_name: "NH-1 Gagangeer - Sonamarg",
      district: "Ganderbal",
      highway: "NH-1 (Srinagar-Leh Strategic Highway)",
      chainage_km: "KM 65.0 - KM 78.0",
      length_km: 13.0,
      terrain_type: "High Mountain Glacial Gorge (Elevation 2,750m)",
      coordinates: [
        [34.2950, 75.1800],
        [34.3080, 75.2250],
        [34.3150, 75.2650],
        [34.3120, 75.3100]
      ],
      center: [34.3090, 75.2450],
      slope_angle: 52.0,
      geological_formation: "Metasedimentary Schist, Slate & Scree Slopes",
      geological_susceptibility_rating: 86,
      soil_moisture_idx: 88,
      pavement_type: "Heavy Duty Bituminous Macadam",
      pci_score: 44,
      last_repair_date: "2024-05-02",
      repair_contractor: "BRO Project Vijayak / Beacon",
      repair_type: "Snow Clearance Restorations & Cold Patching",
      traffic_load_pcu: 7800,
      drainage_condition: "Moderate",
      previous_pothole_reports_count: 12,
      repeated_damage_count: 4,
      is_recurrence_hotspot: true,
      previous_road_blockages: 8,
      rainfall_24h_mm: 29.0,
      rainfall_7d_mm: 84.0,
      official_alert_reference: "JKDMA / BRO Strategic Route Clearance Bulletin",
      inspection_priority_level: "P1",
      history_timeline: [
        { date: "2026-09-24", type: "Mudflow", event: "Glacial stream overflow washed 60m of road shoulder near Shitkari.", source: "BRO Log" },
        { date: "2026-07-11", type: "Pothole", event: "Frost-break craters reported across high axle transit zone.", source: "Citizen Report #JK-1055" }
      ],
      recent_repairs: [
        { date: "2024-05-02", type: "Emergency Road Opening", contractor: "Project Vijayak (BRO)", cost_inr: "₹ 75.0 Lakhs", status_audit: "High ongoing rockfall hazard" }
      ],
      rainfall_7d_series: [8.5, 9.0, 12.0, 16.5, 15.0, 19.5, 29.0]
    }
  ],

  // 2. Shared Citizen Incident Records (Potholes, Landslides, Blockages, Surface Failure)
  citizen_reports: [
    {
      id: "JK-PWD-2026-1042",
      title: "Severe recurring pothole cluster near Panthyal Bridge",
      type: "Pothole / Road Damage",
      district: "Ramban",
      road_segment_id: "SEG-JK-001",
      road_name: "NH-44: Panthyal to Khooni Nallah Stretch",
      chainage: "KM 150.2",
      coordinates: [33.2550, 75.2380],
      severity: "High",
      status: "Active",
      reported_date: "2026-10-15T09:40:00+05:30",
      citizen_name: "Ghulam Mohammad Wani",
      citizen_role: "Commercial Truck Driver (J&K Goods Transport)",
      description: "Massive crater 1.4 meters wide and 18 cm deep. Water filled after recent rains. Multiple light motor vehicles had axle damage.",
      is_repeat_damage: true,
      recurrence_note: "Repaired 3 times this year, keeps breaking open due to poor sub-base drainage.",
      upvotes: 46,
      inspector_notes: "Engineers from Ramban Sub-division alerted. Recommended for priority cold-mix and subsurface drainage trench.",
      assigned_to: "Er. Tariq Ahmad (AEE, PWD Ramban)"
    },

    {
      id: "JK-PWD-2026-1043",
      title: "Active rockfall and shooting stones near Khooni Nallah",
      type: "Landslide / Rockfall",
      district: "Ramban",
      road_segment_id: "SEG-JK-001",
      road_name: "NH-44: Panthyal to Khooni Nallah Stretch",
      chainage: "KM 153.8",
      coordinates: [33.2680, 75.2510],
      severity: "High",
      status: "Under Review",
      reported_date: "2026-10-16T14:15:00+05:30",
      citizen_name: "Vikas Sharma",
      citizen_role: "Commuter / Tourist Cab Driver",
      description: "Continuous loose shale rolling down from upper cut slope. Passing vehicles facing imminent risk. Wire mesh bulging heavily.",
      is_repeat_damage: true,
      recurrence_note: "Chronic shooting stone hazard zone during moisture events.",
      upvotes: 82,
      inspector_notes: "Traffic Police advised to pause traffic during bursts. BRO Project Beacon contacted for boulder scaling.",
      assigned_to: "Er. Rameshwar Singh (Project Officer, Beacon)"
    },

    {
      id: "JK-PWD-2026-1044",
      title: "Carriage-way subsidence & deep cracking at Cafeteria Morh",
      type: "Road Subsidence",
      district: "Ramban",
      road_segment_id: "SEG-JK-002",
      road_name: "NH-44: Cafeteria Morh to Mehar Sinking Zone",
      chainage: "KM 144.1",
      coordinates: [33.2380, 75.2260],
      severity: "High",
      status: "Active",
      reported_date: "2026-10-17T11:20:00+05:30",
      citizen_name: "Abdul Rashid Dar",
      citizen_role: "Local Resident & Shopkeeper",
      description: "The road edge has sunk over 25 centimeters toward the Chenab valley slope. Asphalt shows 4-inch tension cracks.",
      is_repeat_damage: true,
      recurrence_note: "Annual sinking sector; requires deep micropiling or reinforced earth structure.",
      upvotes: 59,
      inspector_notes: "Geologist team requested. Barricades and retro-reflective delineators erected.",
      assigned_to: "Er. M. K. Raina (Executive Engineer, NHAI)"
    },

    {
      id: "JK-PWD-2026-1045",
      title: "Chronic waterlogging & asphalt disintegration at Nowgam Crossing",
      type: "Pothole / Road Damage",
      district: "Srinagar",
      road_segment_id: "SEG-JK-004",
      road_name: "Srinagar Arterial: Pantha Chowk to Nowgam Bypass",
      chainage: "KM 280.5",
      coordinates: [34.0410, 74.8250],
      severity: "High",
      status: "Active",
      reported_date: "2026-10-16T17:30:00+05:30",
      citizen_name: "Mohammad Shafi Khan",
      citizen_role: "Daily Commuter",
      description: "Clogged stormwater drain causes dirty water to submerge both lanes. Potholes hidden under muddy water causing motorcycle accidents.",
      is_repeat_damage: true,
      recurrence_note: "Recurring problem every autumn and spring rainfall.",
      upvotes: 38,
      inspector_notes: "SMC drainage pumps dispatched. Road patch work scheduled for dry window.",
      assigned_to: "Er. Bilal Ahmad (AEE, Srinagar City Division)"
    },

    {
      id: "JK-PWD-2026-1046",
      title: "Debris flow and boulder slip at Peer Ki Gali descent",
      type: "Landslide / Rockfall",
      district: "Poonch",
      road_segment_id: "SEG-JK-003",
      road_name: "Mughal Road: Peer Ki Gali to Bafliaz Sector",
      chainage: "KM 41.2",
      coordinates: [33.6330, 74.5420],
      severity: "Moderate",
      status: "Under Review",
      reported_date: "2026-10-14T08:10:00+05:30",
      citizen_name: "Sajjad Hussain",
      citizen_role: "Fruit Merchant",
      description: "Scree and small rock fragments covering the uphill lane. Narrow passage allows only one vehicle at a time.",
      is_repeat_damage: false,
      recurrence_note: "First instance after season first high altitude snowfall/rain.",
      upvotes: 21,
      inspector_notes: "JCB excavator deployed from Bafliaz base camp to clear rocks.",
      assigned_to: "Er. Javaid Iqbal (Assistant Engineer, Mughal Road)"
    },

    {
      id: "JK-PWD-2026-1047",
      title: "Longitudinal road cracking and shoulder erosion near Assar",
      type: "Road Subsidence",
      district: "Doda",
      road_segment_id: "SEG-JK-005",
      road_name: "NH-244: Batote to Assar Gorge Corridor",
      chainage: "KM 17.4",
      coordinates: [33.1450, 75.3850],
      severity: "Moderate",
      status: "Resolved",
      reported_date: "2026-10-10T12:05:00+05:30",
      citizen_name: "Rajesh Kotwal",
      citizen_role: "Bus Driver (JKSRTC)",
      description: "Valley side shoulder breaking off. Risk of outer wheel collapse on sharp turn.",
      is_repeat_damage: false,
      recurrence_note: "Addressed with stone crate gabion wall.",
      upvotes: 31,
      inspector_notes: "Work completed on 13-Oct-2026. Wire mesh gabions filled with basalt stones.",
      assigned_to: "Er. Sunil Gupta (NHIDCL Doda)"
    },

    {
      id: "JK-PWD-2026-1048",
      title: "Pothole row and surface rutting near Pattan fruit market",
      type: "Pothole / Road Damage",
      district: "Baramulla",
      road_segment_id: "SEG-JK-007",
      road_name: "NH-1: Srinagar to Baramulla (Pattan Stretch)",
      chainage: "KM 29.8",
      coordinates: [34.1650, 74.5350],
      severity: "Moderate",
      status: "Under Review",
      reported_date: "2026-10-15T15:20:00+05:30",
      citizen_name: "Farooq Ahmad Mir",
      citizen_role: "Shop Owner",
      description: "Deep potholes on the slow lane where heavy fruit trucks brake. Causes dust storm in dry hours and mud traps during rain.",
      is_repeat_damage: true,
      recurrence_note: "Repeated failure due to lack of heavy duty stone matrix asphalt.",
      upvotes: 27,
      inspector_notes: "Inspected by Baramulla R&B team. Slated for mastic asphalt patch work.",
      assigned_to: "Er. Firdous Lone (PWD Baramulla)"
    },

    {
      id: "JK-PWD-2026-1049",
      title: "Glacial stream overflow washing road shoulder at Shitkari",
      type: "Blockage & Washout",
      district: "Ganderbal",
      road_segment_id: "SEG-JK-010",
      road_name: "NH-1: Gagangeer to Sonamarg - Zojila Foot",
      chainage: "KM 71.0",
      coordinates: [34.3120, 75.2580],
      severity: "High",
      status: "Active",
      reported_date: "2026-10-17T07:45:00+05:30",
      citizen_name: "Stanzin Norbu",
      citizen_role: "Kargil Freight Transporter",
      description: "Culvert blocked with wooden logs and boulders from upper nullah. Water cutting across the main highway surface.",
      is_repeat_damage: false,
      recurrence_note: "Severe flash erosion during heavy rain spells.",
      upvotes: 64,
      inspector_notes: "BRO 122 RCC notified. Heavy dozer dispatched for culvert dredging.",
      assigned_to: "Maj. S. K. Nair (Officer Commanding, Beacon)"
    },

    {
      id: "JK-PWD-2026-1050",
      title: "Minor surface roughness near Domana Police Station",
      type: "Pothole / Road Damage",
      district: "Jammu",
      road_segment_id: "SEG-JK-006",
      road_name: "NH-144A: Jammu to Akhnoor (Muthi to Domana Section)",
      chainage: "KM 11.2",
      coordinates: [32.7700, 74.7780],
      severity: "Low",
      status: "Resolved",
      reported_date: "2026-10-11T16:00:00+05:30",
      citizen_name: "Rohit Chib",
      citizen_role: "Resident",
      description: "Shallow asphalt surface wear (approx 2cm depth) around utility manhole.",
      is_repeat_damage: false,
      recurrence_note: "Single occurrence.",
      upvotes: 7,
      inspector_notes: "Bituminous mastic patch applied on 12-Oct-2026. Smooth ride restored.",
      assigned_to: "Er. Deepak Sharma (Jammu Smart City)"
    }
  ],

  // 3. Shared Early Warning System Alerts
  warning_alerts: [
    {
      id: "ALT-JK-2026-801",
      title: "CRITICAL: Landslide & Shooting Stone Hazard at Panthyal - Khooni Nallah",
      category: "Landslide Risk",
      severity: "Critical",
      district: "Ramban",
      road_segment_id: "SEG-JK-001",
      road_name: "NH-44: Panthyal to Khooni Nallah",
      chainage: "KM 148.5 - KM 154.2",
      reported_time: "2026-10-18T18:30:00+05:30",
      status: "Active",
      is_demo_simulated: true,
      trigger_reason: "High 24h Rainfall (36.4mm) + Steep 51.5° Shale Cut Slope + High Soil Saturation (84%)",
      recommended_action: "Halt uphill heavy vehicle movement, pre-position JCB excavators at both portals, and deploy manual slope spotters.",
      official_reference: "JKDMA Orange Advisory #JK-2026-441 / Simulated AWS Feed",
      acknowledged_by: null,
      resolved_at: null,
      resolution_notes: ""
    },

    {
      id: "ALT-JK-2026-802",
      title: "HIGH: Chronic Sinking & Road Subsidence at Cafeteria Morh",
      category: "Road Subsidence & Blockage",
      severity: "High",
      district: "Ramban",
      road_segment_id: "SEG-JK-002",
      road_name: "NH-44: Cafeteria Morh to Mehar Sinking Zone",
      chainage: "KM 142.0 - KM 146.3",
      reported_time: "2026-10-18T19:15:00+05:30",
      status: "Active",
      is_demo_simulated: true,
      trigger_reason: "Cumulative 7-day precipitation (92.5mm) exceeding geotechnical shear resistance threshold of sheared silt-clay strata.",
      recommended_action: "Enforce 20 km/h speed limit, conduct emergency level survey, and prepare dry stone aggregate infill.",
      official_reference: "J&K Traffic Police Highway Control Advisory",
      acknowledged_by: "Er. M. K. Raina (Admin ACK on 18-Oct 20:10)",
      resolved_at: null,
      resolution_notes: ""
    },

    {
      id: "ALT-JK-2026-803",
      title: "HIGH: Severe Recurring Pothole Cluster & Water Ingress on Srinagar Bypass",
      category: "Pothole Hazard Cluster",
      severity: "High",
      district: "Srinagar",
      road_segment_id: "SEG-JK-004",
      road_name: "Srinagar Arterial: Pantha Chowk to Nowgam Bypass",
      chainage: "KM 278.0 - KM 283.4",
      reported_time: "2026-10-18T16:00:00+05:30",
      status: "Under Review",
      is_demo_simulated: true,
      trigger_reason: "38 Months since last major resurfacing + Chronic 7x recurrence + 32,000 daily PCU dynamic axle pounding on flooded asphalt.",
      recommended_action: "Dispatch PWD Mobile Hot-Mix Patching Unit and issue traffic caution signs for two-wheelers.",
      official_reference: "SMC Urban Traffic Safety Cell",
      acknowledged_by: "Er. Bilal Ahmad (Admin ACK on 18-Oct 17:05)",
      resolved_at: null,
      resolution_notes: ""
    },

    {
      id: "ALT-JK-2026-804",
      title: "MODERATE: Glacial Silt Washout Risk at Shitkari - Sonamarg Approach",
      category: "Flash Runoff & Slope Debris",
      severity: "Moderate",
      district: "Ganderbal",
      road_segment_id: "SEG-JK-010",
      road_name: "NH-1: Gagangeer to Sonamarg - Zojila Foot",
      chainage: "KM 65.0 - KM 78.0",
      reported_time: "2026-10-18T14:45:00+05:30",
      status: "Active",
      is_demo_simulated: true,
      trigger_reason: "Combined snowmelt runoff and 29mm precipitation causing side drain overflow.",
      recommended_action: "Clean culvert intake grates and pre-position heavy wheel loader.",
      official_reference: "BRO Beacon Sector 2 Command",
      acknowledged_by: null,
      resolved_at: null,
      resolution_notes: ""
    },

    {
      id: "ALT-JK-2026-805",
      title: "MODERATE: Rockfall Warning along Batote - Assar Canyon Corridor",
      category: "Landslide Risk",
      severity: "Moderate",
      district: "Doda",
      road_segment_id: "SEG-JK-005",
      road_name: "NH-244: Batote to Assar Gorge Corridor",
      chainage: "KM 12.0 - KM 21.0",
      reported_time: "2026-10-17T20:00:00+05:30",
      status: "Under Review",
      is_demo_simulated: true,
      trigger_reason: "Moderate rain on steep 48° weathered mica schist formation.",
      recommended_action: "Clear loose rock debris from roadside berms and inspect catch fencing.",
      official_reference: "DC Doda Disaster Control Room",
      acknowledged_by: "Er. Sunil Gupta (Admin ACK on 17-Oct 21:30)",
      resolved_at: null,
      resolution_notes: ""
    },

    {
      id: "ALT-JK-2026-806",
      title: "ADVISORY: Surface Wear & Edge Breakage on Pattan Fruit Transit Stretch",
      category: "Pothole Hazard Cluster",
      severity: "Advisory",
      district: "Baramulla",
      road_segment_id: "SEG-JK-007",
      road_name: "NH-1: Srinagar to Baramulla (Pattan Stretch)",
      chainage: "KM 26.0 - KM 35.0",
      reported_time: "2026-10-16T11:00:00+05:30",
      status: "Resolved",
      is_demo_simulated: true,
      trigger_reason: "Heavy seasonal apple truck axle loads on 35-month-old asphalt binder.",
      recommended_action: "Mastic patch work completed by Baramulla PWD team.",
      official_reference: "Baramulla R&B Divisional Notice",
      acknowledged_by: "Er. Firdous Lone",
      resolved_at: "2026-10-17T17:00:00+05:30",
      resolution_notes: "Patched with hot mastic asphalt. Ride quality certified."
    }
  ],

  // 4. Official Warning & Weather Feed References (Real verified contacts & demo telemetry)
  official_bulletins: [
    {
      agency: "IMD Meteorological Centre Srinagar",
      type: "Weather Advisory",
      summary: "Light to moderate rain with isolated heavy showers along Pir Panjal range & Banihal axis.",
      validity: "Next 48 Hours",
      status: "Official Public Bulletin",
      url: "https://mausam.imd.gov.in/srinagar/"
    },
    {
      agency: "J&K Disaster Management Authority (JKDMA)",
      type: "Landslide Susceptibility Warning",
      summary: "Low to Medium vulnerability for upper reaches of Ramban, Doda, Kishtwar, Poonch & Kupwara.",
      validity: "Valid through 19-Oct-2026",
      status: "Public Safety Advisory",
      url: "https://jkdma.jk.gov.in"
    },
    {
      agency: "Traffic Police Jammu & Kashmir",
      type: "Highway Status Bulletin",
      summary: "NH-44 movement subject to fair weather and good road condition. Verify status before travel via Traffic Control Units.",
      contacts: "TCU Ramban: 9419993745 | TCU Srinagar: 0194-2450022 | TCU Jammu: 0191-2459048",
      url: "https://traffic.jkpolice.gov.in"
    },
    {
      agency: "Geological Survey of India (GSI)",
      type: "Regional Landslide Forecast Bulletin",
      summary: "Experimental regional landslide early warning bulletin for Western Himalayas.",
      validity: "Experimental Heuristic Model",
      url: "https://www.gsi.gov.in"
    }
  ]
};
