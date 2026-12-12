/**
 * CivicPulse J&K - Main Application Logic & Controller
 * ----------------------------------------------------
 * Orchestrates:
 * - Unified Leaflet Risk Map with layer filters
 * - Dynamic Pothole Prediction calculations & table
 * - Mountain Corridor Landslide Susceptibility & Charts
 * - Early Warning Alert Lifecycle (Acknowledge / Resolve)
 * - Citizen Grievance Submissions & Ticket Tracking
 * - Weather Scenario Simulator (Monsoon vs Dry Season)
 */

let riskEngine;
let unifiedMap = null;
let segmentLayers = [];
let incidentMarkers = [];
let hotspotCircles = [];
let currentSelectedSegmentId = "SEG-JK-001";
let activeAlertFilter = "all";
let weatherMultiplier = 1.0; // 1.0 = Monsoon Window, 0.5 = Dry Season
let landslideChartInstance = null;
let modalRainfallChartInstance = null;
let pendingReportCoordinates = null;
const recentSubmittedTickets = [];

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  riskEngine = new CivicRiskEngine();
  
  initNavigation();
  initWeatherScenario();
  initDialogLightDismissFallback();
  populateCorridorQuickJump();
  initUnifiedMap();
  renderPotholeTable();
  renderHotspotsList();
  renderLandslideCorridors();
  initLandslideChart();
  renderAlerts();
  renderCitizenFeed();
  updateAlertTicker();
  selectSegmentForQuickPanel(currentSelectedSegmentId);

  // Initialize Lucide icons
  if (window.lucide) {
    window.lucide.createIcons();
  }
});

// Fallback light-dismiss for browsers without native <dialog closedby="any">
function initDialogLightDismissFallback() {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const outside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => { pressedOutside = outside(e, dialog); });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e, dialog)) dialog.close();
    });
  }
}

function goToTicketTracker() {
  switchTab('citizen-portal');
  setTimeout(() => {
    const input = document.getElementById('ticket-search-input');
    if (input) {
      input.focus();
      input.select();
    }
  }, 100);
}

// ==========================================
// NAVIGATION & TABS
// ==========================================
function initNavigation() {
  window.switchTab = function(tabId) {
    document.querySelectorAll('.tab-pane').forEach(el => el.classList.add('hidden'));
    document.querySelectorAll('.nav-tab-btn').forEach(btn => {
      btn.classList.remove('bg-blue-600', 'text-white', 'shadow-sm');
      btn.classList.add('text-slate-300');
    });

    const targetContent = document.getElementById(`tab-content-${tabId}`);
    const targetNav = document.getElementById(`nav-${tabId}`);
    if (targetContent) targetContent.classList.remove('hidden');
    if (targetNav) {
      targetNav.classList.remove('text-slate-300');
      targetNav.classList.add('bg-blue-600', 'text-white', 'shadow-sm');
    }

    if (tabId === 'unified-map' && unifiedMap) {
      setTimeout(() => {
        unifiedMap.invalidateSize();
      }, 200);
    }

    if (tabId === 'landslide-risk' && landslideChartInstance) {
      setTimeout(() => {
        landslideChartInstance.resize();
      }, 200);
    }

    if (window.lucide) window.lucide.createIcons();
  };
}

// ==========================================
// WEATHER SCENARIO SIMULATOR
// ==========================================
function initWeatherScenario() {
  const scenarioSelect = document.getElementById('weather-scenario-select');
  if (scenarioSelect) {
    scenarioSelect.addEventListener('change', (e) => {
      const mode = e.target.value;
      if (mode === 'dry') {
        weatherMultiplier = 0.45;
      } else {
        weatherMultiplier = 1.0;
      }

      // Recompute and update all views dynamically
      updateMapLayers();
      renderPotholeTable();
      renderHotspotsList();
      renderLandslideCorridors();
      updateLandslideChart();
      selectSegmentForQuickPanel(currentSelectedSegmentId);
      updateAlertTicker();

      if (window.lucide) window.lucide.createIcons();
    });
  }
}

// ==========================================
// UNIFIED RISK MAP (LEAFLET)
// ==========================================
function initUnifiedMap() {
  const mapElement = document.getElementById('unified-map');
  if (!mapElement) return;

  // Center on J&K highway corridor (Ramban / Pir Panjal axis)
  unifiedMap = L.map('unified-map', {
    center: [33.55, 75.0],
    zoom: 8,
    zoomControl: true
  });

  // OpenStreetMap CartoDB Positron / Standard Tile Layer
  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    subdomains: 'abcd',
    maxZoom: 19
  }).addTo(unifiedMap);

  updateMapLayers();
}

