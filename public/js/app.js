let riskEngine;
let unifiedMap = null;
let basemapLayers = {};
let activeBasemapLayer = null;
let searchResultMarker = null;
let lastPickedMapPoint = null;
let segmentLayers = [];
let incidentMarkers = [];
let hotspotCircles = [];
let currentSelectedSegmentId = "SEG-JK-001";
let activeAlertFilter = "all";
let weatherMultiplier = 1.0; // Active weather scenario multiplier (dry=0.45, monsoon=1.0, cloudburst=1.45)
let activeModelMode = 'ensemble'; // 'ensemble' | 'rule_based' | 'random_forest' | 'gradient_boosting'
let backendPotholeMap = {}; // segment_id -> backend multi-model prediction
let backendLandslideMap = {}; // segment_id -> backend multi-model assessment
let landslideChartInstance = null;
let modalRainfallChartInstance = null;
let pendingReportLocation = null;
let reportLocationRequest = null;
let reportLocationRequestId = 0;
let reportPhotoUrl = null;
let reportPhotoDetection = null;
let reportPhotoMeta = null;
let reportCameraStream = null;
const automaticRoadMonitor = {
  stream: null,
  gpsWatchId: null,
  scanTimerId: null,
  location: null,
  previousLocation: null,
  processing: false,
  lastDetectionAt: 0,
  detections: 0
};
let journeyRouteLayer = null;
let journeyStartMarker = null;
let journeyEndMarker = null;
const recentSubmittedTickets = [];

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

let _lucideRaf = 0;
function scheduleLucideIcons() {
  if (_lucideRaf || !window.lucide) return;
  _lucideRaf = requestAnimationFrame(() => {
    _lucideRaf = 0;
    try { window.lucide.createIcons(); } catch { /* ignore */ }
  });
}

function getStatusBadgeClass(status) {
  if (status === 'Active') return 'bg-rose-100 text-rose-800';
  if (status === 'Under Review') return 'bg-amber-100 text-amber-800';
  return 'bg-emerald-100 text-emerald-800';
}

async function civicApiFetch(url, options = {}) {
  const headers = new Headers(options.headers || {});
  const method = (options.method || 'GET').toUpperCase();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && window.CIVIC_CSRF_TOKEN) {
    headers.set('X-CSRF-Token', window.CIVIC_CSRF_TOKEN);
  }
  const response = await fetch(url, {
    ...options,
    headers,
    credentials: 'same-origin'
  });
  if (response.status === 401) {
    const next = encodeURIComponent(`${window.location.pathname}${window.location.search}`);
    window.location.href = `login.html?next=${next}`;
  }
  return response;
}

function addAccountControls() {
  const headerEl = document.querySelector('header');
  const user = window.CIVIC_AUTH_USER;
  if (!headerEl || !user || document.getElementById('civic-account-controls')) return;

  const strip = document.createElement('div');
  strip.id = 'civic-account-strip';
  strip.className = 'w-full';

  const inner = document.createElement('div');
  inner.className = 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-1.5 flex flex-wrap items-center justify-between gap-2';

  const leftTag = document.createElement('span');
  leftTag.className = 'text-xs font-bold tracking-wide';
  leftTag.textContent = 'CivicPulse J&K Workspace · Role-verified session';

  const controls = document.createElement('div');
  controls.id = 'civic-account-controls';
  const roleLabel = user.role === 'employee' ? 'Employee / Engineer' : (user.role === 'admin' ? 'Admin' : 'Citizen');
  controls.innerHTML = `
    <span>${escapeHtml(user.display_name)} · ${escapeHtml(roleLabel)}</span>
    ${user.role === 'admin' ? '<a href="admin.html">Admin Console</a>' : ''}
    <button id="civic-logout" type="button">Sign out</button>
  `;
  inner.appendChild(leftTag);
  inner.appendChild(controls);
  strip.appendChild(inner);
  headerEl.prepend(strip);

  // Hide staff-only Warning Centre nav tab for Citizen users so they never hit a 403 link
  if (user.role === 'citizen') {
    const warningNav = document.getElementById('nav-warning-centre');
    if (warningNav) warningNav.classList.add('hidden');
    const alertBannerBtn = document.querySelector('#emergency-alert-banner button');
    if (alertBannerBtn) {
      alertBannerBtn.setAttribute('onclick', "window.location.href='landslide.html'");
      const span = alertBannerBtn.querySelector('span');
      if (span) span.textContent = 'View Hazards';
    }
  }
  document.getElementById('civic-logout').addEventListener('click', async () => {
    const response = await civicApiFetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
    if (response.ok) window.location.href = 'login.html';
  });
}

function getWeatherScenarioName() {
  if (weatherMultiplier < 0.8) return 'dry';
  if (weatherMultiplier > 1.2) return 'cloudburst';
  return 'monsoon';
}

function initModelScenarioBar() {
  const mainEl = document.querySelector('main');
  if (!mainEl) return;
  if (!document.getElementById('unified-map') && !document.getElementById('pothole-table-body') && !document.getElementById('landslide-corridors-container')) {
    return;
  }
  if (document.getElementById('civic-scenario-bar')) return;

  const bar = document.createElement('div');
  bar.id = 'civic-scenario-bar';
  bar.className = 'mb-4 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm flex flex-wrap items-center justify-between gap-3 text-xs';
  bar.innerHTML = `
    <div class="flex flex-wrap items-center gap-2">
      <span class="font-bold text-slate-700 flex items-center gap-1.5">
        <i data-lucide="cpu" class="w-3.5 h-3.5 text-blue-600"></i>
        <span>AI Model:</span>
      </span>
      <select id="global-model-select" aria-label="Select active risk prediction model" class="bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 font-semibold text-slate-800 focus:ring-2 focus:ring-blue-500">
        <option value="ensemble" ${activeModelMode === 'ensemble' ? 'selected' : ''}>Ensemble Consensus (All Models)</option>
        <option value="rule_based" ${activeModelMode === 'rule_based' ? 'selected' : ''}>Rule-Based Heuristic</option>
        <option value="gradient_boosting" ${activeModelMode === 'gradient_boosting' ? 'selected' : ''}>Gradient Boosting (ML)</option>
        <option value="random_forest" ${activeModelMode === 'random_forest' ? 'selected' : ''}>Random Forest (ML)</option>
      </select>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <span class="font-bold text-slate-700 flex items-center gap-1.5">
        <i data-lucide="cloud-rain" class="w-3.5 h-3.5 text-sky-600"></i>
        <span>Weather:</span>
      </span>
      <select id="global-weather-select" aria-label="Select weather scenario" class="bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 font-semibold text-slate-800 focus:ring-2 focus:ring-blue-500">
        <option value="0.45">Dry Season (0.45×)</option>
        <option value="1.0" selected>Monsoon / Wet (1.0×)</option>
        <option value="1.45">Extreme Cloudburst (1.45×)</option>
      </select>
      <a id="global-export-csv" href="/api/export/corridors-csv?weather=monsoon" class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 px-2.5 py-1.5 font-semibold text-slate-700 transition">
        <i data-lucide="download" class="w-3.5 h-3.5 text-emerald-600"></i>
        <span>Export CSV</span>
      </a>
    </div>
  `;
  mainEl.prepend(bar);

  const modelSel = document.getElementById('global-model-select');
  const weatherSel = document.getElementById('global-weather-select');
  const exportLink = document.getElementById('global-export-csv');

  const onControlChange = async () => {
    activeModelMode = modelSel.value;
    weatherMultiplier = Number(weatherSel.value) || 1.0;
    if (exportLink) exportLink.href = `/api/export/corridors-csv?weather=${getWeatherScenarioName()}`;
    await refreshBackendPredictions();
    renderPotholeTable();
    renderHotspotsList();
    renderLandslideCorridors();
    updateLandslideChart();
    updateMapLayers();
    updateHeroKpis();
    selectSegmentForQuickPanel(currentSelectedSegmentId);
    alertToast(`Updated with ${modelSel.options[modelSel.selectedIndex].text} · ${getWeatherScenarioName().toUpperCase()} scenario.`);
  };

  modelSel.addEventListener('change', onControlChange);
  weatherSel.addEventListener('change', onControlChange);
}

async function refreshBackendPredictions() {
  if (!window.location.protocol.startsWith('http')) return;
  const scenario = getWeatherScenarioName();
  try {
    const [pRes, lRes] = await Promise.all([
      civicApiFetch(`/api/pothole-predictions?weather=${scenario}&model=${activeModelMode}`),
      civicApiFetch(`/api/landslide-risks?weather=${scenario}&model=${activeModelMode}`),
    ]);
    if (pRes.ok) {
      const pData = await pRes.json();
      backendPotholeMap = {};
      (pData.predictions || []).forEach(item => { backendPotholeMap[item.segment_id] = item; });
    }
    if (lRes.ok) {
      const lData = await lRes.json();
      backendLandslideMap = {};
      (lData.assessments || []).forEach(item => { backendLandslideMap[item.segment_id] = item; });
    }
  } catch (err) {
    console.warn('Using local heuristic fallback for predictions:', err);
  }
}

async function loadBackendAlerts() {
  if (!window.location.protocol.startsWith('http')) return;
  try {
    const res = await civicApiFetch('/api/alerts');
    if (!res.ok) return;
    const data = await res.json();
    if (Array.isArray(data.alerts) && data.alerts.length) {
      window.CIVIC_DATA.warning_alerts = data.alerts;
      renderAlerts();
      updateAlertTicker();
      updateHeroKpis();
    }
  } catch (err) {
    console.warn('Could not sync persisted alerts:', err);
  }
}

function syncPostToApi(endpoint, payload = {}) {
  if (!window.location.protocol.startsWith('http')) return;
  civicApiFetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  }).then(async response => {
    if (!response.ok) {
      const result = await response.json();
      throw new Error(result.error || `Request failed (${response.status}).`);
    }
  }).catch(error => alertToast(error.message || 'The action could not be saved.'));
}

function renderFactorBarsHtml(factors, theme) {
  const palette = theme === 'rose'
    ? { text: 'text-rose-800', track: 'bg-rose-200/50', bar: 'bg-rose-600' }
    : { text: 'text-amber-800', track: 'bg-amber-200/50', bar: 'bg-amber-600' };

  return factors.map(f => `
    <div>
      <div class="flex justify-between font-semibold text-slate-700">
        <span>${escapeHtml(f.name)}</span>
        <span class="font-mono ${palette.text}">${escapeHtml(f.weight)} (Contrib: ${escapeHtml(f.contribution)}%)</span>
      </div>
      <div class="w-full ${palette.track} h-1.5 rounded-full overflow-hidden mt-1">
        <div class="${palette.bar} h-1.5 rounded-full" style="width: ${Math.min(100, f.contribution * 2.5)}%"></div>
      </div>
      <div class="text-[10px] text-slate-500 mt-0.5 flex justify-between gap-2">
        <span>${escapeHtml(f.rawValue)}</span>
        <span class="italic text-right">${escapeHtml(f.detail)}</span>
      </div>
    </div>
  `).join('');
}

