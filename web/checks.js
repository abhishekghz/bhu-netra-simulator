/* GAGANAKSH: validation checks.
 * Used by the Validation tab and by `node web/check.js`.
 * Each check compares the browser code with a published value, with physics,
 * or with the Python package (reference.js).
 */
(function (root) {
  'use strict';
  function build(B, REF) {
    const rel = (a, b) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-300);
    const fmt = (v, d) => (typeof v === 'number' ? (Math.abs(v) >= 1e4 || (Math.abs(v) < 1e-3 && v !== 0) ? v.toExponential(d === undefined ? 3 : d) : +v.toFixed(d === undefined ? 4 : d)) : String(v));
    const close = (got, exp, tol) => ({ got: fmt(got), expected: fmt(exp), pass: rel(got, exp) <= tol });
    const checks = [];
    const add = (group, name, source, run, heavy) => checks.push({ group, name, source, run, heavy: !!heavy });

    // ------------------------------------------------ published values
    add('Published', 'Hancock et al. Table 3: all 20 cells (satellites)', 'Hancock et al. 2021, Table 3', () => {
      const t = B.table3();
      const bad = Object.keys(B.HANCOCK_TABLE3).filter((k) => t[k] !== B.HANCOCK_TABLE3[k]);
      return { got: (20 - bad.length) + ' / 20 exact', expected: '20 / 20', pass: bad.length === 0 };
    });
    add('Published', 'Shot energy from eq. 2.1 (mJ)', 'Hancock: about 5 mJ (GEDI)', () =>
      close(B.energyPerShot(B.PLATFORM_DEFAULT) * 1e3, 5.0, 0.01));
    add('Published', 'Swath at 30 m resolution (m)', 'Hancock: 300 m', () => close(B.swathWidth(B.HANCOCK_REFERENCE, 30), 300, 0.005));
    add('Published', 'Finest resolution r_min (m)', 'Hancock: about 3 m', () => close(B.minResolution(B.HANCOCK_REFERENCE), 3.0, 0.05));
    add('Published', 'Cloud-free overpasses needed (80 %, 55 % cloud)', 'Hancock eq. 2.7: 2.69', () => close(B.overpassesNeeded(0.8, 0.55), 2.69, 0.002));
    add('Published', 'Photons in 0.281 fJ at 1064 nm', 'Hancock Table 2: 1505', () => close(0.281e-15 / B.photonEnergy(1064e-9), 1505, 0.001));
    add('Published', 'Round trip from 500 km (ms)', 'Synopsis: 3.3 ms', () => close(B.timeFromRange(500e3) * 1e3, 3.3356, 0.001));
    add('Published', 'Range per ns of timing (cm)', 'Synopsis: 15 cm', () => close(B.rangeFromTime(1e-9) * 100, 15.0, 0.002));
    add('Published', 'Ground shift for 1 arc-second at 500 km (m)', 'Synopsis: 2.4 m', () => close(500e3 * B.ARCSEC, 2.424, 0.001));

    // ------------------------------------------------ physics
    add('Physics', 'Sun-synchronous inclination at 405 km (deg)', 'Standard result: about 97.0', () => close(B.sunSynchronousInclination(405e3), 97.0, 0.002));
    add('Physics', 'One satellite: measured coverage vs analytic', 'Swath / cos(azimuth) per crossing', () => {
      const o = B.orbit(405e3, 60, 0, 0), lat = 20, sw = 299.5, dur = 30 * 86400;
      const m = B.latitudeMultiplicity([o], lat, sw, dur);
      const { lon, cosAz } = B.latitudeCrossings(o, lat, dur);
      const circ = 2 * Math.PI * B.R_EARTH_MEAN * Math.cos(lat * B.D2R);
      let s = 0; for (let k = 0; k < m.length; k++) s += m[k];
      return close(s / m.length, lon.length * sw / cosAz / circ, 0.005);
    });
    add('Physics', 'Duty fraction over India: formula vs flying the orbit', 'Analytic vs simulated', () => {
      const r = B.REGIONS.india, rng = B.makeRng();
      let sim = 0;
      for (let k = 0; k < 4; k++) sim += B.fractionOfTimeInBox(B.orbit(405e3, 38, rng.uniform(0, 360), rng.uniform(0, 360)), r.lat, r.lon, 60 * 86400, 10) / 4;
      return close(sim, B.dutyFraction(r, 405e3, 38), 0.05);
    }, true);
    add('Physics', 'Random overlap: Poisson model vs orbit simulation', 'P = 1 - exp(-N(1-c))', () => {
      const rng = B.makeRng();
      let p = 0, n = 0;
      for (let k = 0; k < 8; k++) {
        const st = B.cloudFreeStats(B.latitudeMultiplicity(B.randomConstellation(12, 405e3, 70, rng), 10, 299.5, 365.25 * 86400, 0, 'ascending'), 0.55);
        p += st.p / 8; n += st.looks / 8;
      }
      return close(p, 1 - Math.exp(-n * 0.45), 0.06);
    }, true);
    add('Physics', 'Link budget: haze of optical depth 1 costs exp(-2)', 'Two-way Beer-Lambert', () => {
      const s = B.SENSOR_DEFAULT;
      return close(B.signalPhotons(s, Object.assign({}, B.SCENE_DEFAULT, { cloud_optical_depth: 1 })) / B.signalPhotons(s, B.SCENE_DEFAULT), Math.exp(-2), 1e-12);
    });
    add('Physics', 'Geolocation: Monte Carlo height error vs budget (10 deg slope)', 'Error propagation', () => {
      const mc = B.monteCarloErrors(20, 78, 500e3, { sigma_time_s: 1e-9, sigma_pointing_rad: B.ARCSEC, sigma_position_m: 0.05, slope_deg: 10, n: 20000 });
      return close(mc.up_m, B.errorBudget(500e3, 0.15, B.ARCSEC, 0.05, 10).vertical_m, 0.08);
    }, true);
    add('Physics', 'Hidden targets: false alarms match the chosen rate (5 %)', 'CFAR calibration', () => {
      const sc = B.HIDDEN_SCENE, s = B.SAMPLING;
      const thr = B.cfarThreshold(sc, s, 0.05, B.makeRng(), 2000);
      const rng = B.makeRng();
      let fa = 0; for (let k = 0; k < 2000; k++) fa += B.simulateTile(sc, s, null, rng).stats.z_max > thr ? 1 : 0;
      fa /= 2000;
      return { got: fmt(fa, 3), expected: '0.05 (0.025 to 0.08)', pass: fa > 0.025 && fa < 0.08 };
    }, true);
    add('Physics', 'Hidden targets: Poisson sampler mean and variance', 'Poisson: mean = variance', () => {
      const rng = B.makeRng();
      let ok = true; const out = [];
      for (const mu of [3, 80]) {
        let s1 = 0, s2 = 0; const n = 40000;
        for (let k = 0; k < n; k++) { const v = rng.poisson(mu); s1 += v; s2 += v * v; }
        const m = s1 / n, v = s2 / n - m * m;
        out.push(m.toFixed(2) + '/' + v.toFixed(1));
        ok = ok && rel(m, mu) < 0.02 && rel(v, mu) < 0.05;
      }
      return { got: out.join(', '), expected: '3/3, 80/80', pass: ok };
    });

    // ------------------------------------------------ radar and revisit
    if (B.sar) {
      add('Published', 'ISS orbit period at 420 km (min)', 'NASA: about 92.9 min', () => close(B.orbitPeriod(420e3) / 60, 92.9, 0.003));
      add('Physics', 'Slant range: nadir = altitude, horizon = tangent line', 'Spherical Earth', () => {
        const h = 550e3, a = B.slantRange(h, 90), b = B.slantRange(h, 0), t = Math.sqrt((B.R_EARTH_MEAN + h) ** 2 - B.R_EARTH_MEAN ** 2);
        return { got: fmt(a / 1e3, 2) + ' km, ' + fmt(b / 1e3, 1) + ' km', expected: '550 km, ' + fmt(t / 1e3, 1) + ' km', pass: rel(a, h) < 1e-9 && rel(b, t) < 1e-9 };
      });
      add('Physics', 'Look angle and incidence angle agree both ways', 'Law of sines', () => {
        let worst = 0;
        for (const th of [10, 25, 35, 45]) worst = Math.max(worst, Math.abs(B.incidenceFromOffNadir(600e3, B.offNadirFromIncidence(600e3, th)) - th));
        return { got: 'worst ' + worst.toExponential(1) + ' deg', expected: '< 1e-9', pass: worst < 1e-9 };
      });
      add('Published', 'C-band SAR (Sentinel-1-like): ground resolution and swath', 'IW mode: about 5 m, 250 km (3 sub-swaths)', () => {
        const r = B.sar(Object.assign({}, B.SAR_BANDS.C, { incidence_deg: 35 }), 693e3);
        return { got: r.ground_res_m.toFixed(1) + ' m, ' + (3 * r.swath_m / 1e3).toFixed(0) + ' km', expected: 'about 5 m, about 250 km',
          pass: r.ground_res_m > 4 && r.ground_res_m < 6 && 3 * r.swath_m > 150e3 && 3 * r.swath_m < 300e3 };
      });
      add('Published', 'C-band SAR noise floor (NESZ)', 'Sentinel-1 spec: better than -22 dB', () => {
        const r = B.sar(Object.assign({}, B.SAR_BANDS.C, { incidence_deg: 35 }), 693e3);
        return { got: r.nesz_db.toFixed(1) + ' dB', expected: '< -22 dB', pass: r.nesz_db < -22 };
      });
      add('Physics', 'Twice the radar power lowers NESZ by 3 dB', 'Radar equation', () => {
        const a = B.sar({ power_w: 100 }, 550e3).nesz_db, b = B.sar({ power_w: 200 }, 550e3).nesz_db;
        return close(a - b, 10 * Math.log10(2), 1e-9);
      });
      add('Published', 'Foliage loss: longer waves pass trees better (C > L > P)', 'Weissberger 1982', () => {
        const l = ['C', 'L', 'P'].map((k) => B.foliageLossTwoWay(B.SAR_BANDS[k].freq_ghz, 10, 35));
        return { got: l.map((v) => v.toFixed(1)).join(' > ') + ' dB', expected: 'C > L > P', pass: l[0] > l[1] && l[1] > l[2] };
      });
      add('Physics', 'Radar detection formula vs random trials', 'Swerling 1, exponential clutter', () => {
        const rng = B.makeRng(), scr = 2, pfa = 1e-3, thr = -Math.log(pfa), n = 100000;
        let hit = 0; for (let k = 0; k < n; k++) { const t = -(1 + scr) * Math.log(1 - rng.random()); if (t > thr) hit++; }
        return close(hit / n, B.detectionCfar(scr, pfa), 0.05);
      });
      add('Physics', 'Revisit: formula vs flying 12 random satellites', 'Orbit simulation', () => {
        const n = 12, h = 550e3, inc = 45, lat = 26, sw = 50e3, days = 20;
        const m = B.latitudeMultiplicity(B.randomConstellation(n, h, inc, B.makeRng()), lat, sw, days * 86400, 0);
        let s = 0; for (let k = 0; k < m.length; k++) s += m[k];
        const flown = days * 24 / (s / m.length);
        return close(flown, B.revisitHours(n, h, inc, lat, sw), 0.1);
      }, true);
    }

    // ------------------------------------------------ workbench
    if (B.WB) {
      const W = B.WB;
      const libValue = (id, over) => { const f = W.LIB.find((x) => x.id === id), v = {}; f.vars.forEach(([n, val]) => { v[n] = val; }); Object.assign(v, over || {}); return W.compile(f.expr, f.vars.map((x) => x[0]))(v); };
      add('Workbench', 'Formula reader: order of operations and functions', 'Arithmetic', () => {
        const cases = [['-2^2+3*4', 8], ['2^3^2', 512], ['(1+2)*3/4', 2.25], ['sqrt(16)+cosd(60)', 4.5], ['max(1,5,3)-min(2,-1)', 6], ['2**10', 1024], ['1e3*2.5e-3', 2.5]];
        const bad = cases.filter(([e, v]) => Math.abs(W.compile(e, [])({}) - v) > 1e-12);
        let refused = 0; for (const e of ['2+', 'foo(1)', '(1', 'x*2']) { try { W.compile(e, []); } catch (err) { refused++; } }
        return { got: (cases.length - bad.length) + ' / ' + cases.length + ' right, ' + refused + ' / 4 bad formulas refused', expected: cases.length + ' / ' + cases.length + ', 4 / 4', pass: !bad.length && refused === 4 };
      });
      add('Workbench', 'Library: Hancock eq. 2.1 formula = simulator energy per shot', 'Hancock et al. 2021', () => close(libValue('shot_energy'), B.energyPerShot(B.PLATFORM_DEFAULT), 1e-12));
      add('Workbench', 'Library: photons from 5 mJ at 405 km', 'Hancock Table 2: about 1505', () => close(libValue('photons'), 1505, 0.01));
      add('Workbench', 'Library: overpasses for 80 % at 55 % cloud', 'Hancock eq. 2.7: 2.69', () => close(libValue('overpasses'), 2.69, 0.002));
      add('Workbench', 'Library: slant range formula = radar.js geometry', 'Spherical Earth', () => close(libValue('slant', { h: 550e3, el: 40 }), B.slantRange(550e3, 40), 1e-12));
      add('Workbench', 'Distance block: satellite straight overhead', 'Distance = altitude, elevation 90°', () => {
        const g = { blocks: [W.makeBlock('los', 'o', 'D', 0, 0, { h: 600, slat: 20, slon: 78, tlat: 20, tlon: 78, thgt: 0 })], wires: [] };
        const o = W.evaluate(g).o.out;
        return { got: o.R.toFixed(6) + ' km, ' + o.el.toFixed(4) + '°', expected: '600 km, 90°', pass: Math.abs(o.R - 600) < 1e-6 && Math.abs(o.el - 90) < 1e-4 };
      });
      add('Workbench', 'Scenario "Map a region" = Constellation tab sizing', 'Same model, two routes', () => {
        const out = W.evaluate(W.TEMPLATES.region()).z.out;
        const ref = B.sizeRegion(B.PLATFORM_DEFAULT, 30, 1, { region: B.REGIONS.india, overlap: 'random', p_obs: 0.8, cloud_fraction: 0.55, passes_per_orbit: 1 });
        return { got: out.N + ' satellites at ' + out.inc + '°', expected: ref.satellites + ' at ' + ref.inclination_deg + '°', pass: out.N === ref.satellites && out.inc === ref.inclination_deg };
      });
    }

    // ------------------------------------------------ mission simulation (flown orbits)
    if (B.SIM && B.WB) {
      const S = B.SIM, W = B.WB;
      const fly = (tpl, days) => { const g = W.TEMPLATES[tpl](), sc = S.scenario(g, W.evaluate(g)), st = S.create(sc), ev = []; S.advance(st, days * 86400, null, (e) => ev.push(e)); return { sc, st, ev }; };
      add('Simulation', 'Ground track: highest latitude = inclination, repeats after one period', 'Circular orbit', () => {
        const sc = { cons: [{ name: 'a', N: 1, h: 550, inc: 45, sensor: 'sensor', reach: 300, swath: 600, passes: 2 }], sites: [], stations: [], regions: [], cloud: 0, pdRadar: null, pdLidar: null };
        const s = S.create(sc).sats[0], T = 2 * Math.PI / s.n;
        let top = 0; for (let k = 0; k <= 2000; k++) top = Math.max(top, S.position(s, T * k / 2000).lat * 180 / Math.PI);
        const du = Math.abs(S.position(s, T).lat - S.position(s, 0).lat) * 180 / Math.PI;
        return { got: top.toFixed(3) + '°, latitude after one period off by ' + du.toExponential(1) + '°', expected: '45°, 0', pass: Math.abs(top - 45) < 0.01 && du < 1e-9 };
      });
      add('Simulation', 'Radar scenario: revisit flown for 20 days vs revisit formula', 'Revisit block', () => {
        const { sc, st } = fly('radar', 20), flown = 20 * 24 / st.looks[0], f = st.pred[0].revisit / 3600;
        return { got: flown.toFixed(2) + ' h flown, ' + st.looks[0] + ' looks', expected: f.toFixed(2) + ' h ± 10 % (revisit block: ' + sc.revisitFormula.toFixed(2) + ' h)', pass: Math.abs(flown / f - 1) < 0.1 && Math.abs(f / sc.revisitFormula - 1) < 1e-9 };
      });
      add('Simulation', 'India scenario: revisit flown for 20 days at five sites, 8° to 35° N', 'Revisit formula at each latitude', () => {
        const { sc, st } = fly('india', 20);
        const r = st.looks.map((n, k) => (20 * 86400 / n) / st.pred[k].revisit), worst = Math.max(...r.map((x) => Math.abs(x - 1)));
        return { got: sc.sites.length + ' sites, flown / formula from ' + Math.min(...r).toFixed(2) + ' to ' + Math.max(...r).toFixed(2), expected: '1 ± 0.15 at every site', pass: sc.sites.length === 5 && worst < 0.15 };
      });
      add('Simulation', 'India scenario: hidden vehicle found within 24 h', 'Time to find formula', () => {
        const { st } = fly('india', 6), pr = st.pred[0], days = 6, flownRate = st.found[0] / (days * 86400);
        return { got: 'one find every ' + (1 / flownRate / 3600).toFixed(2) + ' h flown, chance in 24 h ' + (100 * pr.p24).toFixed(1) + ' %', expected: 'about ' + (pr.find / 3600).toFixed(2) + ' h (± 40 %, few events)', pass: Math.abs(pr.find * flownRate - 1) < 0.4 };
      });
      add('Simulation', 'Border scenario: seven sites, every one looked at and the vehicle found within a day', 'Time to find formula', () => {
        const { sc, st } = fly('border', 1), worst = Math.max(...st.pred.map((p) => p.find)) / 3600;
        return { got: sc.sites.length + ' sites, looks ' + Math.min(...st.looks) + ' to ' + Math.max(...st.looks) + ', found at ' + st.found.filter((n) => n > 0).length + ' sites',
          expected: 'all 7 (formula: slowest site ' + worst.toFixed(2) + ' h)', pass: sc.sites.length === 7 && st.found.every((n) => n > 0) && worst < 24 };
      });
      add('Simulation', 'Real satellites: a constellation read from TLE flies exactly like the same design', 'TLE reader', () => {
        const t0 = Date.UTC(2026, 11, 20, 6), sc = fly('india', 0).sc, st0 = S.create(sc);
        const txt = B.writeTLE(st0.sats.map((o, k) => ({ name: 'S' + (k + 1), h: 550, inc: 45, raan: o.raan * 180 / Math.PI + B.gmstDeg(t0), M: o.u0 * 180 / Math.PI })), t0);
        const g = W.TEMPLATES.india(), s = g.blocks.find((b) => b.type === 'sat');
        g.blocks.push(W.makeBlock('tle', 'tl', 'From TLE', 0, 0, { tle: txt, eta: 30 }));
        g.blocks = g.blocks.filter((b) => b !== s);
        const sc2 = S.scenario(g, W.evaluate(g)), a = S.create(sc), b = S.create(sc2);
        S.advance(a, 86400, () => 0.5); S.advance(b, 86400, () => 0.5);
        const same = a.looks.every((n, k) => n === b.looks[k]);
        return { got: sc2.cons[0].N + ' satellites from TLE, ' + b.looks.join(' / ') + ' looks', expected: 'the design: ' + a.looks.join(' / '), pass: same && sc2.cons[0].sats.length === 24 };
      });
      add('Simulation', 'Every look: flown distance = slant range from its elevation', 'Spherical Earth', () => {
        const { sc, ev } = fly('radar', 3), h = sc.cons[0].h * 1e3, looks = ev.filter((e) => e.kind === 'look');
        const worst = Math.max(...looks.map((e) => Math.abs(e.R * 1e3 - B.slantRange(h, e.el)) / (e.R * 1e3)));
        return { got: looks.length + ' looks, largest difference ' + worst.toExponential(1), expected: 'below 1e-9', pass: looks.length > 10 && worst < 1e-9 };
      });
      add('Simulation', 'Map a region: 10 days flown, carried on to one year', 'Sizing gives a map a year at the hardest latitude', () => {
        const { sc, st } = fly('region', 10), year = 1 - Math.exp(-st.swept[0] * 36.5 / sc.regions[0].area);
        return { got: (100 * year).toFixed(1) + ' % of the region seen clear in a year', expected: 'at least ' + (100 * sc.pobs).toFixed(0) + ' %', pass: year >= sc.pobs };
      });
    }

    // ------------------------------------------------ same numbers as Python
    // ------------------------------------------------ terrain and flood (Modules C and D)
    if (B.priorityFlood) {
      const bowl = (n) => { const z = new Float32Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const r = Math.hypot(i - (n - 1) / 2, j - (n - 1) / 2); z[j * n + i] = r < 8 ? r * 0.1 : 5; } return z; };
      add('Physics', 'Flood fill: a closed bowl fills to its rim', 'Barnes et al. 2014', () => {
        const n = 21, P = B.priorityFlood(bowl(n), n), c = 10 * n + 10;
        return close(P.filled[c], 5, 1e-6);
      });
      add('Physics', 'Height above the river on a V-shaped valley', 'HAND = slope x distance', () => {
        const n = 61, res = 30, z = new Float32Array(n * n);
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) z[j * n + i] = 0.02 * Math.abs(i - 30) * res + 0.0001 * j * res;
        const H = B.hand({ z, n, res }), c = 30 * n + 40; // 10 cells from the river
        return close(H.hand[c], 0.02 * 10 * res, 0.02);
      });
      add('Physics', 'Ground filter: keeps ground, removes tree tops', 'Vosselman 2000', () => {
        const L = 1200, sp = 30, x = [], y = [], low = [], tree = [], rng = B.makeRng();
        for (let yy = 15; yy < L; yy += sp) for (let xx = 15; xx < L; xx += sp) { const t = rng.random() < 0.3; x.push(xx); y.push(yy); low.push(0.002 * xx + (t ? 10 : 0) + 0.05 * rng.normal()); tree.push(t); }
        const g = B.groundFilter({ x, y, low, kind: x.map(() => 1), spacing: sp }, L, { tol: 0.65 });
        let ok = 0; for (let k = 0; k < x.length; k++) if (!!g[k] === !tree[k]) ok++;
        return { got: (100 * ok / x.length).toFixed(1) + ' % right', expected: 'over 99 %', pass: ok > 0.99 * x.length };
      });
      add('Real data', 'Free DEM sits on the trees, below their tops (3 sites)', 'GLO-30 vs Meta/WRI tree heights', () => {
        const f = ['darbhanga', 'bahraich', 'majuli'].map((k) => B.decodeSite(k).facts);
        return { got: f.map((v) => '+' + v.surf_over_trees.toFixed(1) + ' of ' + v.tree_height.toFixed(1) + ' m').join(', '), expected: 'between 0 and tree height',
          pass: f.every((v) => v.surf_over_trees > 1 && v.surf_over_trees < v.tree_height) };
      });
      add('Physics', 'LiDAR terrain beats the free DEM (Kosi site, default laser)', 'Terrain simulation', () => {
        const site = B.decodeSite('darbhanga'), T = B.truthTerrain(site);
        const Li = B.lidarDem(T, { res: 30, spacing: 30, footprint: 22, sigma: 0.05, closure: 0.9, photons: 1500, threshold: 1, clear: 0.8 }, B.makeRng());
        const a = B.compareDem(Li.D, T).rmseMeasured, b = B.compareDem(B.freeDem(site, 1.5), T).rmse;
        return { got: '± ' + a.toFixed(2) + ' m vs ± ' + b.toFixed(2) + ' m', expected: 'LiDAR under 0.5 m, free DEM over 1 m', pass: a < 0.5 && b > 1 };
      });
      if (B.runAtr) {
        add('Physics', 'Drone: a 5 × 2 × 2 m box in the open is measured to 15 %', 'Point cloud geometry', () => {
          const sc = { W: 20, g: { a: 0, b: 0, p: 0, q: 0 }, crowns: [], grid: { cs: 5, m: 4, cells: Array.from({ length: 16 }, () => []) },
            objs: [{ cls: 'vehicle', x: 10, y: 10, yaw: 0.4, l: 5, w: 2, h: 2 }] };
          const P = B.dronePoints(sc, { density: 50, closure: 0 }, B.makeRng()), G = B.findObjects(P, B.heightAboveGround(P, sc.W), sc.W);
          const o = G[0], err = o ? Math.max(Math.abs(o.len - 5) / 5, Math.abs(o.wid - 2) / 2, Math.abs(o.top - 2) / 2) : 1;
          return { got: o ? `${o.len.toFixed(2)} × ${o.wid.toFixed(2)} × ${o.top.toFixed(2)} m, ${G.length} object(s)` : 'not found', expected: '5 × 2 × 2 m (within 15 %), 1 object', pass: G.length === 1 && err < 0.15 };
        });
        add('Physics', 'Drone: no trees, dense scan: nearly every object found', 'Simulation', () => {
          const r = B.runAtr({ density: 50, cover: 0, closure: 0, train: 6, test: 8 });
          return { got: (100 * r.found).toFixed(0) + ' % found, ' + (100 * r.accuracy).toFixed(0) + ' % named', expected: 'at least 90 % found, over 85 % named', pass: r.found >= 0.9 && r.accuracy > 0.85 };
        }, true);
      }
      if (REF && REF.drone && B.runAtr) add('Python parity', 'Drone recognition, default plots (different random numbers)', 'Python model: drone', () => {
        const r = B.runAtr({});
        return { got: `${(100 * r.found).toFixed(0)} % found, ${(100 * r.accuracy).toFixed(0)} % named`, expected: `${(100 * REF.drone.found).toFixed(0)} % found, ${(100 * REF.drone.accuracy).toFixed(0)} % named (within 12 points)`,
          pass: Math.abs(r.found - REF.drone.found) < 0.12 && Math.abs(r.accuracy - REF.drone.accuracy) < 0.12 };
      }, true);
      if (REF && REF.radar && B.sar) add('Python parity', 'Radar: SAR in 3 bands, foliage loss, revisit, slant range', 'Python model: radar', () => {
        const R = REF.radar; let worst = 0;
        for (const k of Object.keys(R.sar)) {
          const g = B.sar(Object.assign({}, B.SAR_BANDS[k], { incidence_deg: 35 }), 550e3);
          for (const f of Object.keys(R.sar[k])) worst = Math.max(worst, rel(g[f], R.sar[k][f]));
          worst = Math.max(worst, rel(B.foliageLossTwoWay(B.SAR_BANDS[k].freq_ghz, 10, 35), R.foliage_two_way[k]));
        }
        [1, 10, 50].forEach((n, i) => { worst = Math.max(worst, rel(B.revisitHours(n, 550e3, 45, 26, B.accessWidth(550e3, 30)), R.revisit_h[i])); });
        [10, 45, 90].forEach((e, i) => { worst = Math.max(worst, rel(B.slantRange(550e3, e), R.slant_range_m[i])); });
        return { got: 'worst difference ' + worst.toExponential(1), expected: '< 1e-9', pass: worst < 1e-9 };
      });
      if (REF && REF.flood) add('Python parity', 'Flood area at 1, 2 and 3 m on 3 real sites', 'Python model: terrain', () => {
        let worst = 0;
        for (const k of Object.keys(REF.flood)) {
          const s = B.decodeSite(k), H = B.hand({ z: s.ground, n: s.n, res: s.res }), r = REF.flood[k];
          [1, 2, 3].forEach((st, q) => { worst = Math.max(worst, rel(B.floodMap(H, st).reduce((a, b) => a + b, 0), r.cells[q])); });
          let ch = 0; for (let c = 0; c < H.chan.length; c++) ch += H.chan[c];
          worst = Math.max(worst, rel(ch, r.channel));
        }
        return { got: 'worst difference ' + (100 * worst).toFixed(2) + ' %', expected: '< 0.5 %', pass: worst < 0.005 };
      });
    }

    if (REF) {
      const H = REF.hancock;
      add('Python parity', 'Shot energy, swaths, r_min, pulse rate', 'Python model: hancock', () => {
        const pairs = [[B.energyPerShot(B.PLATFORM_DEFAULT), H.energy_per_shot_eq21], [B.minResolution(B.HANCOCK_REFERENCE), H.min_resolution],
          [B.prrSingleTrack(30, 405e3), H.prr_30m], [B.passesPerYear(405e3, 1), H.passes_per_year_1],
          [B.latitudeCircumference(0), H.lat_circ_0], [B.latitudeCircumference(38), H.lat_circ_38],
          [B.overpassesNeededRandom(0.8, 0.55), H.overpasses_random]]
          .concat([5, 10, 20, 30].map((r) => [B.swathWidth(B.HANCOCK_REFERENCE, r), H.swath[r]]));
        const worst = Math.max(...pairs.map(([a, b]) => rel(a, b)));
        return { got: 'worst difference ' + worst.toExponential(1), expected: '< 1e-12', pass: worst < 1e-12 };
      });
      add('Python parity', 'Global sizing with random overlap (1-year map)', 'Python model: hancock', () => {
        const got = [5, 10, 20, 30].map((r) => B.bestConstellation(B.swathWidth(B.HANCOCK_REFERENCE, r), 1, { passes_per_orbit: 1, overlap: 'random' }).total);
        const exp = [5, 10, 20, 30].map((r) => H.globe_random_1yr[r]);
        return { got: got.join(', '), expected: exp.join(', '), pass: got.join() === exp.join() };
      });
      add('Python parity', 'Regional sizing: India, northern hemisphere, 30°S–30°N', 'Python model: regional', () => {
        const got = [], exp = [];
        for (const c of REF.regional) {
          const r = B.sizeRegion(B.HANCOCK_REFERENCE, c.res, c.years, { region: B.REGIONS[c.region], overlap: c.overlap, peak_power_ratio: c.boost });
          got.push(r.satellites + '@' + r.inclination_deg); exp.push(c.satellites + '@' + c.inclination_deg);
        }
        return { got: got.join(', '), expected: exp.join(', '), pass: got.join() === exp.join() };
      });
      add('Python parity', 'Duty fraction over India at 38 deg', 'Python model: regional', () => close(B.dutyFraction(B.REGIONS.india, 405e3, 38), REF.duty_india_38, 1e-12));
      add('Python parity', 'Share of the Earth inside the India box', 'Python model: regional', () => close(B.areaFraction(B.REGIONS.india), REF.area_india, 1e-12));
      add('Python parity', 'Ground track at 4 times', 'Python model: orbit', () => {
        const o = B.orbit(405e3, 51.6, 30, 10);
        let worst = 0;
        [0, 1000, 5000, 86400].forEach((t, i) => { const g = B.groundTrack(o, t); worst = Math.max(worst, Math.abs(g[0] - REF.ground_track[i][0]), Math.abs(g[1] - REF.ground_track[i][1])); });
        return { got: 'worst ' + worst.toExponential(1) + ' deg', expected: '< 1e-9 deg', pass: worst < 1e-9 };
      });
      add('Python parity', 'Walker 12/4/1 coverage at 20 deg N, 30 days', 'Python model: orbit', () => {
        const m = B.latitudeMultiplicity(B.walker(12, 4, 1, 405e3, 60), 20, 299.5, 30 * 86400);
        const st = B.cloudFreeStats(m, 0.55);
        return { got: st.looks.toFixed(6) + ' looks', expected: REF.walker_multiplicity.mean.toFixed(6), pass: m.length === REF.walker_multiplicity.n_bins && rel(st.looks, REF.walker_multiplicity.mean) < 1e-6 };
      });
      add('Python parity', 'Link budget, 4 scenes, 7 outputs each', 'Python model: linkbudget', () => {
        const sc = { night: {}, day30: { sun_zenith_deg: 30 }, canopy_slope: { canopy_cover: 0.6, slope_deg: 10, sun_zenith_deg: 60 }, haze: { cloud_optical_depth: 0.5 } };
        let worst = 0;
        for (const k of Object.keys(sc)) {
          const b = B.linkBudget(B.SENSOR_DEFAULT, Object.assign({}, B.SCENE_DEFAULT, sc[k]));
          for (const f of Object.keys(REF.link[k])) worst = Math.max(worst, rel(b[f], REF.link[k][f]));
        }
        return { got: 'worst difference ' + worst.toExponential(1), expected: '< 1e-9', pass: worst < 1e-9 };
      });
      add('Python parity', 'Beam sensitivity, night and day', 'Python model: linkbudget', () => {
        const n = B.beamSensitivity(B.SENSOR_DEFAULT, B.SCENE_DEFAULT), d = B.beamSensitivity(B.SENSOR_DEFAULT, Object.assign({}, B.SCENE_DEFAULT, { sun_zenith_deg: 30 }));
        return { got: (100 * n).toFixed(2) + ' %, ' + (100 * d).toFixed(2) + ' %', expected: (100 * REF.beam_sensitivity.night).toFixed(2) + ' %, ' + (100 * REF.beam_sensitivity.day30).toFixed(2) + ' %',
          pass: rel(n, REF.beam_sensitivity.night) < 1e-9 && rel(d, REF.beam_sensitivity.day30) < 1e-9 };
      });
      add('Python parity', 'Geolocation error budget, 3 slopes', 'Python model: geolocation', () => {
        let worst = 0;
        for (const r of REF.error_budget) { const g = B.errorBudget(500e3, 0.15, B.ARCSEC, 0.05, r.slope); worst = Math.max(worst, rel(g.horizontal_m, r.horizontal_m), rel(g.vertical_m, r.vertical_m)); }
        return { got: 'worst difference ' + worst.toExponential(1), expected: '< 1e-12', pass: worst < 1e-12 };
      });
      add('Python parity', 'Geolocation Monte Carlo (different random numbers)', 'Python model: geolocation', () => {
        const mc = B.monteCarloErrors(20, 78, 500e3, { sigma_time_s: 1e-9, sigma_pointing_rad: B.ARCSEC, sigma_position_m: 0.05, slope_deg: 10, n: 20000 });
        return { got: mc.up_m.toFixed(3) + ' m', expected: REF.monte_carlo_10deg.up.toFixed(3) + ' m (within 5 %)', pass: rel(mc.up_m, REF.monte_carlo_10deg.up) < 0.05 };
      }, true);
      add('Python parity', 'Hidden targets: footprint on target, expected counts', 'Python model: hidden', () => {
        const R = REF.hidden, sc = B.HIDDEN_SCENE, s = B.SAMPLING, t = B.HIDDEN_TARGET;
        const xy = [[30, 30], [33, 28], [40, 30]];
        let worst = 0;
        xy.forEach(([x, y], i) => {
          const f = B.targetFraction(x, y, [30, 30], t, s.footprint_m);
          worst = Math.max(worst, rel(f, R.target_fraction[i]), rel(B.expectedBandCount(sc, s, f, sc.understory_fraction, 0, t), R.expected_with_target[i]));
        });
        worst = Math.max(worst, rel(B.expectedBandCount(sc, s, 0, sc.understory_fraction, 0, null), R.expected_clutter), rel(B.clutterSd(sc, s), R.clutter_sd));
        return { got: 'worst difference ' + worst.toExponential(1), expected: '< 1e-9', pass: worst < 1e-9 };
      });
      add('Python parity', 'Hidden targets: smallest detectable (default scene)', 'Python model: hidden (Monte Carlo)', () => {
        const r = B.smallestDetectable(B.HIDDEN_SCENE, B.SAMPLING, { n_tiles: 300 });
        const sizes = B.DEFAULT_SIZES, step = Math.abs(sizes.indexOf(r.side) - sizes.indexOf(REF.hidden.smallest_default));
        const p6 = r.pd[6], q6 = REF.hidden.pd_default['6'];
        return { got: r.side + ' m (Pd at 6 m: ' + (p6 === undefined ? 'n/a' : p6.toFixed(2)) + ')', expected: REF.hidden.smallest_default + ' m ± one size step (Pd at 6 m: ' + q6.toFixed(2) + ' ± 0.12)',
          pass: step <= 1 && (p6 === undefined || Math.abs(p6 - q6) < 0.12) };
      }, true);
    }
    return checks;
  }
  const api = { build };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BHU_CHECKS = api;
})(typeof window !== 'undefined' ? window : globalThis);