function updateMapLayers(shouldZoomToMatch = false) {
  if (!unifiedMap) return;

  // Clear existing layers
  segmentLayers.forEach(l => unifiedMap.removeLayer(l));
  incidentMarkers.forEach(m => unifiedMap.removeLayer(m));
  hotspotCircles.forEach(c => unifiedMap.removeLayer(c));
  segmentLayers = [];
  incidentMarkers = [];
  hotspotCircles = [];

  const searchQuery = (document.getElementById('map-search-input')?.value || '').trim().toLowerCase();
  const districtFilter = document.getElementById('map-filter-district')?.value || 'all';
  const segmentFilter = document.getElementById('map-filter-segment')?.value || 'all';
  const typeFilter = document.getElementById('map-filter-type')?.value || 'all';
  const riskFilter = document.getElementById('map-filter-risk')?.value || 'all';
  const statusFilter = document.getElementById('map-filter-status')?.value || 'all';

  let renderedSegmentsCount = 0;
  let renderedIncidentsCount = 0;
  const matchedBounds = [];

  // 1. Draw Road Segments (Polylines)
  if (typeFilter !== 'citizen') {
    window.CIVIC_DATA.segments.forEach(seg => {
      if (districtFilter !== 'all' && seg.district !== districtFilter) return;
      if (segmentFilter !== 'all' && seg.id !== segmentFilter) return;
      if (searchQuery) {
        const hay = `${seg.name} ${seg.short_name} ${seg.district} ${seg.highway} ${seg.chainage_km}`.toLowerCase();
        if (!hay.includes(searchQuery)) return;
      }

      const pEval = riskEngine.evaluatePotholeRisk(seg, weatherMultiplier);
      const lEval = riskEngine.evaluateLandslideRisk(seg, weatherMultiplier);

      // Determine highest overall risk
      const maxScore = Math.max(pEval.score, lEval.score);
      let riskLevel = "Low";
      let lineColor = "#10b981"; // green

      if (maxScore >= 70) {
        riskLevel = "High";
        lineColor = "#ef4444"; // red
      } else if (maxScore >= 40) {
        riskLevel = "Moderate";
        lineColor = "#f59e0b"; // amber
      }

      if (riskFilter !== 'all' && riskLevel !== riskFilter) return;

      if (typeFilter === 'pothole' && pEval.category === 'Low') return;
      if (typeFilter === 'landslide' && lEval.category === 'Low') return;
      if (typeFilter === 'recurrence' && !pEval.isRecurrenceHotspot) return;

      renderedSegmentsCount++;
      seg.coordinates.forEach(pt => matchedBounds.push(pt));

      const polyline = L.polyline(seg.coordinates, {
        color: lineColor,
        weight: riskLevel === 'High' ? 6 : 4,
        opacity: 0.88,
        lineCap: 'round',
        lineJoin: 'round'
      }).addTo(unifiedMap);

      polyline.on('click', () => {
        selectSegmentForQuickPanel(seg.id);
      });

      const popupHtml = `
        <div class="text-xs space-y-1.5 p-1 max-w-xs">
          <div class="font-bold text-slate-900 text-sm leading-tight">${seg.name}</div>
          <div class="text-slate-500 text-[11px]">${seg.district} &bull; ${seg.chainage_km}</div>
          <div class="grid grid-cols-2 gap-1.5 pt-1">
            <div class="p-1.5 rounded bg-amber-50 border border-amber-200">
              <span class="text-[10px] text-amber-700 font-bold block">POTHOLE RISK</span>
              <span class="font-black text-amber-900">${pEval.score}</span>
              <span class="text-[10px] text-amber-800">(${pEval.category})</span>
            </div>
            <div class="p-1.5 rounded bg-rose-50 border border-rose-200">
              <span class="text-[10px] text-rose-700 font-bold block">LANDSLIDE RISK</span>
              <span class="font-black text-rose-900">${lEval.score}</span>
              <span class="text-[10px] text-rose-800">(${lEval.category})</span>
            </div>
          </div>
          ${seg.is_recurrence_hotspot ? '<div class="text-[10px] bg-red-100 text-red-800 px-1.5 py-0.5 rounded font-bold">⚠️ Chronic Recurrence Hotspot</div>' : ''}
          <div class="pt-1.5">
            <button onclick="openFullInspectionModal('${seg.id}')" class="w-full bg-slate-900 text-white font-semibold py-1 rounded text-[11px] hover:bg-slate-800">
              Inspect Full Geotechnical Audit
            </button>
          </div>
        </div>
      `;
      polyline.bindPopup(popupHtml);
      segmentLayers.push(polyline);

      // Add Chronic Recurrence Hotspot Pulse Circle if flagged
      if (seg.is_recurrence_hotspot && document.getElementById('layer-toggle-hotspots')?.checked) {
        const pulseCircle = L.circleMarker(seg.center, {
          radius: 14,
          color: '#ef4444',
          fillColor: '#fee2e2',
          fillOpacity: 0.6,
          weight: 2,
          className: 'risk-pulse-circle'
        }).addTo(unifiedMap);

        pulseCircle.bindTooltip(`⚠️ Chronic Hotspot: ${seg.repeated_damage_count}x Recurrence`, { permanent: false, direction: 'top' });
        hotspotCircles.push(pulseCircle);
      }
    });
  }

  // 2. Draw Citizen Incident Markers
  if (typeFilter !== 'pothole' && typeFilter !== 'landslide' && document.getElementById('layer-toggle-incidents')?.checked) {
    window.CIVIC_DATA.citizen_reports.forEach(report => {
      if (districtFilter !== 'all' && report.district !== districtFilter) return;
      if (segmentFilter !== 'all' && report.road_segment_id !== segmentFilter) return;
      if (statusFilter !== 'all' && report.status !== statusFilter) return;
      if (searchQuery) {
        const hay = `${report.id} ${report.title} ${report.road_name} ${report.district} ${report.description}`.toLowerCase();
        if (!hay.includes(searchQuery)) return;
      }

      renderedIncidentsCount++;
      matchedBounds.push(report.coordinates);

      let markerColor = "#3b82f6"; // blue
      let iconSymbol = "📍";
      if (report.type.includes('Pothole')) {
        markerColor = "#f59e0b";
        iconSymbol = "🕳️";
      } else if (report.type.includes('Landslide') || report.type.includes('Rockfall')) {
        markerColor = "#dc2626";
        iconSymbol = "⛰️";
      } else if (report.type.includes('Subsidence')) {
        markerColor = "#9333ea";
        iconSymbol = "📉";
      }

      const customIcon = L.divIcon({
        className: 'custom-div-icon',
        html: `
          <div style="background-color: ${markerColor}; color: white; width: 26px; height: 26px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 13px; box-shadow: 0 2px 6px rgba(0,0,0,0.3); border: 2px solid white;">
            ${iconSymbol}
          </div>
        `,
        iconSize: [26, 26],
        iconAnchor: [13, 13]
      });

      const marker = L.marker(report.coordinates, { icon: customIcon }).addTo(unifiedMap);
      
      const popupHtml = `
        <div class="text-xs space-y-1.5 p-1 max-w-xs">
          <div class="flex items-center justify-between gap-1">
            <span class="font-bold text-slate-500 text-[10px]">${report.id}</span>
            <span class="text-[10px] font-bold px-1.5 py-0.5 rounded ${report.status === 'Active' ? 'bg-rose-100 text-rose-800' : (report.status === 'Under Review' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800')}">${report.status}</span>
          </div>
          <div class="font-bold text-slate-900 text-sm leading-tight">${report.title}</div>
          <div class="text-slate-600 text-[11px]">${report.road_name} (${report.chainage})</div>
          <p class="text-slate-500 text-[11px]">${report.description}</p>
          <div class="text-[10px] text-slate-400">Reported by: ${report.citizen_name}</div>
          <div class="pt-1">
            <button onclick="selectSegmentForQuickPanel('${report.road_segment_id}')" class="w-full bg-blue-50 text-blue-700 border border-blue-200 font-semibold py-1 rounded text-[11px] hover:bg-blue-100">
              Inspect Linked Highway Corridor
            </button>
          </div>
        </div>
      `;
      marker.bindPopup(popupHtml);
      incidentMarkers.push(marker);
    });
  }

  // Update Result Counter
  const counterEl = document.getElementById('filter-results-counter');
  if (counterEl) {
    counterEl.innerHTML = `Showing <strong class="text-slate-800">${renderedSegmentsCount} corridors</strong> and <strong class="text-slate-800">${renderedIncidentsCount} incidents</strong>`;
  }

  if (shouldZoomToMatch && matchedBounds.length > 0) {
    unifiedMap.fitBounds(L.latLngBounds(matchedBounds), { padding: [45, 45], maxZoom: 12 });
  }
}

function applyMapFilters(shouldZoom = false) {
  updateMapLayers(shouldZoom);
}

function applyMapPreset(preset, btnEl) {
  const typeSelect = document.getElementById('map-filter-type');
  const riskSelect = document.getElementById('map-filter-risk');
  if (typeSelect) typeSelect.value = 'all';
  if (riskSelect) riskSelect.value = 'all';

  if (preset === 'high' && riskSelect) {
    riskSelect.value = 'High';
  } else if (preset === 'recurrence' && typeSelect) {
    typeSelect.value = 'recurrence';
  } else if (preset === 'landslide' && typeSelect) {
    typeSelect.value = 'landslide';
  } else if (preset === 'citizen' && typeSelect) {
    typeSelect.value = 'citizen';
  }

  // Highlight active chip cleanly
  document.querySelectorAll('.map-preset-chip').forEach(chip => {
    chip.classList.remove('ring-2', 'ring-offset-1', 'ring-blue-500');
  });
  if (btnEl) {
    btnEl.classList.add('ring-2', 'ring-offset-1', 'ring-blue-500');
  }

  updateMapLayers(preset !== 'all');
}

function resetMapFilters() {
  if (document.getElementById('map-search-input')) document.getElementById('map-search-input').value = '';
  if (document.getElementById('map-filter-district')) document.getElementById('map-filter-district').value = 'all';
  if (document.getElementById('map-filter-segment')) document.getElementById('map-filter-segment').value = 'all';
  if (document.getElementById('map-filter-type')) document.getElementById('map-filter-type').value = 'all';
  if (document.getElementById('map-filter-risk')) document.getElementById('map-filter-risk').value = 'all';
  if (document.getElementById('map-filter-status')) document.getElementById('map-filter-status').value = 'all';
  document.querySelectorAll('.map-preset-chip').forEach(chip => {
    chip.classList.remove('ring-2', 'ring-offset-1', 'ring-blue-500');
  });
  updateMapLayers(false);
  if (unifiedMap) unifiedMap.setView([33.55, 75.0], 8);
}

function toggleLayer(layerName) {
  updateMapLayers();
}