// Initialize only after the backend has verified the current session.
document.addEventListener('DOMContentLoaded', async () => {
  let authResponse;
  try {
    authResponse = await fetch('/api/auth/me', { credentials: 'same-origin' });
  } catch (error) {
    document.body.innerHTML = '<main class="p-8 text-center text-slate-700">CivicPulse could not connect to the server. Please retry.</main>';
    return;
  }
  if (authResponse.status === 401) {
    const next = encodeURIComponent(`${window.location.pathname}${window.location.search}`);
    window.location.replace(`login.html?next=${next}`);
    return;
  }
  if (!authResponse.ok) {
    document.body.innerHTML = '<main class="p-8 text-center text-slate-700">Your session could not be verified. Please sign in again.</main>';
    return;
  }
  const authData = await authResponse.json();
  window.CIVIC_AUTH_USER = authData.user;
  window.CIVIC_CSRF_TOKEN = authData.csrf_token;
  addAccountControls();

  riskEngine = new CivicRiskEngine();
  
  initNavigation();
  initModelScenarioBar();
  initRoadDamageDetection();
  initAutomaticRoadMonitor();
  initDialogLightDismissFallback();
  populateCorridorQuickJump();
  const needsPredictions = Boolean(
    document.getElementById('unified-map') ||
    document.getElementById('pothole-table-body') ||
    document.getElementById('landslide-corridors-container')
  );
  if (needsPredictions) {
    await refreshBackendPredictions();
  }
  initUnifiedMap();
  renderPotholeTable();
  renderHotspotsList();
  renderLandslideCorridors();
  initLandslideChart();
  renderAlerts();
  renderCitizenFeed();
  updateAlertTicker();
  updateHeroKpis();
  if (document.getElementById('unified-quick-panel')) {
    selectSegmentForQuickPanel(currentSelectedSegmentId);
  }
  loadBackendReports();
  loadBackendAlerts();
  if (document.getElementById('citizen-reports-feed') || document.getElementById('unified-map')) {
    window.setInterval(() => {
      if (!document.hidden) loadBackendReports();
    }, 12000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) loadBackendReports();
    });
  }

  // Initialize Lucide icons once per frame
  scheduleLucideIcons();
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
    const pageByTab = {
      'unified-map': 'map.html',
      'pothole-prediction': 'potholes.html',
      'landslide-risk': 'landslide.html',
      'warning-centre': 'warnings.html',
      'citizen-portal': 'citizen.html',
      'model-arch': 'architecture.html'
    };
    const targetContent = document.getElementById(`tab-content-${tabId}`);
    if (!targetContent && pageByTab[tabId]) {
      window.location.href = pageByTab[tabId];
      return;
    }

    document.querySelectorAll('.tab-pane').forEach(el => el.classList.add('hidden'));
    document.querySelectorAll('.nav-tab-btn').forEach(btn => {
      btn.classList.remove('bg-blue-600', 'text-white', 'shadow-sm');
      btn.classList.add('text-slate-300');
    });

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
// UNIFIED RISK MAP (LEAFLET + BASEMAPS + OSRM + NOMINATIM)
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

  basemapLayers = {
    street: (() => {
      const osmLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 19
      });
      let switchedToBackup = false;
      osmLayer.on('tileerror', () => {
        if (!switchedToBackup && activeBasemapLayer === osmLayer) {
          switchedToBackup = true;
          const backup = L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
            attribution: '&copy; OpenStreetMap &copy; CARTO',
            subdomains: 'abcd',
            maxZoom: 19
          });
          basemapLayers.street = backup;
          unifiedMap.removeLayer(osmLayer);
          activeBasemapLayer = backup.addTo(unifiedMap);
        }
      });
      return osmLayer;
    })(),
    terrain: L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, SRTM | <a href="https://opentopomap.org">OpenTopoMap</a>',
      maxZoom: 17
    }),
    satellite: L.layerGroup([
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
        maxZoom: 18
      }),
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 18
      })
    ])
  };

  activeBasemapLayer = basemapLayers.street.addTo(unifiedMap);
  unifiedMap.on('click', handleMapBackgroundClick);
  window.addEventListener('resize', () => unifiedMap?.invalidateSize());

  updateMapLayers();
  fitAllCorridorsOnMap();
  setTimeout(() => unifiedMap?.invalidateSize(), 150);
  enhanceCorridorsWithOSRM();
}

function fitAllCorridorsOnMap() {
  if (!unifiedMap) return;
  const allPts = [];
  window.CIVIC_DATA.segments.forEach(s => s.coordinates?.forEach(pt => allPts.push(pt)));
  window.CIVIC_DATA.citizen_reports.forEach(r => {
    if (Array.isArray(r.coordinates)) allPts.push(r.coordinates);
  });
  if (allPts.length > 0) {
    unifiedMap.fitBounds(L.latLngBounds(allPts), {
      paddingTopLeft: [24, 24],
      paddingBottomRight: [210, 24],
      maxZoom: 11
    });
  }
}

function switchBasemap(mode, btnEl) {
  if (!unifiedMap || !basemapLayers[mode]) return;
  if (activeBasemapLayer) {
    unifiedMap.removeLayer(activeBasemapLayer);
  }
  activeBasemapLayer = basemapLayers[mode].addTo(unifiedMap);

  document.querySelectorAll('.basemap-btn').forEach(btn => {
    btn.classList.remove('bg-blue-600', 'text-white');
    btn.classList.add('bg-slate-100', 'text-slate-700');
  });
  if (btnEl) {
    btnEl.classList.remove('bg-slate-100', 'text-slate-700');
    btnEl.classList.add('bg-blue-600', 'text-white');
  }
}

async function enhanceCorridorsWithOSRM() {
  if (typeof fetch !== 'function' || typeof AbortController === 'undefined') return;
  let updatedAny = false;

  await Promise.all(window.CIVIC_DATA.segments.map(async (seg) => {
    if (!seg.coordinates || seg.coordinates.length < 2) return;
    const coordsStr = seg.coordinates.map(([lat, lon]) => `${lon},${lat}`).join(';');
    const url = `https://router.project-osrm.org/route/v1/driving/${coordsStr}?overview=full&geometries=geojson`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);

    try {
      const resp = await fetch(url, { signal: controller.signal });
      if (!resp.ok) return;
      const data = await resp.json();
      const geomCoords = data?.routes?.[0]?.geometry?.coordinates;
      if (Array.isArray(geomCoords) && geomCoords.length > seg.coordinates.length) {
        seg.coordinates = geomCoords.map(([lon, lat]) => [lat, lon]);
        updatedAny = true;
      }
    } catch (_) {
      // Offline or rate-limited: keep built-in coordinates silently
    } finally {
      clearTimeout(timer);
    }
  }));

  if (updatedAny) {
    updateMapLayers(false);
  }
}

function findNearestLocalCorridor(lat, lon) {
  let nearest = window.CIVIC_DATA.segments[0];
  let bestDist = Infinity;
  window.CIVIC_DATA.segments.forEach(s => {
    const d = Math.hypot(s.center[0] - lat, s.center[1] - lon);
    if (d < bestDist) {
      bestDist = d;
      nearest = s;
    }
  });
  return nearest;
}

async function geocodeJourneyPlace(query) {
  if (window.location.protocol.startsWith('http')) {
    const resp = await fetch(`/api/geocode?q=${encodeURIComponent(query)}`);
    if (resp.ok) {
      const data = await resp.json();
      if (data.results?.length) return data.results[0];
    }
  }

  const normalized = query.trim().toLowerCase();
  const match = window.CIVIC_DATA.segments.find(s =>
    `${s.name} ${s.short_name} ${s.district} ${s.highway}`.toLowerCase().includes(normalized)
  );
  return match ? {
    display_name: `${match.name} (${match.district}, J&K)`,
    lat: match.center[0],
    lon: match.center[1],
    nearest_corridor_id: match.id,
    nearest_corridor_name: match.short_name
  } : null;
}

