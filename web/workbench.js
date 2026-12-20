/* BHU-NETRA simulator: Workbench.
 * Blocks from a toolbox, joined by wires; each block computes its outputs from its inputs.
 * Formula blocks take any expression, or one picked from the formula library (papers).
 *
 * Engine (parser, blocks, evaluation) works in Node too: require('./workbench.js') after core.js and radar.js.
 */
(function (root) {
  'use strict';
  const B = root.BHU || (typeof require !== 'undefined' ? require('./core.js') : null);
  const D2R = Math.PI / 180, R2D = 180 / Math.PI, Re = B.R_EARTH_MEAN;

  // =================================================================== expression parser
  const CONSTANTS = { pi: Math.PI, e: Math.E, c: B.C_LIGHT, Re, mu: B.MU_EARTH, kB: 1.380649e-23, hP: B.H_PLANCK, g0: 9.80665, arcsec: B.ARCSEC };
  const sind = (x) => Math.sin(x * D2R), cosd = (x) => Math.cos(x * D2R), tand = (x) => Math.tan(x * D2R);
  const FUNCS = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2,
    sind, cosd, tand, asind: (x) => Math.asin(x) * R2D, acosd: (x) => Math.acos(x) * R2D, atand: (x) => Math.atan(x) * R2D,
    sqrt: Math.sqrt, exp: Math.exp, ln: Math.log, log: Math.log, log10: Math.log10, abs: Math.abs, min: Math.min, max: Math.max,
    pow: Math.pow, floor: Math.floor, ceil: Math.ceil, round: Math.round, db: (x) => 10 * Math.log10(x), undb: (x) => 10 ** (x / 10),
  };
  function tokenize(src) {
    const out = [], re = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([A-Za-z_]\w*)|(\*\*|[-+*/^(),]))/y;
    let i = 0;
    while (i < src.length) {
      if (/^\s*$/.test(src.slice(i))) break;
      re.lastIndex = i;
      const m = re.exec(src);
      if (!m) throw new Error('Cannot read "' + src.slice(i).trim().slice(0, 12) + '"');
      out.push(m[1] !== undefined ? { t: 'num', v: parseFloat(m[1]) } : m[2] !== undefined ? { t: 'id', v: m[2] } : { t: 'op', v: m[3] === '**' ? '^' : m[3] });
      i = re.lastIndex;
    }
    return out;
  }
  // compile an expression to a function of a variables object
  function compile(src, allowed) {
    const tk = tokenize(String(src));
    if (!tk.length) throw new Error('Empty formula');
    let p = 0;
    const peek = () => tk[p], isOp = (v) => tk[p] && tk[p].t === 'op' && tk[p].v === v;
    const need = (v) => { if (!isOp(v)) throw new Error('Expected "' + v + '"'); p++; };
    const used = new Set();
    function expr() {
      let a = term();
      while (isOp('+') || isOp('-')) { const o = tk[p++].v, l = a, r = term(); a = o === '+' ? (s) => l(s) + r(s) : (s) => l(s) - r(s); }
      return a;
    }
    function term() {
      let a = unary();
      while (isOp('*') || isOp('/')) { const o = tk[p++].v, l = a, r = unary(); a = o === '*' ? (s) => l(s) * r(s) : (s) => l(s) / r(s); }
      return a;
    }
    function unary() {
      if (isOp('-')) { p++; const a = unary(); return (s) => -a(s); }
      if (isOp('+')) { p++; return unary(); }
      return power();
    }
    function power() {
      const a = primary();
      if (isOp('^')) { p++; const b = unary(); return (s) => Math.pow(a(s), b(s)); }
      return a;
    }
    function primary() {
      const t = peek();
      if (!t) throw new Error('Formula ends too early');
      if (t.t === 'num') { p++; return () => t.v; }
      if (t.t === 'id') {
        p++;
        if (isOp('(')) {
          const f = FUNCS[t.v];
          if (!f) throw new Error('Unknown function "' + t.v + '"');
          p++;
          const args = [];
          if (!isOp(')')) { args.push(expr()); while (isOp(',')) { p++; args.push(expr()); } }
          need(')');
          return (s) => f(...args.map((g) => g(s)));
        }
        if (allowed && allowed.includes(t.v)) { used.add(t.v); return (s) => s[t.v]; }
        if (t.v in CONSTANTS) { const k = CONSTANTS[t.v]; return () => k; }
        throw new Error('Unknown name "' + t.v + '"');
      }
      if (isOp('(')) { p++; const a = expr(); need(')'); return a; }
      throw new Error('Unexpected "' + t.v + '"');
    }
    const f = expr();
    if (p < tk.length) throw new Error('Unexpected "' + tk[p].v + '"');
    f.used = used;
    return f;
  }
  const RESERVED = new Set([...Object.keys(CONSTANTS), ...Object.keys(FUNCS)]);

  // =================================================================== formula library (papers)
  const H = 'Hancock et al. 2021', G = 'Spherical Earth geometry', R = 'Radar equation';
  const LIB = [
    { id: 'shot_energy', name: 'Energy per laser shot', src: H + ', eq. 2.1', expr: 'Edet*2*pi*h^2/(q*A*rho*tau^2)', out: ['E', 'J'],
      vars: [['Edet', 0.281e-15, 'J'], ['h', 405e3, 'm'], ['q', 0.45, ''], ['A', 0.5, 'm²'], ['rho', 0.4, ''], ['tau', 0.8, '']] },
    { id: 'photons', name: 'Photons detected from the ground', src: H + ', eq. 2.1', expr: 'E*lambda/(hP*c)*q*A*rho*tau^2/(2*pi*h^2)', out: ['N', 'photons'],
      vars: [['E', 5e-3, 'J'], ['lambda', 1.064e-6, 'm'], ['q', 0.45, ''], ['A', 0.5, 'm²'], ['rho', 0.4, ''], ['tau', 0.8, ''], ['h', 405e3, 'm']] },
    { id: 'ground_speed', name: 'Ground speed of the satellite', src: H + ', eq. 2.3', expr: 'Re*sqrt(mu)/(Re+h)^1.5', out: ['vg', 'm/s'], vars: [['h', 405e3, 'm']] },
    { id: 'swath', name: 'Swath width for a resolution', src: H + ', eq. 2.2-2.4', expr: 'P*r^2/(vg*E)', out: ['W', 'm'],
      vars: [['P', 12, 'W'], ['r', 30, 'm'], ['vg', 7155, 'm/s'], ['E', 5e-3, 'J']] },
    { id: 'rmin', name: 'Finest resolution (one track)', src: H + ', eq. 2.5', expr: 'E*vg/P', out: ['rmin', 'm'], vars: [['E', 5e-3, 'J'], ['vg', 7155, 'm/s'], ['P', 12, 'W']] },
    { id: 'overpasses', name: 'Overpasses for a cloud-free look', src: H + ', eq. 2.7', expr: 'ln(1-p)/ln(cf)', out: ['n', ''], vars: [['p', 0.8, ''], ['cf', 0.55, '']] },
    { id: 'overpasses_rand', name: 'Overpasses, random overlap of swaths', src: 'Poisson model (this project)', expr: '-ln(1-p)/(1-cf)', out: ['n', ''], vars: [['p', 0.8, ''], ['cf', 0.55, '']] },
    { id: 'sats_global', name: 'Satellites to map the equator', src: H + ', eq. 2.8', expr: '2*pi*Re*n/(W*(365.25*86400/T)*Y)', out: ['N', 'satellites'],
      vars: [['n', 2.69, ''], ['W', 300, 'm'], ['T', 5560, 's'], ['Y', 1, 'yr']] },
    { id: 'period', name: 'Orbit period', src: 'Kepler', expr: '2*pi*sqrt((Re+h)^3/mu)', out: ['T', 's'], vars: [['h', 405e3, 'm']] },
    { id: 'velocity', name: 'Orbital speed', src: 'Kepler', expr: 'sqrt(mu/(Re+h))', out: ['v', 'm/s'], vars: [['h', 405e3, 'm']] },
    { id: 'slant', name: 'Distance to a point seen at elevation e', src: G, expr: 'sqrt((Re+h)^2-(Re*cosd(el))^2)-Re*sind(el)', out: ['R', 'm'], vars: [['h', 500e3, 'm'], ['el', 60, '°']] },
    { id: 'horizon', name: 'Distance to the horizon', src: G, expr: 'sqrt((Re+h)^2-Re^2)', out: ['R', 'm'], vars: [['h', 500e3, 'm']] },
    { id: 'haversine', name: 'Ground distance between two points', src: G + ' (haversine)', expr: '2*Re*asin(sqrt(sind((lat2-lat1)/2)^2+cosd(lat1)*cosd(lat2)*sind((lon2-lon1)/2)^2))', out: ['d', 'm'],
      vars: [['lat1', 24, '°'], ['lon1', 84, '°'], ['lat2', 26.15, '°'], ['lon2', 85.9, '°']] },
    { id: 'range_time', name: 'Range from round-trip time', src: 'Time of flight', expr: 'c*t/2', out: ['R', 'm'], vars: [['t', 3.3356e-3, 's']] },
    { id: 'time_range', name: 'Round-trip time from range', src: 'Time of flight', expr: '2*R/c', out: ['t', 's'], vars: [['R', 500e3, 'm']] },
    { id: 'range_res', name: 'Range resolution of a pulse', src: 'Time of flight', expr: 'c*tp/2', out: ['dR', 'm'], vars: [['tp', 15.6e-9, 's']] },
    { id: 'footprint', name: 'Laser footprint on the ground', src: 'Degnan 2002', expr: 'theta*R', out: ['d', 'm'], vars: [['theta', 56e-6, 'rad'], ['R', 405e3, 'm']] },
    { id: 'height_err', name: 'Height error of one point', src: 'Error propagation', expr: 'sqrt(sr^2+sp^2+((R*sa)^2+sp^2)*tand(slope)^2)', out: ['sz', 'm'],
      vars: [['sr', 0.15, 'm'], ['sp', 0.05, 'm'], ['R', 500e3, 'm'], ['sa', 4.848e-6, 'rad'], ['slope', 10, '°']] },
    { id: 'horiz_err', name: 'Horizontal error from pointing', src: 'Error propagation', expr: 'sqrt((R*sa)^2+sp^2)', out: ['sxy', 'm'], vars: [['R', 500e3, 'm'], ['sa', 4.848e-6, 'rad'], ['sp', 0.05, 'm']] },
    { id: 'sar_res', name: 'SAR ground-range resolution', src: R + ' (stripmap SAR)', expr: 'c/(2*Bw*sind(th))', out: ['dx', 'm'], vars: [['Bw', 80e6, 'Hz'], ['th', 35, '°']] },
    { id: 'sar_swath', name: 'SAR swath', src: R + ' (stripmap SAR)', expr: 'lambda*R/(Wa*cosd(th))', out: ['S', 'm'], vars: [['lambda', 0.2385, 'm'], ['R', 670e3, 'm'], ['Wa', 3, 'm'], ['th', 35, '°']] },
    { id: 'nesz', name: 'SAR noise floor (NESZ)', src: R + ' (stripmap SAR)', expr: 'db(256*pi^3*R^3*kB*T*undb(F)*undb(L)*Bw*v*sind(th)/(P*G^2*lambda^3*c))', out: ['NESZ', 'dB'],
      vars: [['R', 670e3, 'm'], ['T', 290, 'K'], ['F', 3, 'dB'], ['L', 4, 'dB'], ['Bw', 80e6, 'Hz'], ['v', 7590, 'm/s'], ['th', 35, '°'], ['P', 150, 'W'], ['G', 4770, ''], ['lambda', 0.2385, 'm']] },
    { id: 'foliage_short', name: 'Foliage loss, one way (d ≤ 14 m)', src: 'Weissberger 1982', expr: '0.45*f^0.284*d', out: ['L', 'dB'], vars: [['f', 1.257, 'GHz'], ['d', 12, 'm']] },
    { id: 'foliage_long', name: 'Foliage loss, one way (d > 14 m)', src: 'Weissberger 1982', expr: '1.33*f^0.284*d^0.588', out: ['L', 'dB'], vars: [['f', 1.257, 'GHz'], ['d', 30, 'm']] },
    { id: 'swerling', name: 'Radar detection in clutter (one look)', src: 'Swerling 1, CFAR', expr: 'Pfa^(1/(1+SCR))', out: ['Pd', ''], vars: [['Pfa', 1e-4, ''], ['SCR', 3, '']] },
    { id: 'looks', name: 'Detection after k looks', src: 'Independent looks', expr: '1-(1-Pd)^k', out: ['P', ''], vars: [['Pd', 0.2, ''], ['k', 5, '']] },
    { id: 'fuse2', name: 'Two sensors together', src: 'Independent sensors', expr: '1-(1-p1)*(1-p2)', out: ['P', ''], vars: [['p1', 0.5, ''], ['p2', 0.6, '']] },
    { id: 'lidar_returns', name: 'LiDAR photons from a hidden target', src: 'Yadav et al. 2026; Sonarch 2019', expr: 'n*Nph*(1-cl)*L*W/s^2', out: ['mu', 'photons'],
      vars: [['n', 4, 'passes'], ['Nph', 20, ''], ['cl', 0.7, ''], ['L', 6, 'm'], ['W', 2.5, 'm'], ['s', 10, 'm']] },
    { id: 'revisit', name: 'Mean revisit with N satellites', src: 'Random phasing (this project)', expr: 'T/(N*2*w/(2*pi*Re*cosd(lat)*sqrt(1-(cosd(i)/cosd(lat))^2)))/3600', out: ['Tr', 'h'],
      vars: [['T', 5739, 's'], ['N', 12, ''], ['w', 645e3, 'm'], ['lat', 26, '°'], ['i', 45, '°']] },
    { id: 'chance', name: 'Chance of a look within t', src: 'Poisson arrivals', expr: '1-exp(-t/Tr)', out: ['P', ''], vars: [['t', 24, 'h'], ['Tr', 12, 'h']] },
  ];
  const libById = Object.fromEntries(LIB.map((f) => [f.id, f]));
  const formulaFromLib = (id) => { const f = libById[id]; return { lib: id, expr: f.expr, outName: f.out[0], outUnit: f.out[1], vars: f.vars.map(([n, val, unit]) => ({ n, val, unit })) }; };

  // =================================================================== blocks
  const pct = (x) => 100 * x;
  const num = (k, label, unit, def, extra) => Object.assign({ k, label, unit, def }, extra || {});
  const field = (k, label, unit, def, extra) => Object.assign({ k, label, unit, def, port: false }, extra || {});
  const TYPES = {
    // ---------------------------------------------------------------- sources
    number: { group: 'Sources', label: 'Number', icon: '#',
      in: [field('value', 'Value', '', 1)], opt: [{ k: 'unit', label: 'Unit', type: 'text', def: '' }],
      ports: (b) => ({ in: [], out: [{ k: 'value', label: b.name, unit: (b.v && b.v.unit) || '' }] }),
      run: (v) => ({ value: v.value }) },
    region: { group: 'Sources', label: 'Region', icon: '▭',
      opt: [{ k: 'preset', label: 'Preset', type: 'select', def: 'india', options: [...Object.keys(B.REGIONS).map((k) => [k, B.REGIONS[k].name]), ['world', 'Whole Earth'], ['custom', 'Custom box']] }],
      in: [field('lat0', 'South', '°N', 8), field('lat1', 'North', '°N', 37.1), field('lon0', 'West', '°E', 68.1), field('lon1', 'East', '°E', 97.4)],
      out: [{ k: 'region', label: 'Region', kind: 'region' }, { k: 'area', label: 'Area', unit: 'km²' }, { k: 'share', label: 'Share of Earth', unit: '%' }, { k: 'latc', label: 'Centre latitude', unit: '°' }],
      eq: ['Area = Re² (sin φN − sin φS) Δλ'],
      run(v) {
        const r = { lat: [Math.min(v.lat0, v.lat1), Math.max(v.lat0, v.lat1)], lon: [v.lon0, v.lon1] };
        const f = B.areaFraction(r);
        return { region: r, area: f * 4 * Math.PI * Re ** 2 / 1e6, share: pct(f), latc: (r.lat[0] + r.lat[1]) / 2 };
      } },
    sat: { group: 'Sources', label: 'LEO satellite', icon: '◎',
      in: [num('h', 'Altitude', 'km', 405, { min: 150, max: 2000 }), num('inc', 'Inclination', '°', 51.6, { min: 0, max: 180 }), num('N', 'Satellites', '', 1, { min: 1, step: 1 })],
      out: [{ k: 'h', label: 'Altitude', unit: 'km' }, { k: 'inc', label: 'Inclination', unit: '°' }, { k: 'N', label: 'Satellites', unit: '' },
        { k: 'T', label: 'Orbit period', unit: 'min' }, { k: 'v', label: 'Speed', unit: 'km/s' }, { k: 'vg', label: 'Ground speed', unit: 'km/s' }],
      eq: ['T = 2π √((Re+h)³ / μ)', 'v = √(μ / (Re+h))', 'v_g = Re √μ / (Re+h)^1.5'],
      run: (v) => ({ h: v.h, inc: v.inc, N: v.N, T: B.orbitPeriod(v.h * 1e3) / 60, v: B.orbitalVelocity(v.h * 1e3) / 1e3, vg: B.groundSpeed(v.h * 1e3) / 1e3 }) },
    target: { group: 'Sources', label: 'Ground point', icon: '⌖',
      in: [num('lat', 'Latitude', '°N', 26.15, { min: -90, max: 90 }), num('lon', 'Longitude', '°E', 85.9), num('hgt', 'Height', 'm', 50)],
      out: [{ k: 'lat', label: 'Latitude', unit: '°' }, { k: 'lon', label: 'Longitude', unit: '°' }, { k: 'hgt', label: 'Height', unit: 'm' }],
      run: (v) => ({ lat: v.lat, lon: v.lon, hgt: v.hgt }) },
    station: { group: 'Sources', label: 'Ground station', icon: '⏚',
      in: [num('lat', 'Latitude', '°N', 13.03, { min: -90, max: 90 }), num('lon', 'Longitude', '°E', 77.51), num('mask', 'Lowest elevation', '°', 5, { min: 0, max: 60 }), num('h', 'Satellite altitude', 'km', 550)],
      out: [{ k: 'lat', label: 'Latitude', unit: '°' }, { k: 'lon', label: 'Longitude', unit: '°' }, { k: 'radius', label: 'Sees satellites within', unit: 'km' }, { k: 'R', label: 'Longest link', unit: 'km' }],
      eq: ['ψ = 90° − el − asin(Re cos(el) / (Re + h))', 'ground radius = Re ψ', 'longest link = slant range at el'],
      run(v) {
        const eta = B.offNadirFromElevation(v.h * 1e3, v.mask);
        return { lat: v.lat, lon: v.lon, radius: B.groundDistance(v.h * 1e3, eta) / 1e3, R: B.slantRange(v.h * 1e3, v.mask) / 1e3 };
      } },
    cloud: { group: 'Sources', label: 'Cloud', icon: '☁',
      in: [num('cloud', 'Cloud cover', '%', 55, { min: 0, max: 99 }), num('pobs', 'Clear look wanted', '%', 80, { min: 1, max: 99.9 })],
      out: [{ k: 'cloud', label: 'Cloud cover', unit: '%' }, { k: 'pobs', label: 'Clear look wanted', unit: '%' },
        { k: 'n', label: 'Overpasses (eq. 2.7)', unit: '' }, { k: 'nr', label: 'Overpasses, random overlap', unit: '' }],
      eq: ['n = ln(1 − p) / ln(c)   (Hancock eq. 2.7)', 'n = −ln(1 − p) / (1 − c)   (random overlap)'],
      run: (v) => ({ cloud: v.cloud, pobs: v.pobs, n: B.overpassesNeeded(v.pobs / 100, v.cloud / 100), nr: B.overpassesNeededRandom(v.pobs / 100, v.cloud / 100) }) },

    // ---------------------------------------------------------------- sensors
    lidar: { group: 'Sensors', label: 'Space LiDAR', icon: '⇣',
      in: [num('h', 'Altitude', 'km', 405), num('P', 'Laser power', 'W', 12), num('A', 'Telescope area', 'm²', 0.5), num('q', 'Detector efficiency', '', 0.45),
        num('rho', 'Ground reflectance', '', 0.4), num('tau', 'Air transmittance', '', 0.8), num('edet', 'Energy to detect', 'fJ', 0.281), num('res', 'Map resolution', 'm', 30)],
      out: [{ k: 'E', label: 'Energy per shot', unit: 'mJ' }, { k: 'swath', label: 'Swath', unit: 'm' }, { k: 'rmin', label: 'Finest resolution', unit: 'm' }, { k: 'prr', label: 'Shots per second', unit: '/s' }],
      eq: ['E = E_det 2π h² / (q A ρ τ²)   (Hancock eq. 2.1)', 'W = P r² / (v_g E)', 'r_min = E v_g / P'],
      run(v) {
        const p = { output_power_w: v.P, telescope_area_m2: v.A, detector_efficiency: v.q, altitude_m: v.h * 1e3, reflectance: v.rho, transmittance: v.tau, detected_energy_j: v.edet * 1e-15, shot_energy_j: null };
        const E = B.energyPerShot(p);
        return { E: E * 1e3, swath: B.swathWidth(p, v.res), rmin: B.minResolution(p), prr: v.P / E };
      } },
    link: { group: 'Sensors', label: 'Photon link budget', icon: '✦',
      opt: [{ k: 'sun', label: 'Light', type: 'select', def: 'night', options: [['night', 'Night'], ['day', 'Day, sun 30° from overhead']] }],
      in: [num('h', 'Altitude', 'km', 405), num('E', 'Energy per shot', 'mJ', 5), num('A', 'Telescope area', 'm²', 0.5), num('rho', 'Ground reflectance', '', 0.4),
        num('cc', 'Canopy cover', '%', 0, { min: 0, max: 99 }), num('od', 'Haze optical depth', '', 0, { min: 0 })],
      out: [{ k: 'ns', label: 'Signal photons', unit: '' }, { k: 'pd', label: 'Ground found', unit: '%' }, { k: 'sig', label: 'Range precision', unit: 'm' }, { k: 'fp', label: 'Footprint', unit: 'm' }],
      eq: ['N = E λ/(h c) · q A ρ τ² / (π h²)', 'P_d = P(Poisson(N + noise) ≥ threshold)'],
      run(v) {
        const se = Object.assign({}, B.SENSOR_DEFAULT, { altitude_m: v.h * 1e3, shot_energy_j: v.E * 1e-3, telescope_area_m2: v.A });
        const sc = Object.assign({}, B.SCENE_DEFAULT, { reflectance: v.rho, canopy_cover: v.cc / 100, cloud_optical_depth: v.od, sun_zenith_deg: v.sun === 'day' ? 30 : null });
        const lb = B.linkBudget(se, sc);
        return { ns: lb.signal_photons, pd: pct(lb.detection_probability), sig: lb.range_precision_m, fp: lb.footprint_m };
      } },
    sar: { group: 'Sensors', label: 'Radar (SAR)', icon: '≋',
      opt: [{ k: 'band', label: 'Band', type: 'select', def: 'L', options: [['C', 'C band, 5.4 GHz'], ['L', 'L band, 1.26 GHz'], ['P', 'P band, 0.44 GHz']] }],
      in: [num('h', 'Altitude', 'km', 550), num('inc', 'Incidence', '°', 35, { min: 15, max: 60 }), num('P', 'Average power', 'W', 150), num('bw', 'Bandwidth', 'MHz', 80), num('depth', 'Tree crown depth', 'm', 10)],
      out: [{ k: 'res', label: 'Ground resolution', unit: 'm' }, { k: 'az', label: 'Along-track resolution', unit: 'm' }, { k: 'swath', label: 'Swath', unit: 'km' },
        { k: 'nesz', label: 'Noise floor (NESZ)', unit: 'dB' }, { k: 'loss', label: 'Foliage loss, two way', unit: 'dB' }, { k: 'cell', label: 'Resolution cell', unit: 'm²' }, { k: 'R', label: 'Slant range', unit: 'km' }],
      eq: ['δ_g = c / (2 B sin θ),  δ_az = L_a / 2', 'S = λ R / (W_a cos θ)', 'NESZ = 256π³ R³ k T F L B v sin θ / (P G² λ³ c)', 'Foliage: 0.45 f^0.284 d (Weissberger), path d / cos θ, twice'],
      run(v) {
        const band = B.SAR_BANDS[v.band] || B.SAR_BANDS.L;
        const r = B.sar(Object.assign({}, band, { incidence_deg: v.inc, power_w: v.P, bandwidth_mhz: v.bw }), v.h * 1e3);
        return { res: r.ground_res_m, az: r.azimuth_res_m, swath: r.swath_m / 1e3, nesz: r.nesz_db, loss: B.foliageLossTwoWay(band.freq_ghz, v.depth, v.inc), cell: r.ground_res_m * r.azimuth_res_m, R: r.slant_range_m / 1e3 };
      } },

    // ---------------------------------------------------------------- geometry and coverage
    los: { group: 'Geometry', label: 'Satellite to point distance', icon: '↘',
      in: [num('h', 'Satellite altitude', 'km', 500), num('slat', 'Satellite below lat.', '°N', 24), num('slon', 'Satellite below lon.', '°E', 84),
        num('tlat', 'Point latitude', '°N', 26.15), num('tlon', 'Point longitude', '°E', 85.9), num('thgt', 'Point height', 'm', 0)],
      out: [{ k: 'R', label: 'Distance (line of sight)', unit: 'km' }, { k: 'gd', label: 'Ground distance', unit: 'km' }, { k: 'el', label: 'Elevation seen from point', unit: '°' },
        { k: 'off', label: 'Off-nadir at satellite', unit: '°' }, { k: 'vis', label: 'Visible (1 yes, 0 no)', unit: '' }, { k: 'rt', label: 'Laser round trip', unit: 'ms' }],
      eq: ['R = |P_sat − P_point|   (WGS-84 Earth-centred coordinates)', 'sin(el) = (P_sat − P_point)·up / R', 'ground: 2 Re asin √(sin²(Δφ/2) + cos φ1 cos φ2 sin²(Δλ/2))', 't = 2R / c'],
      run(v) {
        const S = B.geodeticToEcef(v.slat, v.slon, v.h * 1e3), T = B.geodeticToEcef(v.tlat, v.tlon, v.thgt);
        const d = [S[0] - T[0], S[1] - T[1], S[2] - T[2]], r = Math.hypot(d[0], d[1], d[2]);
        const up = B.localEnuBasis(v.tlat, v.tlon)[2], upS = B.localEnuBasis(v.slat, v.slon)[2];
        const el = Math.asin((d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / r) * R2D;
        const off = Math.acos(Math.max(-1, Math.min(1, (d[0] * upS[0] + d[1] * upS[1] + d[2] * upS[2]) / r))) * R2D;
        const gd = 2 * Re * Math.asin(Math.sqrt(sind((v.tlat - v.slat) / 2) ** 2 + cosd(v.slat) * cosd(v.tlat) * sind((v.tlon - v.slon) / 2) ** 2));
        return { R: r / 1e3, gd: gd / 1e3, el, off, vis: el > 0 ? 1 : 0, rt: 2 * r / B.C_LIGHT * 1e3 };
      } },
    access: { group: 'Geometry', label: 'Pointing and reach', icon: '◿',
      in: [num('h', 'Altitude', 'km', 550), num('eta', 'Point up to', '° off nadir', 30, { min: 0, max: 70 })],
      out: [{ k: 'width', label: 'Reach, both sides', unit: 'km' }, { k: 'side', label: 'Reach, one side', unit: 'km' }, { k: 'inc', label: 'Incidence at edge', unit: '°' },
        { k: 'R', label: 'Distance at edge', unit: 'km' }, { k: 'el', label: 'Elevation at edge', unit: '°' }],
      eq: ['sin θ_inc = (Re+h) sin η / Re', 'el = 90° − θ_inc', 'ground = Re (θ_inc − η)'],
      run(v) {
        const el = B.elevationFromOffNadir(v.h * 1e3, v.eta);
        if (el <= 0) throw new Error('Points past the horizon');
        return { width: B.accessWidth(v.h * 1e3, v.eta) / 1e3, side: B.groundDistance(v.h * 1e3, v.eta) / 1e3, inc: B.incidenceFromOffNadir(v.h * 1e3, v.eta), R: B.slantRange(v.h * 1e3, el) / 1e3, el };
      } },
    revisit: { group: 'Coverage', label: 'Revisit at a site', icon: '↻',
      opt: [{ k: 'ppo', label: 'Passes used', type: 'select', def: '2', options: [['2', 'Day and night'], ['1', 'Night only']] }],
      in: [num('N', 'Satellites', '', 12, { min: 1 }), num('h', 'Altitude', 'km', 550), num('inc', 'Inclination', '°', 45), num('lat', 'Site latitude', '°', 26.15),
        num('w', 'Reach', 'km', 645), num('t', 'Time window', 'h', 24, { min: 0.1 })],
      out: [{ k: 'rev', label: 'Mean revisit', unit: 'h' }, { k: 'perday', label: 'Looks per day', unit: '' }, { k: 'looks', label: 'Looks in the window', unit: '' },
        { k: 'p', label: 'Chance of a look in window', unit: '%' }, { k: 'need', label: 'Satellites for revisit = window', unit: '' }],
      eq: ['looks/s = passes · min(1, w / cos(az) / C(lat)) / T', 'cos(az) = √(1 − (cos i / cos lat)²)', 'revisit = 1 / (N · looks/s)', 'P = 1 − exp(−t / revisit)'],
      run(v) {
        const L = B.looksPerSecond(v.h * 1e3, v.inc, v.lat, v.w * 1e3, +v.ppo);
        if (!(L > 0)) throw new Error('Site latitude is beyond the orbit inclination');
        const rate = v.N * L * 3600;
        return { rev: 1 / rate, perday: rate * 24, looks: rate * v.t, p: pct(1 - Math.exp(-rate * v.t)), need: Math.ceil(1 / (v.t * L * 3600)) };
      } },
    size: { group: 'Coverage', label: 'Satellites to map a region', icon: '▦',
      opt: [{ k: 'overlap', label: 'Swath overlap', type: 'select', def: 'random', options: [['random', 'Random (real orbits)'], ['none', 'None (Hancock ideal)']] },
        { k: 'ppo', label: 'Passes used', type: 'select', def: '1', options: [['1', 'Night only'], ['2', 'Day and night']] }],
      in: [num('region', 'Region', '', null, { kind: 'region' }), num('swath', 'Swath', 'm', 300), num('years', 'New map every', 'yr', 1, { min: 0.05 }),
        num('cloud', 'Cloud cover', '%', 55), num('pobs', 'Clear look wanted', '%', 80), num('h', 'Altitude', 'km', 405)],
      out: [{ k: 'N', label: 'Satellites', unit: '' }, { k: 'inc', label: 'Best inclination', unit: '°' }, { k: 'n', label: 'Overpasses needed', unit: '' }, { k: 'lat', label: 'Hardest latitude', unit: '°' }],
      eq: ['n = ln(1 − p) / ln(c) or −ln(1 − p)/(1 − c)', 'N(lat) = C(lat) cos(az) n / (W · passes/yr · years)', 'N = min over inclination of max over the region\'s latitudes'],
      run(v) {
        const r = v.region || { lat: [-90, 90], lon: [-180, 180] };
        const nO = (v.overlap === 'none' ? B.overpassesNeeded : B.overpassesNeededRandom)(v.pobs / 100, v.cloud / 100);
        const [lo, hi] = r.lat, chk = lo * hi > 0 ? Math.min(Math.abs(lo), Math.abs(hi)) : 0;
        const iMin = Math.min(90, Math.ceil(Math.max(Math.abs(lo), Math.abs(hi)) + 0.5));
        let best = null;
        for (let inc = iMin; inc <= 90; inc++) {
          let need = -Infinity, hard = chk;
          for (const lat of [chk, lo, hi]) {
            if (Math.abs(lat) >= inc) continue;
            const n = B.satellitesForLatitude(lat, inc, v.swath, v.years, nO, v.h * 1e3, +v.ppo);
            if (n > need) { need = n; hard = lat; }
          }
          const n = Math.ceil(need - 1e-9);
          if (n > 0 && (!best || n < best.N)) best = { N: n, inc, lat: hard };
        }
        if (!best) throw new Error('No orbit covers this region');
        return { N: best.N, inc: best.inc, n: nO, lat: best.lat };
      } },
    accuracy: { group: 'Geometry', label: 'Point accuracy', icon: '±',
      in: [num('R', 'Distance', 'km', 500), num('sr', 'Range error', 'm', 0.15), num('sa', 'Pointing error', 'arcsec', 1), num('sp', 'Orbit error', 'm', 0.05), num('slope', 'Ground slope', '°', 10)],
      out: [{ k: 'xy', label: 'Horizontal error (1σ)', unit: 'm' }, { k: 'z', label: 'Height error (1σ)', unit: 'm' }],
      eq: ['σ_xy = √((R σ_a)² + σ_p²)', 'σ_z = √(σ_r² + σ_p² + (σ_xy tan s)²)'],
      run(v) { const e = B.errorBudget(v.R * 1e3, v.sr, v.sa * B.ARCSEC, v.sp, v.slope); return { xy: e.horizontal_m, z: e.vertical_m }; } },

    // ---------------------------------------------------------------- detection
    radardet: { group: 'Detection', label: 'Radar: target under trees', icon: '⊙',
      opt: [{ k: 'mode', label: 'Method', type: 'select', def: 'change', options: [['single', 'One image'], ['change', 'Change since last pass']] }],
      in: [num('rcs', 'Target radar size', 'dBsm', 20), num('loss', 'Foliage loss', 'dB', 11.7), num('s0', 'Forest backscatter', 'dB', -9), num('nesz', 'Noise floor', 'dB', -25),
        num('cell', 'Resolution cell', 'm²', 20), num('gamma', 'Coherence between passes', '', 0.9, { min: 0, max: 0.999 }), num('pfa', 'False alarm rate', '', 1e-4), num('k', 'Looks', '', 1, { min: 1 })],
      out: [{ k: 'scr', label: 'Target to clutter', unit: 'dB' }, { k: 'pd1', label: 'Found in one look', unit: '%' }, { k: 'pdk', label: 'Found after the looks', unit: '%' }],
      eq: ['SCR = σ_t 10^(−L/10) / ((σ0 + NESZ) A_cell)', 'change: σ0 → σ0 · 2(1 − γ)', 'P_d = P_fa^(1/(1+SCR))   (Swerling 1)', 'P_k = 1 − (1 − P_d)^k'],
      run(v) {
        const s0 = v.mode === 'change' ? v.s0 + 10 * Math.log10(Math.max(1e-6, 2 * (1 - v.gamma))) : v.s0;
        const scr = B.targetToClutter({ rcs_dbsm: v.rcs, foliage_loss_db: v.loss, sigma0_db: s0, nesz_db: v.nesz, cell_m2: v.cell });
        const pd = B.detectionCfar(scr, v.pfa);
        return { scr: 10 * Math.log10(scr), pd1: pct(pd), pdk: pct(B.detectionAfterLooks(pd, Math.max(1, v.k))) };
      } },
    lidardet: { group: 'Detection', label: 'LiDAR: target under trees', icon: '⊡',
      in: [num('L', 'Target length', 'm', 6), num('W', 'Target width', 'm', 2.5), num('s', 'Shot spacing', 'm', 10), num('nph', 'Photons per shot', '', 20),
        num('cl', 'Canopy closure', '%', 70, { min: 0, max: 100 }), num('n', 'Passes', '', 4, { min: 1 }), num('k', 'Photons needed', '', 3, { min: 1, step: 1 })],
      out: [{ k: 'mu', label: 'Photons from target', unit: '' }, { k: 'pd', label: 'Found', unit: '%' }],
      eq: ['μ = n N_ph (1 − c) L W / s²', 'P_d = P(Poisson(μ) ≥ k)'],
      run(v) { const mu = v.n * v.nph * (1 - v.cl / 100) * v.L * v.W / v.s ** 2; return { mu, pd: pct(B.poissonSf(Math.round(v.k), mu)) }; } },
    fuse: { group: 'Detection', label: 'Combine sensors', icon: '∪',
      in: [num('p1', 'Sensor 1', '%', 0), num('p2', 'Sensor 2', '%', 0), num('p3', 'Sensor 3', '%', 0), num('p4', 'Sensor 4', '%', 0)],
      out: [{ k: 'p', label: 'Found by any', unit: '%' }],
      eq: ['P = 1 − Π (1 − P_i)'],
      run: (v) => ({ p: pct(B.fuse([v.p1, v.p2, v.p3, v.p4].map((x) => x / 100))) }) },
    findtime: { group: 'Detection', label: 'Time to find', icon: '⏱',
      in: [num('rev', 'Revisit', 'h', 2.3, { min: 0.01 }), num('pd', 'Found per look', '%', 50, { min: 0, max: 100 }), num('t', 'Time window', 'h', 24, { min: 0.1 })],
      out: [{ k: 'tf', label: 'Expected time to find', unit: 'h' }, { k: 'p', label: 'Chance found in window', unit: '%' }, { k: 'n', label: 'Looks in window', unit: '' }],
      eq: ['Looks come at rate 1 / revisit, finds at rate P_d / revisit', 'T_find = revisit / P_d', 'P(t) = 1 − exp(−t P_d / revisit)'],
      run(v) {
        const rate = (v.pd / 100) / v.rev;
        if (!(rate > 0)) throw new Error('Nothing is found per look');
        return { tf: 1 / rate, p: pct(1 - Math.exp(-rate * v.t)), n: v.t / v.rev };
      } },
    drone: { group: 'Detection', label: 'Drone LiDAR check', icon: '✈', heavy: true,
      in: [num('density', 'Points per m²', '', 50, { min: 5 }), num('cover', 'Tree cover', '%', 60), num('closure', 'Canopy closure', '%', 80)],
      out: [{ k: 'found', label: 'Objects found', unit: '%' }, { k: 'named', label: 'Named correctly', unit: '%' }],
      eq: ['Simulated plots → ground removal → clusters → 6 shape features → softmax classifier'],
      run(v, b, ctx) {
        const key = [v.density, v.cover, v.closure].join(',');
        const r = (ctx && ctx.cache && ctx.cache[key]) || (ctx && ctx.compute ? (ctx.cache[key] = B.runAtr({ density: v.density, cover: v.cover / 100, closure: v.closure / 100, train: 12, test: 6 })) : null);
        if (!r) return { found: NaN, named: NaN, _note: 'Press Run' };
        return { found: pct(r.found), named: pct(r.accuracy) };
      } },

    // ---------------------------------------------------------------- maths and output
    formula: { group: 'Maths', label: 'Formula', icon: 'ƒ',
      ports: (b) => ({ in: (b.v.vars || []).map((x) => ({ k: x.n, label: x.n, unit: x.unit, def: x.val })), out: [{ k: 'y', label: b.v.outName || 'y', unit: b.v.outUnit || '' }] }),
      run(v, b) {
        const names = (b.v.vars || []).map((x) => x.n);
        const f = compile(b.v.expr, names);
        return { y: f(v) };
      } },
    // ---------------------------------------------------------------- outside data
    tle: { group: 'Data', label: 'Satellites from TLE', icon: '⇊',
      opt: [{ k: 'sensor', label: 'Sensor on board', type: 'select', def: 'radar', options: [['radar', 'Radar (SAR)'], ['lidar', 'LiDAR'], ['sensor', 'Other']] }],
      in: [num('eta', 'Pointing up to', '°', 30, { min: 0, max: 70 })],
      out: [{ k: 'N', label: 'Satellites', unit: '' }, { k: 'h', label: 'Mean altitude', unit: 'km' }, { k: 'inc', label: 'Mean inclination', unit: '°' }, { k: 'reach', label: 'Reach, one side', unit: 'km' }],
      eq: ['Two-line elements (CelesTrak, Space-Track)', 'a = (μ / n²)^(1/3), h = a − Re', 'node and position carried to the latest epoch, J2 drift of the node'],
      run(v, b) {
        if (!b.v.tle) throw new Error('Select the block and load a TLE file');
        const t = tleMemo(b.v.tle), n = t.sats.length, mean = (k) => t.sats.reduce((a, o) => a + o[k], 0) / n;
        return { N: n, h: mean('h'), inc: mean('inc'), reach: B.groundDistance(mean('h') * 1e3, v.eta) / 1e3, sats: t.sats, _note: (b.v.file ? b.v.file + ' · ' : '') + 'start ' + t.start.slice(0, 16).replace('T', ' ') + ' UTC' };
      } },
    points: { group: 'Data', label: 'LiDAR points (file)', icon: '⁘',
      out: [{ k: 'n', label: 'Points', unit: '' }, { k: 'area', label: 'Area', unit: 'ha' }, { k: 'density', label: 'Density', unit: '/m²' }, { k: 'spacing', label: 'Point spacing', unit: 'm' }, { k: 'relief', label: 'Height range', unit: 'm' }],
      eq: ['LAS 1.0 to 1.4, or text: x y z [class]', 'spacing = √(area / points)', 'Hidden-target detection on these points: python -m bhunetra detect <file> --model <your model>'],
      run(v, b) {
        const s = b.v.pts;
        if (!s) throw new Error('Select the block and load a point file');
        return { n: s.n, area: s.area / 1e4, density: s.density, spacing: s.spacing, relief: s.z1 - s.z0, _note: s.file + (POINTS.has(b.id) ? '' : ' · load it again to see the points') };
      } },
    detres: { group: 'Data', label: 'Detector results', icon: '◉',
      opt: [{ k: 'sensor', label: 'Data from', type: 'select', def: 'radar', options: [['radar', 'Radar'], ['lidar', 'LiDAR']] }],
      in: [num('far', 'False alarms allowed', '/km²', 0, { min: 0 })],
      out: [{ k: 'pd', label: 'Found per look', unit: '%' }, { k: 'fa', label: 'False alarms', unit: '/km²' }, { k: 'prec', label: 'Precision', unit: '%' }, { k: 'n', label: 'Targets scored', unit: '' }],
      eq: ['P_d = targets found / targets', 'False alarms = wrong detections / area', 'False alarms allowed > 0: the best P_d on the curve within that limit',
        'Results from: python -m bhunetra detect <data> --model <model> --truth <targets> --json results.json'],
      run(v, b) {
        const d = b.v.det;
        if (!d) throw new Error('Select the block and load a results file');
        if (d.pd === undefined) throw new Error('No targets to score against: run detect with --truth');
        let pd = d.pd, fa = d.far_per_km2;
        if (v.far > 0 && d.roc && d.roc.length) {
          const ok = d.roc.filter((r) => r.far_per_km2 <= v.far);
          const best = ok.length ? ok.reduce((a, r) => (r.pd > a.pd ? r : a)) : { pd: 0, far_per_km2: 0 };
          pd = best.pd; fa = best.far_per_km2;
        }
        return { pd: pct(pd), fa, prec: pct(d.precision), n: d.targets, _note: d.model + ' on ' + d.data };
      } },
    display: { group: 'Output', label: 'Display', icon: '▣',
      in: ['a', 'b', 'c', 'd', 'e', 'f'].map((k, i) => num(k, 'Value ' + (i + 1), '', NaN)), out: [],
      run: () => ({}) },
    sweep: { group: 'Output', label: 'Sweep plot', icon: '⟋',
      in: [num('y', 'Plotted value', '', NaN)], out: [],
      opt: [{ k: 'src', label: 'Vary', type: 'source', def: '' }, { k: 'from', label: 'From', type: 'number', def: 1 }, { k: 'to', label: 'To', type: 'number', def: 50 },
        { k: 'steps', label: 'Points', type: 'number', def: 30 }, { k: 'logy', label: 'Log scale (y)', type: 'select', def: 'no', options: [['no', 'No'], ['yes', 'Yes']] }],
      run: () => ({}) },
  };
  const GROUPS = ['Sources', 'Data', 'Sensors', 'Geometry', 'Coverage', 'Detection', 'Maths', 'Output'];
  const POINTS = new Map();   // point clouds loaded in this session, by block id (too big to save with the design)
  const tleCache = new Map();
  const tleMemo = (text) => { if (!tleCache.has(text)) { if (tleCache.size > 20) tleCache.clear(); tleCache.set(text, B.readTLE(text)); } return tleCache.get(text); };

  function portsOf(b) {
    const T = TYPES[b.type];
    if (T.ports) return T.ports(b);
    return { in: (T.in || []).filter((p) => p.port !== false), out: T.out || [] };
  }
  // every editable number of a block (ports and plain fields), for sweeps
  function numericFields(b) {
    const T = TYPES[b.type];
    if (b.type === 'formula') return (b.v.vars || []).map((x) => ({ k: x.n, label: x.n, unit: x.unit }));
    if (b.type === 'number') return [{ k: 'value', label: b.name, unit: b.v.unit || '' }];
    return (T.in || []).filter((p) => p.kind !== 'region' && !['display', 'sweep'].includes(b.type));
  }
  function defaults(type) {
    const T = TYPES[type], v = {};
    for (const p of T.in || []) v[p.k] = p.def;
    for (const o of T.opt || []) v[o.k] = o.def;
    if (type === 'formula') Object.assign(v, formulaFromLib('slant'));
    return v;
  }
  function makeBlock(type, id, name, x, y, v) {
    return { id, type, name: name || TYPES[type].label, x, y, v: Object.assign(defaults(type), v || {}) };
  }

  // =================================================================== evaluation
  function evaluate(g, override, ctx) {
    ctx = ctx || {};
    const byId = new Map(g.blocks.map((b) => [b.id, b]));
    const into = {}, deps = new Map(g.blocks.map((b) => [b.id, []]));
    for (const w of g.wires) {
      if (!byId.has(w.from[0]) || !byId.has(w.to[0])) continue;
      (into[w.to[0]] = into[w.to[0]] || {})[w.to[1]] = w;
      deps.get(w.to[0]).push(w.from[0]);
    }
    const order = [], state = {}, loop = new Set();
    const visit = (id) => {
      if (state[id] === 2) return;
      if (state[id] === 1) { loop.add(id); return; }
      state[id] = 1;
      for (const d of deps.get(id)) visit(d);
      state[id] = 2; order.push(id);
    };
    g.blocks.forEach((b) => visit(b.id));
    const res = {};
    for (const id of order) {
      const b = byId.get(id), T = TYPES[b.type], P = portsOf(b);
      const v = Object.assign({}, b.v), src = {};
      for (const p of P.in) if (v[p.k] === undefined) v[p.k] = p.def;
      let err = loop.has(id) ? 'Wires form a loop' : null;
      for (const p of P.in) {
        const w = into[id] && into[id][p.k];
        if (!w) continue;
        const r = res[w.from[0]];
        if (!r || r.err) { err = err || 'Input "' + p.label + '" is not ready'; continue; }
        v[p.k] = r.out[w.from[1]]; src[p.k] = w;
      }
      if (override && override.id === id) v[override.k] = override.x;
      let out = {};
      if (!err) { try { out = T.run(v, b, ctx) || {}; } catch (e) { err = e.message; } }
      res[id] = { out, err, v, src };
    }
    if (!override) {
      for (const b of g.blocks) {
        if (b.type !== 'sweep' || !res[b.id] || res[b.id].err) continue;
        const w = into[b.id] && into[b.id].y, [sid, sk] = String(b.v.src || '').split('.');
        if (!w || !byId.has(sid)) { res[b.id].series = null; continue; }
        const n = Math.max(2, Math.min(200, Math.round(b.v.steps))), xs = [], ys = [];
        for (let i = 0; i < n; i++) {
          const x = b.v.from + (b.v.to - b.v.from) * i / (n - 1);
          const r = evaluate(g, { id: sid, k: sk, x }, ctx)[w.from[0]];
          xs.push(x); ys.push(r && !r.err ? r.out[w.from[1]] : NaN);
        }
        res[b.id].series = { xs, ys };
      }
    }
    return res;
  }

  // =================================================================== templates
  let uid = 0;
  const nid = () => 'b' + (++uid);
  function T_region() {
    const reg = makeBlock('region', 'r', 'Region', 20, 20), sat = makeBlock('sat', 's', 'Satellite', 20, 330, { h: 405, inc: 51.6 }),
      cl = makeBlock('cloud', 'c', 'Cloud', 20, 600), li = makeBlock('lidar', 'l', 'Space LiDAR', 280, 260),
      sz = makeBlock('size', 'z', 'Satellites to map', 540, 20), di = makeBlock('display', 'd', 'Result', 280, 20),
      sw = makeBlock('sweep', 'w', 'Satellites vs resolution', 540, 300, { src: 'l.res', from: 5, to: 30, steps: 26, logy: 'yes' });
    return { name: 'Map a region', blocks: [reg, sat, cl, li, sz, di, sw], wires: [
      W('r', 'region', 'z', 'region'), W('s', 'h', 'l', 'h'), W('s', 'h', 'z', 'h'), W('l', 'swath', 'z', 'swath'), W('c', 'cloud', 'z', 'cloud'), W('c', 'pobs', 'z', 'pobs'),
      W('z', 'N', 'd', 'a'), W('z', 'inc', 'd', 'b'), W('l', 'swath', 'd', 'c'), W('l', 'E', 'd', 'd'), W('z', 'N', 'w', 'y')] };
  }
  function T_distance() {
    const sat = makeBlock('sat', 's', 'Satellite', 20, 20, { h: 500, inc: 97.4 }), sp = makeBlock('target', 'p', 'Point below satellite', 20, 300, { lat: 24, lon: 84, hgt: 0 }),
      tg = makeBlock('target', 't', 'Site', 20, 470), los = makeBlock('los', 'o', 'Distance', 280, 20),
      fo = makeBlock('formula', 'f', 'Laser footprint', 540, 260, { lib: '', expr: 'theta*R*1000', outName: 'footprint', outUnit: 'm', vars: [{ n: 'theta', val: 56e-6, unit: 'rad' }, { n: 'R', val: 500, unit: 'km' }] }),
      ac = makeBlock('accuracy', 'a', 'Point accuracy', 280, 320), di = makeBlock('display', 'd', 'Result', 540, 20),
      sw = makeBlock('sweep', 'w', 'Distance as the satellite moves', 540, 420, { src: 'p.lat', from: 0, to: 50, steps: 40, logy: 'no' });
    return { name: 'Satellite to point distance', blocks: [sat, sp, tg, los, fo, ac, di, sw], wires: [
      W('s', 'h', 'o', 'h'), W('p', 'lat', 'o', 'slat'), W('p', 'lon', 'o', 'slon'), W('t', 'lat', 'o', 'tlat'), W('t', 'lon', 'o', 'tlon'), W('t', 'hgt', 'o', 'thgt'),
      W('o', 'R', 'f', 'R'), W('o', 'R', 'a', 'R'), W('o', 'R', 'd', 'a'), W('o', 'el', 'd', 'b'), W('f', 'y', 'd', 'c'), W('a', 'z', 'd', 'd'), W('o', 'R', 'w', 'y')] };
  }
  function T_radar() {
    const sat = makeBlock('sat', 's', 'Radar satellites', 20, 20, { h: 550, inc: 45, N: 12 }), tg = makeBlock('target', 't', 'Site', 20, 300),
      ac = makeBlock('access', 'a', 'Pointing', 20, 470, { eta: 30 }), rv = makeBlock('revisit', 'v', 'Revisit', 280, 20, { t: 24 }),
      sr = makeBlock('sar', 'r', 'L-band SAR', 280, 300), rd = makeBlock('radardet', 'x', 'Radar finds vehicle', 540, 240),
      ld = makeBlock('lidardet', 'l', 'LiDAR finds vehicle', 540, 520), fu = makeBlock('fuse', 'u', 'Radar + LiDAR', 800, 20),
      di = makeBlock('display', 'd', 'Result', 540, 20), sw = makeBlock('sweep', 'w', 'Revisit vs satellites', 800, 200, { src: 's.N', from: 1, to: 60, steps: 60, logy: 'yes' }),
      gs = makeBlock('station', 'g', 'Ground station, Bengaluru', 800, 470);
    return { name: 'Radar + LiDAR: hidden vehicle', blocks: [sat, tg, ac, rv, sr, rd, ld, fu, di, sw, gs], wires: [W('s', 'h', 'g', 'h'),
      W('s', 'h', 'a', 'h'), W('s', 'N', 'v', 'N'), W('s', 'h', 'v', 'h'), W('s', 'inc', 'v', 'inc'), W('t', 'lat', 'v', 'lat'), W('a', 'width', 'v', 'w'),
      W('s', 'h', 'r', 'h'), W('r', 'loss', 'x', 'loss'), W('r', 'nesz', 'x', 'nesz'), W('r', 'cell', 'x', 'cell'), W('v', 'looks', 'x', 'k'),
      W('x', 'pdk', 'u', 'p1'), W('l', 'pd', 'u', 'p2'),
      W('v', 'rev', 'd', 'a'), W('x', 'pdk', 'd', 'b'), W('l', 'pd', 'd', 'c'), W('u', 'p', 'd', 'd'), W('v', 'rev', 'w', 'y')] };
  }
  function T_formula() {
    const n = makeBlock('number', 'n', 'Altitude h', 20, 40, { value: 405e3, unit: 'm' }),
      f = makeBlock('formula', 'f', 'Energy per shot', 280, 40, formulaFromLib('shot_energy')),
      d = makeBlock('display', 'd', 'Result', 540, 40),
      s = makeBlock('sweep', 'w', 'Energy vs altitude', 540, 240, { src: 'n.value', from: 300e3, to: 700e3, steps: 30, logy: 'no' });
    return { name: 'Formula from a paper', blocks: [n, f, d, s], wires: [W('n', 'value', 'f', 'h'), W('f', 'y', 'd', 'a'), W('f', 'y', 'w', 'y')] };
  }
  // radar satellites watching named sites over India, with ground stations at Bengaluru and Lucknow
  function T_watch(name, N, eta, sites) {
    const [first] = sites, short = first[1].split(',')[0];
    const bl = [
      makeBlock('region', 'r', 'India', 20, 20), makeBlock('sat', 's', 'Radar satellites', 20, 330, { h: 550, inc: 45, N }),
      makeBlock('access', 'a', 'Pointing', 20, 600, { eta }), makeBlock('sar', 'q', 'L-band SAR', 280, 20),
      makeBlock('radardet', 'x', 'Radar finds vehicle', 280, 330), makeBlock('revisit', 'v', 'Revisit at ' + short, 540, 20, { t: 24 }),
      makeBlock('findtime', 'f', 'Time to find at ' + short, 540, 330), makeBlock('display', 'd', 'Result', 800, 20),
      makeBlock('station', 'g', 'Ground station, Bengaluru', 800, 330), makeBlock('station', 'l', 'Ground station, Lucknow', 800, 600, { lat: 26.85, lon: 80.95 }),
      ...sites.map(([id, n, lat, lon], i) => makeBlock('target', id, n, 1060, 20 + 170 * i, { lat, lon, hgt: 100 })),
    ];
    return { name, blocks: bl, wires: [
      W('s', 'h', 'a', 'h'), W('s', 'h', 'q', 'h'), W('s', 'h', 'g', 'h'), W('s', 'h', 'l', 'h'),
      W('q', 'loss', 'x', 'loss'), W('q', 'nesz', 'x', 'nesz'), W('q', 'cell', 'x', 'cell'),
      W('s', 'N', 'v', 'N'), W('s', 'h', 'v', 'h'), W('s', 'inc', 'v', 'inc'), W(first[0], 'lat', 'v', 'lat'), W('a', 'width', 'v', 'w'),
      W('v', 'rev', 'f', 'rev'), W('x', 'pd1', 'f', 'pd'),
      W('v', 'rev', 'd', 'a'), W('x', 'pd1', 'd', 'b'), W('f', 'tf', 'd', 'c'), W('f', 'p', 'd', 'd')] };
  }
  const T_india = () => T_watch('India: radar watch over five sites', 24, 30, [
    ['k', 'Kosi floodplain, Darbhanga', 26.15, 85.9], ['j', 'Thar desert, Jaisalmer', 26.92, 70.9], ['m', 'Majuli, Brahmaputra', 26.95, 94.17],
    ['w', 'Western Ghats forest', 14.1, 74.8], ['e', 'Leh, Ladakh', 34.15, 77.58]]);
  const T_border = () => T_watch('India: border watch', 36, 35, [
    ['k', 'Rann of Kutch', 23.9, 69.9], ['b', 'Barmer', 25.75, 71.4], ['j', 'Jaisalmer', 26.92, 70.9], ['t', 'Attari, Amritsar', 31.6, 74.6],
    ['e', 'Leh, Ladakh', 34.15, 77.58], ['n', 'Nathu La, Sikkim', 27.39, 88.83], ['w', 'Tawang', 27.59, 91.86]]);
  function W(a, ak, b, bk) { return { from: [a, ak], to: [b, bk] }; }
  const TEMPLATES = { india: T_india, border: T_border, region: T_region, distance: T_distance, radar: T_radar, formula: T_formula, blank: () => ({ name: 'Blank', blocks: [], wires: [] }) };

  const api = { POINTS, compile, CONSTANTS, FUNCS, LIB, formulaFromLib, TYPES, GROUPS, portsOf, numericFields, makeBlock, evaluate, TEMPLATES, nid };
  B.WB = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = B;
  if (typeof document === 'undefined') return;

  // =================================================================== user interface
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function fmt(v) {
    if (v === null || v === undefined) return '–';
    if (typeof v === 'object') return v.lat ? `${v.lat[0].toFixed(1)}…${v.lat[1].toFixed(1)}°N` : '…';
    if (Number.isNaN(v)) return '–';
    if (!isFinite(v)) return v > 0 ? '∞' : '−∞';
    const a = Math.abs(v);
    if (a !== 0 && (a >= 1e6 || a < 1e-3)) return v.toExponential(3).replace('e+', 'e');
    return (+v.toPrecision(a >= 1000 ? 6 : 4)).toLocaleString('en-US', { maximumFractionDigits: a >= 100 ? 1 : a >= 1 ? 3 : 5 });
  }
  const KEY = 'bhu-wb-1';
  let g = null, res = {}, sel = null, selWire = null, cache = {}, zoom = 1;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(g)); } catch (e) { /* storage full or blocked */ } };
  function load() {
    try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.blocks) return s; } catch (e) { /* ignore */ }
    return TEMPLATES.region();
  }
  function syncUid() { for (const b of g.blocks) { const m = /^b(\d+)$/.exec(b.id); if (m) uid = Math.max(uid, +m[1]); } }

  // ------------------------------------------------------------- toolbox
  function renderToolbox() {
    $('wb_tools').innerHTML = GROUPS.map((gr) => `<div class="wbg"><h4>${gr}</h4>${Object.keys(TYPES).filter((k) => TYPES[k].group === gr)
      .map((k) => `<button class="wbt" data-type="${k}" draggable="true" title="Add ${esc(TYPES[k].label)}"><i>${TYPES[k].icon}</i>${esc(TYPES[k].label)}</button>`).join('')}</div>`).join('')
      + `<div class="wbg"><h4>Formula library</h4><select id="wb_lib" aria-label="Formula library"><option value="">Add a formula from a paper…</option>${
        [...new Set(LIB.map((f) => f.src))].map((s) => `<optgroup label="${esc(s)}">${LIB.filter((f) => f.src === s).map((f) => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}</optgroup>`).join('')}</select></div>`;
    $('wb_tools').querySelectorAll('.wbt').forEach((el) => {
      el.addEventListener('click', () => addBlock(el.dataset.type));
      el.addEventListener('dragstart', (ev) => ev.dataTransfer.setData('text/bhu-block', el.dataset.type));
    });
    $('wb_lib').addEventListener('change', (ev) => { if (ev.target.value) { const f = libById[ev.target.value]; addBlock('formula', Object.assign(formulaFromLib(f.id)), f.name); ev.target.value = ''; } });
  }
  // first place in the visible part of the board where a new card does not cover another one
  function freeSpot(type) {
    const bd = $('wb_board'), cv = $('wb_canvas'), est = 40 + 21 * ((TYPES[type].in || []).length + (TYPES[type].out || []).length) + (type === 'region' ? 120 : 0);
    const rects = [...cv.querySelectorAll('.wbc')].map((el) => [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight]);
    const x0 = bd.scrollLeft / zoom + 20, y0 = bd.scrollTop / zoom + 20, cols = Math.max(1, Math.floor((bd.clientWidth / zoom - 20) / 260));
    for (let y = y0; y < y0 + 4000; y += 20) for (let c = 0; c < cols; c++) {
      const x = x0 + c * 260;
      if (!rects.some(([X, Y, W, H]) => x < X + W + 20 && X < x + 256 && y < Y + H + 20 && Y < y + est + 20)) return [x, y];
    }
    return [x0, y0];
  }
  function addBlock(type, v, name, at) {
    const [x, y] = at || freeSpot(type);
    const b = makeBlock(type, nid(), name, x, y, v);
    if (type === 'sweep') { const f = g.blocks.find((q) => numericFields(q).length); if (f) { const k = numericFields(f)[0]; b.v.src = f.id + '.' + k.k; b.v.from = 0.5 * (f.v[k.k] || 1); b.v.to = 2 * (f.v[k.k] || 1); } }
    g.blocks.push(b); sel = b.id; selWire = null;
    refresh();
  }

  // ------------------------------------------------------------- cards
  function cardHtml(b) {
    const P = portsOf(b), r = res[b.id] || {}, T = TYPES[b.type];
    if (b.type === 'display') {
      let free = false;
      const rows = P.in.map((p) => {
        const w = r.src && r.src[p.k];
        if (!w && free) return '';
        const port = `<span class="pt in${w ? ' on' : ''}" data-b="${b.id}" data-k="${p.k}" data-dir="in" data-kind="num"></span>`;
        if (!w) { free = true; return `<div class="wbr dz">${port}<span class="lb">wire a value here</span></div>`; }
        const sb = g.blocks.find((q) => q.id === w.from[0]), sp = sb && portsOf(sb).out.find((o) => o.k === w.from[1]);
        return `<div class="wbr dv">${port}<b>${esc(fmt(r.v[p.k]))}</b><span>${esc(sp ? sp.label : '')}${sp && sp.unit ? ' (' + esc(sp.unit) + ')' : ''} · ${esc(sb ? sb.name : '')}</span></div>`;
      }).join('');
      return `<div class="wbh"><i>${T.icon}</i><span>${esc(b.name)}</span></div>${rows}`;
    }
    const inRows = P.in.map((p) => {
      const wired = r.src && r.src[p.k], val = r.v ? r.v[p.k] : b.v[p.k];
      return `<div class="wbr"><span class="pt in${p.kind === 'region' ? ' rg' : ''}${wired ? ' on' : ''}" data-b="${b.id}" data-k="${esc(p.k)}" data-dir="in" data-kind="${p.kind || 'num'}" title="${esc(p.label)}"></span><span class="lb">${esc(p.label)}</span><span class="vl${wired ? ' w' : ''}">${b.type === 'display' ? '' : esc(fmt(val))}${p.unit && b.type !== 'display' ? ' <u>' + esc(p.unit) + '</u>' : ''}</span></div>`;
    }).join('');
    const outRows = P.out.map((p) => `<div class="wbr o"><span class="lb">${esc(p.label)}</span><span class="vl">${r.err ? '' : esc(fmt(r.out && r.out[p.k]))}${p.unit ? ' <u>' + esc(p.unit) + '</u>' : ''}</span><span class="pt out${p.kind === 'region' ? ' rg' : ''}" data-b="${b.id}" data-k="${esc(p.k)}" data-dir="out" data-kind="${p.kind || 'num'}" title="${esc(p.label)}"></span></div>`).join('');
    let body = '';
    if (b.type === 'formula') body = `<div class="wbx"><code>${esc(b.v.outName || 'y')} = ${esc(b.v.expr)}</code></div>`;
    if (b.type === 'region') body = '<canvas class="wbmap"></canvas>';
    if (b.type === 'sweep') body = '<svg class="wbplot"></svg>';
    if (b.type === 'points' && POINTS.has(b.id)) body = '<canvas class="wbmap"></canvas>';
    if (b.type === 'detres' && b.v.det && b.v.det.roc) body = '<svg class="wbplot"></svg>';
    const note = r.err ? `<div class="wbe">${esc(r.err)}</div>` : (r.out && r.out._note ? `<div class="wbe n">${esc(r.out._note)}</div>` : '');
    return `<div class="wbh"><i>${T.icon}</i><span>${esc(b.name)}</span></div>${inRows}${body}${outRows}${note}`;
  }
  function renderCards() {
    const cv = $('wb_canvas');
    cv.querySelectorAll('.wbc').forEach((el) => { if (!g.blocks.some((b) => b.id === el.dataset.id)) el.remove(); });
    for (const b of g.blocks) {
      let el = cv.querySelector(`.wbc[data-id="${b.id}"]`);
      if (!el) { el = document.createElement('div'); el.className = 'wbc'; el.dataset.id = b.id; el.tabIndex = 0; cv.appendChild(el); }
      el.classList.toggle('sel', b.id === sel);
      el.classList.toggle('bad', !!(res[b.id] && res[b.id].err));
      el.classList.toggle('wide', b.type === 'display' || b.type === 'sweep');
      el.style.left = b.x + 'px'; el.style.top = b.y + 'px';
      el.innerHTML = cardHtml(b);
      if (b.type === 'region') drawRegion(el.querySelector('canvas'), res[b.id], true);
      if (b.type === 'sweep') drawSweep(el.querySelector('svg'), b, res[b.id], 230, 120);
      if (b.type === 'points' && POINTS.has(b.id)) drawPoints(el.querySelector('canvas'), POINTS.get(b.id));
      if (b.type === 'detres' && b.v.det && b.v.det.roc) drawRoc(el.querySelector('svg'), b, 230, 120);
    }
    sizeCanvas();
  }
  // push cards down so none overlaps another (used after loading an example or a file)
  let needTidy = false;
  function tidy() {
    if (!$('wb_board').offsetParent) { needTidy = true; return; }
    needTidy = false;
    const cv = $('wb_canvas'), h = (b) => { const el = cv.querySelector(`.wbc[data-id="${b.id}"]`); return el ? el.offsetHeight : 200; };
    const w = (b) => (b.type === 'display' || b.type === 'sweep' ? 270 : 236);
    const placed = [];
    for (const b of [...g.blocks].sort((a, c) => a.y - c.y || a.x - c.x)) {
      for (const q of placed) if (b.x < q.x + w(q) && q.x < b.x + w(b) && b.y < q.y + h(q) + 24 && q.y < b.y + h(b)) b.y = q.y + h(q) + 24;
      placed.push(b);
    }
    renderCards();
  }
  function sizeCanvas() {
    const cv = $('wb_canvas');
    let w = 900, h = 500;
    cv.querySelectorAll('.wbc').forEach((el) => { w = Math.max(w, el.offsetLeft + el.offsetWidth + 80); h = Math.max(h, el.offsetTop + el.offsetHeight + 80); });
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    applyZoom();
  }
  // ------------------------------------------------------------- zoom
  function applyZoom() {
    const cv = $('wb_canvas'), sz = $('wb_zoom'), bd = $('wb_board');
    if (!sz) return;
    cv.style.transform = zoom === 1 ? '' : `scale(${zoom})`;
    cv.style.minWidth = bd.clientWidth / zoom + 'px'; cv.style.minHeight = bd.clientHeight / zoom + 'px';
    sz.style.width = cv.offsetWidth * zoom + 'px'; sz.style.height = cv.offsetHeight * zoom + 'px';
    if ($('wb_zr')) $('wb_zr').textContent = Math.round(zoom * 100) + '%';
  }
  // zoom keeping the board point under (cx, cy) on the screen in place
  function setZoom(z, cx, cy) {
    const bd = $('wb_board'), r = bd.getBoundingClientRect();
    z = Math.max(0.3, Math.min(2, z));
    if (cx === undefined) { cx = r.left + bd.clientWidth / 2; cy = r.top + bd.clientHeight / 2; }
    const px = (bd.scrollLeft + cx - r.left) / zoom, py = (bd.scrollTop + cy - r.top) / zoom;
    zoom = z; applyZoom();
    bd.scrollLeft = px * zoom - (cx - r.left); bd.scrollTop = py * zoom - (cy - r.top);
  }
  function fitZoom() {
    const bd = $('wb_board'), cv = $('wb_canvas');
    let w = 0, h = 0;
    cv.querySelectorAll('.wbc').forEach((el) => { w = Math.max(w, el.offsetLeft + el.offsetWidth + 20); h = Math.max(h, el.offsetTop + el.offsetHeight + 20); });
    if (!w) { zoom = 1; applyZoom(); return; }
    zoom = Math.max(0.3, Math.min(1.5, Math.min(bd.clientWidth / w, bd.clientHeight / h)));
    applyZoom(); bd.scrollTo(0, 0);
  }
  function portXY(id, k, dir) {
    const el = $('wb_canvas').querySelector(`.pt[data-b="${id}"][data-k="${CSS.escape(k)}"][data-dir="${dir}"]`);
    if (!el) return null;
    const c = $('wb_canvas').getBoundingClientRect(), r = el.getBoundingClientRect();
    return [(r.left + r.width / 2 - c.left) / zoom, (r.top + r.height / 2 - c.top) / zoom];
  }
  const curve = (a, b) => { const dx = Math.max(40, Math.abs(b[0] - a[0]) / 2); return `M${a[0]},${a[1]} C${a[0] + dx},${a[1]} ${b[0] - dx},${b[1]} ${b[0]},${b[1]}`; };
  function renderWires(temp) {
    const svg = $('wb_wires'), cv = $('wb_canvas');
    svg.setAttribute('width', cv.offsetWidth); svg.setAttribute('height', cv.offsetHeight);
    let s = '';
    g.wires.forEach((w, i) => {
      const a = portXY(w.from[0], w.from[1], 'out'), b = portXY(w.to[0], w.to[1], 'in');
      if (!a || !b) return;
      const d = curve(a, b), on = selWire === i;
      s += `<path class="hit" d="${d}" data-w="${i}"/><path class="wire${on ? ' sel' : ''}" d="${d}"/>`;
    });
    if (temp) s += `<path class="wire tmp" d="${curve(temp[0], temp[1])}"/>`;
    svg.innerHTML = s;
  }

  // ------------------------------------------------------------- inspector
  function sourceOptions(cur) {
    return g.blocks.flatMap((b) => numericFields(b).map((f) => {
      const v = b.id + '.' + f.k;
      return `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(b.name)} · ${esc(f.label)}${f.unit ? ' (' + esc(f.unit) + ')' : ''}</option>`;
    })).join('');
  }
  function renderInspector() {
    const box = $('wb_insp');
    if (selWire !== null && g.wires[selWire]) {
      const w = g.wires[selWire], a = g.blocks.find((b) => b.id === w.from[0]), b = g.blocks.find((q) => q.id === w.to[0]);
      box.innerHTML = `<h3>Wire</h3><p>${esc(a.name)} → ${esc(b.name)}</p><div class="btns"><button id="wb_delw">Remove wire</button></div>`;
      $('wb_delw').onclick = () => { g.wires.splice(selWire, 1); selWire = null; refresh(); };
      return;
    }
    const b = g.blocks.find((q) => q.id === sel);
    if (!b) { box.innerHTML = `<h3>Inspector</h3><p class="muted">Select a block.</p>${eqLibHelp()}`; return; }
    const T = TYPES[b.type], r = res[b.id] || {}, P = portsOf(b);
    let h = `<label class="f wide">Name<input type="text" id="wi_name" value="${esc(b.name)}"></label>`;
    for (const o of T.opt || []) {
      if (o.type === 'select') h += `<label class="f">${esc(o.label)}<select data-o="${o.k}">${o.options.map(([v, l]) => `<option value="${esc(v)}"${String(b.v[o.k]) === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
      else if (o.type === 'source') h += `<label class="f wide">${esc(o.label)}<select data-o="${o.k}"><option value="">choose…</option>${sourceOptions(b.v[o.k])}</select></label>`;
      else if (o.type === 'number') h += `<label class="f">${esc(o.label)}<input type="number" step="any" data-o="${o.k}" data-num="1" value="${b.v[o.k]}"></label>`;
      else h += `<label class="f">${esc(o.label)}<input type="text" data-o="${o.k}" value="${esc(b.v[o.k] || '')}"></label>`;
    }
    if (b.type === 'formula') {
      h += `<label class="f wide">From a paper<select id="wi_lib"><option value="">(own formula)</option>${LIB.map((f) => `<option value="${f.id}"${b.v.lib === f.id ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>`;
      if (b.v.lib && libById[b.v.lib]) h += `<p class="muted small">${esc(libById[b.v.lib].src)}</p>`;
      h += `<div class="wbrow"><label class="f">Result<input type="text" id="wi_on" value="${esc(b.v.outName || 'y')}"></label><label class="f">Unit<input type="text" id="wi_ou" value="${esc(b.v.outUnit || '')}"></label></div>
        <label class="f wide">= formula<textarea id="wi_expr" rows="3" spellcheck="false">${esc(b.v.expr)}</textarea></label><div class="wbe" id="wi_err"${r.err ? '' : ' hidden'}>${esc(r.err || '')}</div>
        <table class="wbv"><tr><th>Variable</th><th>Value</th><th>Unit</th><th></th></tr>${(b.v.vars || []).map((x, i) => {
          const w = r.src && r.src[x.n];
          return `<tr><td><input type="text" data-vn="${i}" value="${esc(x.n)}"></td><td>${w ? '<span class="w">' + esc(fmt(r.v[x.n])) + '</span>' : `<input type="number" step="any" data-vv="${i}" value="${x.val}">`}</td><td><input type="text" data-vu="${i}" value="${esc(x.unit || '')}"></td><td><button class="x" data-vx="${i}" aria-label="Remove ${esc(x.n)}">×</button></td></tr>`;
        }).join('')}</table>
        <div class="btns"><button id="wi_addv">Add variable</button></div>`;
    } else {
      const fields = (T.in || []).filter((p) => p.kind !== 'region' && !['display', 'sweep'].includes(b.type));
      if (fields.length) h += `<div class="wbf">${fields.map((p) => {
        const w = r.src && r.src[p.k];
        return `<label class="f">${esc(p.label)}${p.unit ? ' <i>(' + esc(p.unit) + ')</i>' : ''}${w ? `<output class="w">${esc(fmt(r.v[p.k]))} ← ${esc((g.blocks.find((q) => q.id === w.from[0]) || {}).name || '')}</output>`
          : `<input type="number" step="any" data-f="${p.k}" value="${b.v[p.k]}">`}</label>`;
      }).join('')}</div>`;
    }
    if (b.type === 'region') h += '<p class="muted small">Drag on the map to draw a box.</p><canvas id="wi_map" class="wbbig"></canvas>';
    if (b.type === 'drone') h += '<div class="btns"><button class="go" id="wi_run">Run drone simulation</button></div>';
    if (DATA_EXT[b.type]) h += `<div class="btns"><button class="go" id="wi_load">Load file…</button></div><p class="muted small">${DATA_HELP[b.type]}</p>`;
    if (b.type === 'tle') h += `<label class="f wide">Or paste two-line elements<textarea id="wi_tle" rows="4" spellcheck="false" placeholder="ISS (ZARYA)&#10;1 25544U ...&#10;2 25544 ...">${esc(b.v.tle || '')}</textarea></label>`;
    if (b.type === 'points' && POINTS.has(b.id)) h += '<canvas id="wi_pts" class="wbbig"></canvas><p class="muted small">Seen from above, coloured by height.</p>';
    if (b.type === 'detres' && b.v.det && b.v.det.roc) h += '<svg id="wi_roc" class="wbbig"></svg><p class="muted small">Targets found against false alarms per km², over all thresholds.</p>';
    if (b.type === 'sweep') h += '<svg id="wi_plot" class="wbbig"></svg>';
    if (r.err && b.type !== 'formula') h += `<div class="wbe">${esc(r.err)}</div>`;
    if (P.out.length && !r.err) h += `<table class="wbo">${P.out.map((p) => `<tr><th>${esc(p.label)}</th><td>${esc(fmt(r.out && r.out[p.k]))} ${esc(p.unit || '')}</td></tr>`).join('')}</table>`;
    if (T.eq) h += `<h4>Equations</h4><ul class="wbeq">${T.eq.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`;
    h += '<div class="btns"><button id="wi_dup">Duplicate</button><button id="wi_del">Delete</button></div>';
    box.innerHTML = `<h3>${T.icon} ${esc(T.label)}</h3>` + h;
    bindInspector(b);
    if (b.type === 'region') { drawRegion($('wi_map'), r, false); bindMapDraw($('wi_map'), b); }
    if (b.type === 'sweep') drawSweep($('wi_plot'), b, r, 300, 200);
    if ($('wi_load')) $('wi_load').onclick = () => pickFile(b);
    if ($('wi_tle')) $('wi_tle').addEventListener('change', (ev) => { b.v.tle = ev.target.value; b.v.file = ''; refresh(); });
    if ($('wi_pts')) drawPoints($('wi_pts'), POINTS.get(b.id));
    if ($('wi_roc')) drawRoc($('wi_roc'), b, 300, 200);
  }

  // ------------------------------------------------------------- outside data
  const DATA_EXT = { tle: '.tle,.txt', points: '.las,.csv,.xyz,.txt,.pts', detres: '.json' };
  const DATA_HELP = {
    tle: 'Two-line elements, for example from CelesTrak. Each satellite flies on its own orbit in the simulation.',
    points: 'LAS (uncompressed) or text x y z [class]. Large files are fine; the points stay in this browser.',
    detres: 'The JSON written by: python -m bhunetra detect &lt;data&gt; --model &lt;your model&gt; --truth &lt;targets&gt; --json results.json',
  };
  function pickFile(b) {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = b ? DATA_EXT[b.type] : '.json,.tle,.txt,.las,.csv,.xyz,.pts';
    inp.onchange = () => { if (inp.files[0]) loadFile(inp.files[0], b).catch((e) => say('Could not read ' + inp.files[0].name + ': ' + e.message)); };
    inp.click();
  }
  // a file goes into the given block, or into a new block of the kind it is
  async function loadFile(f, b) {
    const ext = f.name.split('.').pop().toLowerCase();
    if (ext === 'las') return putPoints(B.readLAS(await f.arrayBuffer()), f.name, b);
    const text = await f.text();
    if (ext === 'json') {
      const d = JSON.parse(text);
      if (d.blocks && d.wires) { d.blocks = d.blocks.filter((q) => TYPES[q.type]); g = d; syncUid(); sel = null; recompute(); renderCards(); tidy(); refresh(); return say('Opened ' + f.name); }
      if (d.kind !== 'bhunetra-detector') throw new Error('not a design or detector results file');
      const keep = Object.fromEntries(['model', 'data', 'pd', 'far_per_km2', 'precision', 'targets', 'tp', 'fp', 'fn', 'threshold', 'area_km2'].map((k) => [k, d[k]]));
      if (d.roc) { const st = Math.max(1, Math.floor(d.roc.length / 80)); keep.roc = d.roc.filter((r, i) => i % st === 0 || i === d.roc.length - 1).map((r) => ({ pd: r.pd, far_per_km2: r.far_per_km2 })); }
      b = b && b.type === 'detres' ? b : newBlock('detres', 'Detector: ' + (d.model || 'results'));
      b.v.det = keep; refresh();
      return say(`${d.model}: P_d ${(100 * d.pd).toFixed(1)} %, ${fmt(d.far_per_km2)} false alarms per km² on ${d.data}`);
    }
    if (/^\s*1 \d{5}/m.test(text) && /^\s*2 \d{5}/m.test(text)) {
      const t = B.readTLE(text);
      b = b && b.type === 'tle' ? b : newBlock('tle', f.name.replace(/\.\w+$/, ''));
      b.v.tle = text; b.v.file = f.name; refresh();
      return say(`${t.sats.length} satellites from ${f.name}`);
    }
    return putPoints(B.readXYZ(text), f.name, b);
  }
  function putPoints(P, name, b) {
    b = b && b.type === 'points' ? b : newBlock('points', name.replace(/\.\w+$/, ''));
    POINTS.set(b.id, P);
    b.v.pts = Object.assign(B.pointsSummary(P), { file: name });
    refresh();
    say(`${b.v.pts.n.toLocaleString('en-US')} points from ${name}, ${fmt(b.v.pts.density)} per m²`);
  }
  function newBlock(type, name) {
    const [x, y] = freeSpot(type), b = makeBlock(type, nid(), name, x, y);
    g.blocks.push(b); sel = b.id; selWire = null;
    return b;
  }
  function drawPoints(cv, P) {
    if (!cv || !P) return;
    const dpr = window.devicePixelRatio || 1, W = cv.clientWidth || 230, s = B.pointsSummary(P);
    const H = Math.round(W * Math.min(1.2, Math.max(0.4, (s.y1 - s.y0) / Math.max(1e-9, s.x1 - s.x0))));
    cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + 'px';
    const c = cv.getContext('2d'); c.scale(dpr, dpr);
    const step = Math.max(1, Math.floor(P.x.length / 60000)), sx = W / Math.max(1e-9, s.x1 - s.x0), sy = H / Math.max(1e-9, s.y1 - s.y0), dz = Math.max(1e-9, s.z1 - s.z0);
    for (let k = 0; k < P.x.length; k += step) {
      const t = (P.z[k] - s.z0) / dz;
      c.fillStyle = `hsl(${(1 - t) * 220},70%,${35 + 25 * t}%)`;
      c.fillRect((P.x[k] - s.x0) * sx, H - (P.y[k] - s.y0) * sy, 1.2, 1.2);
    }
  }
  function drawRoc(svg, b, W, Hh) {
    const d = b.v.det, pts = d.roc.filter((r) => isFinite(r.far_per_km2));
    if (!svg || !pts.length) return;
    svg.setAttribute('viewBox', `0 0 ${W} ${Hh}`);
    const L = 36, Rm = 8, T = 8, Bm = 22, fmax = Math.max(1e-9, ...pts.map((r) => r.far_per_km2));
    const X = (f) => L + f / fmax * (W - L - Rm), Y = (p) => T + (1 - p) * (Hh - T - Bm), r = res[b.id];
    const op = r && !r.err ? `<circle cx="${X(r.out.fa).toFixed(1)}" cy="${Y(r.out.pd / 100).toFixed(1)}" r="4" fill="var(--accent)"/>` : '';
    svg.innerHTML = `<line class="ax" x1="${L}" y1="${Hh - Bm}" x2="${W - Rm}" y2="${Hh - Bm}"/><line class="ax" x1="${L}" y1="${T}" x2="${L}" y2="${Hh - Bm}"/>
      <text x="${L - 4}" y="${T + 8}" text-anchor="end">100%</text><text x="${L - 4}" y="${Hh - Bm}" text-anchor="end">0</text>
      <text x="${W - Rm}" y="${Hh - 6}" text-anchor="end">${fmt(fmax)}</text><text x="${(L + W) / 2}" y="${Hh - 6}" text-anchor="middle">false alarms / km²</text>
      <polyline class="ln" points="${pts.map((q) => X(q.far_per_km2).toFixed(1) + ',' + Y(q.pd).toFixed(1)).join(' ')}"/>${op}`;
  }
  function eqLibHelp() {
    return `<h4>Writing a formula</h4><ul class="wbeq"><li>+ − * / ^ and ( )</li><li>sin cos tan (radians), sind cosd tand (degrees), sqrt exp ln log10 abs min max db undb</li>
      <li>Constants: pi, c, Re (m), mu, kB, hP, g0, arcsec</li><li>Each variable becomes an input you can wire.</li></ul>`;
  }
  function bindInspector(b) {
    const box = $('wb_insp');
    const re = () => { save(); recompute(); renderCards(); renderWires(); };
    $('wi_name').addEventListener('input', (ev) => { b.name = ev.target.value; re(); });
    box.querySelectorAll('[data-f]').forEach((el) => el.addEventListener('input', () => { const v = parseFloat(el.value); if (isFinite(v)) { b.v[el.dataset.f] = v; if (b.type === 'region') b.v.preset = 'custom'; re(); } }));
    box.querySelectorAll('[data-o]').forEach((el) => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
      const k = el.dataset.o; b.v[k] = el.dataset.num ? parseFloat(el.value) : el.value;
      if (b.type === 'region' && k === 'preset') setPreset(b);
      if (b.type === 'sar' && k === 'band') { const s = B.SAR_BANDS[b.v.band]; b.v.P = s.power_w; b.v.bw = s.bandwidth_mhz; }
      re(); if (el.tagName === 'SELECT') renderInspector();
    }));
    if (b.type === 'formula') {
      $('wi_lib').addEventListener('change', (ev) => { if (ev.target.value) { Object.assign(b.v, formulaFromLib(ev.target.value)); b.name = libById[ev.target.value].name; } else b.v.lib = ''; dropDeadWires(); refresh(); });
      $('wi_expr').addEventListener('input', (ev) => { b.v.expr = ev.target.value; b.v.lib = ''; autoVars(b); re(); const e = res[b.id] && res[b.id].err; $('wi_err').hidden = !e; $('wi_err').textContent = e || ''; });
      $('wi_expr').addEventListener('change', () => renderInspector());
      $('wi_on').addEventListener('input', (ev) => { b.v.outName = ev.target.value; re(); });
      $('wi_ou').addEventListener('input', (ev) => { b.v.outUnit = ev.target.value; re(); });
      box.querySelectorAll('[data-vv]').forEach((el) => el.addEventListener('input', () => { const v = parseFloat(el.value); if (isFinite(v)) { b.v.vars[+el.dataset.vv].val = v; re(); } }));
      box.querySelectorAll('[data-vu]').forEach((el) => el.addEventListener('input', () => { b.v.vars[+el.dataset.vu].unit = el.value; re(); }));
      box.querySelectorAll('[data-vn]').forEach((el) => el.addEventListener('change', () => {
        const i = +el.dataset.vn, old = b.v.vars[i].n, n = el.value.trim();
        if (!/^[A-Za-z_]\w*$/.test(n) || RESERVED.has(n)) { el.value = old; return; }
        b.v.vars[i].n = n; g.wires.forEach((w) => { if (w.to[0] === b.id && w.to[1] === old) w.to[1] = n; }); refresh();
      }));
      box.querySelectorAll('[data-vx]').forEach((el) => el.addEventListener('click', () => { b.v.vars.splice(+el.dataset.vx, 1); dropDeadWires(); refresh(); }));
      $('wi_addv').addEventListener('click', () => { let k = 1; while (b.v.vars.some((x) => x.n === 'x' + k)) k++; b.v.vars.push({ n: 'x' + k, val: 1, unit: '' }); refresh(); });
    }
    if (b.type === 'drone') $('wi_run').addEventListener('click', (ev) => {
      ev.target.disabled = true; ev.target.textContent = 'Running…';
      setTimeout(() => { res = evaluate(g, null, { cache, compute: true }); refresh(); }, 30);
    });
    $('wi_dup').addEventListener('click', () => { const c = JSON.parse(JSON.stringify(b)); c.id = nid(); c.x += 30; c.y += 30; c.name += ' 2'; g.blocks.push(c); sel = c.id; refresh(); });
    $('wi_del').addEventListener('click', () => removeBlock(b.id));
  }
  // variables named in a typed formula that are not constants become inputs
  function autoVars(b) {
    let names = [];
    try { names = tokenize(b.v.expr).filter((t, i, a) => t.t === 'id' && !(a[i + 1] && a[i + 1].t === 'op' && a[i + 1].v === '(') && !(t.v in CONSTANTS)).map((t) => t.v); } catch (e) { return; }
    for (const n of new Set(names)) if (!b.v.vars.some((x) => x.n === n)) b.v.vars.push({ n, val: 1, unit: '' });
  }
  function setPreset(b) {
    const p = b.v.preset;
    if (p === 'custom') return;
    const r = p === 'world' ? { lat: [-90, 90], lon: [-180, 180] } : B.REGIONS[p];
    Object.assign(b.v, { lat0: r.lat[0], lat1: r.lat[1], lon0: r.lon[0], lon1: r.lon[1] });
  }
  function removeBlock(id) {
    g.blocks = g.blocks.filter((b) => b.id !== id);
    g.wires = g.wires.filter((w) => w.from[0] !== id && w.to[0] !== id);
    sel = null; refresh();
  }
  function dropDeadWires() {
    g.wires = g.wires.filter((w) => {
      const a = g.blocks.find((b) => b.id === w.from[0]), b = g.blocks.find((q) => q.id === w.to[0]);
      return a && b && portsOf(a).out.some((p) => p.k === w.from[1]) && portsOf(b).in.some((p) => p.k === w.to[1]);
    });
  }

  // ------------------------------------------------------------- drawing helpers
  let probe = null;
  const cssv = (n) => {
    if (!probe) { probe = document.createElement('span'); probe.style.display = 'none'; document.body.appendChild(probe); }
    probe.style.color = `var(${n})`; return getComputedStyle(probe).color;
  };
  function drawRegion(cv, r, zoom) {
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1, W = cv.clientWidth || 200, Hh = Math.round(W / 2);
    cv.width = W * dpr; cv.height = Hh * dpr; cv.style.height = Hh + 'px';
    const c = cv.getContext('2d'); c.scale(dpr, dpr);
    const reg = r && r.out && r.out.region;
    let x0 = -180, x1 = 180, y0 = -90, y1 = 90;
    if (zoom && reg && reg.lat[1] - reg.lat[0] < 120) {
      const cx = (reg.lon[0] + reg.lon[1]) / 2, cy = (reg.lat[0] + reg.lat[1]) / 2;
      const half = Math.max(12, (reg.lon[1] - reg.lon[0]) * 0.8, (reg.lat[1] - reg.lat[0]) * 1.6);
      x0 = cx - half; x1 = cx + half; y0 = cy - half / 2; y1 = cy + half / 2;
    }
    const px = (lon) => (lon - x0) / (x1 - x0) * W, py = (lat) => (y1 - lat) / (y1 - y0) * Hh;
    c.fillStyle = cssv('--panel'); c.fillRect(0, 0, W, Hh);
    c.fillStyle = cssv('--s4'); c.strokeStyle = cssv('--s3'); c.lineWidth = 0.6;
    for (const ring of root.BHU_LAND || []) {
      c.beginPath();
      for (let i = 0; i < ring.length; i += 2) { const X = px(ring[i]), Y = py(ring[i + 1]); i && Math.abs(ring[i] - ring[i - 2]) < 180 ? c.lineTo(X, Y) : c.moveTo(X, Y); }
      c.fill(); c.stroke();
    }
    if (reg) {
      c.strokeStyle = cssv('--accent'); c.lineWidth = 2; c.fillStyle = c.strokeStyle; c.globalAlpha = 0.18;
      const X = px(reg.lon[0]), Y = py(reg.lat[1]), w = px(reg.lon[1]) - X, h = py(reg.lat[0]) - Y;
      c.fillRect(X, Y, w, h); c.globalAlpha = 1; c.strokeRect(X, Y, w, h);
    }
    cv._proj = { x0, x1, y0, y1, W, Hh };
  }
  function bindMapDraw(cv, b) {
    let start = null;
    const ll = (ev) => { const r = cv.getBoundingClientRect(), p = cv._proj; return [p.x0 + (ev.clientX - r.left) / p.W * (p.x1 - p.x0), p.y1 - (ev.clientY - r.top) / p.Hh * (p.y1 - p.y0)]; };
    cv.addEventListener('pointerdown', (ev) => { start = ll(ev); cv.setPointerCapture(ev.pointerId); });
    cv.addEventListener('pointermove', (ev) => {
      if (!start) return;
      const e = ll(ev), rd = (x) => Math.round(x * 10) / 10;
      Object.assign(b.v, { preset: 'custom', lon0: rd(Math.min(start[0], e[0])), lon1: rd(Math.max(start[0], e[0])), lat0: rd(Math.max(-89.9, Math.min(start[1], e[1]))), lat1: rd(Math.min(89.9, Math.max(start[1], e[1]))) });
      recompute(); drawRegion(cv, res[b.id], false);
    });
    cv.addEventListener('pointerup', () => { if (!start) return; start = null; save(); refresh(); });
  }
  function drawSweep(svg, b, r, W, Hh) {
    if (!svg) return;
    svg.setAttribute('viewBox', `0 0 ${W} ${Hh}`);
    const s = r && r.series;
    if (!s) { svg.innerHTML = `<text x="${W / 2}" y="${Hh / 2}" text-anchor="middle">Wire a value and choose what to vary</text>`; return; }
    const log = b.v.logy === 'yes', ok = s.xs.map((x, i) => [x, s.ys[i]]).filter(([, y]) => isFinite(y) && (!log || y > 0));
    if (ok.length < 2) { svg.innerHTML = `<text x="${W / 2}" y="${Hh / 2}" text-anchor="middle">No finite values</text>`; return; }
    const ty = (y) => (log ? Math.log10(y) : y);
    let ymin = Math.min(...ok.map((p) => ty(p[1]))), ymax = Math.max(...ok.map((p) => ty(p[1])));
    if (ymax - ymin < 1e-12) { ymin -= 1; ymax += 1; }
    const L = 44, Rm = 8, T = 8, Bm = 22, xmin = s.xs[0], xmax = s.xs[s.xs.length - 1];
    const X = (x) => L + (x - xmin) / ((xmax - xmin) || 1) * (W - L - Rm), Y = (y) => T + (1 - (ty(y) - ymin) / (ymax - ymin)) * (Hh - T - Bm);
    const yl = (v) => fmt(log ? 10 ** v : v);
    const [sid, sk] = String(b.v.src).split('.'), sb = g.blocks.find((q) => q.id === sid);
    const sf = sb && numericFields(sb).find((f) => f.k === sk);
    svg.innerHTML = `<line class="ax" x1="${L}" y1="${Hh - Bm}" x2="${W - Rm}" y2="${Hh - Bm}"/><line class="ax" x1="${L}" y1="${T}" x2="${L}" y2="${Hh - Bm}"/>
      <text x="${L - 4}" y="${T + 8}" text-anchor="end">${yl(ymax)}</text><text x="${L - 4}" y="${Hh - Bm}" text-anchor="end">${yl(ymin)}</text>
      <text x="${L}" y="${Hh - 6}">${fmt(xmin)}</text><text x="${W - Rm}" y="${Hh - 6}" text-anchor="end">${fmt(xmax)}</text>
      <text x="${(L + W) / 2}" y="${Hh - 6}" text-anchor="middle">${esc(sf ? sf.label : '')}</text>
      <polyline class="ln" points="${ok.map(([x, y]) => X(x).toFixed(1) + ',' + Y(y).toFixed(1)).join(' ')}"/>`;
  }

  // ------------------------------------------------------------- pointer interaction
  function bindBoard() {
    const cv = $('wb_canvas'), bd = $('wb_board');
    let drag = null, wire = null;
    const local = (ev) => { const c = cv.getBoundingClientRect(); return [(ev.clientX - c.left) / zoom, (ev.clientY - c.top) / zoom]; };
    cv.addEventListener('pointerdown', (ev) => {
      const pt = ev.target.closest('.pt');
      if (pt) {
        ev.preventDefault();
        if (pt.dataset.dir === 'out') wire = { from: [pt.dataset.b, pt.dataset.k], kind: pt.dataset.kind, a: portXY(pt.dataset.b, pt.dataset.k, 'out') };
        else {
          const i = g.wires.findIndex((w) => w.to[0] === pt.dataset.b && w.to[1] === pt.dataset.k);
          if (i >= 0) { const w = g.wires.splice(i, 1)[0]; wire = { from: w.from, kind: pt.dataset.kind, a: portXY(w.from[0], w.from[1], 'out') }; recompute(); renderCards(); }
        }
        if (wire) cv.setPointerCapture(ev.pointerId);
        return;
      }
      const hit = ev.target.closest('path.hit');
      if (hit) { selWire = +hit.dataset.w; sel = null; renderWires(); renderInspector(); renderCards(); return; }
      const card = ev.target.closest('.wbc');
      if (card) {
        const b = g.blocks.find((q) => q.id === card.dataset.id);
        if (sel !== b.id || selWire !== null) { sel = b.id; selWire = null; renderInspector(); cv.querySelectorAll('.wbc').forEach((el) => el.classList.toggle('sel', el.dataset.id === sel)); renderWires(); }
        if (ev.target.closest('.wbh')) { const p = local(ev); drag = { b, el: card, dx: p[0] - b.x, dy: p[1] - b.y }; cv.setPointerCapture(ev.pointerId); ev.preventDefault(); }
        return;
      }
      if (sel || selWire !== null) { sel = null; selWire = null; renderInspector(); renderCards(); renderWires(); }
    });
    cv.addEventListener('pointermove', (ev) => {
      if (drag) {
        const p = local(ev);
        drag.b.x = Math.max(0, Math.round(p[0] - drag.dx)); drag.b.y = Math.max(0, Math.round(p[1] - drag.dy));
        drag.el.style.left = drag.b.x + 'px'; drag.el.style.top = drag.b.y + 'px';
        renderWires();
      } else if (wire) renderWires([wire.a, local(ev)]);
    });
    const end = (ev) => {
      if (drag) { drag = null; sizeCanvas(); renderWires(); save(); }
      if (wire) {
        const el = document.elementFromPoint(ev.clientX, ev.clientY), pt = el && el.closest && el.closest('.pt[data-dir="in"]');
        if (pt && pt.dataset.b !== wire.from[0] && pt.dataset.kind === wire.kind) {
          g.wires = g.wires.filter((w) => !(w.to[0] === pt.dataset.b && w.to[1] === pt.dataset.k));
          g.wires.push({ from: wire.from, to: [pt.dataset.b, pt.dataset.k] });
        }
        wire = null; refresh();
      }
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    bd.addEventListener('dragover', (ev) => ev.preventDefault());
    bd.addEventListener('drop', (ev) => {
      if (ev.dataTransfer.files && ev.dataTransfer.files.length) {
        ev.preventDefault();
        for (const f of ev.dataTransfer.files) loadFile(f, null).catch((e) => say('Could not read ' + f.name + ': ' + e.message));
        return;
      }
      const t = ev.dataTransfer.getData('text/bhu-block');
      if (!t || !TYPES[t]) return;
      ev.preventDefault();
      const c = cv.getBoundingClientRect();
      addBlock(t, null, null, [Math.max(0, Math.round((ev.clientX - c.left) / zoom - 100)), Math.max(0, Math.round((ev.clientY - c.top) / zoom - 14))]);
    });
    bd.addEventListener('wheel', (ev) => {
      if (!ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      setZoom(zoom * Math.exp(-ev.deltaY * 0.0015), ev.clientX, ev.clientY);
    }, { passive: false });
    document.addEventListener('keydown', (ev) => {
      if (!$('wb_board').offsetParent || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
      if ((ev.ctrlKey || ev.metaKey) && (ev.key === '=' || ev.key === '+' || ev.key === '-' || ev.key === '0')) {
        ev.preventDefault(); if (ev.key === '0') setZoom(1); else setZoom(zoom * (ev.key === '-' ? 1 / 1.2 : 1.2)); return;
      }
      if (ev.key !== 'Delete' && ev.key !== 'Backspace') return;
      if (selWire !== null) { g.wires.splice(selWire, 1); selWire = null; refresh(); ev.preventDefault(); } else if (sel) { removeBlock(sel); ev.preventDefault(); }
    });
  }

  // ------------------------------------------------------------- top bar
  function bindBar() {
    $('wb_tpl').innerHTML = '<option value="">Load an example…</option>' + Object.keys(TEMPLATES).map((k) => `<option value="${k}">${esc(TEMPLATES[k]().name)}</option>`).join('');
    $('wb_tpl').value = '';
    $('wb_tpl').addEventListener('change', (ev) => { if (!ev.target.value) return; g = TEMPLATES[ev.target.value](); syncUid(); sel = null; selWire = null; $('wb_board').scrollTo(0, 0); recompute(); renderCards(); tidy(); refresh(); ev.target.value = ''; });
    $('wb_save').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(g, null, 1)], { type: 'application/json' }));
      a.download = (g.name || 'workbench').replace(/[^\w-]+/g, '_') + '.json'; a.click(); URL.revokeObjectURL(a.href);
    });
    $('wb_open').addEventListener('click', () => $('wb_file').click());
    $('wb_file').addEventListener('change', async (ev) => {
      const f = ev.target.files[0]; if (!f) return;
      try { await loadFile(f, null); } catch (e) { say('Could not open ' + f.name + ': ' + e.message); }
      ev.target.value = '';
    });
    $('wb_clear').addEventListener('click', () => { g = TEMPLATES.blank(); sel = null; refresh(); });
    $('wb_zi').addEventListener('click', () => setZoom(zoom * 1.2));
    $('wb_zo').addEventListener('click', () => setZoom(zoom / 1.2));
    $('wb_zr').addEventListener('click', () => setZoom(1));
    $('wb_zf').addEventListener('click', fitZoom);
    $('wb_sim').addEventListener('click', () => { recompute(); if (root.BHU_SIM) root.BHU_SIM.open(B.SIM.scenario(g, res)); });
  }

  // ------------------------------------------------------------- command line
  const HELP = [
    ['help', 'this list'],
    ['example india | border | radar | region | distance | formula', 'load an example design'],
    ['list', 'blocks on the board, with their ids'],
    ['add <type> [name]', 'add a block; types: ' + Object.keys(TYPES).join(' ')],
    ['set <block>.<input> <value>', 'change an input, e.g. set s.N 48 or set "Radar satellites".h 600'],
    ['get <block>', 'inputs and results of a block'],
    ['run <days>', 'fly the design and print what happened at each site'],
    ['sim', 'open the moving map'],
    ['dist <h km> <elevation °>', 'satellite to ground distance'],
    ['revisit <N> <h km> <inc °> <lat °> [pointing °]', 'mean time between looks'],
    ['need <hours> <lat °> [h km] [inc °] [pointing °]', 'satellites for a mean revisit'],
    ['find <revisit h> <found per look %> [window h]', 'time to find a hidden target'],
    ['load', 'open a file: TLE, LAS / CSV points, detector results, a saved design'],
    ['fit · clear', 'zoom to fit · empty the board'],
  ];
  function say(t) { const o = $('wb_out'); if (!o) return; o.textContent = t; o.hidden = !t; }
  function findBlock(q) {
    q = String(q || '').replace(/"/g, '').trim();
    return g.blocks.find((b) => b.id === q) || g.blocks.find((b) => b.name.toLowerCase() === q.toLowerCase()) || g.blocks.find((b) => b.name.toLowerCase().includes(q.toLowerCase()));
  }
  const nums = (a, n) => { const v = a.slice(0, n).map(Number); if (v.length < n || v.some((x) => !isFinite(x))) throw new Error('needs ' + n + ' numbers'); return v; };
  function command(line) {
    const a = (line.match(/(?:"[^"]*"|[^\s"])+/g) || []), c = (a.shift() || '').toLowerCase();
    const h = (km) => km * 1e3;
    switch (c) {
      case '': return '';
      case 'help': case '?': return HELP.map(([k, d]) => k.padEnd(48) + ' ' + d).join('\n');
      case 'example': case 'india': case 'border': {
        const k = c === 'example' ? (a[0] || '').toLowerCase() : c;
        if (!TEMPLATES[k]) return 'Examples: ' + Object.keys(TEMPLATES).join(', ');
        g = TEMPLATES[k](); syncUid(); sel = null; selWire = null; recompute(); renderCards(); tidy(); refresh(); fitZoom();
        return 'Loaded "' + g.name + '". Try: run 2';
      }
      case 'list': return g.blocks.map((b) => b.id.padEnd(5) + ' ' + b.type.padEnd(9) + ' ' + b.name).join('\n') || 'The board is empty';
      case 'add': {
        const t = (a[0] || '').toLowerCase();
        if (!TYPES[t]) return 'Types: ' + Object.keys(TYPES).join(' ');
        addBlock(t, null, a[1] ? a.slice(1).join(' ').replace(/"/g, '') : null);
        return 'Added ' + TYPES[t].label + ' as ' + sel;
      }
      case 'set': {
        const target = a.slice(0, -1).join(' '), i = target.lastIndexOf('.'), val = a[a.length - 1];
        if (i < 0 || a.length < 2) return 'Usage: set <block>.<input> <value>';
        const b = findBlock(target.slice(0, i)), key = target.slice(i + 1).toLowerCase();
        if (!b) return 'No block "' + target.slice(0, i) + '" (see: list)';
        const T = TYPES[b.type], f = [...(T.in || []), ...(T.opt || [])].find((p) => p.k.toLowerCase() === key || (p.label || '').toLowerCase() === key);
        if (!f) return b.name + ' inputs: ' + [...(T.in || []), ...(T.opt || [])].map((p) => p.k).join(', ');
        b.v[f.k] = f.type === 'select' || f.type === 'text' ? val : Number(val);
        refresh();
        const r = res[b.id];
        return `${b.name}: ${f.label || f.k} = ${val}` + (r && r.err ? '  (' + r.err + ')' : '');
      }
      case 'get': {
        const b = findBlock(a.join(' '));
        if (!b) return 'No such block (see: list)';
        const r = res[b.id] || {}, P = portsOf(b);
        return [b.name + ' (' + TYPES[b.type].label + ')', ...(TYPES[b.type].in || []).map((p) => '  ' + p.label + ' = ' + fmt(r.v ? r.v[p.k] : b.v[p.k]) + ' ' + (p.unit || '')),
          ...(r.err ? ['  ! ' + r.err] : P.out.map((p) => '  → ' + p.label + ' = ' + fmt(r.out && r.out[p.k]) + ' ' + (p.unit || '')))].join('\n');
      }
      case 'run': {
        const days = Math.min(60, Math.max(0.01, Number(a[0]) || 1));
        recompute();
        const sc = B.SIM.scenario(g, res);
        if (!sc.cons.length) return 'Add satellites first (LEO satellite, Satellites from TLE, or Satellites to map a region)';
        const st = B.SIM.create(sc);
        B.SIM.advance(st, days * 86400, Math.random);
        const hr = (x) => (isFinite(x) ? x.toFixed(2) + ' h' : '–');
        const out = [`${sc.name}: ${days} days, ${st.sats.length} satellites, ${st.downlinks} downlinks`, ...sc.notes];
        sc.sites.forEach((q, k) => {
          const p = st.pred[k];
          out.push(`${q.name.slice(0, 26).padEnd(26)} looks ${String(st.looks[k]).padStart(4)}  revisit ${hr(days * 24 / st.looks[k]).padStart(8)} (formula ${hr(p.revisit / 3600)})`
            + (sc.pdRadar !== null || sc.pdLidar !== null ? `  found ${st.found[k]}${st.firstFound[k] !== null ? ', first after ' + hr(st.firstFound[k] / 3600) : ''}  (expected ${hr(p.find / 3600)})` : ''));
        });
        sc.regions.forEach((r, k) => out.push(`${r.name}: ${(100 * B.SIM.mapped(st, k)).toFixed(1)} % seen`));
        if (!sc.sites.length) out.push('No ground points on the board: add one (add target) to count looks');
        return out.join('\n');
      }
      case 'sim': recompute(); if (root.BHU_SIM) root.BHU_SIM.open(B.SIM.scenario(g, res)); return '';
      case 'dist': {
        const [hk, el] = nums(a, 2), R = B.slantRange(h(hk), el), eta = B.offNadirFromElevation(h(hk), el);
        return `distance ${(R / 1e3).toFixed(2)} km, off nadir ${eta.toFixed(2)}°, ground distance ${(B.groundDistance(h(hk), eta) / 1e3).toFixed(1)} km, round trip ${(2 * R / B.C_LIGHT * 1e3).toFixed(3)} ms`;
      }
      case 'revisit': {
        const [N, hk, inc, lat] = nums(a, 4), eta = a[4] !== undefined ? Number(a[4]) : 30, w = 2 * B.groundDistance(h(hk), eta);
        return `mean revisit ${B.revisitHours(N, h(hk), inc, lat, w).toFixed(2)} h at ${lat}° (reach ${(w / 2e3).toFixed(0)} km each side)`;
      }
      case 'need': {
        const [hours, lat] = nums(a, 2), hk = Number(a[2] || 550), inc = Number(a[3] || 45), eta = Number(a[4] || 30);
        return `${B.satellitesForRevisit(hours, h(hk), inc, lat, 2 * B.groundDistance(h(hk), eta))} satellites at ${hk} km, ${inc}°, pointing ${eta}° for a ${hours} h revisit at ${lat}°`;
      }
      case 'find': {
        const [rev, pd] = nums(a, 2), win = Number(a[2] || 24), rate = pd / 100 / rev;
        return `expected time to find ${(1 / rate).toFixed(2)} h; chance within ${win} h ${(100 * (1 - Math.exp(-rate * win))).toFixed(1)} %`;
      }
      case 'load': pickFile(null); return '';
      case 'fit': fitZoom(); return '';
      case 'clear': g = TEMPLATES.blank(); sel = null; refresh(); return 'Board cleared';
      default: return 'Unknown command "' + c + '". Type help';
    }
  }
  function bindCommand() {
    const inp = $('wb_cmd');
    if (!inp) return;
    const hist = [];
    let hi = 0;
    inp.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowUp' && hi > 0) { inp.value = hist[--hi]; ev.preventDefault(); return; }
      if (ev.key === 'ArrowDown') { hi = Math.min(hist.length, hi + 1); inp.value = hist[hi] || ''; ev.preventDefault(); return; }
      if (ev.key !== 'Enter') return;
      const line = inp.value.trim();
      if (line) { hist.push(line); hi = hist.length; }
      say('…');
      setTimeout(() => { try { say(command(line)); } catch (e) { say(e.message); } }, 10);
      inp.value = '';
    });
  }

  function recompute() { res = evaluate(g, null, { cache }); }
  function refresh() { recompute(); renderCards(); renderWires(); renderInspector(); save(); }

  function init() {
    g = load(); syncUid();
    const sz = document.createElement('div'); sz.id = 'wb_zoom'; $('wb_board').appendChild(sz); sz.appendChild($('wb_canvas'));
    renderToolbox(); bindBoard(); bindBar(); bindCommand();
    recompute(); renderCards(); tidy(); refresh();
    window.addEventListener('resize', () => { renderCards(); renderWires(); });
    if (window.ResizeObserver) new ResizeObserver(() => applyZoom()).observe($('wb_board'));
    new MutationObserver(() => { renderCards(); renderWires(); renderInspector(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }
  const current = () => { recompute(); return { design: g, results: res, scenario: B.SIM ? B.SIM.scenario(g, res) : null }; };
  root.BHU_WB = { init, current, command, loadFile, redraw: () => { if (!g) return; renderCards(); if (needTidy) { tidy(); save(); } renderWires(); } };
  // MATLAB uihtml calls setup() with its component; the button then sends the design over as JSON
  root.setup = function (hc) {
    const btn = $('wb_mat');
    if (!btn) return;
    btn.hidden = false;
    btn.addEventListener('click', () => { hc.Data = JSON.stringify(current()); btn.textContent = 'Sent ✓'; setTimeout(() => { btn.textContent = 'Send to MATLAB'; }, 1500); });
  };
})(typeof window !== 'undefined' ? window : globalThis);