function populateCorridorQuickJump() {
  const select = document.getElementById('panel-quick-jump');
  if (!select) return;
  select.innerHTML = window.CIVIC_DATA.segments.map((s, idx) => `
    <option value="${s.id}">${idx + 1}/${window.CIVIC_DATA.segments.length}: ${s.short_name}</option>
  `).join('');
}

function stepSelectedSegment(delta) {
  const segs = window.CIVIC_DATA.segments;
  const idx = segs.findIndex(s => s.id === currentSelectedSegmentId);
  const nextIdx = (idx + delta + segs.length) % segs.length;
  selectSegmentForQuickPanel(segs[nextIdx].id, true);
}

// ==========================================
// CORRIDOR QUICK INSPECTION PANEL
// ==========================================
function selectSegmentForQuickPanel(segmentId, focusOnMap = false) {
  currentSelectedSegmentId = segmentId;
  const seg = window.CIVIC_DATA.segments.find(s => s.id === segmentId);
  if (!seg) return;

  const quickJump = document.getElementById('panel-quick-jump');
  if (quickJump) quickJump.value = segmentId;

  if (focusOnMap && unifiedMap && seg.coordinates?.length) {
    unifiedMap.fitBounds(L.latLngBounds(seg.coordinates), { padding: [50, 50], maxZoom: 12 });
  }

  const emptyPanel = document.getElementById('quick-panel-empty');
  const contentPanel = document.getElementById('quick-panel-content');
  if (emptyPanel) emptyPanel.classList.add('hidden');
  if (contentPanel) contentPanel.classList.remove('hidden');

  const pEval = riskEngine.evaluatePotholeRisk(seg, weatherMultiplier);
  const lEval = riskEngine.evaluateLandslideRisk(seg, weatherMultiplier);

  // Set District badge
  const distBadge = document.getElementById('panel-district-badge');
  if (distBadge) distBadge.textContent = `${seg.district} District`;

  // Set Title & Highway
  const titleEl = document.getElementById('panel-segment-title');
  if (titleEl) titleEl.textContent = seg.name;

  const hwyEl = document.getElementById('panel-segment-highway');
  if (hwyEl) hwyEl.textContent = `${seg.highway} • ${seg.chainage_km} (${seg.terrain_type})`;

  // Scores
  const pScoreEl = document.getElementById('panel-pothole-score');
  if (pScoreEl) pScoreEl.textContent = pEval.score;

  const pCatEl = document.getElementById('panel-pothole-category');
  if (pCatEl) {
    pCatEl.textContent = `${pEval.category.toUpperCase()} RISK`;
    pCatEl.className = `inline-block text-[10px] font-bold px-1.5 py-0.5 rounded mt-1 ${pEval.badgeColor}`;
  }

  const lScoreEl = document.getElementById('panel-landslide-score');
  if (lScoreEl) lScoreEl.textContent = lEval.score;

  const lCatEl = document.getElementById('panel-landslide-category');
  if (lCatEl) {
    lCatEl.textContent = `${lEval.category.toUpperCase()} RISK`;
    lCatEl.className = `inline-block text-[10px] font-bold px-1.5 py-0.5 rounded mt-1 ${lEval.badgeColor}`;
  }

  // Hotspot Flag
  const hotspotAlert = document.getElementById('panel-hotspot-alert');
  const hotspotText = document.getElementById('panel-hotspot-text');
  if (hotspotAlert && hotspotText) {
    if (seg.is_recurrence_hotspot) {
      hotspotAlert.classList.remove('hidden');
      hotspotText.textContent = `Potholes and structural pavement failure have returned ${seg.repeated_damage_count} times in 12 months at this chainage. Sub-base drainage requires remediation.`;
    } else {
      hotspotAlert.classList.add('hidden');
    }
  }

  // Telemetry details
  const lastRepairEl = document.getElementById('panel-last-repair');
  if (lastRepairEl) lastRepairEl.textContent = `${seg.last_repair_date} (${pEval.monthsElapsed} mos ago)`;

  const contractorEl = document.getElementById('panel-contractor');
  if (contractorEl) contractorEl.textContent = seg.repair_contractor || "PWD Division";

  const slopeEl = document.getElementById('panel-slope');
  if (slopeEl) slopeEl.textContent = `${seg.slope_angle}° Slope (${seg.terrain_type})`;

  const rainEl = document.getElementById('panel-rainfall');
  if (rainEl) rainEl.textContent = `${(seg.rainfall_24h_mm * weatherMultiplier).toFixed(1)} mm (24h) / ${(seg.rainfall_7d_mm * weatherMultiplier).toFixed(1)} mm (7d)`;

  const moistureEl = document.getElementById('panel-moisture');
  if (moistureEl) moistureEl.textContent = `${lEval.moisture}% (High pore water pressure)`;

  const actionEl = document.getElementById('panel-recommended-action');
  if (actionEl) actionEl.textContent = pEval.score >= lEval.score ? pEval.recommendedAction : lEval.recommendedAction;

  if (window.lucide) window.lucide.createIcons();
}

// ==========================================
// POTHOLE PREDICTION MODULE
// ==========================================
function renderPotholeTable() {
  const tbody = document.getElementById('pothole-table-body');
  if (!tbody) return;

  const searchVal = (document.getElementById('pothole-search')?.value || '').toLowerCase();
  const filterVal = document.getElementById('pothole-risk-filter')?.value || 'all';

  let highCount = 0;
  let hotspotsCount = 0;

  const evaluatedSegments = window.CIVIC_DATA.segments.map(seg => {
    const pEval = riskEngine.evaluatePotholeRisk(seg, weatherMultiplier);
    if (pEval.category === 'High') highCount++;
    if (pEval.isRecurrenceHotspot) hotspotsCount++;
    return { seg, pEval };
  });

  // Update overview metrics
  const highEl = document.getElementById('metric-pothole-high');
  if (highEl) highEl.textContent = highCount;

  const hotEl = document.getElementById('metric-pothole-hotspots');
  if (hotEl) hotEl.textContent = hotspotsCount;

  // Filter & sort by score descending
  const filtered = evaluatedSegments.filter(({ seg, pEval }) => {
    if (filterVal !== 'all' && pEval.category !== filterVal) return false;
    if (searchVal && !seg.name.toLowerCase().includes(searchVal) && !seg.district.toLowerCase().includes(searchVal)) return false;
    return true;
  }).sort((a, b) => b.pEval.score - a.pEval.score);

  tbody.innerHTML = filtered.map(({ seg, pEval }) => {
    const primaryFactor = pEval.factors.sort((a, b) => b.contribution - a.contribution)[0];

    return `
      <tr class="hover:bg-slate-50 transition cursor-pointer" onclick="selectSegmentForQuickPanel('${seg.id}'); switchTab('unified-map');">
        <td class="py-3 px-4 font-semibold text-slate-800">
          <div>${seg.name}</div>
          <div class="text-[11px] font-normal text-slate-500">${seg.highway} &bull; ${seg.chainage_km}</div>
        </td>
        <td class="py-3 px-3 font-medium text-slate-600">${seg.district}</td>
        <td class="py-3 px-3 font-black text-slate-900 font-mono text-sm">${pEval.score}</td>
        <td class="py-3 px-3">
          <span class="inline-block px-2 py-0.5 rounded text-[10px] font-bold ${pEval.badgeColor}">
            ${pEval.category.toUpperCase()}
          </span>
        </td>
        <td class="py-3 px-3 text-slate-600">
          <div>${seg.last_repair_date}</div>
          <span class="text-[10px] text-slate-400 font-mono">${pEval.monthsElapsed} mos ago</span>
        </td>
        <td class="py-3 px-3">
          ${seg.is_recurrence_hotspot 
            ? `<span class="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-100 text-red-800">
                <i data-lucide="repeat" class="w-3 h-3"></i> ${seg.repeated_damage_count}x Chronic
               </span>`
            : `<span class="text-slate-400 text-[11px]">${seg.repeated_damage_count} cycles</span>`
          }
        </td>
        <td class="py-3 px-3 text-slate-600">
          <div class="font-medium text-slate-800">${primaryFactor ? primaryFactor.name : 'Repair Age'}</div>
          <div class="text-[10px] text-slate-400">${primaryFactor ? primaryFactor.rawValue : ''} (${primaryFactor ? primaryFactor.contribution : 0}% contribution)</div>
        </td>
        <td class="py-3 px-3">
          <span class="inline-block text-[10px] font-semibold px-2 py-0.5 rounded ${pEval.category === 'High' ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-700'}">
            ${pEval.priority.split(' - ')[0]}
          </span>
        </td>
        <td class="py-3 px-3 text-right">
          <button onclick="event.stopPropagation(); openFullInspectionModal('${seg.id}')" class="text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium px-2.5 py-1 rounded transition">
            Audit
          </button>
        </td>
      </tr>
    `;
  }).join('');

  if (window.lucide) window.lucide.createIcons();
}