async function planJourney() {
  const startInput = document.getElementById('journey-start-input');
  const endInput = document.getElementById('journey-end-input');
  const button = document.getElementById('plan-journey-button');
  const summary = document.getElementById('journey-route-summary');
  const startQuery = startInput?.value.trim();
  const endQuery = endInput?.value.trim();

  if (!startQuery || !endQuery || !unifiedMap) {
    alertToast('Enter both a starting point and an ending point.');
    return;
  }

  if (button) {
    button.disabled = true;
    button.innerHTML = '<span>Planning...</span>';
  }

  try {
    const [start, end] = await Promise.all([
      geocodeJourneyPlace(startQuery),
      geocodeJourneyPlace(endQuery)
    ]);

    if (!start || !end) {
      alertToast('Could not find one or both journey locations. Try a J&K town or highway.');
      return;
    }

    const routeResp = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${start.lon},${start.lat};${end.lon},${end.lat}?overview=full&geometries=geojson&steps=false`
    );
    if (!routeResp.ok) throw new Error('Route service unavailable');
    const routeData = await routeResp.json();
    const route = routeData?.routes?.[0];
    if (!route?.geometry) throw new Error('No route found');

    clearJourneyLayers();

    const routeCoordinates = route.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
    journeyRouteLayer = L.polyline(routeCoordinates, {
      color: '#2563eb',
      weight: 6,
      opacity: 0.85
    }).addTo(unifiedMap);

    journeyStartMarker = L.marker([start.lat, start.lon], {
      title: `Starting point: ${start.display_name}`
    }).addTo(unifiedMap).bindPopup(`<strong>Start</strong><br>${escapeHtml(start.display_name)}`);
    journeyEndMarker = L.marker([end.lat, end.lon], {
      title: `Ending point: ${end.display_name}`
    }).addTo(unifiedMap).bindPopup(`<strong>End</strong><br>${escapeHtml(end.display_name)}`);

    unifiedMap.fitBounds(journeyRouteLayer.getBounds(), { padding: [40, 40], maxZoom: 12 });

    const distanceKm = route.distance / 1000;
    const durationMinutes = Math.round(route.duration / 60);
    const hours = Math.floor(durationMinutes / 60);
    const minutes = durationMinutes % 60;
    const durationText = hours > 0 ? `${hours} hr ${minutes} min` : `${minutes} min`;

    summary.classList.remove('hidden');
    summary.innerHTML = `
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <strong>Journey route:</strong>
          ${escapeHtml(start.display_name)} <span aria-hidden="true">&rarr;</span> ${escapeHtml(end.display_name)}
        </div>
        <div class="font-bold whitespace-nowrap">${distanceKm.toFixed(1)} km &bull; approx. ${durationText}</div>
      </div>
    `;
    alertToast(`Route planned: ${distanceKm.toFixed(1)} km, about ${durationText}.`);
  } catch (_) {
    alertToast('Unable to plan this journey. Check the locations or internet connection.');
  } finally {
    if (button) {
      button.disabled = false;
      button.innerHTML = '<i data-lucide="route" class="w-4 h-4"></i><span>Plan Journey</span>';
      if (window.lucide) window.lucide.createIcons();
    }
  }
}

function clearJourneyLayers() {
  if (journeyRouteLayer) unifiedMap.removeLayer(journeyRouteLayer);
  if (journeyStartMarker) unifiedMap.removeLayer(journeyStartMarker);
  if (journeyEndMarker) unifiedMap.removeLayer(journeyEndMarker);
  journeyRouteLayer = null;
  journeyStartMarker = null;
  journeyEndMarker = null;
}

function clearJourney() {
  clearJourneyLayers();
  const startInput = document.getElementById('journey-start-input');
  const endInput = document.getElementById('journey-end-input');
  const summary = document.getElementById('journey-route-summary');
  if (startInput) startInput.value = '';
  if (endInput) endInput.value = '';
  if (summary) {
    summary.innerHTML = '';
    summary.classList.add('hidden');
  }
  fitAllCorridorsOnMap();
}

async function searchMapPlace() {
  const input = document.getElementById('map-search-input');
  const query = (input?.value || '').trim();
  if (!query || !unifiedMap) return;

  try {
    let result = null;
    if (window.location.protocol.startsWith('http')) {
      const resp = await fetch(`/api/geocode?q=${encodeURIComponent(query)}`);
      if (resp.ok) {
        const data = await resp.json();
        result = data.results?.[0] || null;
      }
    }

    if (!result) {
      const qLower = query.toLowerCase();
      const match = window.CIVIC_DATA.segments.find(s =>
        `${s.name} ${s.short_name} ${s.district} ${s.highway}`.toLowerCase().includes(qLower)
      );
      if (match) {
        result = {
          display_name: `${match.name} (${match.district}, J&K)`,
          lat: match.center[0],
          lon: match.center[1],
          nearest_corridor_id: match.id,
          nearest_corridor_name: match.short_name,
          nearest_distance_km: 0
        };
      }
    }

    if (!result) {
      alertToast(`No J&K location found for "${query}". Try a town or highway like Banihal, Ramban, or NH-44.`);
      return;
    }

    if (searchResultMarker) unifiedMap.removeLayer(searchResultMarker);
    searchResultMarker = L.marker([result.lat, result.lon]).addTo(unifiedMap);

    const safePlace = escapeHtml(result.display_name);
    const safeCorrId = escapeHtml(result.nearest_corridor_id);
    const safeCorrName = escapeHtml(result.nearest_corridor_name);
    lastPickedMapPoint = {
      segmentId: result.nearest_corridor_id,
      lat: result.lat,
      lon: result.lon,
      placeLabel: query
    };

    searchResultMarker.bindPopup(`
      <div class="text-xs space-y-1.5 max-w-xs">
        <div class="font-bold text-slate-900">${safePlace}</div>
        <div class="text-[11px] text-slate-600">Nearest corridor: <strong>${safeCorrName}</strong> (${result.nearest_distance_km} km away)</div>
        <div class="grid grid-cols-2 gap-1.5 pt-1">
          <button type="button" onclick="selectSegmentForQuickPanel('${safeCorrId}', true)" class="bg-slate-900 text-white font-semibold py-1 px-2 rounded text-[11px]">Inspect Corridor</button>
          <button type="button" onclick="openReportModalAtPickedPoint()" class="bg-emerald-600 text-white font-semibold py-1 px-2 rounded text-[11px]">Report Here</button>
        </div>
      </div>
    `).openPopup();

    unifiedMap.flyTo([result.lat, result.lon], 12);
    selectSegmentForQuickPanel(result.nearest_corridor_id, false);
  } catch (_) {
    alertToast('Unable to search place right now. Try selecting a corridor from the dropdown.');
  }
}

async function handleMapBackgroundClick(e) {
  if (!unifiedMap) return;
  const { lat, lng } = e.latlng;
  const fallbackSeg = findNearestLocalCorridor(lat, lng);

  let placeName = `Near ${fallbackSeg.short_name} (${fallbackSeg.district})`;
  let nearestId = fallbackSeg.id;
  let nearestName = fallbackSeg.short_name;
  let distText = '';

  if (window.location.protocol.startsWith('http')) {
    try {
      const resp = await fetch(`/api/reverse-geocode?lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}`);
      if (resp.ok) {
        const data = await resp.json();
        placeName = data.display_name || placeName;
        if (data.nearest_corridor) {
          nearestId = data.nearest_corridor.id;
          nearestName = data.nearest_corridor.name;
          distText = ` (${data.nearest_corridor.distance_km} km away)`;
        }
      }
    } catch (_) {
      // Offline fallback already populated
    }
  }

  const safePlace = escapeHtml(placeName);
  const safeId = escapeHtml(nearestId);
  const safeName = escapeHtml(nearestName);
  lastPickedMapPoint = {
    segmentId: nearestId,
    lat,
    lon: lng,
    placeLabel: placeName.split(',')[0]
  };

  L.popup()
    .setLatLng([lat, lng])
    .setContent(`
      <div class="text-xs space-y-1.5 max-w-xs">
        <div class="font-bold text-slate-900">${safePlace}</div>
        <div class="text-[10px] font-mono text-slate-500">GPS: ${lat.toFixed(4)}, ${lng.toFixed(4)}</div>
        <div class="text-[11px] text-slate-600">Nearest corridor: <strong>${safeName}</strong>${escapeHtml(distText)}</div>
        <div class="grid grid-cols-2 gap-1.5 pt-1">
          <button type="button" onclick="selectSegmentForQuickPanel('${safeId}', false)" class="bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold py-1 px-2 rounded text-[11px]">Inspect Risk</button>
          <button type="button" onclick="openReportModalAtPickedPoint()" class="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold py-1 px-2 rounded text-[11px]">Report Here</button>
        </div>
      </div>
    `)
    .openOn(unifiedMap);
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

  // 1. Draw Road Segments (Polylines with high-contrast dark casing for Street visibility)
  if (typeFilter !== 'citizen' && document.getElementById('layer-toggle-segments')?.checked !== false) {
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

      const baseWeight = riskLevel === 'High' ? 6 : 4;
      const casingLine = L.polyline(seg.coordinates, {
        color: '#0f172a',
        weight: baseWeight + 4,
        opacity: 0.72,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false
      }).addTo(unifiedMap);
      segmentLayers.push(casingLine);

      const polyline = L.polyline(seg.coordinates, {
        color: lineColor,
        weight: baseWeight,
        opacity: 0.96,
        lineCap: 'round',
        lineJoin: 'round'
      }).addTo(unifiedMap);

      polyline.bindTooltip(
        `${escapeHtml(seg.short_name)} • Pothole: ${pEval.score} | Landslide: ${lEval.score}`,
        { sticky: true, direction: 'top' }
      );

      polyline.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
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

      if (!Array.isArray(report.coordinates) || report.coordinates.length !== 2) return;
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

      const marker = L.marker(report.coordinates, { icon: customIcon, zIndexOffset: 500 }).addTo(unifiedMap);
      marker.on('click', (e) => L.DomEvent.stopPropagation(e));
      
      const popupHtml = `
        <div class="text-xs space-y-1.5 p-1 max-w-xs">
          <div class="flex items-center justify-between gap-1">
            <span class="font-bold text-slate-500 text-[10px]">${escapeHtml(report.id)}</span>
            <span class="text-[10px] font-bold px-1.5 py-0.5 rounded ${getStatusBadgeClass(report.status)}">${escapeHtml(report.status)}</span>
          </div>
          <div class="font-bold text-slate-900 text-sm leading-tight">${escapeHtml(report.title)}</div>
          <div class="text-slate-600 text-[11px]">${escapeHtml(report.road_name)} (${escapeHtml(report.chainage)})</div>
          <p class="text-slate-500 text-[11px]">${escapeHtml(report.description)}</p>
          ${report.photo_url ? `<img src="${escapeHtml(report.photo_url)}" alt="Road damage report photo" loading="lazy" class="mt-1 max-h-32 w-full rounded border border-slate-200 object-cover">` : ''}
          ${formatReportCoordinates(report) ? `<div class="text-[10px] text-blue-700">GPS: ${escapeHtml(formatReportCoordinates(report))}</div>` : ''}
          <div class="text-[10px] text-slate-400">Reported by: ${escapeHtml(report.citizen_name)}${report.reporter_email ? ` · ${escapeHtml(report.reporter_email)}` : ''}</div>
          <div class="pt-1">
            <button onclick="selectSegmentForQuickPanel('${escapeHtml(report.road_segment_id)}')" class="w-full bg-blue-50 text-blue-700 border border-blue-200 font-semibold py-1 rounded text-[11px] hover:bg-blue-100">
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
    unifiedMap.fitBounds(L.latLngBounds(matchedBounds), {
      paddingTopLeft: [35, 35],
      paddingBottomRight: [215, 35],
      maxZoom: 12
    });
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
  fitAllCorridorsOnMap();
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

function updateHeroKpis() {
  const segs = window.CIVIC_DATA.segments;
  let highCorridors = 0;
  let hotspots = 0;

  segs.forEach(seg => {
    const pEval = riskEngine.evaluatePotholeRisk(seg, weatherMultiplier);
    const lEval = riskEngine.evaluateLandslideRisk(seg, weatherMultiplier);
    if (Math.max(pEval.score, lEval.score) >= 70) highCorridors++;
    if (seg.is_recurrence_hotspot) hotspots++;
  });

  const activeAlerts = window.CIVIC_DATA.warning_alerts.filter(a => a.status !== 'Resolved').length;
  const activeReports = window.CIVIC_DATA.citizen_reports.filter(r => r.status !== 'Resolved').length;

  const totalEl = document.getElementById('kpi-corridors-total');
  const highEl = document.getElementById('kpi-high-corridors');
  const hotEl = document.getElementById('kpi-hotspots');
  const issuesEl = document.getElementById('kpi-active-issues');

  if (totalEl) totalEl.textContent = segs.length;
  if (highEl) highEl.textContent = highCorridors;
  if (hotEl) hotEl.textContent = hotspots;
  if (issuesEl) issuesEl.textContent = activeAlerts + activeReports;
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
    unifiedMap.fitBounds(L.latLngBounds(seg.coordinates), {
      paddingTopLeft: [40, 40],
      paddingBottomRight: [215, 40],
      maxZoom: 12
    });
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

  // Scores & visual progress meters
  const pScoreEl = document.getElementById('panel-pothole-score');
  if (pScoreEl) pScoreEl.textContent = pEval.score;

  const pBarEl = document.getElementById('panel-pothole-bar');
  if (pBarEl) {
    pBarEl.style.width = `${Math.min(100, Math.max(4, pEval.score))}%`;
    pBarEl.className = `h-1.5 rounded-full transition-all duration-300 ${pEval.score >= 70 ? 'bg-rose-600' : (pEval.score >= 40 ? 'bg-amber-500' : 'bg-emerald-500')}`;
  }

  const pCatEl = document.getElementById('panel-pothole-category');
  if (pCatEl) {
    pCatEl.textContent = `${pEval.category.toUpperCase()} RISK`;
    pCatEl.className = `inline-block text-[10px] font-bold px-1.5 py-0.5 rounded mt-2 ${pEval.badgeColor}`;
  }

  const lScoreEl = document.getElementById('panel-landslide-score');
  if (lScoreEl) lScoreEl.textContent = lEval.score;

  const lBarEl = document.getElementById('panel-landslide-bar');
  if (lBarEl) {
    lBarEl.style.width = `${Math.min(100, Math.max(4, lEval.score))}%`;
    lBarEl.className = `h-1.5 rounded-full transition-all duration-300 ${lEval.score >= 70 ? 'bg-rose-600' : (lEval.score >= 42 ? 'bg-amber-500' : 'bg-emerald-500')}`;
  }

  const lCatEl = document.getElementById('panel-landslide-category');
  if (lCatEl) {
    lCatEl.textContent = `${lEval.category.toUpperCase()} RISK`;
    lCatEl.className = `inline-block text-[10px] font-bold px-1.5 py-0.5 rounded mt-2 ${lEval.badgeColor}`;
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
  let totalMonths = 0;

  const evaluatedSegments = window.CIVIC_DATA.segments.map(seg => {
    const localEval = riskEngine.evaluatePotholeRisk(seg, weatherMultiplier);
    const remote = backendPotholeMap[seg.id];
    const pEval = remote ? {
      ...localEval,
      score: remote.score,
      category: remote.category,
      priority: remote.priority || localEval.priority,
      badgeColor: remote.category === 'High'
        ? 'bg-rose-500/10 text-rose-600 border-rose-500/20'
        : (remote.category === 'Moderate'
          ? 'bg-amber-500/10 text-amber-600 border-amber-500/20'
          : 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20'),
      modelComparison: remote.model_comparison || null,
    } : localEval;
    if (pEval.category === 'High') highCount++;
    if (pEval.isRecurrenceHotspot) hotspotsCount++;
    totalMonths += pEval.monthsElapsed || 0;
    return { seg, pEval };
  });

  // Update overview metrics dynamically
  const highEl = document.getElementById('metric-pothole-high');
  if (highEl) highEl.textContent = highCount;

  const hotEl = document.getElementById('metric-pothole-hotspots');
  if (hotEl) hotEl.textContent = hotspotsCount;

  const avgMonthsEl = document.getElementById('metric-pothole-avg-months');
  if (avgMonthsEl && evaluatedSegments.length) {
    avgMonthsEl.textContent = (totalMonths / evaluatedSegments.length).toFixed(1);
  }

  const dispatchEl = document.getElementById('metric-pothole-dispatches');
  if (dispatchEl) {
    dispatchEl.textContent = `${highCount} ${highCount === 1 ? 'Crew' : 'Crews'}`;
  }

  // Filter & sort by score descending
  const filtered = evaluatedSegments.filter(({ seg, pEval }) => {
    if (filterVal !== 'all' && pEval.category !== filterVal) return false;
    if (searchVal && !seg.name.toLowerCase().includes(searchVal) && !seg.district.toLowerCase().includes(searchVal)) return false;
    return true;
  }).sort((a, b) => b.pEval.score - a.pEval.score);

  tbody.innerHTML = filtered.map(({ seg, pEval }) => {
    const primaryFactor = [...pEval.factors].sort((a, b) => b.contribution - a.contribution)[0];

    return `
      <tr class="hover:bg-slate-50 transition cursor-pointer" onclick="selectSegmentForQuickPanel('${seg.id}'); switchTab('unified-map');">
        <td class="py-3 px-4 font-semibold text-slate-800">
          <div>${seg.name}</div>
          <div class="text-[11px] font-normal text-slate-500">${seg.highway} &bull; ${seg.chainage_km}</div>
        </td>
        <td class="py-3 px-3 font-medium text-slate-600">${seg.district}</td>
        <td class="py-3 px-3 font-black text-slate-900 font-mono text-sm">
          <div>${pEval.score}</div>
          ${pEval.modelComparison ? `<div class="text-[9px] font-normal text-slate-400">RB:${pEval.modelComparison.rule_based?.score ?? '-'} · RF:${pEval.modelComparison.random_forest?.score ?? '-'} · GB:${pEval.modelComparison.gradient_boosting?.score ?? '-'}</div>` : ''}
        </td>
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

  scheduleLucideIcons();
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
    const localEval = riskEngine.evaluateLandslideRisk(seg, weatherMultiplier);
    const remote = backendLandslideMap[seg.id];
    const lEval = remote ? {
      ...localEval,
      score: remote.score,
      category: remote.category,
      badgeColor: remote.category === 'High'
        ? 'bg-rose-500/10 text-rose-600 border-rose-500/20'
        : (remote.category === 'Moderate'
          ? 'bg-amber-500/10 text-amber-600 border-amber-500/20'
          : 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20'),
      probs: remote.class_probabilities_pct || null,
      comparison: remote.model_comparison || null,
    } : localEval;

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
        <div class="p-2 bg-blue-50/60 border border-blue-200/60 rounded text-[10px] text-blue-900 space-y-1">
          <div><strong>Score:</strong> ${lEval.score} / 100${lEval.comparison ? ` <span class="font-mono text-slate-500">(RB:${lEval.comparison.rule_based?.score ?? '-'} · RF:${lEval.comparison.random_forest?.score ?? '-'} · GB:${lEval.comparison.gradient_boosting?.score ?? '-'})</span>` : ''}</div>
          ${lEval.probs ? `<div class="font-mono text-[10px]">RF Probs — Low ${lEval.probs.Low}% · Mod ${lEval.probs.Moderate}% · High ${lEval.probs.High}%</div>` : ''}
          <div><strong>Official Reference:</strong> ${lEval.officialAlertReference}</div>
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

  scheduleLucideIcons();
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
    syncPostToApi(`/api/alerts/${encodeURIComponent(alertId)}/acknowledge`, { acknowledged_by: alert.acknowledged_by });
    renderAlerts();
    updateAlertTicker();
    updateHeroKpis();
    alertToast(`Alert ${alertId} acknowledged and assigned to field engineer.`);
  }
}

function resolveAlert(alertId) {
  const alert = window.CIVIC_DATA.warning_alerts.find(a => a.id === alertId);
  if (alert) {
    alert.status = 'Resolved';
    alert.resolved_at = new Date().toISOString();
    alert.resolution_notes = 'Remediation completed by district road maintenance team.';
    syncPostToApi(`/api/alerts/${encodeURIComponent(alertId)}/resolve`, { resolution_notes: alert.resolution_notes });
    renderAlerts();
    updateAlertTicker();
    updateHeroKpis();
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
    const safeId = escapeHtml(report.id);
    return `
      <div class="p-4 hover:bg-slate-50 transition flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs">
        <div class="space-y-1 max-w-2xl">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="font-mono font-bold text-slate-800 text-[11px] bg-slate-100 px-2 py-0.5 rounded">${safeId}</span>
            <span class="font-semibold text-slate-500">${escapeHtml(report.district)} District &bull; ${escapeHtml(report.road_name)}</span>
            <span class="text-[10px] font-bold px-1.5 py-0.5 rounded ${getStatusBadgeClass(report.status)}">${escapeHtml(report.status)}</span>
          </div>
          <h4 class="font-bold text-slate-900 text-sm">${escapeHtml(report.title)}</h4>
          <p class="text-slate-600">${escapeHtml(report.description)}</p>
          ${report.photo_url ? `<img src="${escapeHtml(report.photo_url)}" alt="Road damage report photo" loading="lazy" class="max-h-48 rounded-lg border border-slate-200 object-cover">` : ''}
          ${report.area_name ? `<div class="text-[11px] text-slate-600">Area: ${escapeHtml(report.area_name)}</div>` : ''}
          ${report.reported_date ? `<div class="text-[11px] text-slate-500">Detected: ${escapeHtml(new Date(report.reported_date).toLocaleString())}</div>` : ''}
          ${report.sightings_count > 1 ? `<div class="text-[11px] font-semibold text-amber-700">${report.sightings_count} nearby detections merged</div>` : ''}
          <div class="text-[10px] ${formatReportCoordinates(report) ? 'text-blue-700' : 'text-slate-400'}">
            ${formatReportCoordinates(report) ? `GPS: ${escapeHtml(formatReportCoordinates(report))}` : 'GPS coordinates unavailable'}
          </div>
          <div class="flex items-center gap-4 text-slate-400 text-[11px] pt-1 flex-wrap">
            <span>Reported by: <strong class="text-slate-700">${escapeHtml(report.citizen_name)}</strong>${report.reporter_email ? ` (${escapeHtml(report.reporter_email)})` : ''}</span>
            <span>&bull;</span>
            <span>Assigned: <strong class="text-slate-700">${escapeHtml(report.assigned_to || 'PWD Sub-Division')}</strong></span>
            ${report.is_repeat_damage ? '<span class="text-red-600 font-bold">⚠️ Repeat Damage</span>' : ''}
          </div>
        </div>

        <div class="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
          <button onclick="upvoteReport('${safeId}')" class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 transition">
            <i data-lucide="thumbs-up" class="w-3.5 h-3.5 text-blue-600"></i>
            <span id="upvote-count-${safeId}" class="font-bold">${Number(report.upvotes) || 0}</span>
          </button>
          ${window.CIVIC_AUTH_USER && (window.CIVIC_AUTH_USER.role === 'employee' || window.CIVIC_AUTH_USER.role === 'admin') ? `
            <select aria-label="Update status for ${safeId}" onchange="updateReportStatus('${safeId}', this.value)" class="text-[11px] font-semibold bg-white border border-slate-300 rounded-lg px-2 py-1 text-slate-700 focus:ring-2 focus:ring-blue-500">
              <option value="Active" ${report.status === 'Active' ? 'selected' : ''}>Active</option>
              <option value="Under Review" ${report.status === 'Under Review' ? 'selected' : ''}>Under Review</option>
              <option value="Resolved" ${report.status === 'Resolved' ? 'selected' : ''}>Resolved</option>
            </select>
          ` : ''}
          <button onclick="viewTicketDirect('${safeId}')" class="text-blue-600 hover:text-blue-800 font-semibold text-xs">
            Track Ticket &rarr;
          </button>
        </div>
      </div>
    `;
  }).join('');

  scheduleLucideIcons();
}

async function loadBackendReports() {
  if (!window.location.protocol.startsWith('http')) return;
  if (!document.getElementById('citizen-reports-feed') && !document.getElementById('unified-map')) return;
  try {
    const response = await civicApiFetch('/api/reports');
    if (!response.ok) throw new Error(`Report API returned ${response.status}.`);
    const data = await response.json();
    if (!Array.isArray(data.reports)) throw new Error('Report API returned an invalid report list.');

    let changed = false;
    data.reports.forEach(report => {
      const existingIndex = window.CIVIC_DATA.citizen_reports.findIndex(existing => existing.id === report.id);
      if (existingIndex < 0) {
        window.CIVIC_DATA.citizen_reports.unshift(report);
        changed = true;
      } else {
        const existing = window.CIVIC_DATA.citizen_reports[existingIndex];
        if (JSON.stringify(existing) !== JSON.stringify(report)) {
          window.CIVIC_DATA.citizen_reports[existingIndex] = report;
          changed = true;
        }
      }
    });
    recentSubmittedTickets.splice(
      0,
      recentSubmittedTickets.length,
      ...data.reports.slice(0, 3).map(report => report.id)
    );
    renderRecentSubmittedTickets();
    if (!changed) return;
    renderCitizenFeed();
    updateMapLayers();
    updateHeroKpis();
  } catch (error) {
    console.error('Could not load synchronized citizen reports:', error);
  }
}

async function updateReportStatus(reportId, newStatus) {
  try {
    const res = await civicApiFetch(`/api/reports/${encodeURIComponent(reportId)}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: newStatus }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Status update failed (${res.status})`);
    const idx = window.CIVIC_DATA.citizen_reports.findIndex(r => r.id === reportId);
    if (idx >= 0) window.CIVIC_DATA.citizen_reports[idx] = data.report;
    renderCitizenFeed();
    updateMapLayers();
    alertToast(`Report ${reportId} updated to "${newStatus}".`);
  } catch (err) {
    alertToast(err.message || 'Could not update report status.');
    renderCitizenFeed();
  }
}

function upvoteReport(reportId) {
  const report = window.CIVIC_DATA.citizen_reports.find(r => r.id === reportId);
  if (report) {
    report.upvotes++;
    syncPostToApi(`/api/reports/${encodeURIComponent(reportId)}/upvote`);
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
        <strong>Ticket Not Found:</strong> No citizen grievance record matching ID <code class="font-mono font-bold">${escapeHtml(id)}</code> was found in J&amp;K PWD database.
      </div>
    `;
    return;
  }

  resultCard.classList.remove('hidden');
  resultCard.innerHTML = `
    <div class="space-y-3 text-xs">
      <div class="flex items-center justify-between pb-2 border-b border-slate-200">
        <div>
          <span class="font-mono font-bold text-slate-900 text-sm">${escapeHtml(report.id)}</span>
          <span class="text-slate-500 ml-2">${escapeHtml(report.district)} District</span>
        </div>
        <span class="font-bold px-2 py-0.5 rounded text-xs ${getStatusBadgeClass(report.status)}">
          ${escapeHtml(report.status)}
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
        <div class="font-bold text-slate-900">${escapeHtml(report.title)}</div>
        <p class="text-slate-600">${escapeHtml(report.description)}</p>
        <div class="text-[11px] ${formatReportCoordinates(report) ? 'text-blue-700' : 'text-slate-500'}">
          ${formatReportCoordinates(report) ? `GPS coordinates: ${escapeHtml(formatReportCoordinates(report))}` : 'GPS coordinates were not captured for this report.'}
        </div>
        <div class="text-[11px] text-slate-500 pt-1">
          Assigned Engineer: <strong class="text-slate-800">${escapeHtml(report.assigned_to || 'Ramban Sub-Division')}</strong>
        </div>
        ${report.inspector_notes ? `<div class="p-2 bg-blue-50 border border-blue-100 rounded text-blue-900 text-[11px] mt-1"><strong>Inspector Note:</strong> ${escapeHtml(report.inspector_notes)}</div>` : ''}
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
  const label = document.getElementById('recent-tickets-label');
  if (!strip) return;
  if (recentSubmittedTickets.length === 0) {
    strip.innerHTML = '';
    if (label) label.hidden = true;
    return;
  }
  if (label) {
    label.textContent = window.CIVIC_AUTH_USER?.role === 'citizen' ? 'Your recent tickets:' : 'Recent reports:';
    label.hidden = false;
  }
  strip.innerHTML = `
    ${recentSubmittedTickets.map(id => `
      <button type="button" onclick="viewTicketDirect('${id}')" class="px-2.5 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-mono text-[11px] font-bold transition">${id}</button>
    `).join('')}
  `;
}

// ==========================================
// SUBMIT REPORT MODAL (<dialog>)
// ==========================================
function openReportModalAtPickedPoint() {
  if (!lastPickedMapPoint) {
    openReportModal();
    return;
  }
  const { segmentId, lat, lon, placeLabel } = lastPickedMapPoint;
  openReportModal(segmentId);
  pendingReportLocation = {
    latitude: lat,
    longitude: lon,
    accuracy_m: null,
    captured_at: new Date().toISOString(),
    source: 'map_pin'
  };
  const chainageEl = document.getElementById('report-chainage');
  if (chainageEl && placeLabel) {
    chainageEl.value = placeLabel;
  }
  const gpsStatus = document.getElementById('report-gps-status');
  if (gpsStatus) {
    gpsStatus.textContent = `Pinned from map (${lat.toFixed(6)}, ${lon.toFixed(6)}).`;
    gpsStatus.classList.remove('hidden');
  }
  updateReportPhotoLocationStatus();
}

function openReportModal(preselectedSegmentId = null) {
  const modal = document.getElementById('modal-report-damage');
  if (!modal) return;

  resetRoadDamageDetection();
  reportLocationRequestId += 1;
  reportLocationRequest = null;
  pendingReportLocation = null;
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
  reportLocationRequestId += 1;
  reportLocationRequest = null;
  pendingReportLocation = null;
  resetRoadDamageDetection();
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
  requestReportLocation('device');
}

function requestReportLocation(source) {
  const gpsStatus = document.getElementById('report-gps-status');
  const requestId = ++reportLocationRequestId;
  pendingReportLocation = null;

  if (!navigator.geolocation) {
    reportLocationRequest = Promise.resolve(null);
    setReportLocationStatus('This browser does not support GPS location. You can still submit without coordinates.', true);
    return reportLocationRequest;
  }

  setReportLocationStatus(
    source === 'photo' ? 'Requesting device location to attach to this photo and report...' : 'Detecting your GPS location...',
    false
  );
  reportLocationRequest = new Promise(resolve => {
    navigator.geolocation.getCurrentPosition(
      pos => {
        if (requestId !== reportLocationRequestId) {
          resolve(null);
          return;
        }
        const { latitude, longitude, accuracy } = pos.coords;
        pendingReportLocation = {
          latitude,
          longitude,
          accuracy_m: Number.isFinite(accuracy) ? accuracy : null,
          captured_at: new Date(pos.timestamp).toISOString(),
          source
        };
        if (reportPhotoMeta) reportPhotoMeta.location = { ...pendingReportLocation };
        updateReportPhotoLocationStatus();
        const gpsMessage = `GPS captured: ${latitude.toFixed(6)}, ${longitude.toFixed(6)}${Number.isFinite(accuracy) ? ` (±${Math.round(accuracy)} m)` : ''}.`;
        if (gpsStatus) {
          gpsStatus.textContent = `${gpsMessage} Nearest corridor selected.`;
          gpsStatus.classList.remove('hidden');
        }

        let nearest = null;
        let bestDist = Infinity;
        window.CIVIC_DATA.segments.forEach(segment => {
          const distance = Math.hypot(segment.center[0] - latitude, segment.center[1] - longitude);
          if (distance < bestDist) {
            bestDist = distance;
            nearest = segment;
          }
        });
        if (nearest) {
          const districtEl = document.getElementById('report-district');
          if (districtEl) districtEl.value = nearest.district;
          updateReportRoadOptions(nearest.id);
        }
        resolve(pendingReportLocation);
      },
      error => {
        if (requestId !== reportLocationRequestId) {
          resolve(null);
          return;
        }
        pendingReportLocation = null;
        if (reportPhotoMeta) delete reportPhotoMeta.location;
        const message = error.code === error.PERMISSION_DENIED
          ? 'Location permission was denied. Allow location or use the GPS button; coordinates will be omitted if unavailable.'
          : error.code === error.TIMEOUT
            ? 'Could not get GPS before timeout. Try the GPS button again; coordinates will be omitted if unavailable.'
            : 'Could not determine your location. Check device location settings or use the GPS button.';
        setReportLocationStatus(message, true);
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
  return reportLocationRequest;
}

function setReportLocationStatus(message, isError) {
  const gpsStatus = document.getElementById('report-gps-status');
  const photoStatus = document.getElementById('report-photo-location-status');
  [gpsStatus, photoStatus].forEach(status => {
    if (!status) return;
    status.textContent = message;
    status.classList.remove('hidden', 'text-rose-700', 'text-slate-600');
    status.classList.add(isError ? 'text-rose-700' : 'text-slate-600');
  });
}

function updateReportPhotoLocationStatus() {
  const status = document.getElementById('report-photo-location-status');
  if (!status) return;
  if (!reportPhotoMeta) {
    status.textContent = 'Photo location: not captured. Add a photo to request GPS, or use the GPS button below.';
    status.classList.remove('text-rose-700');
    status.classList.add('text-slate-600');
    return;
  }
  const location = reportPhotoMeta.location || pendingReportLocation;
  if (!location) return;
  const accuracy = Number.isFinite(location.accuracy_m) ? ` (±${Math.round(location.accuracy_m)} m accuracy)` : '';
  status.textContent = `Photo location attached to report: ${location.latitude.toFixed(6)}, ${location.longitude.toFixed(6)}${accuracy}.`;
  status.classList.remove('hidden', 'text-rose-700');
  status.classList.add('text-slate-600');
}

function formatReportCoordinates(report) {
  const location = report.photo_location || report;
  const latitude = Number.isFinite(location.latitude) ? location.latitude : report.coordinates?.[0];
  const longitude = Number.isFinite(location.longitude) ? location.longitude : report.coordinates?.[1];
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return '';
  const accuracy = Number.isFinite(location.accuracy_m) ? ` (±${Math.round(location.accuracy_m)} m)` : '';
  return `${latitude.toFixed(6)}, ${longitude.toFixed(6)}${accuracy}`;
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

function initRoadDamageDetection() {
  const input = document.getElementById('report-photo');
  const analyzeButton = document.getElementById('analyze-report-photo');
  const clearButton = document.getElementById('clear-report-photo');
  const openCameraButton = document.getElementById('open-report-camera');
  const captureCameraButton = document.getElementById('capture-report-camera');
  const closeCameraButton = document.getElementById('close-report-camera');
  if (!input || !analyzeButton || !clearButton || !openCameraButton || !captureCameraButton || !closeCameraButton) return;

  input.addEventListener('change', () => {
    const file = input.files && input.files[0];
    if (!file) {
      resetRoadDamageDetection();
      return;
    }

    showRoadDamagePhoto(file);
    requestReportLocation('photo');
  });

  analyzeButton.addEventListener('click', analyzeRoadDamagePhoto);
  clearButton.addEventListener('click', () => resetRoadDamageDetection());
  openCameraButton.addEventListener('click', startReportCamera);
  captureCameraButton.addEventListener('click', captureReportCameraPhoto);
  closeCameraButton.addEventListener('click', () => {
    stopReportCamera();
    setRoadDamagePhotoStatus('Camera stopped.', false);
  });

  const reportModal = document.getElementById('modal-report-damage');
  if (reportModal) reportModal.addEventListener('close', () => resetRoadDamageDetection());
}

function showRoadDamagePhoto(file) {
  resetRoadDamageDetection(false);
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    setRoadDamagePhotoStatus('Choose a JPG, PNG, or WebP image.', true);
    const input = document.getElementById('report-photo');
    if (input) input.value = '';
    return;
  }
  if (file.size > 8 * 1024 * 1024) {
    setRoadDamagePhotoStatus('This image exceeds the 8 MB limit. Choose a smaller photo.', true);
    const input = document.getElementById('report-photo');
    if (input) input.value = '';
    return;
  }

  reportPhotoUrl = URL.createObjectURL(file);
  reportPhotoMeta = {
    file_name: file.name,
    file_size: file.size,
    type: file.type,
    location: null
  };
  const preview = document.getElementById('report-photo-preview');
  const previewWrap = document.getElementById('report-photo-preview-wrap');
  const fileName = document.getElementById('report-photo-name');
  if (preview && previewWrap && fileName) {
    preview.src = reportPhotoUrl;
    fileName.textContent = file.name;
    previewWrap.classList.remove('hidden');
    previewWrap.classList.add('flex');
  }
  setRoadDamagePhotoStatus('Photo ready. Sending to local RDD2022 RF-DETR-Nano model for analysis...', false);
  updateReportPhotoLocationStatus();
  window.setTimeout(analyzeRoadDamagePhoto, 50);
}

async function startReportCamera() {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    setRoadDamagePhotoStatus('Live camera is unavailable. Use a secure browser context or choose a photo instead.', true);
    return;
  }

  const openButton = document.getElementById('open-report-camera');
  const cameraWrap = document.getElementById('report-camera-wrap');
  const video = document.getElementById('report-camera-video');
  if (!video || !cameraWrap) return;

  if (openButton) {
    openButton.disabled = true;
    openButton.textContent = 'Opening camera...';
  }
  try {
    reportCameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false
    });
    video.srcObject = reportCameraStream;
    await video.play();
    cameraWrap.classList.remove('hidden');
    setRoadDamagePhotoStatus('Camera is live. Capture a road photo when ready; it stays on this device.', false);
  } catch (error) {
    stopReportCamera();
    const message = error.name === 'NotAllowedError'
      ? 'Camera permission was denied. Allow camera access or choose a photo instead.'
      : error.name === 'NotFoundError'
        ? 'No camera was found. Choose a photo instead.'
        : 'Could not start the camera. Check browser permissions or choose a photo instead.';
    setRoadDamagePhotoStatus(message, true);
  } finally {
    if (openButton) {
      openButton.disabled = Boolean(reportCameraStream);
      openButton.textContent = reportCameraStream ? 'Camera active' : 'Take live photo';
    }
  }
}

function stopReportCamera() {
  if (reportCameraStream) {
    reportCameraStream.getTracks().forEach(track => track.stop());
    reportCameraStream = null;
  }
  const video = document.getElementById('report-camera-video');
  const cameraWrap = document.getElementById('report-camera-wrap');
  if (video) video.srcObject = null;
  if (cameraWrap) cameraWrap.classList.add('hidden');
}

async function captureReportCameraPhoto() {
  const video = document.getElementById('report-camera-video');
  if (!video || !reportCameraStream || !video.videoWidth || !video.videoHeight) {
    setRoadDamagePhotoStatus('Wait for the camera preview before capturing.', true);
    return;
  }

  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) {
    setRoadDamagePhotoStatus('Photo capture is unavailable in this browser.', true);
    return;
  }
  context.drawImage(video, 0, 0, canvas.width, canvas.height);

  try {
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(result => {
        if (result) resolve(result);
        else reject(new Error('Could not capture a photo from the camera.'));
      }, 'image/jpeg', 0.9);
    });
    const file = new File([blob], `road-photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
    const input = document.getElementById('report-photo');
    if (input) input.value = '';
    showRoadDamagePhoto(file);
    requestReportLocation('photo');
  } catch (error) {
    setRoadDamagePhotoStatus(error.message || 'Photo capture failed. Try again or choose a photo.', true);
  }
}

function setRoadDamagePhotoStatus(message, isError) {
  const status = document.getElementById('report-photo-status');
  if (!status) return;
  status.textContent = message;
  status.classList.remove('hidden', 'text-rose-700', 'text-slate-700');
  status.classList.add(isError ? 'text-rose-700' : 'text-slate-700');
}

function setRoadDamagePhotoDetails(detection) {
  const details = document.getElementById('report-photo-details');
  if (!details) return;
  if (!detection) {
    details.classList.add('hidden');
    details.innerHTML = '';
    return;
  }

  const isRealModel = detection.method === 'rdd2022_rfdetr_nano';
  const severityClass = detection.suggested_severity === 'High'
    ? 'text-rose-700 bg-rose-50 border-rose-200'
    : detection.suggested_severity === 'Moderate'
      ? 'text-amber-700 bg-amber-50 border-amber-200'
      : 'text-emerald-700 bg-emerald-50 border-emerald-200';

  if (isRealModel) {
    const classBadgeColors = {
      pothole: 'bg-rose-100 text-rose-800 border-rose-200',
      alligator_crack: 'bg-orange-100 text-orange-800 border-orange-200',
      transverse_crack: 'bg-amber-100 text-amber-800 border-amber-200',
      longitudinal_crack: 'bg-blue-100 text-blue-800 border-blue-200'
    };
    const detections = Array.isArray(detection.detections) ? detection.detections : [];
    const annotatedHtml = detection.annotated_image_data_url
      ? `
        <div class="mt-2 overflow-hidden rounded-lg border border-slate-200 bg-slate-950">
          <img src="${escapeHtml(detection.annotated_image_data_url)}" alt="Annotated road damage detection preview" class="max-h-64 w-full object-contain">
        </div>
      `
      : '';

    const detectionsListHtml = detections.length > 0
      ? `
        <div class="mt-2 space-y-1.5">
          <div class="text-[10px] font-bold uppercase tracking-wide text-slate-500">Detected Regions (${detections.length})</div>
          <ul class="space-y-1">
            ${detections.slice(0, 8).map(item => {
              const badge = classBadgeColors[item.class_key] || 'bg-slate-100 text-slate-700 border-slate-200';
              const viewNote = item.tta_views > 1 ? ` · ${item.views_agreed}/${item.tta_views} views` : '';
              return `
                <li class="flex items-center justify-between gap-2 rounded border px-2 py-1 text-[11px] ${badge}">
                  <span class="font-semibold">${escapeHtml(item.label)} <span class="opacity-75">(${escapeHtml(item.code || '')})</span></span>
                  <span class="font-mono font-bold">${escapeHtml(item.confidence_percent)}%${escapeHtml(viewNote)} · ${escapeHtml(item.area_percent)}% area</span>
                </li>
              `;
            }).join('')}
          </ul>
          ${detections.length > 8 ? `<p class="text-[10px] text-slate-500">+ ${detections.length - 8} additional detected region(s).</p>` : ''}
        </div>
      `
      : '';

    const warnings = Array.isArray(detection.quality_warnings) ? detection.quality_warnings : [];
    const warningsHtml = warnings.length > 0
      ? `
        <div class="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-900">
          <strong class="font-semibold">Photo quality tip:</strong>
          <ul class="mt-1 list-disc pl-4 space-y-0.5">
            ${warnings.map(warning => `<li>${escapeHtml(warning)}</li>`).join('')}
          </ul>
        </div>
      `
      : '';

    const verdictBannerHtml = detection.damage_detected
      ? `
        <div class="mb-2 flex items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">
          <span>Road Damage Detected — ${escapeHtml(detection.primary_label || 'Surface Damage')} (${escapeHtml(detection.detection_count)} region${detection.detection_count === 1 ? '' : 's'})</span>
          <span class="rounded border px-2 py-0.5 text-[10px] font-bold ${severityClass}">${escapeHtml(detection.suggested_severity)} severity</span>
        </div>
      `
      : `
        <div class="mb-2 flex items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">
          <span>No Road Damage Detected</span>
          <span class="rounded border border-emerald-300 bg-white px-2 py-0.5 text-[10px] font-bold text-emerald-700">Road looks clear</span>
        </div>
      `;

    const modeText = detection.mode === 'accurate_tta' ? '2-view TTA (WBF)' : 'Fast single-pass';
    const peakScore = Number.isFinite(detection.peak_raw_confidence) ? `${escapeHtml(detection.peak_raw_confidence)}%` : '0%';
    details.innerHTML = `
      ${verdictBannerHtml}
      ${annotatedHtml}
      <dl class="mt-2 grid grid-cols-2 gap-2 text-[11px]">
        <div><dt class="text-slate-500">Model verdict</dt><dd class="font-semibold text-slate-800">${escapeHtml(detection.label)}</dd></div>
        <div><dt class="text-slate-500">${detection.damage_detected ? 'Top confidence' : 'Peak raw signal'}</dt><dd class="font-semibold text-slate-800">${detection.damage_detected ? `${escapeHtml(detection.confidence_score)}%` : peakScore}</dd></div>
        <div><dt class="text-slate-500">Inference mode</dt><dd class="font-semibold text-slate-800">${escapeHtml(modeText)}</dd></div>
        <div><dt class="text-slate-500">Processing time</dt><dd class="font-semibold text-slate-800">${escapeHtml(Math.round(detection.inference_time_ms || 0))} ms</dd></div>
        <div><dt class="text-slate-500">Image size</dt><dd class="font-semibold text-slate-800">${escapeHtml(detection.width)} x ${escapeHtml(detection.height)} px</dd></div>
        <div><dt class="text-slate-500">File</dt><dd class="truncate font-semibold text-slate-800" title="${escapeHtml(detection.file_name)}">${escapeHtml(detection.file_name)}</dd></div>
      </dl>
      ${detectionsListHtml}
      ${warningsHtml}
      <p class="mt-2 border-t border-slate-200 pt-2 text-[11px] text-slate-600">${escapeHtml(detection.recommendation)}</p>
      <p class="mt-1 text-[10px] text-slate-500">${escapeHtml(detection.disclaimer || 'No vision model is 100% accurate; please verify before submitting.')}</p>
    `;
    details.classList.remove('hidden');
    return;
  }

  details.innerHTML = `
    <div class="flex items-center justify-between gap-2">
      <strong class="text-slate-800">Photo Analysis Details</strong>
      <span class="rounded border px-2 py-1 text-[10px] font-bold ${severityClass}">${escapeHtml(detection.suggested_severity)} likelihood</span>
    </div>
    <dl class="mt-2 grid grid-cols-2 gap-2 text-[11px]">
      <div><dt class="text-slate-500">Detection</dt><dd class="font-semibold text-slate-800">${escapeHtml(detection.label)}</dd></div>
      <div><dt class="text-slate-500">Visual signal</dt><dd class="font-semibold text-slate-800">${detection.signal_score}/100</dd></div>
      <div><dt class="text-slate-500">Texture variation</dt><dd class="font-semibold text-slate-800">${detection.texture_variation}%</dd></div>
      <div><dt class="text-slate-500">Dark-area coverage</dt><dd class="font-semibold text-slate-800">${detection.dark_area_percent}%</dd></div>
      <div><dt class="text-slate-500">Image size</dt><dd class="font-semibold text-slate-800">${detection.width} x ${detection.height} px</dd></div>
      <div><dt class="text-slate-500">File</dt><dd class="truncate font-semibold text-slate-800" title="${escapeHtml(detection.file_name)}">${escapeHtml(detection.file_name)}</dd></div>
    </dl>
    <p class="mt-2 border-t border-slate-200 pt-2 text-[11px] text-slate-600">${escapeHtml(detection.recommendation)}</p>
  `;
  details.classList.remove('hidden');
}

function resetRoadDamageDetection(clearInput = true) {
  stopReportCamera();
  const input = document.getElementById('report-photo');
  const preview = document.getElementById('report-photo-preview');
  const previewWrap = document.getElementById('report-photo-preview-wrap');
  const fileName = document.getElementById('report-photo-name');
  const status = document.getElementById('report-photo-status');
  const analyzeButton = document.getElementById('analyze-report-photo');
  if (reportPhotoUrl) URL.revokeObjectURL(reportPhotoUrl);
  reportPhotoUrl = null;
  reportPhotoDetection = null;
  reportPhotoMeta = null;
  updateReportPhotoLocationStatus();
  setRoadDamagePhotoDetails(null);
  if (clearInput && input) input.value = '';
  if (preview) preview.removeAttribute('src');
  if (previewWrap) {
    previewWrap.classList.add('hidden');
    previewWrap.classList.remove('flex');
  }
  if (fileName) fileName.textContent = '';
  if (status) {
    status.textContent = '';
    status.classList.add('hidden');
    status.classList.remove('text-rose-700', 'text-slate-700');
  }
  if (analyzeButton) {
    analyzeButton.disabled = false;
    analyzeButton.textContent = 'Analyze photo';
  }
  const openCameraButton = document.getElementById('open-report-camera');
  if (openCameraButton) {
    openCameraButton.disabled = false;
    openCameraButton.textContent = 'Take live photo';
  }
}

function scoreRoadDamageCanvas(canvas, width, height, fileName) {
  const { data } = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
  let adjacentDifference = 0;
  let comparisons = 0;
  let darkPixels = 0;
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      const index = (y * canvas.width + x) * 4;
      const luminance = 0.299 * data[index] + 0.587 * data[index + 1] + 0.114 * data[index + 2];
      if (luminance < 55) darkPixels += 1;
      if (x + 1 < canvas.width) {
        const right = index + 4;
        const rightLuminance = 0.299 * data[right] + 0.587 * data[right + 1] + 0.114 * data[right + 2];
        adjacentDifference += Math.abs(luminance - rightLuminance);
        comparisons += 1;
      }
      if (y + 1 < canvas.height) {
        const below = index + canvas.width * 4;
        const belowLuminance = 0.299 * data[below] + 0.587 * data[below + 1] + 0.114 * data[below + 2];
        adjacentDifference += Math.abs(luminance - belowLuminance);
        comparisons += 1;
      }
    }
  }

  const pixelCount = canvas.width * canvas.height;
  const textureSignal = Math.min(1, (adjacentDifference / Math.max(1, comparisons)) / 48);
  const darkSignal = Math.min(1, (darkPixels / pixelCount) / 0.35);
  const signalScore = Math.round(30 + textureSignal * 45 + darkSignal * 25);
  return {
    method: 'simulated_visual_heuristic',
    label: signalScore >= 58 ? 'Possible surface damage' : 'No strong damage signal',
    signal_score: signalScore,
    texture_variation: Math.round(textureSignal * 100),
    dark_area_percent: Math.round((darkPixels / pixelCount) * 100),
    suggested_severity: signalScore >= 75 ? 'High' : signalScore >= 58 ? 'Moderate' : 'Low',
    width,
    height,
    file_name: fileName || 'Road photo',
    analyzed_at: new Date().toISOString()
  };
}

