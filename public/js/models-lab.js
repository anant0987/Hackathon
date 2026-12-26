/**
 * CivicPulse J&K — AI Models Lab & Interactive What-If Risk Simulator
 * Connects live to /api/model-status and /api/simulate-risk.
 */
(() => {
  let featChartPothole = null;
  let featChartLandslide = null;
  let simulateTimer = null;

  const PRESETS = {
    ramban_monsoon: {
      weather: 1.0,
      months_since_repair: 28,
      previous_pothole_reports_count: 14,
      repeated_damage_count: 5,
      rainfall_7d_mm: 98,
      traffic_load_pcu: 16500,
      pci_score: 38,
      drainage_condition: 'Poor',
      slope_angle: 51.5,
      geological_susceptibility_rating: 88,
      rainfall_24h_mm: 36,
      soil_moisture_idx: 84,
      previous_road_blockages: 9,
    },
    srinagar_urban: {
      weather: 1.0,
      months_since_repair: 34,
      previous_pothole_reports_count: 24,
      repeated_damage_count: 7,
      rainfall_7d_mm: 42,
      traffic_load_pcu: 32000,
      pci_score: 41,
      drainage_condition: 'Poor',
      slope_angle: 3.5,
      geological_susceptibility_rating: 12,
      rainfall_24h_mm: 14,
      soil_moisture_idx: 64,
      previous_road_blockages: 0,
    },
    cloudburst: {
      weather: 1.45,
      months_since_repair: 22,
      previous_pothole_reports_count: 18,
      repeated_damage_count: 4,
      rainfall_7d_mm: 115,
      traffic_load_pcu: 15000,
      pci_score: 35,
      drainage_condition: 'Poor',
      slope_angle: 52,
      geological_susceptibility_rating: 92,
      rainfall_24h_mm: 58,
      soil_moisture_idx: 90,
      previous_road_blockages: 10,
    },
    fresh_highway: {
      weather: 0.45,
      months_since_repair: 3,
      previous_pothole_reports_count: 1,
      repeated_damage_count: 0,
      rainfall_7d_mm: 12,
      traffic_load_pcu: 6500,
      pci_score: 92,
      drainage_condition: 'Good',
      slope_angle: 14,
      geological_susceptibility_rating: 22,
      rainfall_24h_mm: 4,
      soil_moisture_idx: 30,
      previous_road_blockages: 0,
    },
  };

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function categoryBadge(cat) {
    if (cat === 'High') return 'bg-rose-100 text-rose-800 border-rose-200';
    if (cat === 'Moderate') return 'bg-amber-100 text-amber-800 border-amber-200';
    return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  }

  function barColor(cat) {
    if (cat === 'High') return 'bg-rose-600';
    if (cat === 'Moderate') return 'bg-amber-500';
    return 'bg-emerald-500';
  }

  function renderModelCards(status) {
    const grid = document.getElementById('models-status-grid');
    if (!grid) return;

    const vision = status.road_damage_detector || {};
    const suite = status.tabular_ml_suite || {};
    const models = suite.models || {};

    const cards = [
      {
        title: 'RF-DETR-Nano (RDD2022)',
        badge: vision.checkpoint_found ? 'Ready · Local GPU/CPU' : 'Weights Missing',
        badgeCls: vision.checkpoint_found ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800',
        type: 'Computer Vision · Object Detection',
        desc: 'Detects potholes (D40), alligator cracks (D20), transverse cracks (D10) & longitudinal cracks (D00) with 2-view TTA & annotated boxes.',
        metricLine: vision.loaded ? 'Loaded in memory' : (vision.checkpoint_found ? 'Checkpoint cached (auto-warms on start)' : 'Run download script'),
        accent: 'border-blue-200 bg-blue-50/40',
      },
      {
        title: 'Transparent Rule-Based Engine',
        badge: 'Active · Baseline',
        badgeCls: 'bg-emerald-100 text-emerald-800',
        type: 'Civil Engineering Heuristic',
        desc: '100% explainable weighted scoring anchored to asphalt oxidation, repeat failure cycles, drainage, Caine (1980) rainfall thresholds & slope angle.',
        metricLine: 'Zero black-box · Instant factor attribution',
        accent: 'border-slate-200 bg-white',
      },
      {
        title: 'Pothole Gradient Boosting',
        badge: models.pothole_gradient_boosting?.loaded ? 'Loaded · Trained' : 'Not Loaded',
        badgeCls: models.pothole_gradient_boosting?.loaded ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800',
        type: 'scikit-learn · Regressor',
        desc: 'Non-linear interaction model capturing traffic PCU × rainfall × poor drainage acceleration on asphalt degradation.',
        metricLine: models.pothole_gradient_boosting?.metrics
          ? `R² ${models.pothole_gradient_boosting.metrics.r2} · MAE ${models.pothole_gradient_boosting.metrics.mae} · RMSE ${models.pothole_gradient_boosting.metrics.rmse}`
          : 'Metrics unavailable',
        accent: 'border-amber-200 bg-amber-50/30',
      },
      {
        title: 'Pothole Random Forest',
        badge: models.pothole_random_forest?.loaded ? 'Loaded · Trained' : 'Not Loaded',
        badgeCls: models.pothole_random_forest?.loaded ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800',
        type: 'scikit-learn · Ensemble Trees',
        desc: 'Bagged decision forest (120 trees) estimating pothole risk scores robustly across edge road conditions.',
        metricLine: models.pothole_random_forest?.metrics
          ? `R² ${models.pothole_random_forest.metrics.r2} · MAE ${models.pothole_random_forest.metrics.mae} · RMSE ${models.pothole_random_forest.metrics.rmse}`
          : 'Metrics unavailable',
        accent: 'border-amber-200 bg-amber-50/30',
      },
      {
        title: 'Landslide Gradient Boosting',
        badge: models.landslide_gradient_boosting?.loaded ? 'Loaded · Trained' : 'Not Loaded',
        badgeCls: models.landslide_gradient_boosting?.loaded ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800',
        type: 'scikit-learn · Regressor',
        desc: 'Predicts Himalayan slope susceptibility (0–100) including seismic zone V amplification & rain-moisture surges.',
        metricLine: models.landslide_gradient_boosting?.metrics
          ? `R² ${models.landslide_gradient_boosting.metrics.r2} · MAE ${models.landslide_gradient_boosting.metrics.mae} · RMSE ${models.landslide_gradient_boosting.metrics.rmse}`
          : 'Metrics unavailable',
        accent: 'border-rose-200 bg-rose-50/30',
      },
      {
        title: 'Landslide Random Forest Classifier',
        badge: models.landslide_random_forest?.loaded ? 'Loaded · Trained' : 'Not Loaded',
        badgeCls: models.landslide_random_forest?.loaded ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800',
        type: 'scikit-learn · Classifier',
        desc: 'Outputs calibrated probability distribution across Low, Moderate & High landslide hazard classes (140 trees).',
        metricLine: models.landslide_random_forest?.metrics
          ? `Accuracy ${(models.landslide_random_forest.metrics.accuracy * 100).toFixed(1)}% · Macro F1 ${(models.landslide_random_forest.metrics.macro_f1 * 100).toFixed(1)}%`
          : 'Metrics unavailable',
        accent: 'border-rose-200 bg-rose-50/30',
      },
    ];

    grid.innerHTML = cards.map(c => `
      <div class="rounded-xl border ${c.accent} p-4 shadow-sm flex flex-col justify-between gap-2">
        <div>
          <div class="flex items-start justify-between gap-2 mb-1">
            <h4 class="font-bold text-slate-900 text-sm">${esc(c.title)}</h4>
            <span class="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full ${c.badgeCls}">${esc(c.badge)}</span>
          </div>
          <p class="text-[11px] font-semibold text-blue-700 mb-1.5">${esc(c.type)}</p>
          <p class="text-xs text-slate-600 leading-relaxed">${esc(c.desc)}</p>
        </div>
        <div class="pt-2 mt-1 border-t border-slate-200/70 text-[11px] font-mono text-slate-700">${esc(c.metricLine)}</div>
      </div>
    `).join('');

    const totalEl = document.getElementById('models-total-badge');
    if (totalEl) {
      totalEl.textContent = `${status.total_models_available || 0} / 6 Engines Ready`;
    }

    renderImportanceCharts(models);
  }

  function prettyFeatureName(key) {
    return key
      .replace(/_/g, ' ')
      .replace(/\bmm\b/gi, '(mm)')
      .replace(/\bpcu\b/gi, 'PCU')
      .replace(/\bpci\b/gi, 'PCI')
      .replace(/\bpct\b/gi, '%')
      .replace(/\b\w/g, ch => ch.toUpperCase());
  }

  function renderImportanceCharts(models) {
    if (typeof Chart === 'undefined') return;

    const pImp = models.pothole_gradient_boosting?.feature_importances_pct;
    const pCanvas = document.getElementById('chart-feat-pothole');
    if (pCanvas && pImp) {
      if (featChartPothole) featChartPothole.destroy();
      const labels = Object.keys(pImp).map(prettyFeatureName);
      const values = Object.values(pImp);
      featChartPothole = new Chart(pCanvas, {
        type: 'bar',
        data: {
          labels,
          datasets: [{
            label: 'Importance (%)',
            data: values,
            backgroundColor: '#fbbf24',
            borderColor: '#1e293b',
            borderWidth: 2,
            borderRadius: 8,
          }],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { beginAtZero: true, max: 45, ticks: { callback: v => `${v}%`, font: { family: 'Nunito', weight: '700' } } },
            y: { ticks: { font: { family: 'Nunito', weight: '700', size: 12 } } }
          },
        },
      });
    }

    const lImp = models.landslide_gradient_boosting?.feature_importances_pct;
    const lCanvas = document.getElementById('chart-feat-landslide');
    if (lCanvas && lImp) {
      if (featChartLandslide) featChartLandslide.destroy();
      const labels = Object.keys(lImp).map(prettyFeatureName);
      const values = Object.values(lImp);
      featChartLandslide = new Chart(lCanvas, {
        type: 'bar',
        data: {
          labels,
          datasets: [{
            label: 'Importance (%)',
            data: values,
            backgroundColor: '#fb7185',
            borderColor: '#1e293b',
            borderWidth: 2,
            borderRadius: 8,
          }],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { beginAtZero: true, max: 45, ticks: { callback: v => `${v}%`, font: { family: 'Nunito', weight: '700' } } },
            y: { ticks: { font: { family: 'Nunito', weight: '700', size: 12 } } }
          },
        },
      });
    }
  }

  function readSimInputs() {
    const val = id => document.getElementById(id)?.value;
    const num = (id, fallback) => {
      const n = Number(val(id));
      return Number.isFinite(n) ? n : fallback;
    };
    const months = num('sim-months', 18);
    const d = new Date();
    d.setMonth(d.getMonth() - Math.round(months));
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(Math.min(28, d.getDate())).padStart(2, '0');

    return {
      weather_multiplier: num('sim-weather', 1.0),
      model_mode: 'ensemble',
      months_since_repair: months,
      last_repair_date: `${yyyy}-${mm}-${dd}`,
      previous_pothole_reports_count: num('sim-reports', 10),
      repeated_damage_count: num('sim-repeats', 3),
      rainfall_7d_mm: num('sim-rain7d', 65),
      traffic_load_pcu: num('sim-traffic', 15000),
      pci_score: num('sim-pci', 50),
      drainage_condition: val('sim-drainage') || 'Poor',
      slope_angle: num('sim-slope', 44),
      geological_susceptibility_rating: num('sim-geo', 80),
      rainfall_24h_mm: num('sim-rain24h', 28),
      soil_moisture_idx: num('sim-moisture', 72),
      previous_road_blockages: num('sim-blockages', 5),
    };
  }

  function syncSliderLabels() {
    const map = [
      ['sim-months', 'sim-months-val', v => `${v} mo`],
      ['sim-reports', 'sim-reports-val', v => `${v}`],
      ['sim-repeats', 'sim-repeats-val', v => `${v}x`],
      ['sim-rain7d', 'sim-rain7d-val', v => `${v} mm`],
      ['sim-traffic', 'sim-traffic-val', v => `${Number(v).toLocaleString()} PCU`],
      ['sim-pci', 'sim-pci-val', v => `${v}`],
      ['sim-slope', 'sim-slope-val', v => `${v}°`],
      ['sim-geo', 'sim-geo-val', v => `${v}/100`],
      ['sim-rain24h', 'sim-rain24h-val', v => `${v} mm`],
      ['sim-moisture', 'sim-moisture-val', v => `${v}%`],
      ['sim-blockages', 'sim-blockages-val', v => `${v}`],
    ];
    map.forEach(([inputId, labelId, fmt]) => {
      const inp = document.getElementById(inputId);
      const lbl = document.getElementById(labelId);
      if (inp && lbl) lbl.textContent = fmt(inp.value);
    });
  }

  function renderComparisonBars(comparison) {
    const labels = [
      ['ensemble', 'Ensemble Consensus'],
      ['rule_based', 'Rule-Based Heuristic'],
      ['gradient_boosting', 'Gradient Boosting (ML)'],
      ['random_forest', 'Random Forest (ML)'],
    ];
    return labels
      .filter(([k]) => comparison && comparison[k])
      .map(([k, title]) => {
        const item = comparison[k];
        const isTop = k === 'ensemble';
        return `
          <div class="${isTop ? 'p-2 rounded-lg bg-slate-900 text-white' : ''}">
            <div class="flex items-center justify-between text-xs mb-1">
              <span class="font-semibold ${isTop ? 'text-sky-200' : 'text-slate-700'}">${esc(title)}</span>
              <span class="font-mono font-bold ${isTop ? 'text-white' : 'text-slate-900'}">${item.score} / 100 · ${esc(item.category)}</span>
            </div>
            <div class="w-full h-2 rounded-full ${isTop ? 'bg-white/15' : 'bg-slate-200'} overflow-hidden">
              <div class="h-2 rounded-full transition-all duration-300 ${barColor(item.category)}" style="width: ${Math.min(100, Math.max(2, item.score))}%"></div>
            </div>
          </div>
        `;
      }).join('');
  }

  async function runSimulation() {
    const outBox = document.getElementById('sim-results');
    if (!outBox) return;
    if (!window.CIVIC_CSRF_TOKEN) {
      outBox.innerHTML = '<div class="text-xs text-slate-500 p-4">Sign in to run the live multi-model simulator.</div>';
      return;
    }

    const payload = readSimInputs();
    try {
      const res = await fetch('/api/simulate-risk', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': window.CIVIC_CSRF_TOKEN,
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Simulation error (${res.status})`);
      }
      const data = await res.json();
      const p = data.pothole_prediction;
      const l = data.landslide_susceptibility;
      const probs = l.class_probabilities_pct || null;

      outBox.innerHTML = `
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-3">
            <div class="flex items-center justify-between gap-2">
              <h4 class="font-bold text-slate-900 text-sm">Pothole Risk Prediction</h4>
              <span class="px-2.5 py-0.5 rounded-full text-xs font-bold border ${categoryBadge(p.category)}">${esc(p.category)} · ${p.score}</span>
            </div>
            <div class="space-y-2.5">${renderComparisonBars(p.model_comparison)}</div>
            <div class="pt-2 border-t border-amber-200/70 text-[11px] text-slate-700 space-y-1">
              <div><strong>Priority:</strong> ${esc(p.priority)}</div>
              <div><strong>Recommended Action:</strong> ${esc(p.recommended_action)}</div>
            </div>
          </div>

          <div class="rounded-xl border border-rose-200 bg-rose-50/40 p-4 space-y-3">
            <div class="flex items-center justify-between gap-2">
              <h4 class="font-bold text-slate-900 text-sm">Landslide Susceptibility</h4>
              <span class="px-2.5 py-0.5 rounded-full text-xs font-bold border ${categoryBadge(l.category)}">${esc(l.category)} · ${l.score}</span>
            </div>
            <div class="space-y-2.5">${renderComparisonBars(l.model_comparison)}</div>
            ${probs ? `
              <div class="pt-2 border-t border-rose-200/70 text-[11px]">
                <div class="font-semibold text-slate-700 mb-1">Random Forest Class Probabilities:</div>
                <div class="flex h-3 w-full rounded-full overflow-hidden bg-slate-200">
                  <div class="bg-emerald-500" style="width: ${probs.Low || 0}%" title="Low ${probs.Low || 0}%"></div>
                  <div class="bg-amber-500" style="width: ${probs.Moderate || 0}%" title="Moderate ${probs.Moderate || 0}%"></div>
                  <div class="bg-rose-600" style="width: ${probs.High || 0}%" title="High ${probs.High || 0}%"></div>
                </div>
                <div class="flex justify-between mt-1 font-mono text-[10px] text-slate-600">
                  <span>Low ${probs.Low || 0}%</span>
                  <span>Moderate ${probs.Moderate || 0}%</span>
                  <span>High ${probs.High || 0}%</span>
                </div>
              </div>
            ` : ''}
            <div class="pt-2 border-t border-rose-200/70 text-[11px] text-slate-700 space-y-1">
              <div><strong>Urgency:</strong> ${esc(l.inspection_urgency)}</div>
              <div><strong>Action:</strong> ${esc(l.recommended_action)}</div>
            </div>
          </div>
        </div>
      `;
    } catch (err) {
      outBox.innerHTML = `<div class="p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-800">${esc(err.message)}</div>`;
    }
  }

  function scheduleSimulation() {
    syncSliderLabels();
    clearTimeout(simulateTimer);
    simulateTimer = setTimeout(runSimulation, 140);
  }

  window.applySimPreset = function (key) {
    const p = PRESETS[key];
    if (!p) return;
    const setter = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.value = String(v);
    };
    setter('sim-weather', p.weather);
    setter('sim-months', p.months_since_repair);
    setter('sim-reports', p.previous_pothole_reports_count);
    setter('sim-repeats', p.repeated_damage_count);
    setter('sim-rain7d', p.rainfall_7d_mm);
    setter('sim-traffic', p.traffic_load_pcu);
    setter('sim-pci', p.pci_score);
    setter('sim-drainage', p.drainage_condition);
    setter('sim-slope', p.slope_angle);
    setter('sim-geo', p.geological_susceptibility_rating);
    setter('sim-rain24h', p.rainfall_24h_mm);
    setter('sim-moisture', p.soil_moisture_idx);
    setter('sim-blockages', p.previous_road_blockages);
    syncSliderLabels();
    runSimulation();
  };

  async function initLab() {
    if (!document.getElementById('models-status-grid')) return;

    try {
      const res = await fetch('/api/model-status');
      if (res.ok) {
        const status = await res.json();
        renderModelCards(status);
      }
    } catch (err) {
      console.error('Could not load model status:', err);
    }

    const simForm = document.getElementById('sim-form');
    if (simForm) {
      simForm.addEventListener('input', scheduleSimulation);
      simForm.addEventListener('change', scheduleSimulation);
      syncSliderLabels();
      // Wait briefly for app.js auth check to populate CIVIC_CSRF_TOKEN
      let tries = 0;
      const waitAuth = setInterval(() => {
        tries += 1;
        if (window.CIVIC_CSRF_TOKEN || tries > 30) {
          clearInterval(waitAuth);
          runSimulation();
        }
      }, 100);
    }
  }

  document.addEventListener('DOMContentLoaded', initLab);
})();