function renderHotspotsList() {
  const container = document.getElementById('hotspots-list-container');
  if (!container) return;

  const hotspots = window.CIVIC_DATA.segments.filter(s => s.is_recurrence_hotspot);

  container.innerHTML = hotspots.map(seg => {
    const pEval = riskEngine.evaluatePotholeRisk(seg, weatherMultiplier);
    return `
      <div class="p-3 bg-amber-50/70 border border-amber-200 rounded-lg text-xs space-y-1.5 hover:bg-amber-50 transition cursor-pointer" onclick="openFullInspectionModal('${seg.id}')">
        <div class="flex items-center justify-between">
          <strong class="font-bold text-amber-950">${seg.name}</strong>
          <span class="text-[10px] font-black bg-rose-600 text-white px-2 py-0.5 rounded-full">${seg.repeated_damage_count}x Recurrence</span>
        </div>
        <div class="text-slate-600 text-[11px]">
          District: ${seg.district} &bull; Chainage: ${seg.chainage_km} &bull; Traffic: ${seg.traffic_load_pcu.toLocaleString()} PCU
        </div>
        <p class="text-amber-900 text-[11px]">
          Last repaired on ${seg.last_repair_date} by ${seg.repair_contractor}. Failed repeatedly due to ${seg.drainage_condition.toLowerCase()} drainage and subgrade pore pressure.
        </p>
        <div class="pt-1 flex items-center justify-between text-[11px]">
          <span class="text-slate-500 font-medium">Risk Score: <strong class="text-amber-800">${pEval.score} / 100</strong></span>
          <span class="text-blue-600 font-semibold hover:underline">View Repair Timeline &rarr;</span>
        </div>
      </div>
    `;
  }).join('');
}

// ==========================================
// LANDSLIDE & MOUNTAIN ROADS
// ==========================================
function renderLandslideCorridors() {
  const container = document.getElementById('landslide-corridors-container');
  if (!container) return;

  const corridors = window.CIVIC_DATA.segments.filter(s => s.slope_angle >= 10);

  container.innerHTML = corridors.map(seg => {
    const lEval = riskEngine.evaluateLandslideRisk(seg, weatherMultiplier);

    return `
      <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3.5 hover:border-slate-300 transition">
        <div class="flex items-start justify-between gap-2">
          <div>
            <h4 class="font-bold text-slate-900 text-sm leading-tight">${seg.name}</h4>
            <span class="text-xs text-slate-500">${seg.district} &bull; ${seg.highway}</span>
          </div>
          <span class="text-[10px] font-bold px-2 py-0.5 rounded ${lEval.badgeColor} whitespace-nowrap">
            ${lEval.category.toUpperCase()} RISK
          </span>
        </div>

        <div class="grid grid-cols-3 gap-2 text-center text-xs">
          <div class="p-2 bg-slate-50 rounded-lg border border-slate-100">
            <span class="text-slate-400 block text-[10px]">Slope Angle</span>
            <span class="font-bold text-slate-800">${seg.slope_angle}°</span>
          </div>
          <div class="p-2 bg-slate-50 rounded-lg border border-slate-100">
            <span class="text-slate-400 block text-[10px]">24h Rainfall</span>
            <span class="font-bold ${lEval.rain24 > 25 ? 'text-rose-600' : 'text-slate-800'}">${lEval.rain24.toFixed(1)} mm</span>
          </div>
          <div class="p-2 bg-slate-50 rounded-lg border border-slate-100">
            <span class="text-slate-400 block text-[10px]">Soil Moisture</span>
            <span class="font-bold ${lEval.moisture > 75 ? 'text-rose-600' : 'text-slate-800'}">${lEval.moisture}%</span>
          </div>
        </div>

        <!-- Factor Bars -->
        <div class="space-y-1.5 text-[11px] pt-1">
          <div class="flex justify-between text-slate-600">
            <span>Lithology Fragility:</span>
            <span class="font-medium text-slate-800 truncate max-w-[170px]">${seg.geological_formation}</span>
          </div>
          <div class="flex justify-between text-slate-600">
            <span>Prior Blockages:</span>
            <span class="font-semibold text-slate-800">${seg.previous_road_blockages} closures logged</span>
          </div>
        </div>

        <!-- Official Warning Reference -->
        <div class="p-2 bg-blue-50/60 border border-blue-200/60 rounded text-[10px] text-blue-900">
          <strong>Official Reference:</strong> ${lEval.officialAlertReference}
        </div>

        <div class="pt-2 border-t border-slate-100 flex items-center justify-between">
          <button onclick="selectSegmentForQuickPanel('${seg.id}'); switchTab('unified-map');" class="text-xs text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-1">
            <i data-lucide="map-pin" class="w-3.5 h-3.5"></i> Locate on Map
          </button>
          <button onclick="openFullInspectionModal('${seg.id}')" class="text-xs bg-slate-900 hover:bg-slate-800 text-white font-semibold px-3 py-1.5 rounded-lg transition">
            Geotech Audit
          </button>
        </div>
      </div>
    `;
  }).join('');

  if (window.lucide) window.lucide.createIcons();
}

function initLandslideChart() {
  const ctx = document.getElementById('landslide-chart');
  if (!ctx) return;

  const mountainSegments = window.CIVIC_DATA.segments.filter(s => s.slope_angle >= 10);
  const labels = mountainSegments.map(s => s.short_name);
  const rainfallData = mountainSegments.map(s => Math.round(s.rainfall_7d_mm * weatherMultiplier));
  const blockagesData = mountainSegments.map(s => s.previous_road_blockages);

  landslideChartInstance = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [
        {
          label: '7-Day Cumulative Rainfall (mm)',
          data: rainfallData,
          backgroundColor: 'rgba(59, 130, 246, 0.7)',
          borderColor: 'rgb(59, 130, 246)',
          borderWidth: 1,
          yAxisID: 'y'
        },
        {
          label: 'Historical Highway Blockages (Count)',
          data: blockagesData,
          type: 'line',
          borderColor: 'rgb(220, 38, 38)',
          backgroundColor: 'rgb(220, 38, 38)',
          tension: 0.2,
          yAxisID: 'y1'
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: 'index',
        intersect: false,
      },
      scales: {
        x: {
          ticks: { font: { size: 10 } }
        },
        y: {
          type: 'linear',
          display: true,
          position: 'left',
          title: { display: true, text: 'Rainfall (mm)', font: { size: 11 } }
        },
        y1: {
          type: 'linear',
          display: true,
          position: 'right',
          grid: { drawOnChartArea: false },
          title: { display: true, text: 'Blockages Count', font: { size: 11 } }
        }
      },
      plugins: {
        legend: { position: 'top', labels: { boxWidth: 12, font: { size: 11 } } }
      }
    }
  });
}