function encodeImageElementAsJpeg(image, maxSide = 1600, quality = 0.88) {
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Image encoding is unavailable in this browser.');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', quality);
}

async function analyzeRoadDamagePhoto() {
  if (!reportPhotoUrl) {
    setRoadDamagePhotoStatus('Choose a road photo first.', true);
    return;
  }

  const analyzeButton = document.getElementById('analyze-report-photo');
  if (analyzeButton) {
    analyzeButton.disabled = true;
    analyzeButton.textContent = 'Analyzing with AI model...';
  }
  setRoadDamagePhotoStatus('Running local RDD2022 RF-DETR-Nano model (2-view TTA)... first run may take ~15-20s to load weights.', false);

  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('The selected image could not be opened.'));
      image.src = reportPhotoUrl;
    });

    if (!window.location.protocol.startsWith('http')) {
      throw new Error('Open CivicPulse through its local server (http://127.0.0.1:8080) to run the road-damage AI model.');
    }

    const imageDataUrl = encodeImageElementAsJpeg(image, 1600, 0.88);
    const response = await civicApiFetch('/api/analyze-road-photo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image_data_url: imageDataUrl,
        mode: 'accurate',
        file_name: reportPhotoMeta ? reportPhotoMeta.file_name : 'Road photo',
        include_annotated_image: true
      })
    });
    const detection = await response.json();
    if (!response.ok) {
      throw new Error(detection.error || `Photo analysis failed (${response.status}).`);
    }

    reportPhotoDetection = detection;
    setRoadDamagePhotoDetails(reportPhotoDetection);

    if (detection.damage_detected) {
      const title = document.getElementById('report-title');
      const type = document.getElementById('report-type');
      const severity = document.getElementById('report-severity');
      const description = document.getElementById('report-desc');
      if (title && !title.value.trim()) title.value = detection.label;
      if (type && detection.suggested_report_type) type.value = detection.suggested_report_type;
      if (severity && detection.suggested_severity) severity.value = detection.suggested_severity;
      if (description && !description.value.trim()) {
        const summaryClasses = Object.entries(detection.class_counts || {})
          .map(([key, count]) => `${count} ${key.replace(/_/g, ' ')}`)
          .join(', ');
        description.value = `Local RDD2022 RF-DETR-Nano flagged ${summaryClasses || detection.label} (top confidence ${detection.confidence_score}%). Please verify visually before dispatch.`;
      }
      setRoadDamagePhotoStatus(
        `${detection.label} · Top model confidence: ${detection.confidence_score}% (${Math.round(detection.inference_time_ms || 0)} ms). Verify the highlighted box(es) before submitting.`,
        false
      );
    } else {
      setRoadDamagePhotoStatus(
        `No RDD2022 road damage detected (${Math.round(detection.inference_time_ms || 0)} ms). Review any photo-quality tips below or submit manually if damage is visible.`,
        false
      );
    }
  } catch (error) {
    reportPhotoDetection = null;
    setRoadDamagePhotoDetails(null);
    setRoadDamagePhotoStatus(error.message || 'Photo analysis failed. Try another image.', true);
  } finally {
    if (analyzeButton) {
      analyzeButton.disabled = false;
      analyzeButton.textContent = 'Analyze photo';
    }
  }
}

