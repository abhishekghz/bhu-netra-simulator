/* BHU-NETRA simulator: user interface. All models live in core.js. */
{
  const B = window.BHU;
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const nf = (v, d) => (v === null || v === undefined || !isFinite(v)) ? '–' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d === undefined ? 2 : d, minimumFractionDigits: 0 });
  const sig = (v, n) => (!isFinite(v) ? '–' : Math.abs(v) >= 1e5 || (Math.abs(v) < 1e-3 && v !== 0) ? v.toExponential(n - 1 || 2) : nf(v, Math.max(0, (n || 3) - 1 - Math.floor(Math.log10(Math.abs(v) || 1)))));
  const probe = document.createElement('span');
  probe.hidden = true;
  document.body.appendChild(probe);
  const css = (name) => { probe.style.color = `var(${name})`; return getComputedStyle(probe).color; }; // resolved rgb, also for canvas

  // ------------------------------------------------------------------ inputs
  const F = (id, label, unit, value, o) => Object.assign({ id, label, unit, value }, o || {});
  const SEL = (id, label, value, options, o) => Object.assign({ id, label, value, options, select: true }, o || {});

  const FORMS = {
    a: [
      { legend: 'Mapping goal', fields: [
        SEL('a_region', 'Region', 'india', [['globe', 'Whole Earth'], ['north', 'Northern hemisphere (half the Earth)'], ['south', 'Southern hemisphere (half the Earth)'], ['band30', '30°S to 30°N (half the Earth)'], ['india', 'India (study box)'], ['ganga', 'Ganga basin (study box)'], ['brahmaputra', 'Assam and Brahmaputra (study box)'], ['custom', 'Custom box']], { wide: true }),
        F('a_lat0', 'South edge', '°N', 8, { show: () => S.a_region === 'custom' }), F('a_lat1', 'North edge', '°N', 37.1, { show: () => S.a_region === 'custom' }),
        F('a_lon0', 'West edge', '°E', 68.1, { show: () => S.a_region === 'custom' }), F('a_lon1', 'East edge', '°E', 97.4, { show: () => S.a_region === 'custom' }),
        F('a_res', 'Map resolution', 'm', 30, { min: 1 }), F('a_years', 'New map every', 'years', 1, { min: 0.05 }),
        SEL('a_season', 'Map in which season', 'all', [['all', 'All year'], ['dry', 'Dry season only, Nov to Mar (about 25 % cloud over India)'], ['monsoon', 'Monsoon only, Jun to Sep (about 75 % cloud)']], { wide: true }),
        F('a_cloud', 'Cloud cover', '%', 55, { min: 0, max: 99, show: () => S.a_season === 'all' }), F('a_pobs', 'Cloud-free chance wanted', '%', 80, { min: 1, max: 99.9 }),
        SEL('a_overlap', 'Swath overlap model', 'random', [['random', 'Random overlap (real orbits)'], ['none', 'No overlap (Hancock 2021)']], { wide: true }),
        SEL('a_ppo', 'Useful passes per orbit', '1', [['1', '1 (night only)'], ['2', '2 (day and night)']], { wide: true }),
      ] },
      { legend: 'Satellite and laser', fields: [
        SEL('a_preset', 'Preset', 'hancock', [['hancock', 'Hancock 2021 reference'], ['eq21', 'Hancock, energy from eq. 2.1'], ['custom', 'Custom']], { wide: true, preset: true }),
        F('a_power', 'Laser output power', 'W', 12), F('a_alt', 'Altitude', 'km', 405),
        F('a_area', 'Telescope area', 'm²', 0.5), F('a_q', 'Detector efficiency', '0–1', 0.45),
        F('a_rho', 'Ground reflectance', '0–1', 0.4), F('a_tau', 'Atmosphere, one way', '0–1', 0.8),
        SEL('a_emode', 'Shot energy', 'fixed', [['fixed', 'Fixed value'], ['eq21', 'From detected energy (eq. 2.1)']], { wide: true }),
        F('a_eshot', 'Energy per shot', 'mJ', 5, { show: () => S.a_emode === 'fixed' }), F('a_edet', 'Detected energy needed', 'fJ', 0.281, { show: () => S.a_emode === 'eq21' }),
        F('a_peak', 'Peak-power ratio over region', '×', 1, { min: 1, show: () => S.a_region !== 'globe' }), F('a_cost', 'Cost per satellite', 'US$ M', 760),
      ] },
    ],
    b: [
      { legend: 'Sensor', fields: [
        SEL('b_preset', 'Preset', 'gedi', [['gedi', 'GEDI-like (1064 nm, 5 mJ)'], ['icesat2', 'ICESat-2-like (532 nm, photon counting)'], ['custom', 'Custom']], { wide: true, preset: true }),
        SEL('b_wl', 'Wavelength', '1064', [['1064', '1064 nm'], ['532', '532 nm']]), F('b_e', 'Energy per shot', 'mJ', 5),
        F('b_prf', 'Shots per second', 'Hz', 242), F('b_alt', 'Altitude', 'km', 405),
        F('b_area', 'Telescope area', 'm²', 0.5), F('b_q', 'Detector efficiency', '0–1', 0.45),
        F('b_div', 'Beam divergence', 'µrad', 56), F('b_fov', 'Receiver field of view', 'µrad', 120),
        F('b_filt', 'Filter bandwidth', 'nm', 0.8), F('b_pulse', 'Pulse width', 'ns', 15.6),
        F('b_jit', 'Timing jitter', 'ns', 0.2), F('b_dark', 'Dark counts', 'Hz', 1000), F('b_opt', 'Receiver optics', '0–1', 0.9),
      ] },
      { legend: 'Scene', fields: [
        SEL('b_light', 'Light', 'night', [['night', 'Night'], ['day', 'Day']]), F('b_sza', 'Sun zenith angle', '°', 30, { show: () => S.b_light === 'day' }),
        F('b_cc', 'Canopy cover', '%', 0, { min: 0, max: 100 }), F('b_slope', 'Terrain slope', '°', 0, { min: 0, max: 60 }),
        F('b_cod', 'Cloud or haze optical depth', '', 0, { min: 0 }), F('b_rho', 'Ground reflectance', '0–1', 0.4),
        F('b_tau', 'Atmosphere, one way', '0–1', 0.8), F('b_gate', 'Range window searched', 'm', 300),
      ] },
      { legend: 'Geolocation', fields: [
        F('b_point', 'Pointing knowledge', 'arc-sec', 1), F('b_pos', 'Orbit position error', 'cm', 5),
      ] },
    ],
    e: [
      { legend: 'Sensor sampling', fields: [
        SEL('e_spreset', 'Preset', 'netra10', [['netra10', 'BHU-NETRA design, 10 m'], ['hancock30', 'Wall-to-wall, 30 m (Hancock)'], ['gedi', 'GEDI-like sampling'], ['uav', 'Airborne or UAV LiDAR (Tier 2)'], ['custom', 'Custom']], { wide: true, preset: true }),
        F('e_d', 'Footprint diameter', 'm', 10, { min: 0.05 }), F('e_sp', 'Shot spacing', 'm', 10, { min: 0.2 }),
        F('e_passes', 'Passes combined', '', 1, { min: 1, step: 1 }), F('e_n', 'Signal photons per shot', '', 1500, { min: 0 }),
        F('e_rn', 'Photon height noise', 'm', 0.3, { min: 0.01 }), F('e_noise', 'Noise count rate', 'Hz', 1000, { min: 0 }),
      ] },
      { legend: 'Scene', fields: [
        SEL('e_cpreset', 'Preset', 'forest', [['forest', 'Vehicle under dense forest'], ['tent', 'Shelter under open woodland'], ['camo', 'Camouflage-painted vehicle in the open'], ['person', 'Person-sized object under light cover'], ['custom', 'Custom']], { wide: true, preset: true }),
        F('e_cc', 'Canopy cover', '%', 70, { min: 0, max: 99 }), F('e_hc', 'Canopy height', 'm', 15),
        F('e_cb', 'Crown base height', 'm', 6), F('e_uf', 'Understory share', '%', 10, { min: 0, max: 100 }),
        F('e_uh', 'Understory height', 'm', 2), F('e_shape', 'Understory evenness', '', 4, { min: 0.2 }),
        F('e_rough', 'Ground roughness', 'm', 0.15), F('e_slope', 'Slope', '°', 0, { min: 0, max: 45 }),
        F('e_prior', 'Pre-event DEM error', 'm', 0.15, { min: 0 }), F('e_tile', 'Tile size', 'm', 60, { min: 10 }),
      ] },
      { legend: 'Target', fields: [
        F('e_l', 'Length', 'm', 6, { min: 0.1 }), F('e_w', 'Width', 'm', 2.5, { min: 0.1 }),
        F('e_h', 'Height', 'm', 2.5, { min: 0.1 }), F('e_rr', 'Reflectance vs ground', '×', 1, { min: 0 }),
      ] },
      { legend: 'Detector', fields: [
        F('e_blo', 'Band starts above ground', 'm', 1, { min: 0.1 }), F('e_pfa', 'False alarms per tile', '%', 1, { min: 0.1, max: 50 }),
        F('e_pd', 'Detection wanted', '%', 90, { min: 10, max: 99.9 }), F('e_ntiles', 'Tiles per size', '', 200, { min: 20, step: 10 }),
        F('e_seed', 'Random seed', '', 1, { step: 1 }),
      ] },
    ],
  };
  const PRESETS = {
    a_preset: {
      hancock: { a_power: 12, a_alt: 405, a_area: 0.5, a_q: 0.45, a_rho: 0.4, a_tau: 0.8, a_emode: 'fixed', a_eshot: 5, a_edet: 0.281 },
      eq21: { a_power: 12, a_alt: 405, a_area: 0.5, a_q: 0.45, a_rho: 0.4, a_tau: 0.8, a_emode: 'eq21', a_eshot: 5, a_edet: 0.281 },
    },
    b_preset: {
      gedi: { b_wl: '1064', b_e: 5, b_prf: 242, b_alt: 405, b_area: 0.5, b_q: 0.45, b_div: 56, b_fov: 120, b_filt: 0.8, b_pulse: 15.6, b_jit: 0.2, b_dark: 1000, b_opt: 0.9 },
      icesat2: { b_wl: '532', b_e: 0.17, b_prf: 10000, b_alt: 496, b_area: 0.5, b_q: 0.15, b_div: 35, b_fov: 83, b_filt: 0.038, b_pulse: 1.5, b_jit: 0.2, b_dark: 1000, b_opt: 0.6 },
    },
    e_spreset: {
      netra10: { e_d: 10, e_sp: 10, e_passes: 1, e_n: 1500, e_rn: 0.3, e_noise: 1000, e_tile: 60 },
      hancock30: { e_d: 30, e_sp: 30, e_passes: 1, e_n: 1500, e_rn: 0.3, e_noise: 1000, e_tile: 60 },
      gedi: { e_d: 25, e_sp: 60, e_passes: 1, e_n: 1500, e_rn: 1.0, e_noise: 1000, e_tile: 60 },
      uav: { e_d: 0.3, e_sp: 0.5, e_passes: 1, e_n: 5, e_rn: 0.05, e_noise: 1000, e_tile: 30 },
    },
    e_cpreset: {
      forest: { e_cc: 70, e_hc: 15, e_cb: 6, e_uf: 10, e_uh: 2, e_shape: 4, e_rough: 0.15, e_slope: 0, e_l: 6, e_w: 2.5, e_h: 2.5, e_rr: 1 },
      tent: { e_cc: 50, e_hc: 12, e_cb: 5, e_uf: 10, e_uh: 1.5, e_shape: 4, e_rough: 0.15, e_slope: 0, e_l: 4, e_w: 4, e_h: 2, e_rr: 1 },
      camo: { e_cc: 0, e_hc: 15, e_cb: 6, e_uf: 5, e_uh: 1, e_shape: 4, e_rough: 0.15, e_slope: 0, e_l: 6, e_w: 2.5, e_h: 2.5, e_rr: 0.4 },
      person: { e_cc: 30, e_hc: 12, e_cb: 5, e_uf: 10, e_uh: 1.5, e_shape: 4, e_rough: 0.15, e_slope: 0, e_l: 0.6, e_w: 0.6, e_h: 1.7, e_rr: 1 },
    },
  };

  const DEFAULTS = {};
  const FIELDS = {};
  for (const k of Object.keys(FORMS)) for (const g of FORMS[k]) for (const f of g.fields) { DEFAULTS[f.id] = f.value; FIELDS[f.id] = f; }
  Object.assign(DEFAULTS, { u_window: '1.5', u_time: 100, // Mission view tab
    u_view: 'globe', u_sitemode: 'auto', u_slat: 22.3, u_slon: 80.6, u_point: 5,
    t_site: 'darbhanga', t_res: '30', t_closure: 90, t_clear: 80, t_free: 1.5, q_density: 50, q_cover: 60, q_closure: 80, q_nets: 50, q_hide: false, a_layout: 'random', // Terrain tab
    f_stage: 2, f_rate: 0.25, f_model: 'physics', f_time: 100 }); // Flood tab
  const KEY = 'bhunetra.inputs.v2';
  let S = Object.assign({}, DEFAULTS);
  try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* storage unavailable */ }
  for (const k of Object.keys(S)) if (!(k in DEFAULTS)) delete S[k];
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } };

  function renderForm(k) {
    $(k + '_form').innerHTML = FORMS[k].map((g) => `<fieldset><legend>${esc(g.legend)}</legend><div class="grid2">${g.fields.map((f) => {
      const lab = `<span>${esc(f.label)}${f.unit ? ` <i>(${esc(f.unit)})</i>` : ''}</span>`;
      const cls = 'f' + (f.wide ? ' wide' : '');
      if (f.select) return `<label class="${cls}" data-f="${f.id}">${lab}<select id="${f.id}">${f.options.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select></label>`;
      return `<label class="${cls}" data-f="${f.id}">${lab}<input id="${f.id}" type="number" inputmode="decimal" step="${f.step || 'any'}"${f.min !== undefined ? ` min="${f.min}"` : ''}${f.max !== undefined ? ` max="${f.max}"` : ''}></label>`;
    }).join('')}</div></fieldset>`).join('');
    syncForm(k);
  }
  function syncForm(k) {
    for (const g of FORMS[k]) for (const f of g.fields) {
      const el = $(f.id);
      if (el && String(el.value) !== String(S[f.id])) el.value = S[f.id];
      const wrap = el.closest('label');
      wrap.hidden = f.show ? !f.show() : false;
    }
  }
  function readField(id, raw) {
    const f = FIELDS[id];
    if (f.select) return raw;
    let v = parseFloat(raw);
    if (!isFinite(v)) return S[id];
    if (f.min !== undefined) v = Math.max(f.min, v);
    if (f.max !== undefined) v = Math.min(f.max, v);
    return v;
  }
  function presetOf(id) { // which preset select governs this field
    for (const p of Object.keys(PRESETS)) for (const name of Object.keys(PRESETS[p])) if (id in PRESETS[p][name]) return p;
    return null;
  }
  function bindForm(k, onChange) {
    $(k + '_form').addEventListener('submit', (ev) => ev.preventDefault());
    $(k + '_form').addEventListener('change', (ev) => {
      const id = ev.target.id;
      if (!(id in FIELDS)) return;
      S[id] = readField(id, ev.target.value);
      if (PRESETS[id] && PRESETS[id][S[id]]) Object.assign(S, PRESETS[id][S[id]]);
      else { const p = presetOf(id); if (p && S[p] !== 'custom') S[p] = 'custom'; }
      syncForm(k); save(); onChange();
    });
  }
  function resetForm(k, onChange) {
    for (const g of FORMS[k]) for (const f of g.fields) S[f.id] = DEFAULTS[f.id];
    syncForm(k); save(); onChange();
  }
  async function copyText(text, btn) {
    const old = btn.textContent;
    try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; } catch (e) { btn.textContent = 'Copy blocked by the browser'; }
    setTimeout(() => { btn.textContent = old; }, 1600);
  }
  const inputsOf = (k) => { const o = {}; for (const g of FORMS[k]) for (const f of g.fields) o[f.id] = S[f.id]; return o; };

  // ------------------------------------------------------------------ charts
  function lineChart(svg, o) {
    const W = svg.clientWidth || 600, Hh = svg.clientHeight || 300;
    const m = { l: 58, r: o.rightPad || 96, t: 12, b: 44 };
    const all = o.series.flatMap((s) => s.pts).concat(o.marks || []).filter((p) => isFinite(p[1]) && (!o.logY || p[1] > 0));
    if (!all.length) { svg.innerHTML = ''; return; }
    const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
    const x0 = o.xmin !== undefined ? o.xmin : Math.min(...xs), x1 = o.xmax !== undefined ? o.xmax : Math.max(...xs);
    let y0 = o.ymin !== undefined ? o.ymin : Math.min(...ys), y1 = o.ymax !== undefined ? o.ymax : Math.max(...ys);
    if (o.logY) { y0 = Math.pow(10, Math.floor(Math.log10(y0))); y1 = Math.pow(10, Math.ceil(Math.log10(y1))); }
    if (y1 === y0) y1 = y0 + 1;
    const X = (x) => m.l + (x - x0) / (x1 - x0) * (W - m.l - m.r);
    const Y = o.logY ? (y) => Hh - m.b - (Math.log10(y) - Math.log10(y0)) / (Math.log10(y1) - Math.log10(y0)) * (Hh - m.t - m.b)
      : (y) => Hh - m.b - (y - y0) / (y1 - y0) * (Hh - m.t - m.b);
    let g = '';
    const yt = [];
    if (o.logY) for (let e = Math.log10(y0); e <= Math.log10(y1) + 1e-9; e++) yt.push(Math.pow(10, e));
    else { const st = niceStep((y1 - y0) / 5); for (let v = Math.ceil(y0 / st) * st; v <= y1 + 1e-9; v += st) yt.push(v); }
    for (const v of yt) g += `<line class="ax" x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end">${esc(o.yfmt ? o.yfmt(v) : nf(v, 3))}</text>`;
    const xst = niceStep((x1 - x0) / 6);
    for (let v = Math.ceil(x0 / xst) * xst; v <= x1 + 1e-9; v += xst) g += `<text x="${X(v)}" y="${Hh - m.b + 18}" text-anchor="middle">${esc(nf(v, 2))}</text>`;
    g += `<text x="${(m.l + W - m.r) / 2}" y="${Hh - 6}" text-anchor="middle">${esc(o.xlabel)}</text>`;
    g += `<text transform="translate(14 ${(m.t + Hh - m.b) / 2}) rotate(-90)" text-anchor="middle">${esc(o.ylabel)}</text>`;
    for (const h of o.hlines || []) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(h.y)}" y2="${Y(h.y)}" stroke="${h.color}" stroke-dasharray="4 4"/><text x="${W - m.r - 6}" y="${Y(h.y) + 16}" text-anchor="end">${esc(h.label)}</text>`;
    const used = [];
    for (const s of o.series) {
      const pts = s.pts.filter((p) => isFinite(p[1]) && (!o.logY || p[1] > 0) && p[0] >= x0 && p[0] <= x1);
      if (!pts.length) continue;
      g += `<path d="${pts.map((p, i) => (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join('')}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}/>`;
      if (s.label) {
        const last = pts[pts.length - 1];
        let ly = Y(last[1]) + 4;
        while (used.some((u) => Math.abs(u - ly) < 15)) ly += 15;
        used.push(ly);
        g += `<text x="${X(last[0]) + 6}" y="${ly}" style="fill:${s.color}">${esc(s.label)}</text>`;
      }
    }
    for (const mk of o.marks || []) {
      if (!isFinite(mk[1])) continue;
      g += `<circle cx="${X(mk[0])}" cy="${Y(mk[1])}" r="6" fill="${css('--accent')}" stroke="${css('--bg')}" stroke-width="2"/>`;
      if (mk[2]) g += `<text x="${X(mk[0]) + 9}" y="${Y(mk[1]) - 9}" style="fill:${css('--accent')};font-weight:600">${esc(mk[2])}</text>`;
    }
    svg.innerHTML = g;
  }
  function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(raw || 1)));
    const f = raw / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  }
  const charts = [];
  const chartObserver = new ResizeObserver(() => charts.forEach((f) => f()));
  function chart(svg, draw) { charts.push(draw); chartObserver.observe(svg); }

  // ------------------------------------------------------------------ RQ1
  let A = null;
  function regionObj() {
    if (S.a_region === 'custom') return { name: 'Custom box', lat: [Math.min(S.a_lat0, S.a_lat1), Math.max(S.a_lat0, S.a_lat1)], lon: [S.a_lon0, S.a_lon1] };
    return B.REGIONS[S.a_region];
  }
  function platformA() {
    return { output_power_w: S.a_power, telescope_area_m2: S.a_area, detector_efficiency: S.a_q, altitude_m: S.a_alt * 1e3,
      reflectance: S.a_rho, transmittance: S.a_tau, detected_energy_j: S.a_edet * 1e-15, shot_energy_j: S.a_emode === 'fixed' ? S.a_eshot * 1e-3 : null };
  }
  // mapping season: the cloud cover in that season, and the share of each year spent mapping
  const SEASONS = { all: null, dry: { cloud: 25, months: 5 }, monsoon: { cloud: 75, months: 4 } };
  const cloudA = () => (SEASONS[S.a_season] ? SEASONS[S.a_season].cloud : S.a_cloud);
  const seasonFrac = () => (SEASONS[S.a_season] ? SEASONS[S.a_season].months / 12 : 1);
  function sizeA(p, res, yearsIn) {
    const years = yearsIn * seasonFrac();
    const common = { p_obs: S.a_pobs / 100, cloud_fraction: cloudA() / 100, passes_per_orbit: +S.a_ppo };
    const sw = B.swathWidth(p, res);
    if (S.a_region === 'globe') {
      const c = B.bestConstellation(sw, years, Object.assign({ altitude_m: p.altitude_m, overlap: S.a_overlap }, common));
      return { satellites: c.total, n_polar: c.n_polar, n_inclined: c.n_inclined, inclination_deg: c.inclination_deg, swath_m: sw, duty_fraction: 1, boost: 1, hardest_lat: 0,
        overpasses: (S.a_overlap === 'random' ? B.overpassesNeededRandom : B.overpassesNeeded)(common.p_obs, common.cloud_fraction) };
    }
    const reg = regionObj();
    return B.sizeRegion(p, res, years, Object.assign({ region: reg, overlap: S.a_overlap === 'random' ? 'random' : 'hancock', peak_power_ratio: S.a_peak }, common));
  }
  function computeA() {
    const p = platformA();
    const r = sizeA(p, S.a_res, S.a_years);
    const e = B.energyPerShot(p), rmin = B.minResolution(p);
    const regName = S.a_region === 'globe' ? 'the whole Earth' : regionObj().name.replace(' (study box)', '').replace(' (half the Earth)', '');
    const share = S.a_region === 'globe' ? 1 : B.areaFraction(regionObj());
    const warn = [];
    if (S.a_res < rmin) warn.push(`A ${nf(S.a_res)} m map is finer than this laser can sample continuously (finest ${nf(rmin, 2)} m). Raise the power or lower the shot energy.`);
    if (!r) warn.push('Check the region edges: the south edge must lie below the north edge.');
    A = { p, r, e, rmin, regName, share };
    $('a_warn').hidden = !warn.length;
    $('a_warn').textContent = warn.join(' ');
    const n = r ? r.satellites : NaN;
    const cost = n * S.a_cost;
    $('a_big').innerHTML = [
      ['hit', nf(n, 0), `satellites for a ${nf(S.a_res)} m map of ${esc(regName)} every ${nf(S.a_years)} yr`],
      ['', r ? (r.n_polar ? `${r.n_polar} + ${r.n_inclined}` : `${r.inclination_deg}°`) : '–', r && r.n_polar ? `polar + inclined at ${r.inclination_deg}°` : (r && r.inclination_deg >= 90 ? 'one polar shell' : 'one inclined shell')],
      ['', cost >= 1000 ? 'US$ ' + nf(cost / 1000, 1) + ' bn' : 'US$ ' + nf(cost, 0) + ' M', `at US$ ${nf(S.a_cost, 0)} M per satellite`],
    ].map(([c, b, s]) => `<div class="${c}"><b>${b}</b><span>${s}</span></div>`).join('');
    $('k1').textContent = nf(n, 0);
    $('k1s').textContent = `${nf(S.a_res)} m map of ${regName} every ${nf(S.a_years)} yr`;
    const ppy = B.passesPerYear(p.altitude_m, +S.a_ppo);
    const rows = [
      ['Energy per shot', nf(e * 1e3, 3) + ' mJ'], ['Pulse rate for one track', nf(B.prrSingleTrack(S.a_res, p.altitude_m), 0) + ' Hz'],
      ['Swath (continuous)', nf(B.swathWidth(p, S.a_res), 1) + ' m'], ['Finest resolution, r_min', nf(rmin, 2) + ' m'],
      ['Orbit period', nf(B.orbitPeriod(p.altitude_m) / 60, 1) + ' min'], ['Useful passes per satellite per year', nf(ppy, 0)],
      ['Looks needed per point', r ? nf(r.overpasses, 2) : '–'], ['Cloud cover used', nf(cloudA(), 0) + ' %' + (seasonFrac() < 1 ? `, mapping ${nf(seasonFrac() * 12, 0)} months a year` : '')], ['Share of the Earth\'s surface mapped', nf(share * 100, share < 0.01 ? 2 : 1) + ' %'],
    ];
    if (r && S.a_region !== 'globe') rows.push(['Hardest latitude', nf(r.hardest_lat, 1) + '°'], ['Time over the region', nf(r.duty_fraction * 100, 1) + ' %'], ['Swath gain from firing only there', '× ' + nf(r.boost, 2)], ['Effective swath', nf(r.swath_m, 1) + ' m']);
    $('a_tab').innerHTML = '<tbody>' + rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${esc(v)}</td></tr>`).join('') + '</tbody>';
    $('a_flyout').innerHTML = '';
    drawA();
  }
  function drawA() {
    if (!A) return;
    const cols = [css('--s1'), css('--s2'), css('--s3'), css('--s4')];
    const periods = [0.5, 1, 2, 5];
    const resList = [];
    for (let r = 2; r <= 60; r += r < 10 ? 0.5 : 1) if (r >= A.rmin) resList.push(r);
    const series = periods.map((yrs, i) => ({ label: `every ${yrs} yr`, color: cols[i], width: Math.abs(yrs - S.a_years) < 1e-9 ? 3 : 2,
      pts: resList.map((r) => { const z = sizeA(A.p, r, yrs); return [r, z ? z.satellites : NaN]; }) }));
    $('a_ctitle').textContent = `Satellites needed vs map resolution, ${A.regName}`;
    lineChart($('a_chart'), { series, logY: true, xlabel: 'Map resolution (m)', ylabel: 'Satellites', xmin: Math.max(2, Math.floor(A.rmin)), xmax: 60,
      marks: [[S.a_res, A.r ? A.r.satellites : NaN, A.r ? nf(A.r.satellites, 0) : '']], yfmt: (v) => nf(v, 0) });
  }
  async function flyA() {
    if (!A || !A.r) return;
    const r = A.r, years = S.a_years, which = S.a_ppo === '1' ? 'ascending' : 'both';
    const dur = years * seasonFrac() * 365.25 * 86400;
    const planned = S.a_layout === 'planned', nRuns = planned ? 1 : 3;
    const shell = (n, inc, rng) => (planned ? B.walker(n, n, 1, A.p.altitude_m, inc) : B.randomConstellation(n, A.p.altitude_m, inc, rng));
    const orbits = (rng) => r.n_polar ? shell(r.n_polar, 90, rng).concat(shell(r.n_inclined, r.inclination_deg, rng)) : shell(r.satellites, r.inclination_deg, rng);
    const lat = r.n_polar ? 0 : r.hardest_lat; // a polar + inclined mix is sized at the equator
    const work = nRuns / 3 * r.satellites * dur / B.orbitPeriod(A.p.altitude_m) * (which === 'both' ? 2 : 1);
    const out = $('a_flyout');
    if (work > 6e6) { out.innerHTML = `<p class="msg">That is about ${nf(work / 1e6, 0)} million crossings, too many for a browser. Run <code>orbit.latitude_multiplicity</code> in the Python package instead.</p>`; return; }
    $('a_fly').disabled = true;
    out.innerHTML = `<p class="note">Flying ${planned ? 'the planned constellation' : '3 random constellations'}…</p>`;
    await tick();
    const circ = 2 * Math.PI * B.R_EARTH_MEAN * Math.cos(lat * B.D2R);
    const nBins = Math.min(4e6, Math.ceil(circ / (r.swath_m / 10)));
    const rng = B.makeRng(42), runs = [];
    for (let k = 0; k < nRuns; k++) { runs.push(B.cloudFreeStats(B.latitudeMultiplicity(orbits(rng), lat, r.swath_m, dur, nBins, which), cloudA() / 100)); await tick(); }
    const mean = runs.reduce((a, x) => a + x.p, 0) / runs.length;
    const hist = runs[0].hist.map((_, i) => runs.reduce((a, x) => a + x.hist[i], 0) / runs.length);
    const target = S.a_pobs / 100;
    out.innerHTML = `<div class="big"><div class="${mean >= target - 0.01 ? 'hit' : ''}"><b>${nf(mean * 100, 1)} %</b><span>mean cloud-free chance at ${nf(lat, 1)}° (target ${nf(target * 100, 0)} %)</span></div>
      <div><b>${nf(runs.reduce((a, x) => a + x.looks, 0) / runs.length, 2)}</b><span>looks per point on average</span></div></div>
      ${planned ? '<p class="note">Planned: one satellite per orbit plane, planes evenly spaced.</p>' : `<p class="note">Spread between the 3 random layouts: ${runs.map((x) => nf(x.p * 100, 1) + ' %').join(', ')}.</p>`}
      <h3 style="margin-top:12px">Share of points by number of looks</h3>
      ${hist.slice(0, 12).map((h, i) => `<div style="display:grid;grid-template-columns:3.5em minmax(0,1fr) 3.5em;gap:8px;align-items:center;font-size:14px"><span>${i === 11 ? '11+' : i}</span><span style="height:12px;background:${i === 0 ? css('--accent') : css('--s2')};width:${(h * 100 / Math.max(...hist)).toFixed(1)}%"></span><span class="n">${nf(h * 100, 1)} %</span></div>`).join('')}
      <p class="note">Points with 0 looks (magenta) are the gaps that the no-overlap model ignores.</p>`;
    $('a_fly').disabled = false;
  }

  // ------------------------------------------------------------------ RQ2
  let Bres = null;
  const sensorB = () => ({ wavelength_nm: +S.b_wl, shot_energy_j: S.b_e * 1e-3, rep_rate_hz: S.b_prf, telescope_area_m2: S.b_area, detector_efficiency: S.b_q,
    beam_divergence_rad: S.b_div * 1e-6, fov_rad: S.b_fov * 1e-6, filter_bandwidth_nm: S.b_filt, pulse_width_s: S.b_pulse * 1e-9,
    timing_jitter_s: S.b_jit * 1e-9, dark_count_hz: S.b_dark, optics_transmission: S.b_opt, altitude_m: S.b_alt * 1e3 });
  const sceneB = (o) => Object.assign({ reflectance: S.b_rho, transmittance: S.b_tau, slope_deg: S.b_slope, sun_zenith_deg: S.b_light === 'day' ? S.b_sza : null,
    range_gate_m: S.b_gate, canopy_cover: S.b_cc / 100, cloud_optical_depth: S.b_cod }, o || {});
  function computeB() {
    const se = sensorB(), sc = sceneB();
    const lb = B.linkBudget(se, sc);
    const bs = B.beamSensitivity(se, sc);
    const geo = B.errorBudget(se.altitude_m, lb.range_precision_m, S.b_point * B.ARCSEC, S.b_pos / 100, S.b_slope);
    Bres = { se, sc, lb, bs, geo };
    $('b_big').innerHTML = [
      ['hit', '± ' + nf(geo.vertical_m, 2) + ' m', 'height error of one point (1σ)'],
      ['', '± ' + nf(geo.horizontal_m, 2) + ' m', 'position error, each axis (1σ)'],
      ['', nf(lb.detection_probability * 100, 1) + ' %', 'chance of finding the ground'],
      ['', nf(bs * 100, 1) + ' %', 'canopy cover it can see through (beam sensitivity)'],
    ].map(([c, b, s]) => `<div class="${c}"><b>${b}</b><span>${s}</span></div>`).join('');
    $('k2').textContent = '± ' + nf(geo.vertical_m, 2) + ' m';
    $('k2s').textContent = `${S.b_light}, ${nf(S.b_slope)}° slope, ${nf(S.b_cc)} % canopy`;
    const v = B.groundSpeed(se.altitude_m) / se.rep_rate_hz;
    const rows = [
      ['Footprint diameter', nf(lb.footprint_m, 1) + ' m'], ['Along-track shot spacing', nf(v, 2) + ' m'],
      ['Signal photons per shot (open ground)', sig(lb.signal_photons, 3)], ['Of which from the ground', sig(lb.ground_photons, 3)],
      ['Noise rate (sunlight and dark counts)', sig(lb.noise_rate_hz, 3) + ' Hz'], ['Noise counts in the range window', sig(lb.noise_in_gate, 3)],
      ['Detection threshold', lb.threshold + ' counts'], ['False alarms per shot', sig(lb.false_alarm_per_gate, 2)],
      ['Range precision (timing and slope)', nf(lb.range_precision_m * 100, 1) + ' cm'], ['Round-trip time', nf(B.timeFromRange(se.altitude_m) * 1e3, 3) + ' ms'],
      ['Sideways shift per arc-second', nf(se.altitude_m * B.ARCSEC, 2) + ' m'],
    ];
    $('b_tab').innerHTML = '<tbody>' + rows.map(([k, x]) => `<tr><td>${esc(k)}</td><td class="n">${esc(x)}</td></tr>`).join('') + '</tbody>';
    $('b_mcout').innerHTML = '';
    drawB();
  }
  function drawB() {
    if (!Bres) return;
    const { se } = Bres;
    const cc = []; for (let c = 0; c <= 100; c += 1) cc.push(c);
    const sza = S.b_light === 'day' ? S.b_sza : 30;
    const night = cc.map((c) => [c, 100 * B.linkBudget(se, sceneB({ canopy_cover: c / 100, sun_zenith_deg: null })).detection_probability]);
    const day = cc.map((c) => [c, 100 * B.linkBudget(se, sceneB({ canopy_cover: c / 100, sun_zenith_deg: sza })).detection_probability]);
    lineChart($('b_chart1'), { series: [{ label: 'night', color: css('--s1'), pts: night }, { label: `day, sun ${nf(sza, 0)}°`, color: css('--s3'), pts: day }],
      xlabel: 'Canopy cover (%)', ylabel: 'Ground found (%)', ymin: 0, ymax: 100, xmin: 0, xmax: 100, rightPad: 110,
      hlines: [{ y: 90, label: '90 %', color: css('--muted') }], marks: [[S.b_cc, 100 * Bres.lb.detection_probability, 'you']] });
    const slopes = []; for (let s = 0; s <= 45; s += 1) slopes.push(s);
    const vert = (arc, s) => { const lb = B.linkBudget(se, sceneB({ slope_deg: s })); return B.errorBudget(se.altitude_m, lb.range_precision_m, arc * B.ARCSEC, S.b_pos / 100, s).vertical_m; };
    const arcs = [0.5, 1, 2];
    const series = arcs.map((a, i) => ({ label: `${a}″`, color: [css('--s1'), css('--s2'), css('--s3')][i], pts: slopes.map((s) => [s, vert(a, s)]) }));
    if (!arcs.includes(S.b_point)) series.push({ label: `${S.b_point}″`, color: css('--accent'), width: 3, pts: slopes.map((s) => [s, vert(S.b_point, s)]) });
    else series[arcs.indexOf(S.b_point)].color = css('--accent');
    lineChart($('b_chart2'), { series, xlabel: 'Terrain slope (°)', ylabel: 'Height error, 1σ (m)', ymin: 0, xmin: 0, xmax: 45, rightPad: 60,
      marks: [[S.b_slope, Bres.geo.vertical_m, '']] });
  }
  async function mcB() {
    $('b_mc').disabled = true; $('b_mcout').innerHTML = '<p class="note">Simulating…</p>'; await tick();
    const lb0 = B.linkBudget(Bres.se, sceneB({ slope_deg: 0 }));
    const o = { sigma_time_s: 2 * lb0.range_precision_m / B.C_LIGHT, sigma_pointing_rad: S.b_point * B.ARCSEC, sigma_position_m: S.b_pos / 100, slope_deg: S.b_slope, n: 20000, seed: 9 };
    const mc = B.monteCarloErrors(25, 82, Bres.se.altitude_m, o);
    const eb = B.errorBudget(Bres.se.altitude_m, lb0.range_precision_m, o.sigma_pointing_rad, o.sigma_position_m, S.b_slope);
    $('b_mcout').innerHTML = `<table><thead><tr><th>Error (1σ)</th><th>Budget</th><th>Monte Carlo</th></tr></thead><tbody>
      <tr><td>East</td><td class="n">${nf(eb.horizontal_m, 3)} m</td><td class="n">${nf(mc.east_m, 3)} m</td></tr>
      <tr><td>North</td><td class="n">${nf(eb.horizontal_m, 3)} m</td><td class="n">${nf(mc.north_m, 3)} m</td></tr>
      <tr><td>Height</td><td class="n">${nf(eb.vertical_m, 3)} m</td><td class="n">${nf(mc.up_m, 3)} m</td></tr></tbody></table>
      <p class="note">The simulation intersects each noisy ray with the real ground, so it tests the budget's formulas independently.</p>`;
    $('b_mc').disabled = false;
  }

  // ------------------------------------------------------------------ RQ3
  let E = null, runToken = 0;
  const sceneE = () => ({ tile_m: S.e_tile, canopy_cover: S.e_cc / 100, canopy_height_m: S.e_hc, crown_base_m: S.e_cb, understory_fraction: S.e_uf / 100,
    understory_height_m: S.e_uh, clutter_shape: S.e_shape, ground_roughness_m: S.e_rough, slope_deg: S.e_slope, prior_dem_error_m: S.e_prior });
  const sampE = () => ({ footprint_m: S.e_d, spacing_m: S.e_sp, passes: Math.max(1, Math.round(S.e_passes)), photons_per_shot: S.e_n, range_noise_m: S.e_rn,
    noise_rate_hz: S.e_noise, band_low_m: S.e_blo, band_top_gap_m: 0.5, cell_m: null });
  const targE = () => ({ length_m: S.e_l, width_m: S.e_w, height_m: S.e_h, reflectance_ratio: S.e_rr });

  async function tiles(sc, s, t, n, rng, onTile, prog, base, span) {
    const shots = Math.max(1, Math.pow(sc.tile_m / s.spacing_m, 2) * s.passes);
    const batch = Math.max(1, Math.floor(40000 / shots));
    for (let k = 0; k < n; k++) {
      onTile(B.simulateTile(sc, s, t, rng));
      if (k % batch === batch - 1) { if (prog) prog.value = base + span * k / n; await tick(); }
    }
  }
  async function runE() {
    const my = ++runToken;
    const sc = sceneE(), s = sampE(), t = targE();
    const warn = [];
    const [lo, hi] = B.band(sc, s);
    if (hi <= lo) warn.push('The detection band is empty: the crown base must be at least 0.5 m above the band start.');
    if (t.height_m < lo) warn.push(`The target (${nf(t.height_m)} m) is lower than the band start (${nf(lo)} m), so its top returns are not counted.`);
    const shots = Math.pow(sc.tile_m / s.spacing_m, 2) * s.passes;
    if (shots > 40000) warn.push('More than 40,000 shots per tile: enlarge the spacing or shrink the tile.');
    $('e_warn').hidden = !warn.length; $('e_warn').textContent = warn.join(' ');
    if (hi <= lo || shots > 40000) return;
    $('e_run').disabled = true; $('e_run').textContent = 'Run';
    const prog = $('e_prog'); prog.hidden = false; prog.value = 0;
    const rng = B.makeRng(Math.round(S.e_seed));
    const pfa = S.e_pfa / 100, nT = Math.round(S.e_ntiles);
    // 1. threshold from target-free tiles
    const zs = [], absent = [];
    await tiles(sc, s, null, Math.floor(Math.max(400, 20 / pfa)), rng, (tl) => { zs.push(tl.stats.z_max); if (absent.length < 300) absent.push(tl); }, prog, 0, 0.3);
    if (my !== runToken) return;
    const thr = B.quantile(zs, 1 - pfa);
    // 2. Pd vs size (squares of the current height)
    const sizes = B.DEFAULT_SIZES.filter((x) => x <= sc.tile_m / 2);
    const curve = [];
    for (let i = 0; i < sizes.length; i++) {
      const tt = { length_m: sizes[i], width_m: sizes[i], height_m: t.height_m, reflectance_ratio: t.reflectance_ratio };
      let hits = 0;
      await tiles(sc, s, tt, nT, rng, (tl) => { if (tl.stats.z_max > thr && B.located(tl, tt, s)) hits++; }, prog, 0.3 + 0.4 * i / sizes.length, 0.4 / sizes.length);
      if (my !== runToken) return;
      curve.push([sizes[i], hits / nT]);
    }
    // 3. detector and classifier on the current target
    const present = [];
    await tiles(sc, s, t, 600, rng, (tl) => present.push(tl), prog, 0.7, 0.25);
    if (my !== runToken) return;
    while (absent.length < 600) absent.push(B.simulateTile(sc, s, null, rng));
    const split = (arr) => [arr.slice(0, 300), arr.slice(300, 600)];
    const [pTr, pTe] = split(present), [aTr, aTe] = split(absent);
    const trainX = pTr.concat(aTr).map(B.features), trainY = pTr.map(() => 1).concat(aTr.map(() => 0));
    const model = B.trainLogistic(trainX, trainY);
    const test = pTe.concat(aTe), yTe = pTe.map(() => true).concat(aTe.map(() => false));
    const loc = test.map((tl) => (tl.centre ? B.located(tl, t, s) : true));
    const ai = B.scores(yTe, test.map((tl, i) => B.predictLogistic(model, B.features(tl)) >= 0.5 && loc[i]));
    const cf = B.scores(yTe, test.map((tl, i) => tl.stats.z_max > thr && loc[i]));
    const pdT = cf.recall;
    // 4. one example tile for the pictures
    const ex = B.simulateTile(sc, s, t, B.makeRng(Math.round(S.e_seed) + 99));
    prog.value = 1; prog.hidden = true; $('e_run').disabled = false;
    const need = S.e_pd / 100;
    const firstOk = curve.find((c) => c[1] >= need);
    E = { sc, s, t, thr, curve, smallest: firstOk ? firstOk[0] : null, ai, cf, pdT, ex, model };
    showE();
    window.BHU_USECASE.onE();
  }
  function showE() {
    const { sc, s, t, curve, smallest, ai, cf, pdT, thr } = E;
    const need = S.e_pd / 100;
    const pfaKm2 = (S.e_pfa / 100) * 1e6 / (sc.tile_m * sc.tile_m);
    $('e_big').innerHTML = [
      ['hit', smallest === null ? `> ${nf(sc.tile_m / 2)} m` : nf(smallest) + ' m', `smallest square target (${nf(t.height_m)} m tall) found ${nf(need * 100, 0)} % of the time`],
      ['', nf(pdT * 100, 0) + ' %', `detection of your ${nf(t.length_m)} × ${nf(t.width_m)} × ${nf(t.height_m)} m target`],
      ['', nf(ai.f1, 2), 'F1 score of the AI classifier on it'],
      ['', nf(pfaKm2, 1), 'false alarms per km² (set by the detector)'],
    ].map(([c, b, x]) => `<div class="${c}"><b>${b}</b><span>${x}</span></div>`).join('');
    $('k3').textContent = smallest === null ? 'none' : nf(smallest) + ' m';
    $('k3s').textContent = `${nf(s.footprint_m)} m footprint, ${nf(s.spacing_m)} m spacing, ${nf(sc.canopy_cover * 100, 0)} % canopy`;
    const row = (name, r) => `<tr><td>${esc(name)}</td><td class="n">${nf(r.accuracy, 3)}</td><td class="n">${nf(r.precision, 3)}</td><td class="n">${nf(r.recall, 3)}</td><td class="n">${nf(r.f1, 3)}</td></tr>`;
    $('e_tab').innerHTML = `<thead><tr><th>Method</th><th>Accuracy</th><th>Precision</th><th>Recall</th><th>F1</th></tr></thead><tbody>
      ${row('CFAR detector (z > ' + nf(thr, 2) + ')', cf)}${row('AI classifier (logistic regression)', ai)}
      <tr><td>DSJ 2026 CNN, through-wall radar</td><td class="n">0.891</td><td class="n">–</td><td class="n">–</td><td class="n">0.943</td></tr></tbody>`;
    $('e_chartnote').textContent = `Square targets ${nf(t.height_m)} m tall; ${nf(S.e_ntiles, 0)} tiles per size; false alarms fixed at ${nf(S.e_pfa)} % of target-free tiles. ` +
      (smallest === null ? 'No size up to half the tile reaches the wanted detection.' : `Smallest reaching ${nf(need * 100, 0)} %: ${nf(smallest)} m.`);
    drawE();
  }
  function drawE() {
    if (!E) return;
    lineChart($('e_chart'), { series: [{ color: css('--s2'), pts: E.curve.map(([x, y]) => [x, y * 100]), label: 'detected' }], xlabel: 'Target side (m)', ylabel: 'Detected (%)',
      ymin: 0, ymax: 100, xmin: 0, rightPad: 80, hlines: [{ y: S.e_pd, label: `wanted ${nf(S.e_pd, 0)} %`, color: css('--muted') }],
      marks: E.smallest === null ? [] : [[E.smallest, 100 * E.curve.find((c) => c[0] === E.smallest)[1], nf(E.smallest) + ' m']] });
    drawTop(); drawSide();
  }
  function prepCanvas(cv) {
    const w = cv.clientWidth || 400, h = Math.round(Math.min(w, 420) * 0.85);
    const dpr = window.devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = h * dpr; cv.style.height = h + 'px';
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { g, w, h };
  }
  function drawTop(cv, T) { // T: {sc, s, t, ex, thr}; defaults to the RQ3 run
    const { sc, s, t, ex, thr } = T || E;
    const { g, w, h } = prepCanvas(cv || $('e_top'));
    const size = Math.min(w, h) - 20, ox = (w - size) / 2, oy = 10, k = size / sc.tile_m;
    g.fillStyle = css('--panel'); g.fillRect(ox, oy, size, size);
    const rng = B.makeRng(7);
    g.fillStyle = css('--canopy'); g.globalAlpha = 0.22;
    const crowns = Math.round(sc.canopy_cover * sc.tile_m * sc.tile_m / 28);
    for (let i = 0; i < crowns; i++) { g.beginPath(); g.arc(ox + rng.uniform(0, size), oy + rng.uniform(0, size), 3 * k, 0, 2 * Math.PI); g.fill(); }
    g.globalAlpha = 1;
    const accent = css('--accent'), ink = css('--ink'), muted = css('--muted');
    const many = ex.x.length > 600;
    for (let j = 0; j < ex.x.length; j++) {
      const z = (ex.counts[j] - ex.expected) / Math.sqrt(ex.variance + 1);
      const a = Math.max(0, Math.min(1, z / 6));
      const cx = ox + ex.x[j] * k, cy = oy + ex.y[j] * k;
      g.beginPath(); g.arc(cx, cy, many ? Math.max(1.5, s.footprint_m / 2 * k) : Math.max(2, s.footprint_m / 2 * k), 0, 2 * Math.PI);
      if (a > 0.05) { g.fillStyle = accent; g.globalAlpha = 0.15 + 0.7 * a; g.fill(); g.globalAlpha = 1; }
      if (!many) { g.strokeStyle = muted; g.lineWidth = 0.8; g.stroke(); }
    }
    if (ex.centre) {
      g.strokeStyle = ink; g.lineWidth = 2; g.setLineDash([5, 3]);
      g.strokeRect(ox + (ex.centre[0] - t.length_m / 2) * k, oy + (ex.centre[1] - t.width_m / 2) * k, t.length_m * k, t.width_m * k);
      g.setLineDash([]);
    }
    const st = ex.stats, det = st.z_max > thr && B.located(ex, t, s);
    g.strokeStyle = det ? accent : muted; g.lineWidth = 3;
    const cm = st.cell_m * k;
    g.strokeRect(ox + st.best_cell_centre[0] * k - cm / 2, oy + st.best_cell_centre[1] * k - cm / 2, cm, cm);
    g.strokeStyle = css('--line'); g.lineWidth = 1; g.strokeRect(ox, oy, size, size);
    if (cv) return det;
    $('e_topnote').textContent = `${nf(sc.tile_m)} m tile, ${ex.x.length} shots. Circles are footprints; magenta fill shows extra returns between ground and canopy. ` +
      `Dashed box: the hidden target. Thick box: the strongest cell (z = ${nf(st.z_max, 1)}, threshold ${nf(thr, 1)}): ${det ? 'detected in the right place' : 'not detected'}.`;
  }
  function drawSide(cv, T) {
    const { sc, s, t, ex } = T || E;
    const { g, w, h } = prepCanvas(cv || $('e_side'));
    const m = { l: 40, r: 10, t: 12, b: 28 };
    const zmin = -2, zmax = sc.canopy_height_m + 2;
    const X = (x) => m.l + x / sc.tile_m * (w - m.l - m.r), Z = (z) => h - m.b - (z - zmin) / (zmax - zmin) * (h - m.t - m.b);
    const [lo, hi] = B.band(sc, s);
    g.fillStyle = css('--accent'); g.globalAlpha = 0.1; g.fillRect(m.l, Z(hi), w - m.l - m.r, Z(lo) - Z(hi)); g.globalAlpha = 1;
    g.strokeStyle = css('--soil'); g.lineWidth = 2; g.beginPath(); g.moveTo(m.l, Z(0)); g.lineTo(w - m.r, Z(0)); g.stroke();
    const yc = ex.centre ? ex.centre[1] : sc.tile_m / 2;
    const strip = Math.max(s.spacing_m / 2, Math.min(s.footprint_m / 2, 3));
    const idx = []; for (let j = 0; j < ex.x.length; j++) if (Math.abs(ex.y[j] - yc) <= strip) idx.push(j);
    const per = Math.max(4, Math.min(60, Math.floor(5000 / Math.max(1, idx.length))));
    const rng = B.makeRng(11);
    const col = { crown: css('--canopy'), understory: css('--s3'), target: css('--accent'), ground: css('--soil') };
    const spread = Math.min(s.footprint_m / 4, s.spacing_m / 3);
    for (const j of idx) {
      for (const ph of B.samplePhotons(sc, s, t, ex.centre, ex.x[j], ex.y[j], rng, per)) {
        g.fillStyle = col[ph.kind]; g.globalAlpha = 0.7;
        g.fillRect(X(ex.x[j] + rng.normal(0, spread)) - 1.2, Z(ph.z) - 1.2, 2.4, 2.4);
      }
    }
    g.globalAlpha = 1;
    if (ex.centre) { g.strokeStyle = css('--ink'); g.lineWidth = 1.5; g.setLineDash([4, 3]); g.strokeRect(X(ex.centre[0] - t.length_m / 2), Z(t.height_m), X(t.length_m) - X(0), Z(0) - Z(t.height_m)); g.setLineDash([]); }
    g.fillStyle = css('--muted'); g.font = '13px "Red Hat Text", sans-serif';
    for (let z = 0; z <= zmax; z += 5) g.fillText(z + ' m', 4, Z(z) + 4);
    g.fillText('canopy', m.l + 6, Z((sc.crown_base_m + sc.canopy_height_m) / 2));
    g.fillText('detection band', m.l + 6, Z(hi) + 15);
    g.fillText('ground', m.l + 6, Z(0) + 18);
    g.fillText(`distance across the tile (${nf(sc.tile_m)} m)`, m.l, h - 6);
  }
  async function heatE() {
    const sc = sceneE(), base = sampE();
    const D = [1, 3, 5, 10, 15, 20, 30], SP = [2, 5, 10, 20, 30];
    $('e_heat').disabled = true;
    const prog = $('e_hprog'); prog.hidden = false;
    const res = {};
    let done = 0;
    for (const d of D) for (const sp of SP) {
      const s = Object.assign({}, base, { footprint_m: d, spacing_m: sp });
      res[d + ',' + sp] = B.smallestDetectable(sc, s, { height_m: S.e_h, reflectance_ratio: S.e_rr, p_fa: S.e_pfa / 100, p_d: S.e_pd / 100, n_tiles: 120, seed: Math.round(S.e_seed) }).side;
      prog.value = ++done / (D.length * SP.length);
      await tick();
    }
    prog.hidden = true; $('e_heat').disabled = false;
    const maxv = sc.tile_m / 2;
    const colour = (v) => { if (v === null) return css('--muted'); const f = Math.min(1, Math.log(v / 0.5) / Math.log(maxv / 0.5)); return `hsl(${220 + 120 * f} 62% ${30 + 14 * f}%)`; };
    $('e_heatout').innerHTML = `<table class="heat"><thead><tr><th>Footprint ↓ / spacing →</th>${SP.map((x) => `<th>${x} m</th>`).join('')}</tr></thead><tbody>${D.map((d) => `<tr><th>${d} m</th>${SP.map((sp) => { const v = res[d + ',' + sp]; return `<td style="background:${colour(v)}">${v === null ? 'none' : nf(v) + ' m'}</td>`; }).join('')}</tr>`).join('')}</tbody></table>
      <p class="note">Each cell: smallest square side reaching ${nf(S.e_pd, 0)} % detection at ${nf(S.e_pfa)} % false alarms per tile. "none": nothing up to ${nf(maxv)} m. Uses the current scene, photons per shot and noise.</p>`;
  }

  // ------------------------------------------------------------------ validation
  let V = null;
  async function runV() {
    const checks = window.BHU_CHECKS.build(B, window.BHU_REF);
    $('v_run').disabled = true;
    const prog = $('v_prog'); prog.hidden = false;
    const rows = [];
    for (let i = 0; i < checks.length; i++) {
      const c = checks[i];
      let r;
      try { r = c.run(); } catch (e) { r = { got: 'error: ' + e.message, expected: '', pass: false }; }
      rows.push(Object.assign({}, c, r));
      prog.value = (i + 1) / checks.length;
      if (c.heavy) await tick();
    }
    prog.hidden = true; $('v_run').disabled = false;
    V = rows;
    const passed = rows.filter((r) => r.pass).length;
    $('v_title').textContent = `Validation: ${passed} of ${rows.length} checks pass`;
    $('v_tab').innerHTML = `<thead><tr><th>Result</th><th>Group</th><th>Check</th><th>This page</th><th>Expected</th><th>Source</th></tr></thead><tbody>${rows.map((r) =>
      `<tr><td class="${r.pass ? 'pass' : 'fail'}">${r.pass ? 'Pass' : 'Fail'}</td><td>${esc(r.group)}</td><td>${esc(r.name)}</td><td>${esc(r.got)}</td><td>${esc(r.expected)}</td><td>${esc(r.source)}</td></tr>`).join('')}</tbody>`;
  }

  // ------------------------------------------------------------------ routing and start
  const VIEWS = ['rq1', 'rq2', 'rq3', 'terrain', 'flood', 'drone', 'usecase', 'validation', 'about'];
  function route() {
    const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'rq1';
    document.querySelectorAll('section[data-view]').forEach((s) => s.classList.toggle('on', s.dataset.view === v));
    document.querySelectorAll('nav a').forEach((a) => a.setAttribute('aria-current', a.getAttribute('href') === '#' + v ? 'page' : 'false'));
    if (v === 'validation' && !V) runV();
    if (v === 'usecase') requestAnimationFrame(() => window.BHU_USECASE.refresh());
    if (v === 'terrain' || v === 'flood') requestAnimationFrame(() => window.BHU_TERRAIN.show(v));
    if (v === 'drone') requestAnimationFrame(() => window.BHU_DRONE.show());
    requestAnimationFrame(() => charts.forEach((f) => f()));
  }
  window.addEventListener('hashchange', route);
  document.querySelectorAll('.kpi').forEach((b) => b.addEventListener('click', () => { location.hash = b.dataset.go; }));

  window.BHU_APP = {
    get A() { return A; }, get Bres() { return Bres; }, get E() { return E; },
    S, css, nf, esc, regionObj, lineChart, save, copyText, prepCanvas, cloudA, seasonFrac, drawTop, drawSide, runE, PRESETS, sceneE, sampE, targE,
    setA(patch) { Object.assign(S, patch); syncForm('a'); save(); computeA(); },
    setE(patch) { Object.assign(S, patch); syncForm('e'); save(); runE(); },
  };
  window.BHU_USECASE.init();
  window.BHU_TERRAIN.init();
  window.BHU_DRONE.init();
  renderForm('a'); renderForm('b'); renderForm('e');
  bindForm('a', computeA); bindForm('b', computeB); bindForm('e', () => { $('e_run').textContent = 'Run with new inputs'; });
  chart($('a_chart'), drawA); chart($('b_chart1'), drawB); chart($('e_chart'), drawE);
  $('a_fly').addEventListener('click', flyA);
  $('a_layout').value = S.a_layout;
  $('a_layout').addEventListener('change', (ev) => { S.a_layout = ev.target.value; save(); $('a_flyout').innerHTML = ''; });
  $('b_mc').addEventListener('click', mcB);
  $('e_run').addEventListener('click', runE);
  $('e_heat').addEventListener('click', heatE);
  $('v_run').addEventListener('click', runV);
  $('a_reset').addEventListener('click', () => resetForm('a', computeA));
  $('b_reset').addEventListener('click', () => resetForm('b', computeB));
  $('e_reset').addEventListener('click', () => { resetForm('e', () => {}); runE(); });
  $('e_rq2').addEventListener('click', () => {
    if (!Bres) computeB();
    Object.assign(S, { e_n: Math.round(Bres.lb.signal_photons), e_noise: Math.round(Bres.lb.noise_rate_hz), e_d: +Bres.lb.footprint_m.toFixed(2),
      e_rn: +Bres.lb.photon_range_sigma_m.toFixed(3), e_prior: +Bres.geo.vertical_m.toFixed(3), e_spreset: 'custom' });
    syncForm('e'); save(); runE();
  });
  $('a_copy').addEventListener('click', (ev) => copyText(JSON.stringify({ inputs: inputsOf('a'), result: A && A.r, energy_per_shot_j: A && A.e, finest_resolution_m: A && A.rmin }, null, 1), ev.target));
  $('b_copy').addEventListener('click', (ev) => copyText(JSON.stringify({ inputs: inputsOf('b'), link_budget: Bres && Bres.lb, beam_sensitivity: Bres && Bres.bs, geolocation: Bres && Bres.geo }, null, 1), ev.target));
  $('e_copy').addEventListener('click', (ev) => copyText(JSON.stringify({ inputs: inputsOf('e'), threshold_z: E && E.thr, pd_vs_side: E && E.curve, smallest_side_m: E && E.smallest, cfar: E && E.cf, ai: E && E.ai }, null, 1), ev.target));
  $('v_copy').addEventListener('click', (ev) => copyText((V || []).map((r) => `${r.pass ? 'PASS' : 'FAIL'}\t${r.group}\t${r.name}\t${r.got}\t${r.expected}`).join('\n'), ev.target));
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => charts.forEach((f) => f()));
  new MutationObserver(() => charts.forEach((f) => f())).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  route();
  computeA(); computeB();
  runE();
}