function updateLandslideChart() {
  if (!landslideChartInstance) return;
  const mountainSegments = window.CIVIC_DATA.segments.filter(s => s.slope_angle >= 10);
  landslideChartInstance.data.datasets[0].data = mountainSegments.map(s => Math.round(s.rainfall_7d_mm * weatherMultiplier));
  landslideChartInstance.update();
}

// ==========================================
// EARLY WARNING CENTRE
// ==========================================
function renderAlerts() {
  const container = document.getElementById('alerts-container');
  if (!container) return;

  const alerts = window.CIVIC_DATA.warning_alerts;

  // Counts
  let active = 0, review = 0, resolved = 0;
  alerts.forEach(a => {
    if (a.status === 'Active') active++;
    else if (a.status === 'Under Review') review++;
    else if (a.status === 'Resolved') resolved++;
  });

  const allCountEl = document.getElementById('count-all-alerts');
  const actCountEl = document.getElementById('count-active-alerts');
  const revCountEl = document.getElementById('count-review-alerts');
  const resCountEl = document.getElementById('count-resolved-alerts');
  const navBadgeEl = document.getElementById('nav-alert-badge');

  if (allCountEl) allCountEl.textContent = alerts.length;
  if (actCountEl) actCountEl.textContent = active;
  if (revCountEl) revCountEl.textContent = review;
  if (resCountEl) resCountEl.textContent = resolved;
  if (navBadgeEl) navBadgeEl.textContent = active;

  const filtered = alerts.filter(a => activeAlertFilter === 'all' || a.status === activeAlertFilter);

  container.innerHTML = filtered.map(alert => {
    let severityClass = "bg-rose-100 text-rose-800 border-rose-300";
    let borderAccent = "border-l-rose-600";
    if (alert.severity === 'Critical') {
      severityClass = "bg-rose-600 text-white";
      borderAccent = "border-l-rose-700";
    } else if (alert.severity === 'High') {
      severityClass = "bg-rose-100 text-rose-800 border-rose-300";
      borderAccent = "border-l-rose-500";
    } else if (alert.severity === 'Moderate') {
      severityClass = "bg-amber-100 text-amber-800 border-amber-300";
      borderAccent = "border-l-amber-500";
    } else {
      severityClass = "bg-blue-100 text-blue-800 border-blue-300";
      borderAccent = "border-l-blue-500";
    }

    return `
      <div class="bg-white rounded-xl border border-slate-200 border-l-4 ${borderAccent} p-5 shadow-sm space-y-3">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="text-xs font-black uppercase px-2 py-0.5 rounded tracking-wide ${severityClass}">
              ${alert.severity}
            </span>
            <span class="text-xs font-semibold text-slate-500">${alert.id}</span>
            <span class="text-xs text-slate-400">&bull;</span>
            <span class="text-xs font-medium text-slate-700">${alert.category}</span>
          </div>
          <div class="flex items-center gap-2">
            <span class="text-xs px-2 py-0.5 rounded font-bold ${alert.status === 'Active' ? 'bg-red-50 text-red-700 border border-red-200' : (alert.status === 'Under Review' ? 'bg-amber-50 text-amber-700 border border-amber-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200')}">
              Status: ${alert.status}
            </span>
            <span class="text-xs text-slate-400">${new Date(alert.reported_time).toLocaleDateString()} ${new Date(alert.reported_time).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
          </div>
        </div>

        <div>
          <h4 class="font-bold text-slate-900 text-base">${alert.title}</h4>
          <p class="text-xs text-slate-600 mt-0.5">${alert.road_name} &bull; ${alert.district} District (${alert.chainage})</p>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs bg-slate-50 p-3 rounded-lg border border-slate-100">
          <div>
            <strong class="font-semibold text-slate-700 block mb-0.5">Trigger Reason:</strong>
            <p class="text-slate-600 leading-snug">${alert.trigger_reason}</p>
          </div>
          <div>
            <strong class="font-semibold text-blue-900 block mb-0.5">Recommended Field Action:</strong>
            <p class="text-blue-800 leading-snug">${alert.recommended_action}</p>
          </div>
        </div>

        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 text-xs">
          <div class="text-[11px] text-slate-500">
            ${alert.acknowledged_by ? `<span class="text-emerald-700 font-semibold"><i data-lucide="check" class="w-3 h-3 inline"></i> ${alert.acknowledged_by}</span>` : `<span class="text-amber-700 font-semibold">⚠️ Pending Administrative Acknowledgment</span>`}
            ${alert.resolved_at ? `&bull; Resolved: ${new Date(alert.resolved_at).toLocaleDateString()}` : ''}
          </div>

          <!-- Admin Action Controls -->
          <div class="flex items-center gap-2">
            ${alert.status === 'Active' ? `
              <button onclick="acknowledgeAlert('${alert.id}')" class="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs flex items-center gap-1 transition shadow-sm">
                <i data-lucide="user-check" class="w-3.5 h-3.5"></i>
                <span>Acknowledge Alert</span>
              </button>
            ` : ''}

            ${alert.status !== 'Resolved' ? `
              <button onclick="resolveAlert('${alert.id}')" class="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-semibold text-xs flex items-center gap-1 transition shadow-sm">
                <i data-lucide="check-circle-2" class="w-3.5 h-3.5"></i>
                <span>Mark Resolved</span>
              </button>
            ` : `
              <span class="text-xs text-emerald-700 font-semibold flex items-center gap-1">
                <i data-lucide="check-check" class="w-4 h-4"></i> Incident Remediated
              </span>
            `}

            <button onclick="selectSegmentForQuickPanel('${alert.road_segment_id}'); switchTab('unified-map');" class="px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 font-medium text-xs flex items-center gap-1">
              <i data-lucide="map-pin" class="w-3.5 h-3.5"></i> Map
            </button>
          </div>
        </div>
      </div>
    `;
  }).join('');

  if (window.lucide) window.lucide.createIcons();
}

function filterAlerts(status) {
  activeAlertFilter = status;
  ['btn-alert-filter-all', 'btn-alert-filter-active', 'btn-alert-filter-review', 'btn-alert-filter-resolved'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.classList.remove('bg-slate-900', 'text-white');
      el.classList.add('text-slate-700');
    }
  });

  const activeBtnId = status === 'all' ? 'btn-alert-filter-all' : (status === 'Active' ? 'btn-alert-filter-active' : (status === 'Under Review' ? 'btn-alert-filter-review' : 'btn-alert-filter-resolved'));
  const btn = document.getElementById(activeBtnId);
  if (btn) {
    btn.classList.add('bg-slate-900', 'text-white');
  }

  renderAlerts();
}

function acknowledgeAlert(alertId) {
  const alert = window.CIVIC_DATA.warning_alerts.find(a => a.id === alertId);
  if (alert) {
    alert.status = 'Under Review';
    alert.acknowledged_by = `Admin ACK (${new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})})`;
    renderAlerts();
    updateAlertTicker();
    alertToast(`Alert ${alertId} acknowledged and assigned to field engineer.`);
  }
}

function resolveAlert(alertId) {
  const alert = window.CIVIC_DATA.warning_alerts.find(a => a.id === alertId);
  if (alert) {
    alert.status = 'Resolved';
    alert.resolved_at = new Date().toISOString();
    alert.resolution_notes = 'Remediation completed by district road maintenance team.';
    renderAlerts();
    updateAlertTicker();
    alertToast(`Alert ${alertId} marked as Resolved.`);
  }
}

function updateAlertTicker() {
  const activeAlerts = window.CIVIC_DATA.warning_alerts.filter(a => a.status === 'Active');
  const banner = document.getElementById('emergency-alert-banner');
  const tickerText = document.getElementById('ticker-alert-text');

  if (!banner || !tickerText) return;

  if (activeAlerts.length > 0) {
    banner.classList.remove('hidden');
    const top = activeAlerts[0];
    tickerText.textContent = `${top.title} - ${top.road_name} (${top.district}). Action: ${top.recommended_action}`;
  } else {
    tickerText.textContent = "No active critical road hazards at present. Routine surveillance active across all J&K corridors.";
  }
}