function initAutomaticRoadMonitor() {
  const section = document.getElementById('automatic-road-monitor');
  if (!section) return;
  document.getElementById('road-monitor-start')?.addEventListener('click', startAutomaticRoadMonitor);
  document.getElementById('road-monitor-stop')?.addEventListener('click', stopAutomaticRoadMonitor);
  refreshRoadMonitorCameras();
  navigator.mediaDevices?.addEventListener?.('devicechange', refreshRoadMonitorCameras);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && automaticRoadMonitor.stream) {
      stopAutomaticRoadMonitor();
      setRoadMonitorState('Paused: page hidden');
      setRoadMonitorMessage('Monitoring stopped because this tab is not visible. Restart it when safely parked.');
    }
  });
}

async function refreshRoadMonitorCameras() {
  const select = document.getElementById('road-monitor-camera');
  if (!select || !navigator.mediaDevices?.enumerateDevices) return;
  try {
    const selectedId = select.value;
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cameras = devices.filter(device => device.kind === 'videoinput');
    select.replaceChildren(new Option('Default camera (dashcam/UVC webcam exposed to browser)', ''));
    cameras.forEach((camera, index) => {
      select.add(new Option(camera.label || `Camera ${index + 1}`, camera.deviceId));
    });
    if (cameras.some(camera => camera.deviceId === selectedId)) select.value = selectedId;
  } catch (error) {
    console.error('Could not list camera devices:', error);
  }
}

async function startAutomaticRoadMonitor() {
  const startButton = document.getElementById('road-monitor-start');
  const consent = document.getElementById('road-monitor-consent');
  const select = document.getElementById('road-monitor-camera');
  const video = document.getElementById('road-monitor-video');
  if (!consent?.checked) {
    setRoadMonitorMessage('Confirm camera and GPS sharing before starting.');
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || !navigator.geolocation || !video) {
    setRoadMonitorState('Unavailable');
    setRoadMonitorMessage('This browser does not support camera and GPS access. Use HTTPS or localhost and try a compatible browser.');
    return;
  }
  if (!window.location.protocol.startsWith('http')) {
    setRoadMonitorState('Unavailable');
    setRoadMonitorMessage('Start CivicPulse through its local server or HTTPS to allow camera and GPS access.');
    return;
  }

  startButton.disabled = true;
  setRoadMonitorState('Connecting');
  setRoadMonitorMessage('Requesting camera and GPS permissions...');
  try {
    const deviceId = select?.value;
    const videoConstraints = deviceId
      ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
      : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } };
    automaticRoadMonitor.stream = await navigator.mediaDevices.getUserMedia({
      video: videoConstraints,
      audio: false
    });
    video.srcObject = automaticRoadMonitor.stream;
    await video.play();
    video.classList.remove('hidden');
    document.getElementById('road-monitor-stop')?.classList.remove('hidden');
    await refreshRoadMonitorCameras();

    automaticRoadMonitor.gpsWatchId = navigator.geolocation.watchPosition(
      position => {
        const previous = automaticRoadMonitor.location;
        const sampleTime = position.timestamp;
        const elapsedSeconds = previous ? (sampleTime - previous.timestamp_ms) / 1000 : 0;
        const distanceMeters = previous
          ? coordinatesDistanceMeters(
            previous.latitude,
            previous.longitude,
            position.coords.latitude,
            position.coords.longitude
          )
          : 0;
        const gpsNoiseMeters = previous
          ? Math.max(5, ((previous.accuracy_m || 0) + (position.coords.accuracy || 0)) / 2)
          : Infinity;
        const measuredSpeed = Number.isFinite(position.coords.speed)
          ? position.coords.speed
          : previous && elapsedSeconds > 0
            ? distanceMeters > gpsNoiseMeters ? distanceMeters / elapsedSeconds : 0
            : null;
        automaticRoadMonitor.location = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy_m: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
          captured_at: new Date(sampleTime).toISOString(),
          timestamp_ms: sampleTime,
          speed_mps: measuredSpeed
        };
        const accuracy = Number.isFinite(position.coords.accuracy) ? ` (±${Math.round(position.coords.accuracy)} m)` : '';
        const locationLabel = document.getElementById('road-monitor-location');
        const speedLabel = Number.isFinite(measuredSpeed) ? ` · ${Math.round(measuredSpeed * 3.6)} km/h` : '';
        if (locationLabel) locationLabel.textContent = `GPS fix: ${position.coords.latitude.toFixed(6)}, ${position.coords.longitude.toFixed(6)}${accuracy}${speedLabel}`;
      },
      error => {
        automaticRoadMonitor.location = null;
        automaticRoadMonitor.previousLocation = null;
        const reason = error.code === error.PERMISSION_DENIED
          ? 'Location permission denied. Automatic reports require GPS.'
          : error.code === error.TIMEOUT
            ? 'Waiting for GPS fix; reports are paused until location is available.'
            : 'GPS unavailable; check device location settings.';
        setRoadMonitorMessage(reason);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
    );
    automaticRoadMonitor.scanTimerId = window.setInterval(scanAutomaticRoadFrame, 2000);
    setRoadMonitorState('Monitoring');
    setRoadMonitorMessage('Scanning frames with local RDD2022 RF-DETR-Nano about every 2 seconds. Verified triggers are auto-submitted for staff review.');
  } catch (error) {
    stopAutomaticRoadMonitor();
    setRoadMonitorState('Not connected');
    const message = error.name === 'NotAllowedError'
      ? 'Camera permission denied. Allow camera access, then start again.'
      : error.name === 'NotFoundError'
        ? 'No compatible camera found. Connect a webcam/dashcam exposed as a browser camera.'
        : error.message || 'Could not start camera monitoring.';
    setRoadMonitorMessage(message);
  } finally {
    startButton.disabled = Boolean(automaticRoadMonitor.stream);
  }
}