// ==========================================
// CITIZEN GRIEVANCE PORTAL & TICKETS
// ==========================================
function renderCitizenFeed() {
  const container = document.getElementById('citizen-reports-feed');
  if (!container) return;

  const query = (document.getElementById('citizen-feed-search')?.value || '').trim().toLowerCase();
  const statusFilter = document.getElementById('citizen-feed-status')?.value || 'all';

  const filtered = window.CIVIC_DATA.citizen_reports.filter(report => {
    if (statusFilter !== 'all' && report.status !== statusFilter) return false;
    if (query) {
      const hay = `${report.id} ${report.title} ${report.district} ${report.road_name} ${report.description}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="p-8 text-center text-xs text-slate-500">
        No citizen reports match your search filter. Try clearing the search box or switching status to "All Statuses".
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(report => {
    return `
      <div class="p-4 hover:bg-slate-50 transition flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs">
        <div class="space-y-1 max-w-2xl">
          <div class="flex items-center gap-2">
            <span class="font-mono font-bold text-slate-800 text-[11px] bg-slate-100 px-2 py-0.5 rounded">${report.id}</span>
            <span class="font-semibold text-slate-500">${report.district} District &bull; ${report.road_name}</span>
            <span class="text-[10px] font-bold px-1.5 py-0.5 rounded ${report.status === 'Active' ? 'bg-rose-100 text-rose-800' : (report.status === 'Under Review' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800')}">${report.status}</span>
          </div>
          <h4 class="font-bold text-slate-900 text-sm">${report.title}</h4>
          <p class="text-slate-600">${report.description}</p>
          <div class="flex items-center gap-4 text-slate-400 text-[11px] pt-1">
            <span>Reported by: <strong class="text-slate-700">${report.citizen_name}</strong></span>
            <span>&bull;</span>
            <span>Assigned: <strong class="text-slate-700">${report.assigned_to || 'PWD Sub-Division'}</strong></span>
            ${report.is_repeat_damage ? '<span class="text-red-600 font-bold">⚠️ Repeat Damage</span>' : ''}
          </div>
        </div>

        <div class="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
          <button onclick="upvoteReport('${report.id}')" class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 transition">
            <i data-lucide="thumbs-up" class="w-3.5 h-3.5 text-blue-600"></i>
            <span id="upvote-count-${report.id}" class="font-bold">${report.upvotes}</span>
          </button>
          <button onclick="viewTicketDirect('${report.id}')" class="text-blue-600 hover:text-blue-800 font-semibold text-xs">
            Track Ticket &rarr;
          </button>
        </div>
      </div>
    `;
  }).join('');

  if (window.lucide) window.lucide.createIcons();
}

function upvoteReport(reportId) {
  const report = window.CIVIC_DATA.citizen_reports.find(r => r.id === reportId);
  if (report) {
    report.upvotes++;
    const span = document.getElementById(`upvote-count-${reportId}`);
    if (span) span.textContent = report.upvotes;
    alertToast(`Upvote recorded for ticket ${reportId}`);
  }
}

function searchTicket() {
  const input = document.getElementById('ticket-search-input');
  const resultCard = document.getElementById('ticket-result-card');
  if (!input || !resultCard) return;

  const id = input.value.trim().toUpperCase();
  const report = window.CIVIC_DATA.citizen_reports.find(r => r.id.toUpperCase() === id);

  if (!report) {
    resultCard.classList.remove('hidden');
    resultCard.innerHTML = `
      <div class="p-3 bg-red-50 text-red-900 border border-red-200 rounded-lg text-xs">
        <strong>Ticket Not Found:</strong> No citizen grievance record matching ID <code class="font-mono font-bold">${id}</code> was found in J&K PWD database.
      </div>
    `;
    return;
  }

  resultCard.classList.remove('hidden');
  resultCard.innerHTML = `
    <div class="space-y-3 text-xs">
      <div class="flex items-center justify-between pb-2 border-b border-slate-200">
        <div>
          <span class="font-mono font-bold text-slate-900 text-sm">${report.id}</span>
          <span class="text-slate-500 ml-2">${report.district} District</span>
        </div>
        <span class="font-bold px-2 py-0.5 rounded text-xs ${report.status === 'Active' ? 'bg-rose-100 text-rose-800' : (report.status === 'Under Review' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800')}">
          ${report.status}
        </span>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-4 gap-2 text-center text-[11px] py-1">
        <div class="p-2 bg-white rounded border border-slate-200 ${report.status ? 'border-emerald-500 bg-emerald-50/50' : ''}">
          <div class="font-bold text-emerald-700">1. Submitted</div>
          <div class="text-slate-400 text-[10px]">${new Date(report.reported_date).toLocaleDateString()}</div>
        </div>
        <div class="p-2 bg-white rounded border border-slate-200 ${report.status === 'Under Review' || report.status === 'Resolved' ? 'border-amber-500 bg-amber-50/50' : ''}">
          <div class="font-bold ${report.status === 'Under Review' || report.status === 'Resolved' ? 'text-amber-700' : 'text-slate-400'}">2. Under Review</div>
          <div class="text-slate-400 text-[10px]">AEE Assigned</div>
        </div>
        <div class="p-2 bg-white rounded border border-slate-200 ${report.status === 'Resolved' ? 'border-blue-500 bg-blue-50/50' : ''}">
          <div class="font-bold ${report.status === 'Resolved' ? 'text-blue-700' : 'text-slate-400'}">3. Work Scheduled</div>
          <div class="text-slate-400 text-[10px]">Patching Crew</div>
        </div>
        <div class="p-2 bg-white rounded border border-slate-200 ${report.status === 'Resolved' ? 'border-emerald-600 bg-emerald-100/60' : ''}">
          <div class="font-bold ${report.status === 'Resolved' ? 'text-emerald-800' : 'text-slate-400'}">4. Resolved</div>
          <div class="text-slate-400 text-[10px]">Completion Cert</div>
        </div>
      </div>

      <div class="bg-white p-3 rounded border border-slate-200 space-y-1">
        <div class="font-bold text-slate-900">${report.title}</div>
        <p class="text-slate-600">${report.description}</p>
        <div class="text-[11px] text-slate-500 pt-1">
          Assigned Engineer: <strong class="text-slate-800">${report.assigned_to || 'Ramban Sub-Division'}</strong>
        </div>
        ${report.inspector_notes ? `<div class="p-2 bg-blue-50 border border-blue-100 rounded text-blue-900 text-[11px] mt-1"><strong>Inspector Note:</strong> ${report.inspector_notes}</div>` : ''}
      </div>
    </div>
  `;
}

function viewTicketDirect(ticketId) {
  const input = document.getElementById('ticket-search-input');
  if (input) input.value = ticketId;
  searchTicket();
  document.getElementById('ticket-search-input')?.scrollIntoView({ behavior: 'smooth' });
}

function renderRecentSubmittedTickets() {
  const strip = document.getElementById('recent-tickets-strip');
  if (!strip) return;
  if (recentSubmittedTickets.length === 0) {
    strip.innerHTML = '';
    return;
  }
  strip.innerHTML = `
    <span class="text-slate-400">|</span>
    <span class="text-emerald-700 font-semibold">Yours:</span>
    ${recentSubmittedTickets.map(id => `
      <button type="button" onclick="viewTicketDirect('${id}')" class="px-2.5 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-mono text-[11px] font-bold transition">${id}</button>
    `).join('')}
  `;
}

// ==========================================
// SUBMIT REPORT MODAL (<dialog>)
// ==========================================
function openReportModal(preselectedSegmentId = null) {
  const modal = document.getElementById('modal-report-damage');
  if (!modal) return;

  pendingReportCoordinates = null;
  const gpsStatus = document.getElementById('report-gps-status');
  if (gpsStatus) {
    gpsStatus.textContent = '';
    gpsStatus.classList.add('hidden');
  }

  const targetSegId = preselectedSegmentId || currentSelectedSegmentId;
  const seg = window.CIVIC_DATA.segments.find(s => s.id === targetSegId);
  const districtEl = document.getElementById('report-district');
  if (seg && districtEl) {
    districtEl.value = seg.district;
  }

  updateReportRoadOptions(seg ? seg.id : null);

  if (typeof modal.showModal === 'function') {
    modal.showModal();
  } else {
    modal.setAttribute('open', '');
  }
  if (window.lucide) window.lucide.createIcons();
}

function closeReportModal() {
  const modal = document.getElementById('modal-report-damage');
  if (!modal) return;
  if (typeof modal.close === 'function' && modal.open) {
    modal.close();
  } else {
    modal.removeAttribute('open');
  }
}

function applyReportPreset(preset) {
  const presets = {
    pothole: {
      title: 'Deep pothole / broken road surface',
      type: 'Pothole / Road Damage',
      severity: 'High',
      desc: 'Deep pothole causing vehicles to swerve or slow down suddenly.'
    },
    landslide: {
      title: 'Landslide debris / falling rocks on road',
      type: 'Landslide / Rockfall',
      severity: 'High',
      desc: 'Rocks and mud debris partially blocking carriageway.'
    },
    subsidence: {
      title: 'Road sinking / pavement crack',
      type: 'Road Subsidence',
      severity: 'High',
      desc: 'Road surface is sinking with visible longitudinal cracks.'
    },
    drain: {
      title: 'Blocked roadside drain / waterlogging',
      type: 'Blockage & Washout',
      severity: 'Moderate',
      desc: 'Blocked drain causing rainwater to flood onto the road.'
    }
  };
  const p = presets[preset];
  if (!p) return;

  const titleEl = document.getElementById('report-title');
  const typeEl = document.getElementById('report-type');
  const sevEl = document.getElementById('report-severity');
  const descEl = document.getElementById('report-desc');

  if (titleEl) titleEl.value = p.title;
  if (typeEl) typeEl.value = p.type;
  if (sevEl) sevEl.value = p.severity;
  if (descEl && !descEl.value.trim()) descEl.value = p.desc;
  if (descEl) descEl.focus();
}

function useMyLocationForReport() {
  const gpsStatus = document.getElementById('report-gps-status');
  if (!gpsStatus) return;
  gpsStatus.classList.remove('hidden');

  if (!navigator.geolocation) {
    gpsStatus.textContent = 'GPS not supported in this browser — using selected road corridor coordinates.';
    return;
  }

  gpsStatus.textContent = 'Detecting your GPS location...';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude, longitude } = pos.coords;
      pendingReportCoordinates = [latitude, longitude];
      gpsStatus.textContent = `GPS captured (${latitude.toFixed(4)}, ${longitude.toFixed(4)}) — matched nearest corridor.`;

      // Snap to nearest road corridor automatically
      let nearest = null;
      let bestDist = Infinity;
      window.CIVIC_DATA.segments.forEach(s => {
        const d = Math.hypot(s.center[0] - latitude, s.center[1] - longitude);
        if (d < bestDist) {
          bestDist = d;
          nearest = s;
        }
      });
      if (nearest) {
        const districtEl = document.getElementById('report-district');
        if (districtEl) districtEl.value = nearest.district;
        updateReportRoadOptions(nearest.id);
      }
    },
    () => {
      gpsStatus.textContent = 'Location permission declined — using selected road corridor coordinates.';
    },
    { timeout: 6000 }
  );
}

function updateReportRoadOptions(preferredSegmentId = null) {
  const district = document.getElementById('report-district')?.value || 'Ramban';
  const roadSelect = document.getElementById('report-road-segment');
  if (!roadSelect) return;

  const segments = window.CIVIC_DATA.segments.filter(s => s.district === district);
  if (segments.length === 0) {
    roadSelect.innerHTML = `<option value="">Default ${district} PWD Arterial Road</option>`;
  } else {
    roadSelect.innerHTML = segments.map(s => `
      <option value="${s.id}">${s.name} (${s.chainage_km})</option>
    `).join('');
    if (preferredSegmentId && segments.some(s => s.id === preferredSegmentId)) {
      roadSelect.value = preferredSegmentId;
    }
  }
}

function handleReportSubmit(e) {
  e.preventDefault();
  const title = document.getElementById('report-title').value.trim();
  const district = document.getElementById('report-district').value;
  const type = document.getElementById('report-type').value;
  const segmentId = document.getElementById('report-road-segment').value || 'SEG-JK-001';
  const chainage = document.getElementById('report-chainage').value.trim() || 'Reported Location';
  const severity = document.getElementById('report-severity').value;
  const citizen = document.getElementById('report-citizen').value.trim() || 'Anonymous Citizen';
  const desc = document.getElementById('report-desc').value.trim();
  const isRepeat = document.getElementById('report-repeat').checked;

  const linkedSegment = window.CIVIC_DATA.segments.find(s => s.id === segmentId) || window.CIVIC_DATA.segments[0];

  const newTicketId = `JK-PWD-2026-${Math.floor(1000 + Math.random() * 9000)}`;
  const coords = pendingReportCoordinates || [
    linkedSegment.center[0] + (Math.random() - 0.5) * 0.01,
    linkedSegment.center[1] + (Math.random() - 0.5) * 0.01
  ];

  const newReport = {
    id: newTicketId,
    title,
    type,
    district,
    road_segment_id: segmentId,
    road_name: linkedSegment.name,
    chainage,
    coordinates: coords,
    severity,
    status: "Active",
    reported_date: new Date().toISOString(),
    citizen_name: citizen,
    citizen_role: "Citizen Contributor",
    description: desc,
    is_repeat_damage: isRepeat,
    recurrence_note: isRepeat ? "Citizen indicated recurring failure after prior patching." : "",
    upvotes: 1,
    inspector_notes: "Auto-triaged into CivicPulse PWD inspection queue.",
    assigned_to: `${district} R&B Divisional Unit`
  };

  // Add to shared records
  window.CIVIC_DATA.citizen_reports.unshift(newReport);
  recentSubmittedTickets.unshift(newTicketId);
  linkedSegment.previous_pothole_reports_count = (linkedSegment.previous_pothole_reports_count || 0) + 1;
  if (isRepeat) {
    linkedSegment.repeated_damage_count = (linkedSegment.repeated_damage_count || 0) + 1;
    linkedSegment.is_recurrence_hotspot = true;
  }

  closeReportModal();
  document.getElementById('form-report-damage').reset();

  // Refresh views
  updateMapLayers();
  renderPotholeTable();
  renderHotspotsList();
  renderCitizenFeed();
  renderRecentSubmittedTickets();

  alertToast(`Report submitted! Ticket ID: ${newTicketId}`);
  switchTab('citizen-portal');
  viewTicketDirect(newTicketId);
}

// ==========================================
// FULL GEOTECHNICAL & REPAIR AUDIT MODAL (<dialog>)
// ==========================================
function openFullInspectionModal(segmentId) {
  const seg = window.CIVIC_DATA.segments.find(s => s.id === segmentId);
  if (!seg) return;

  currentSelectedSegmentId = segmentId;
  const modal = document.getElementById('modal-full-inspection');
  if (!modal) return;

  const pEval = riskEngine.evaluatePotholeRisk(seg, weatherMultiplier);
  const lEval = riskEngine.evaluateLandslideRisk(seg, weatherMultiplier);

  // Set titles
  document.getElementById('modal-audit-title').textContent = seg.name;
  document.getElementById('modal-audit-sub').textContent = `${seg.district} District • ${seg.highway} • ${seg.chainage_km} • ${seg.terrain_type}`;

  const maxScore = Math.max(pEval.score, lEval.score);
  const badgeEl = document.getElementById('modal-audit-badge');
  if (badgeEl) {
    if (maxScore >= 70) {
      badgeEl.textContent = "HIGH RISK";
      badgeEl.className = "badge-risk-high text-xs px-2 py-0.5 rounded font-bold";
    } else if (maxScore >= 40) {
      badgeEl.textContent = "MODERATE RISK";
      badgeEl.className = "badge-risk-moderate text-xs px-2 py-0.5 rounded font-bold";
    } else {
      badgeEl.textContent = "LOW RISK";
      badgeEl.className = "badge-risk-low text-xs px-2 py-0.5 rounded font-bold";
    }
  }

  // Scores
  document.getElementById('modal-pothole-score').textContent = `${pEval.score} / 100`;
  document.getElementById('modal-landslide-score').textContent = `${lEval.score} / 100`;

  // Render Pothole factors
  const potholeContainer = document.getElementById('modal-pothole-factors');
  if (potholeContainer) {
    potholeContainer.innerHTML = pEval.factors.map(f => `
      <div>
        <div class="flex justify-between font-semibold text-slate-700">
          <span>${f.name}</span>
          <span class="font-mono text-amber-800">${f.weight} (Contrib: ${f.contribution}%)</span>
        </div>
        <div class="w-full bg-amber-200/50 h-1.5 rounded-full overflow-hidden mt-1">
          <div class="bg-amber-600 h-1.5 rounded-full" style="width: ${Math.min(100, f.contribution * 2.5)}%"></div>
        </div>
        <div class="text-[10px] text-slate-500 mt-0.5 flex justify-between">
          <span>${f.rawValue}</span>
          <span class="italic">${f.detail}</span>
        </div>
      </div>
    `).join('');
  }

  // Render Landslide factors
  const landslideContainer = document.getElementById('modal-landslide-factors');
  if (landslideContainer) {
    landslideContainer.innerHTML = lEval.factors.map(f => `
      <div>
        <div class="flex justify-between font-semibold text-slate-700">
          <span>${f.name}</span>
          <span class="font-mono text-rose-800">${f.weight} (Contrib: ${f.contribution}%)</span>
        </div>
        <div class="w-full bg-rose-200/50 h-1.5 rounded-full overflow-hidden mt-1">
          <div class="bg-rose-600 h-1.5 rounded-full" style="width: ${Math.min(100, f.contribution * 2.5)}%"></div>
        </div>
        <div class="text-[10px] text-slate-500 mt-0.5 flex justify-between">
          <span>${f.rawValue}</span>
          <span class="italic">${f.detail}</span>
        </div>
      </div>
    `).join('');
  }

  // Render Modal Chart
  renderModalRainfallChart(seg);

  // Render Repairs Table
  const repairsBody = document.getElementById('modal-repairs-body');
  if (repairsBody) {
    if (seg.recent_repairs && seg.recent_repairs.length > 0) {
      repairsBody.innerHTML = seg.recent_repairs.map(r => `
        <tr class="hover:bg-slate-50">
          <td class="py-2 px-3 font-semibold text-slate-800">${r.date}</td>
          <td class="py-2 px-3 text-slate-700">${r.contractor}</td>
          <td class="py-2 px-3 text-slate-700">${r.type}</td>
          <td class="py-2 px-3 font-mono text-slate-700">${r.cost_inr}</td>
          <td class="py-2 px-3 text-amber-800 font-medium">${r.status_audit}</td>
        </tr>
      `).join('');
    } else {
      repairsBody.innerHTML = `<tr><td colspan="5" class="py-3 px-3 text-slate-400 text-center">No previous repair contracts logged for this stretch.</td></tr>`;
    }
  }

  // Render Historical Timeline
  const timelineContainer = document.getElementById('modal-timeline-container');
  if (timelineContainer) {
    if (seg.history_timeline && seg.history_timeline.length > 0) {
      timelineContainer.innerHTML = seg.history_timeline.map(item => `
        <div class="relative pl-7">
          <span class="absolute left-2 top-1 w-2.5 h-2.5 rounded-full bg-slate-500 border border-white shadow"></span>
          <div class="font-bold text-slate-800 text-xs">${item.date} &bull; ${item.type}</div>
          <p class="text-slate-600 text-[11px] mt-0.5">${item.event}</p>
          <span class="text-[10px] text-slate-400 font-mono">Source: ${item.source}</span>
        </div>
      `).join('');
    } else {
      timelineContainer.innerHTML = `<p class="text-slate-400 text-center py-2">No historical incidents recorded.</p>`;
    }
  }

  if (typeof modal.showModal === 'function') {
    modal.showModal();
  } else {
    modal.setAttribute('open', '');
  }
  if (window.lucide) window.lucide.createIcons();
}

function closeFullInspectionModal() {
  const modal = document.getElementById('modal-full-inspection');
  if (!modal) return;
  if (typeof modal.close === 'function' && modal.open) {
    modal.close();
  } else {
    modal.removeAttribute('open');
  }
}

function renderModalRainfallChart(seg) {
  const ctx = document.getElementById('modal-rainfall-chart');
  if (!ctx) return;

  if (modalRainfallChartInstance) {
    modalRainfallChartInstance.destroy();
  }

  const series = (seg.rainfall_7d_series || [10, 12, 15, 20, 18, 25, 30]).map(v => Math.round(v * weatherMultiplier * 10) / 10);
  const total = series.reduce((a, b) => a + b, 0).toFixed(1);
  const sumEl = document.getElementById('modal-7d-sum');
  if (sumEl) sumEl.textContent = `${total} mm 7-Day Cumulative`;

  modalRainfallChartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels: ['Day -6', 'Day -5', 'Day -4', 'Day -3', 'Day -2', 'Yesterday', 'Today'],
      datasets: [{
        label: 'Daily Precipitation (mm)',
        data: series,
        backgroundColor: 'rgba(59, 130, 246, 0.15)',
        borderColor: '#2563eb',
        fill: true,
        tension: 0.3,
        pointBackgroundColor: '#1d4ed8'
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: {
          beginAtZero: true,
          title: { display: true, text: 'mm', font: { size: 10 } }
        }
      },
      plugins: {
        legend: { display: false }
      }
    }
  });
}

function dispatchInspectionFromModal() {
  const seg = window.CIVIC_DATA.segments.find(s => s.id === currentSelectedSegmentId);
  closeFullInspectionModal();
  requestInspection(seg ? seg.name : "Selected Road Corridor", "Full Geotechnical & Pavement Condition Audit");
}

function requestInspection(locationName, inspectionType) {
  alertToast(`Inspection Order Dispatched: "${inspectionType}" assigned to ${locationName} field division.`);
}

// Accessible Status Toast Notification
function alertToast(msg) {
  const existing = document.getElementById('civic-toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = 'civic-toast';
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');
  toast.className = 'civic-toast-enter fixed bottom-5 right-5 z-[9999] bg-slate-900 text-white text-xs px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 border border-slate-700 max-w-md';

  const dot = document.createElement('span');
  dot.className = 'w-2 h-2 rounded-full bg-emerald-400 shrink-0';

  const text = document.createElement('span');
  text.textContent = msg;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Dismiss notification');
  closeBtn.className = 'text-slate-400 hover:text-white font-bold ml-1 px-1';
  closeBtn.textContent = '×';
  closeBtn.onclick = () => toast.remove();

  toast.append(dot, text, closeBtn);
  document.body.appendChild(toast);
  setTimeout(() => {
    if (toast.isConnected) toast.remove();
  }, 4500);
}