function stopAutomaticRoadMonitor() {
  if (automaticRoadMonitor.scanTimerId !== null) {
    window.clearInterval(automaticRoadMonitor.scanTimerId);
    automaticRoadMonitor.scanTimerId = null;
  }
  if (automaticRoadMonitor.gpsWatchId !== null) {
    navigator.geolocation?.clearWatch(automaticRoadMonitor.gpsWatchId);
    automaticRoadMonitor.gpsWatchId = null;
  }
  if (automaticRoadMonitor.stream) {
    automaticRoadMonitor.stream.getTracks().forEach(track => track.stop());
    automaticRoadMonitor.stream = null;
  }
  automaticRoadMonitor.location = null;
  const video = document.getElementById('road-monitor-video');
  if (video) {
    video.srcObject = null;
    video.classList.add('hidden');
  }
  document.getElementById('road-monitor-stop')?.classList.add('hidden');
  const startButton = document.getElementById('road-monitor-start');
  if (startButton) startButton.disabled = false;
  if (!document.hidden) setRoadMonitorState('Not connected');
  const locationLabel = document.getElementById('road-monitor-location');
  if (locationLabel) locationLabel.textContent = 'GPS: monitoring stopped';
}

function setRoadMonitorState(message) {
  const state = document.getElementById('road-monitor-state');
  if (state) state.textContent = message;
}

function setRoadMonitorMessage(message) {
  const result = document.getElementById('road-monitor-last-result');
  if (result) result.textContent = message;
}

function coordinatesDistanceMeters(lat1, lon1, lat2, lon2) {
  const radians = value => value * Math.PI / 180;
  const latitudeDifference = radians(lat2 - lat1);
  const longitudeDifference = radians(lon2 - lon1);
  const haversine = Math.sin(latitudeDifference / 2) ** 2
    + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(longitudeDifference / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

async function scanAutomaticRoadFrame() {
  const video = document.getElementById('road-monitor-video');
  const location = automaticRoadMonitor.location;
  if (!video || !automaticRoadMonitor.stream || automaticRoadMonitor.processing || video.readyState < 2) return;
  if (!location || Date.now() - Date.parse(location.captured_at) > 30000) {
    setRoadMonitorMessage('Waiting for a fresh GPS fix. No report will be sent without GPS.');
    return;
  }
  if (Number.isFinite(location.accuracy_m) && location.accuracy_m > 100) {
    setRoadMonitorMessage(`GPS accuracy is too low (±${Math.round(location.accuracy_m)} m). Waiting for a better fix.`);
    return;
  }
  if (!Number.isFinite(location.speed_mps) || location.speed_mps < 2.5) {
    setRoadMonitorMessage('Waiting for vehicle movement (about 9 km/h). No report is sent while stationary.');
    return;
  }

  automaticRoadMonitor.processing = true;
  try {
    const captureCanvas = document.createElement('canvas');
    const captureScale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
    captureCanvas.width = Math.max(1, Math.round(video.videoWidth * captureScale));
    captureCanvas.height = Math.max(1, Math.round(video.videoHeight * captureScale));
    const captureContext = captureCanvas.getContext('2d');
    if (!captureContext) throw new Error('Could not capture the camera frame.');
    captureContext.drawImage(video, 0, 0, captureCanvas.width, captureCanvas.height);
    const photoDataUrl = captureCanvas.toDataURL('image/jpeg', 0.78);

    const analyzeResponse = await civicApiFetch('/api/analyze-road-photo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image_data_url: photoDataUrl,
        mode: 'fast',
        file_name: 'Live camera frame',
        include_annotated_image: false
      })
    });
    const detection = await analyzeResponse.json();
    if (!analyzeResponse.ok) {
      throw new Error(detection.error || `Camera frame analysis failed (${analyzeResponse.status}).`);
    }

    if (!detection.damage_detected || detection.confidence_score < 25) {
      setRoadMonitorMessage(`Last frame: no road damage detected (peak signal ${detection.peak_raw_confidence ?? 0}%, ${Math.round(detection.inference_time_ms || 0)} ms).`);
      return;
    }
    if (Date.now() - automaticRoadMonitor.lastDetectionAt < 20000) {
      setRoadMonitorMessage(`${detection.label} (${detection.confidence_score}%); waiting briefly to avoid repeated frame reports.`);
      return;
    }

    automaticRoadMonitor.lastDetectionAt = Date.now();
    const nearest = findNearestLocalCorridor(location.latitude, location.longitude);
    const detectedAt = new Date().toISOString();
    const summaryClasses = Object.entries(detection.class_counts || {})
      .map(([key, count]) => `${count} ${key.replace(/_/g, ' ')}`)
      .join(', ');
    const reportPayload = {
      title: `Automatic camera: ${detection.label}`,
      type: detection.primary_label || 'Road Surface Damage (Unclassified)',
      district: nearest.district,
      road_segment_id: nearest.id,
      road_name: nearest.name,
      area_name: `${nearest.short_name}, ${nearest.district}`,
      chainage: 'Automatic camera detection',
      severity: detection.suggested_severity || 'Moderate',
      description: `Local RDD2022 RF-DETR-Nano detected ${summaryClasses || detection.label} (top confidence ${detection.confidence_score}%). Engineer review required.`,
      auto_detected: true,
      detected_at: detectedAt,
      coordinates: [location.latitude, location.longitude],
      latitude: location.latitude,
      longitude: location.longitude,
      location_accuracy_m: location.accuracy_m,
      location_captured_at: location.captured_at,
      photo_location: { ...location, source: 'dashcam_or_webcam' },
      photo_data_url: photoDataUrl,
      photo_detection: detection
    };
    const response = await civicApiFetch('/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reportPayload)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `Automatic report failed (${response.status}).`);

    const savedReport = result.report;
    if (!result.duplicate || window.CIVIC_AUTH_USER.role !== 'citizen') {
      const existingIndex = window.CIVIC_DATA.citizen_reports.findIndex(report => report.id === savedReport.id);
      if (existingIndex >= 0) {
        window.CIVIC_DATA.citizen_reports[existingIndex] = savedReport;
      } else {
        window.CIVIC_DATA.citizen_reports.unshift(savedReport);
      }
    }
    automaticRoadMonitor.detections += 1;
    const outcome = result.duplicate ? 'Matched duplicate and added a sighting to' : 'Auto-submitted';
    setRoadMonitorMessage(`${outcome} ${savedReport.id}${savedReport.area_name ? ` · ${savedReport.area_name}` : ''} · ${location.latitude.toFixed(6)}, ${location.longitude.toFixed(6)} · ${detectedAt}`);
    renderCitizenFeed();
    updateMapLayers();
  } catch (error) {
    setRoadMonitorMessage(`Monitor error: ${error.message || 'Could not submit an automatic report.'}`);
  } finally {
    automaticRoadMonitor.processing = false;
  }
}

async function handleReportSubmit(e) {
  e.preventDefault();
  const submitButton = e.currentTarget.querySelector('button[type="submit"]');
  if (submitButton) submitButton.disabled = true;
  try {
    if (reportLocationRequest) await reportLocationRequest;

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
    let newTicketId = `JK-PWD-2026-${Math.floor(1000 + Math.random() * 9000)}`;
    const location = pendingReportLocation;
    const coordinates = location ? [location.latitude, location.longitude] : null;
    const photoLocation = reportPhotoMeta && location ? { ...location } : null;

    const newReport = {
      id: newTicketId,
      title,
      type,
      district,
      road_segment_id: segmentId,
      road_name: linkedSegment.name,
      chainage,
      coordinates,
      latitude: location ? location.latitude : null,
      longitude: location ? location.longitude : null,
      location_accuracy_m: location ? location.accuracy_m : null,
      location_captured_at: location ? location.captured_at : null,
      ...(photoLocation ? { photo_location: photoLocation } : {}),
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
      assigned_to: `${district} R&B Divisional Unit`,
      ...(reportPhotoDetection ? {
        photo_detection: {
          method: reportPhotoDetection.method,
          model_version: reportPhotoDetection.model_version,
          mode: reportPhotoDetection.mode,
          label: reportPhotoDetection.label,
          primary_class: reportPhotoDetection.primary_class,
          primary_label: reportPhotoDetection.primary_label,
          detection_count: reportPhotoDetection.detection_count,
          class_counts: reportPhotoDetection.class_counts,
          confidence_score: reportPhotoDetection.confidence_score,
          signal_score: reportPhotoDetection.signal_score,
          analyzed_at: reportPhotoDetection.analyzed_at
        }
      } : {})
    };

    if (window.location.protocol.startsWith('http')) {
      const response = await civicApiFetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newReport)
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `Report request failed (${response.status}).`);
      Object.assign(newReport, result.report);
      newTicketId = newReport.id;
    }

    window.CIVIC_DATA.citizen_reports.unshift(newReport);
    recentSubmittedTickets.unshift(newTicketId);
    linkedSegment.previous_pothole_reports_count = (linkedSegment.previous_pothole_reports_count || 0) + 1;
    if (isRepeat) {
      linkedSegment.repeated_damage_count = (linkedSegment.repeated_damage_count || 0) + 1;
      linkedSegment.is_recurrence_hotspot = true;
    }

    closeReportModal();
    document.getElementById('form-report-damage').reset();
    resetRoadDamageDetection();

    updateMapLayers();
    renderPotholeTable();
    renderHotspotsList();
    renderCitizenFeed();
    renderRecentSubmittedTickets();
    updateHeroKpis();

    alertToast(`Report submitted! Ticket ID: ${newTicketId}`);
    switchTab('citizen-portal');
    viewTicketDirect(newTicketId);
  } catch (error) {
    alertToast(`Report was not submitted: ${error.message || 'Check your connection and try again.'}`);
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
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

  // Render Pothole & Landslide factors using shared helper
  const potholeContainer = document.getElementById('modal-pothole-factors');
  if (potholeContainer) {
    potholeContainer.innerHTML = renderFactorBarsHtml(pEval.factors, 'amber');
  }

  const landslideContainer = document.getElementById('modal-landslide-factors');
  if (landslideContainer) {
    landslideContainer.innerHTML = renderFactorBarsHtml(lEval.factors, 'rose');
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

async function testLiveBackendApi() {
  const box = document.getElementById('api-live-status-box');
  if (!box) return;

  box.className = 'mb-6 p-4 rounded-xl border border-blue-200 bg-blue-50 text-blue-900 text-xs';
  box.textContent = 'Checking live Python REST endpoints (/api/health, /api/pothole-predictions, /api/landslide-risks)...';
  box.classList.remove('hidden');

  try {
    const scenario = getWeatherScenarioName();
    const [healthRes, modelRes, potholeRes, landslideRes] = await Promise.all([
      fetch('/api/health').then(r => { if (!r.ok) throw new Error('Health API error'); return r.json(); }),
      fetch('/api/model-status').then(r => { if (!r.ok) throw new Error('Model status API error'); return r.json(); }),
      civicApiFetch(`/api/pothole-predictions?weather=${scenario}&model=${activeModelMode}`).then(r => { if (!r.ok) throw new Error('Pothole API error'); return r.json(); }),
      civicApiFetch(`/api/landslide-risks?weather=${scenario}&model=${activeModelMode}`).then(r => { if (!r.ok) throw new Error('Landslide API error'); return r.json(); })
    ]);

    const visionReady = modelRes.road_damage_detector?.checkpoint_found ? 'Ready' : 'Missing weights';
    const tabularReady = `${modelRes.tabular_ml_suite?.loaded_count ?? 0}/${modelRes.tabular_ml_suite?.expected_count ?? 4} trained`;

    box.className = 'mb-6 p-4 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-950 text-xs space-y-1';
    box.innerHTML = `
      <div class="font-bold">Live Backend Connected (${escapeHtml(healthRes.status.toUpperCase())}) &mdash; ${escapeHtml(healthRes.hackathon || 'CivicPulse J&K')}</div>
      <div>Active AI Engines: <strong>${modelRes.total_models_available ?? 1} / 6</strong> (Tabular ML: <strong>${tabularReady}</strong> &bull; RF-DETR-Nano Vision: <strong>${visionReady}</strong>).</div>
      <div>Evaluated <strong>${potholeRes.count} corridors</strong> for pothole risk (${potholeRes.high_risk_count} High) and <strong>${landslideRes.count} mountain corridors</strong> for landslide susceptibility (${landslideRes.high_risk_count} High) under <strong>${escapeHtml(scenario)}</strong> scenario using <strong>${escapeHtml(activeModelMode)}</strong>.</div>
    `;
  } catch (err) {
    box.className = 'mb-6 p-4 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs';
    box.textContent = 'Python API server not reachable (are you opening index.html directly via file://?). Start the portal with start_portal.bat or python -B server.py to enable live REST endpoints.';
  }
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
