/* BHU-NETRA simulator: computational core for the browser.
 *
 * A line-by-line port of the Python package simulator/bhunetra
 * (hancock.py, orbit.py, regional.py, linkbudget.py, geolocation.py,
 * hidden.py). Formulas, defaults and units are the same; the comments name
 * the Python function each block mirrors. The Validation tab (and
 * `node web/check.js`) checks this file against numbers produced by the
 * Python code (reference.js) and against published values.
 *
 * Works in a browser (window.BHU) and in Node (module.exports).
 */
(function (root) {
  'use strict';

  // ------------------------------------------------------------ constants.py
  const C_LIGHT = 299792458.0;
  const H_PLANCK = 6.62607015e-34;
  const MU_EARTH = 3.986e14;
  const R_EARTH_MEAN = 6371e3;
  const R_EARTH_EQ = 6378e3;
  const FLATTENING = 3.3528e-3;
  const J2 = 1.08262668e-3;
  const OMEGA_EARTH = 7.292115e-5;
  const SECONDS_PER_YEAR = 3.154e7;
  const TWO_PI = 2 * Math.PI;
  const D2R = Math.PI / 180;
  const R2D = 180 / Math.PI;
  const ARCSEC = Math.PI / (180 * 3600);

  // ------------------------------------------------------------ random numbers
  // sfc32 generator started from the browser's (or Node's) entropy: every run differs.
  const entropy = () => {
    const c = typeof globalThis !== 'undefined' && globalThis.crypto;
    if (c && c.getRandomValues) return c.getRandomValues(new Uint32Array(1))[0];
    return Math.floor(Math.random() * 4294967296);
  };
  const makeRng = () => sfc32(entropy());
  // Figures that redraw on every input change use numbers drawn once when the page opens,
  // so the picture does not flicker while inputs move. Each figure name gets its own stream.
  const PAGE_DRAW = entropy();
  const pageRng = (name) => { let h = PAGE_DRAW; for (const ch of String(name)) h = Math.imul(h ^ ch.charCodeAt(0), 2654435761) >>> 0; return sfc32(h); };
  function sfc32(start) {
    let a = (start >>> 0) ^ 0xdeadbeef, b = 0x9e3779b9, c = 0x243f6a88, d = 0xb7e15162;
    function next() {
      a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
      let t = (a + b) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      d = (d + 1) | 0;
      t = (t + d) | 0;
      c = (c + t) | 0;
      return (t >>> 0) / 4294967296;
    }
    for (let i = 0; i < 20; i++) next();
    let spare = null;
    const r = {
      random: next,
      uniform(lo, hi) { return lo + (hi - lo) * next(); },
      normal(mu, sd) {
        mu = mu || 0; sd = sd === undefined ? 1 : sd;
        if (spare !== null) { const s = spare; spare = null; return mu + sd * s; }
        let u = 0;
        while (u === 0) u = next();
        const v = next();
        const m = Math.sqrt(-2 * Math.log(u));
        spare = m * Math.sin(TWO_PI * v);
        return mu + sd * m * Math.cos(TWO_PI * v);
      },
      gamma(k) { // shape k, scale 1 (Marsaglia & Tsang)
        if (k < 1) return r.gamma(k + 1) * Math.pow(next() || 1e-300, 1 / k);
        const dd = k - 1 / 3, cc = 1 / Math.sqrt(9 * dd);
        for (;;) {
          let x, v;
          do { x = r.normal(); v = 1 + cc * x; } while (v <= 0);
          v = v * v * v;
          const u = next();
          if (u < 1 - 0.0331 * x * x * x * x) return dd * v;
          if (Math.log(u) < 0.5 * x * x + dd * (1 - v + Math.log(v))) return dd * v;
        }
      },
      poisson(mu) {
        if (!(mu > 0)) return 0;
        if (mu < 30) { // Knuth
          const L = Math.exp(-mu);
          let k = 0, p = 1;
          do { k++; p *= next(); } while (p > L);
          return k - 1;
        }
        // Hormann's PTRS (transformed rejection), as used by numpy
        const smu = Math.sqrt(mu), b2 = 0.931 + 2.53 * smu, a2 = -0.059 + 0.02483 * b2;
        const invalpha = 1.1239 + 1.1328 / (b2 - 3.4), vr = 0.9277 - 3.6224 / (b2 - 2);
        const lmu = Math.log(mu);
        for (;;) {
          const U = next() - 0.5, V = next();
          const us = 0.5 - Math.abs(U);
          const k = Math.floor((2 * a2 / us + b2) * U + mu + 0.43);
          if (us >= 0.07 && V <= vr) return k;
          if (k < 0 || (us < 0.013 && V > us)) continue;
          if (Math.log(V) + Math.log(invalpha) - Math.log(a2 / (us * us) + b2) <= -mu + k * lmu - lgamma(k + 1)) return k;
        }
      },
    };
    return r;
  }

  function lgamma(x) { // Lanczos, g = 7
    const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
      -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
    x -= 1;
    let a = c[0];
    const t = x + g + 0.5;
    for (let i = 1; i < g + 2; i++) a += c[i] / (x + i);
    return 0.5 * Math.log(TWO_PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
  }

  function erf(x) { // Abramowitz & Stegun 7.1.26, as in hidden.py
    const s = x < 0 ? -1 : x > 0 ? 1 : 0;
    const a = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * a);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t
      + 0.254829592) * t * Math.exp(-a * a);
    return s * y;
  }
  const normCdf = (x) => 0.5 * (1 + erf(x / Math.SQRT2));

  // ------------------------------------------------------------ hancock.py
  const PLATFORM_DEFAULT = {
    output_power_w: 12.0, telescope_area_m2: 0.5, detector_efficiency: 0.45, altitude_m: 405e3,
    reflectance: 0.4, transmittance: 0.8, detected_energy_j: 0.281e-15, shot_energy_j: null,
  };
  const HANCOCK_REFERENCE = Object.assign({}, PLATFORM_DEFAULT, { shot_energy_j: 5e-3 });
  const HANCOCK_TABLE3 = {
    '1,5': 2086, '1,10': 522, '1,20': 131, '1,30': 58,
    '2,5': 1043, '2,10': 261, '2,20': 66, '2,30': 29,
    '3,5': 696, '3,10': 174, '3,20': 44, '3,30': 20,
    '4,5': 522, '4,10': 131, '4,20': 33, '4,30': 15,
    '5,5': 418, '5,10': 105, '5,20': 27, '5,30': 12,
  };

  function energyPerShot(p) {
    if (p.shot_energy_j !== null && p.shot_energy_j !== undefined) return p.shot_energy_j;
    const h = p.altitude_m;
    return (p.detected_energy_j * 2 * Math.PI * h ** 2
      / (p.detector_efficiency * p.telescope_area_m2 * p.reflectance * p.transmittance ** 2));
  }
  const groundSpeed = (h) => R_EARTH_MEAN * Math.sqrt(MU_EARTH) / (R_EARTH_MEAN + h) ** 1.5;
  const prrSingleTrack = (r, h) => groundSpeed(h) / r;
  function swathWidth(p, r) {
    const psi0 = prrSingleTrack(r, p.altitude_m);
    return p.output_power_w * r / (psi0 * energyPerShot(p));
  }
  const minResolution = (p) => energyPerShot(p) * groundSpeed(p.altitude_m) / p.output_power_w;
  const overpassesNeeded = (pObs, c) => Math.log(1 - pObs) / Math.log(c);
  const overpassesNeededRandom = (pObs, c) => -Math.log(1 - pObs) / (1 - c);
  function latitudeCircumference(latDeg) {
    const lat = latDeg * D2R;
    const k = 1 / (1 - FLATTENING) ** 2 - 1;
    return 2 * Math.PI * Math.cos(lat) * Math.sqrt(R_EARTH_EQ ** 2 / (1 + Math.sin(lat) * k));
  }
  const orbitPeriod = (h) => 2 * Math.PI * Math.sqrt((R_EARTH_MEAN + h) ** 3 / MU_EARTH);
  const passesPerYear = (h, ppo) => ppo * SECONDS_PER_YEAR / orbitPeriod(h);

  function constellation(swath, years, inc, o) {
    o = Object.assign({ altitude_m: 405e3, p_obs: 0.8, cloud_fraction: 0.55, passes_per_orbit: 2, overlap: 'none' }, o || {});
    const nO = (o.overlap === 'random' ? overpassesNeededRandom : overpassesNeeded)(o.p_obs, o.cloud_fraction);
    const py = passesPerYear(o.altitude_m, o.passes_per_orbit);
    const perSat = swath * py * years;
    const cI = latitudeCircumference(inc);
    const nP = Math.ceil(cI * nO / perSat - 1e-9);
    const cP = nP * perSat / nO;
    const w = swath / Math.sin(inc * D2R);
    const remaining = Math.max(0, latitudeCircumference(0) - cP);
    const nI = Math.ceil(remaining * nO / (w * py * years) - 1e-9);
    return { n_polar: nP, n_inclined: nI, inclination_deg: inc, total: nP + nI };
  }
  function bestConstellation(swath, years, o) {
    let best = null;
    for (let i = 1; i < 90; i++) {
      const c = constellation(swath, years, i, o);
      if (!best || c.total < best.total || (c.total === best.total && Math.abs(i - 45) < Math.abs(best.inclination_deg - 45))) best = c;
    }
    return best;
  }
  function table3(platform) {
    const p = platform || HANCOCK_REFERENCE;
    const out = {};
    for (const r of [5, 10, 20, 30]) {
      const s = swathWidth(p, r);
      for (const t of [1, 2, 3, 4, 5]) out[t + ',' + r] = bestConstellation(s, t, { altitude_m: p.altitude_m, passes_per_orbit: 1 }).total;
    }
    return out;
  }

  // ------------------------------------------------------------ orbit.py
  function orbit(altitude_m, inclination_deg, raan_deg, u0_deg) {
    const a = R_EARTH_MEAN + altitude_m;
    const n = Math.sqrt(MU_EARTH / a ** 3);
    const j2k = 1.5 * J2 * (R_EARTH_EQ / a) ** 2;
    const ci = Math.cos(inclination_deg * D2R);
    const ci2 = ci ** 2;
    const uRate = n * (1 + 0.5 * j2k * (5 * ci2 - 1) + 0.5 * j2k * (3 * ci2 - 1));
    return {
      altitude_m, inclination_deg, raan_deg: raan_deg || 0, u0_deg: u0_deg || 0,
      raanRate: -j2k * n * ci, uRate, period: 2 * Math.PI / uRate,
    };
  }
  function groundTrack(o, t) {
    const i = o.inclination_deg * D2R;
    const u = o.u0_deg * D2R + o.uRate * t;
    const raan = o.raan_deg * D2R + o.raanRate * t;
    const lat = Math.asin(Math.sin(u) * Math.sin(i));
    const lon = raan + Math.atan2(Math.cos(i) * Math.sin(u), Math.cos(u)) - OMEGA_EARTH * t;
    let lonDeg = (lon * R2D + 180) % 360;
    if (lonDeg < 0) lonDeg += 360;
    return [lat * R2D, lonDeg - 180];
  }
  function sunSynchronousInclination(h) {
    const target = 2 * Math.PI / (365.2422 * 86400);
    const a = R_EARTH_MEAN + h;
    const n = Math.sqrt(MU_EARTH / a ** 3);
    return Math.acos(-target / (1.5 * J2 * (R_EARTH_EQ / a) ** 2 * n)) * R2D;
  }
  function walker(total, planes, phasing, h, inc, raanSpread) {
    raanSpread = raanSpread === undefined ? 360 : raanSpread;
    const per = Math.floor(total / planes), sats = [];
    for (let p = 0; p < planes; p++) for (let k = 0; k < per; k++)
      sats.push(orbit(h, inc, raanSpread * p / planes, 360 * k / per + 360 * phasing * p / total));
    return sats;
  }
  function randomConstellation(n, h, inc, rng) {
    const out = [];
    for (let k = 0; k < n; k++) out.push(orbit(h, inc, rng.uniform(0, 360), rng.uniform(0, 360)));
    return out;
  }
  const mod2pi = (x) => { const m = x % TWO_PI; return m < 0 ? m + TWO_PI : m; };

  function latitudeCrossings(o, latDeg, duration, which) {
    which = which || 'both';
    const i = o.inclination_deg * D2R, phi = latDeg * D2R;
    if (Math.abs(Math.sin(phi)) > Math.sin(i)) return { lon: new Float64Array(0), cosAz: 1 };
    const uA = Math.asin(Math.sin(phi) / Math.sin(i));
    const branches = { ascending: [uA], descending: [Math.PI - uA], both: [uA, Math.PI - uA] }[which];
    const u0 = o.u0_deg * D2R, step = 2 * Math.PI / o.uRate;
    const lons = [];
    for (const ub of branches) {
      const first = mod2pi(ub - u0) / o.uRate;
      for (let k = 0; ; k++) {
        const t = first + k * step;
        if (t >= duration) break;
        const u = u0 + o.uRate * t;
        const raan = o.raan_deg * D2R + o.raanRate * t;
        lons.push(mod2pi(raan + Math.atan2(Math.cos(i) * Math.sin(u), Math.cos(u)) - OMEGA_EARTH * t));
      }
    }
    const sinAz = Math.min(1, Math.cos(i) / Math.cos(phi));
    return { lon: Float64Array.from(lons), cosAz: Math.sqrt(Math.max(1e-12, 1 - sinAz ** 2)) };
  }
  // np.rint rounds halves to even; exact halves practically never occur here
  function latitudeMultiplicity(orbits, latDeg, swath, duration, nBins, which) {
    const circ = 2 * Math.PI * R_EARTH_MEAN * Math.cos(latDeg * D2R);
    if (!nBins) nBins = Math.floor(Math.min(2e8, Math.ceil(circ / (swath / 10))));
    const diff = new Int32Array(nBins + 1);
    for (const o of orbits) {
      const { lon, cosAz } = latitudeCrossings(o, latDeg, duration, which);
      const half = (swath / cosAz / 2) / circ * nBins;
      for (let j = 0; j < lon.length; j++) {
        const centre = lon[j] / (2 * Math.PI) * nBins;
        const start = Math.round(centre - half), stop = Math.round(centre + half);
        const length = Math.min(stop - start, nBins);
        const s0 = ((start % nBins) + nBins) % nBins;
        const e0 = s0 + length;
        diff[s0] += 1;
        if (e0 > nBins) { diff[nBins] -= 1; diff[0] += 1; diff[e0 - nBins] -= 1; } else diff[e0] -= 1;
      }
    }
    const m = new Int32Array(nBins);
    let acc = 0;
    for (let k = 0; k < nBins; k++) { acc += diff[k]; m[k] = acc; }
    return m;
  }
  function cloudFreeStats(m, c) {
    let sum = 0, looks = 0;
    const hist = new Array(16).fill(0);
    for (let k = 0; k < m.length; k++) { sum += 1 - c ** m[k]; looks += m[k]; hist[Math.min(15, m[k])]++; }
    return { p: sum / m.length, looks: looks / m.length, hist: hist.map((h) => h / m.length) };
  }
  function fractionOfTimeInBox(o, latR, lonR, duration, dt) {
    let inside = 0, n = 0;
    for (let t = 0; t < duration; t += dt) {
      const [la, lo] = groundTrack(o, t);
      n++;
      if (la >= latR[0] && la <= latR[1] && lo >= lonR[0] && lo <= lonR[1]) inside++;
    }
    return inside / n;
  }

  // ------------------------------------------------------------ regional.py
  const REGIONS = {
    india: { name: 'India (study box)', lat: [8.0, 37.1], lon: [68.1, 97.4] },
    ganga: { name: 'Ganga basin (study box)', lat: [21.5, 31.5], lon: [73.5, 89.0] },
    brahmaputra: { name: 'Assam and Brahmaputra valley (study box)', lat: [24.0, 28.5], lon: [89.5, 96.5] },
    north: { name: 'Northern hemisphere (half the Earth)', lat: [0, 90], lon: [-180, 180] },
    south: { name: 'Southern hemisphere (half the Earth)', lat: [-90, 0], lon: [-180, 180] },
    band30: { name: '30°S to 30°N band (half the Earth)', lat: [-30, 30], lon: [-180, 180] },
  };
  // share of the Earth's surface inside a lat/lon box (sphere)
  function areaFraction(region) {
    const lonW = ((region.lon[1] - region.lon[0]) % 360) || 360;
    return (Math.sin(region.lat[1] * D2R) - Math.sin(region.lat[0] * D2R)) / 2 * lonW / 360;
  }
  function dutyFraction(region, altitude_m, inc) {
    const sI = Math.sin(inc * D2R);
    const cum = (lat) => Math.asin(Math.max(-1, Math.min(1, Math.sin(lat * D2R) / sI)));
    const lonW = ((region.lon[1] - region.lon[0]) % 360) || 360;
    return (cum(region.lat[1]) - cum(region.lat[0])) / Math.PI * lonW / 360;
  }
  function satellitesForLatitude(lat, inc, swath, years, overpasses, h, ppo) {
    const sinAz = Math.cos(inc * D2R) / Math.cos(lat * D2R);
    if (sinAz >= 1) return Infinity;
    const cosAz = Math.sqrt(1 - sinAz ** 2);
    return latitudeCircumference(lat) * cosAz * overpasses / (swath * passesPerYear(h, ppo) * years);
  }
  function sizeRegion(platform, resolution, years, o) {
    o = Object.assign({ region: REGIONS.india, p_obs: 0.8, cloud_fraction: 0.55, overlap: 'random',
      peak_power_ratio: 1, passes_per_orbit: 1, inclinations: null }, o || {});
    const [latLo, latHi] = o.region.lat;
    const latCheck = latLo * latHi > 0 ? Math.min(Math.abs(latLo), Math.abs(latHi)) : 0;
    const iMin = Math.min(90, Math.ceil(Math.max(Math.abs(latLo), Math.abs(latHi)) + 0.5));
    let incs = o.inclinations;
    if (!incs) { incs = []; for (let i = iMin; i < 91; i++) incs.push(i); }
    const nO = (o.overlap === 'random' ? overpassesNeededRandom : overpassesNeeded)(o.p_obs, o.cloud_fraction);
    const s0 = swathWidth(platform, resolution);
    let best = null;
    for (const inc of incs) {
      const f = o.peak_power_ratio > 1 ? dutyFraction(o.region, platform.altitude_m, inc) : 1;
      const boost = o.peak_power_ratio > 1 ? Math.min(1 / f, o.peak_power_ratio) : 1;
      const s = s0 * boost;
      let need = -Infinity, hardest = latCheck;
      for (const lat of [latCheck, latLo, latHi]) {
        if (Math.abs(lat) >= inc) continue;
        const v = satellitesForLatitude(lat, inc, s, years, nO, platform.altitude_m, o.passes_per_orbit);
        if (v > need) { need = v; hardest = lat; }
      }
      const n = Math.ceil(need - 1e-9);
      if (!best || n < best.satellites) best = { satellites: n, inclination_deg: inc, swath_m: s, duty_fraction: f, boost, overpasses: nO, hardest_lat: hardest, n_polar: 0 };
    }
    if (Math.max(Math.abs(latLo), Math.abs(latHi)) >= 60) { // polar + inclined mix, as regional.size_region
      const f = o.peak_power_ratio > 1 ? dutyFraction(o.region, platform.altitude_m, 90) : 1;
      const boost = o.peak_power_ratio > 1 ? Math.min(1 / f, o.peak_power_ratio) : 1;
      const mix = bestConstellation(s0 * boost, years, { altitude_m: platform.altitude_m, p_obs: o.p_obs, cloud_fraction: o.cloud_fraction,
        passes_per_orbit: o.passes_per_orbit, overlap: o.overlap === 'random' ? 'random' : 'none' });
      if (mix.total < best.satellites) best = { satellites: mix.total, inclination_deg: mix.inclination_deg, swath_m: s0 * boost, duty_fraction: f, boost,
        overpasses: nO, hardest_lat: latCheck, n_polar: mix.n_polar, n_inclined: mix.n_inclined };
    }
    return best;
  }

  // ------------------------------------------------------------ linkbudget.py
  const SOLAR_IRRADIANCE = { 532: 1.86, 1064: 0.64 }; // W m^-2 nm^-1, keyed by nm
  const SENSOR_DEFAULT = {
    wavelength_nm: 1064, shot_energy_j: 5e-3, rep_rate_hz: 242, telescope_area_m2: 0.5, detector_efficiency: 0.45,
    beam_divergence_rad: 56e-6, fov_rad: 120e-6, filter_bandwidth_nm: 0.8, pulse_width_s: 15.6e-9,
    timing_jitter_s: 0.2e-9, dark_count_hz: 1e3, optics_transmission: 0.9, altitude_m: 405e3,
  };
  const SCENE_DEFAULT = { reflectance: 0.4, transmittance: 0.8, slope_deg: 0, sun_zenith_deg: null,
    range_gate_m: 300, canopy_cover: 0, cloud_optical_depth: 0 };
  const photonEnergy = (wl_m) => H_PLANCK * C_LIGHT / wl_m;
  const pathTransmittance = (sc) => sc.transmittance * Math.exp(-(sc.cloud_optical_depth || 0));
  const footprintDiameter = (se) => se.altitude_m * se.beam_divergence_rad;
  function signalPhotons(se, sc, g) {
    g = g || Math.PI;
    const h = se.altitude_m;
    const frac = (sc.reflectance * se.telescope_area_m2 / (g * h ** 2)
      * pathTransmittance(sc) ** 2 * se.optics_transmission * se.detector_efficiency);
    return se.shot_energy_j / photonEnergy(se.wavelength_nm * 1e-9) * frac;
  }
  function backgroundRate(se, sc) {
    if (sc.sun_zenith_deg === null || sc.sun_zenith_deg === undefined || sc.sun_zenith_deg >= 90) return 0;
    const eSun = SOLAR_IRRADIANCE[se.wavelength_nm];
    if (eSun === undefined) throw new Error('no solar irradiance tabulated for this wavelength');
    const cosZ = Math.cos(sc.sun_zenith_deg * D2R);
    const radiance = eSun * cosZ * pathTransmittance(sc) * sc.reflectance / Math.PI;
    const solid = Math.PI * (se.fov_rad / 2) ** 2;
    const power = (radiance * se.filter_bandwidth_nm * solid * se.telescope_area_m2
      * pathTransmittance(sc) * se.optics_transmission);
    return power / photonEnergy(se.wavelength_nm * 1e-9) * se.detector_efficiency;
  }
  function poissonSf(k, mean) {
    if (k <= 0) return 1;
    let term = Math.exp(-mean), cdf = term;
    for (let i = 1; i < k; i++) { term *= mean / i; cdf += term; }
    return Math.max(0, 1 - cdf);
  }
  function linkBudget(se, sc, o) {
    o = o || {};
    const g = o.geometry_factor || Math.PI;
    const d = footprintDiameter(se);
    const nS = signalPhotons(se, sc, g);
    const nG = nS * (1 - sc.canopy_cover);
    const rate = backgroundRate(se, sc) + se.dark_count_hz;
    const windowS = se.pulse_width_s;
    const gateS = 2 * sc.range_gate_m / C_LIGHT;
    const nWindows = Math.max(1, gateS / windowS);
    const noisePulse = rate * windowS;
    let thr = o.threshold;
    if (thr === undefined || thr === null) {
      thr = 1;
      while (nWindows * poissonSf(thr, noisePulse) > 0.01) thr++;
    }
    const sigmaPulse = windowS / 2.355;
    const sigmaT = Math.hypot(sigmaPulse, se.timing_jitter_s);
    const sigmaTimingM = C_LIGHT * sigmaT / 2 / Math.sqrt(Math.max(nG, 1));
    const sigmaSlopeM = d / 4 * Math.tan(sc.slope_deg * D2R);
    return {
      footprint_m: d, signal_photons: nS, ground_photons: nG, noise_rate_hz: rate,
      noise_in_gate: rate * gateS, noise_in_pulse: noisePulse,
      detection_probability: poissonSf(thr, nG + noisePulse),
      false_alarm_per_gate: nWindows * poissonSf(thr, noisePulse), threshold: thr,
      range_precision_m: Math.hypot(sigmaTimingM, sigmaSlopeM),
      photon_range_sigma_m: C_LIGHT * sigmaT / 2,
    };
  }
  function beamSensitivity(se, sc, pDetect) {
    pDetect = pDetect || 0.9;
    const pd = (cc) => linkBudget(se, Object.assign({}, sc, { canopy_cover: cc })).detection_probability;
    if (pd(0) < pDetect) return 0;
    let lo = 0, hi = 1;
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2;
      if (pd(mid) >= pDetect) lo = mid; else hi = mid;
    }
    return lo;
  }

  // ------------------------------------------------------------ geolocation.py
  const WGS84_A = 6378137.0, WGS84_F = 1 / 298.257223563, WGS84_E2 = WGS84_F * (2 - WGS84_F);
  const rangeFromTime = (dt) => C_LIGHT * dt / 2;
  const timeFromRange = (r) => 2 * r / C_LIGHT;
  function geodeticToEcef(latDeg, lonDeg, h) {
    const lat = latDeg * D2R, lon = lonDeg * D2R;
    const n = WGS84_A / Math.sqrt(1 - WGS84_E2 * Math.sin(lat) ** 2);
    return [(n + h) * Math.cos(lat) * Math.cos(lon), (n + h) * Math.cos(lat) * Math.sin(lon), (n * (1 - WGS84_E2) + h) * Math.sin(lat)];
  }
  function localEnuBasis(latDeg, lonDeg) {
    const lat = latDeg * D2R, lon = lonDeg * D2R;
    return [[-Math.sin(lon), Math.cos(lon), 0],
      [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)],
      [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)]];
  }
  function errorBudget(range, sigmaRange, sigmaPointing, sigmaPosition, slopeDeg) {
    const horiz = Math.hypot(range * sigmaPointing, sigmaPosition);
    const vert = Math.sqrt(sigmaRange ** 2 + sigmaPosition ** 2 + (horiz * Math.tan((slopeDeg || 0) * D2R)) ** 2);
    return { horizontal_m: horiz, vertical_m: vert };
  }
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const unit = (a) => scale(a, 1 / Math.hypot(a[0], a[1], a[2]));
  function monteCarloErrors(latDeg, lonDeg, h, o) {
    const rng = o.rng || makeRng();
    const n = o.n || 20000;
    const [e, nn, u] = localEnuBasis(latDeg, lonDeg);
    const ground = geodeticToEcef(latDeg, lonDeg, 0);
    const sat = add(ground, scale(u, h));
    const s = Math.tan((o.slope_deg || 0) * D2R);
    const normal = unit(sub(u, scale(e, s)));
    const dKnown = scale(u, -1);
    let se2 = 0, sn2 = 0, su2 = 0;
    for (let k = 0; k < n; k++) {
      const satTrue = [sat[0] + rng.normal(0, o.sigma_position_m), sat[1] + rng.normal(0, o.sigma_position_m), sat[2] + rng.normal(0, o.sigma_position_m)];
      const t1 = rng.normal(0, o.sigma_pointing_rad), t2 = rng.normal(0, o.sigma_pointing_rad);
      const dTrue = unit(add(add(dKnown, scale(e, t1)), scale(nn, t2)));
      const rTrue = dot(sub(ground, satTrue), normal) / dot(dTrue, normal);
      const rMeas = rangeFromTime(timeFromRange(rTrue) + rng.normal(0, o.sigma_time_s));
      const pMeas = add(sat, scale(dKnown, rMeas));
      const pTrue = add(satTrue, scale(dTrue, rTrue));
      const diff = sub(pMeas, pTrue);
      const rel = sub(pMeas, ground);
      const de = dot(diff, e), dn = dot(diff, nn), du = dot(rel, u) - s * dot(rel, e);
      se2 += de * de; sn2 += dn * dn; su2 += du * du;
    }
    return { east_m: Math.sqrt(se2 / n), north_m: Math.sqrt(sn2 / n), up_m: Math.sqrt(su2 / n) };
  }

  // ------------------------------------------------------------ hidden.py (Module E)
  const HIDDEN_SCENE = { tile_m: 60, canopy_cover: 0.7, canopy_height_m: 15, crown_base_m: 6, understory_fraction: 0.1,
    understory_height_m: 2, clutter_shape: 4, ground_roughness_m: 0.15, slope_deg: 0, prior_dem_error_m: 0.15 };
  const HIDDEN_TARGET = { length_m: 6, width_m: 2.5, height_m: 2.5, reflectance_ratio: 1 };
  const SAMPLING = { footprint_m: 10, spacing_m: 10, passes: 1, photons_per_shot: 1500, range_noise_m: 0.3,
    noise_rate_hz: 1e3, band_low_m: 1, band_top_gap_m: 0.5, cell_m: null };
  const DEFAULT_SIZES = [0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30];

  const inBand = (a, b, lo, hi) => Math.max(0, Math.min(b, hi) - Math.max(a, lo)) / Math.max(b - a, 1e-12);
  const band = (sc, s) => [s.band_low_m, sc.crown_base_m - s.band_top_gap_m];
  const cellSize = (s) => s.cell_m ? s.cell_m : Math.max(s.footprint_m, s.spacing_m, 2);
  const groundSigma = (sc, s) => {
    const slopeSpread = s.footprint_m / 4 * Math.tan(sc.slope_deg * D2R);
    return Math.sqrt(sc.ground_roughness_m ** 2 + s.range_noise_m ** 2 + slopeSpread ** 2);
  };

  function shotPositions(sc, s, rng) {
    const xs = [], ys = [];
    for (let p = 0; p < s.passes; p++) {
      const ox = rng.uniform(0, s.spacing_m), oy = rng.uniform(0, s.spacing_m);
      for (let y = oy; y < sc.tile_m; y += s.spacing_m) for (let x = ox; x < sc.tile_m; x += s.spacing_m) { xs.push(x); ys.push(y); }
    }
    return { x: Float64Array.from(xs), y: Float64Array.from(ys) };
  }
  function targetFraction(x, y, centre, t, footprint) {
    const sig = footprint / 4;
    const x0 = centre[0] - t.length_m / 2, x1 = centre[0] + t.length_m / 2;
    const y0 = centre[1] - t.width_m / 2, y1 = centre[1] + t.width_m / 2;
    return (normCdf((x1 - x) / sig) - normCdf((x0 - x) / sig)) * (normCdf((y1 - y) / sig) - normCdf((y0 - y) / sig));
  }
  // one shot's mean count in the band (hidden.expected_band_counts)
  function expectedBandCount(sc, s, f, u, b, t) {
    const [lo, hi] = band(sc, s);
    const N = s.photons_per_shot, c = sc.canopy_cover, sigR = s.range_noise_m;
    const sigG = groundSigma(sc, s);
    const pCrown = inBand(sc.crown_base_m + b, sc.canopy_height_m + b, lo, hi);
    const pUnder = inBand(b, sc.understory_height_m + b, lo, hi);
    const pGround = normCdf((hi - b) / sigG) - normCdf((lo - b) / sigG);
    let pTarget = 0, rr = 1;
    if (t) { const ht = t.height_m + b; pTarget = normCdf((hi - ht) / sigR) - normCdf((lo - ht) / sigR); rr = t.reflectance_ratio; }
    const below = N * (1 - c);
    const mu = N * c * pCrown + below * (u * pUnder + (1 - u) * (f * rr * pTarget + (1 - f) * pGround));
    return mu + s.noise_rate_hz * 2 * (hi - lo) / C_LIGHT;
  }
  function clutterSd(sc, s) {
    if (!isFinite(sc.clutter_shape)) return 0;
    const [lo, hi] = band(sc, s);
    const sigG = groundSigma(sc, s);
    const pUnder = inBand(0, sc.understory_height_m, lo, hi);
    const pGround = normCdf(hi / sigG) - normCdf(lo / sigG);
    return Math.abs(s.photons_per_shot * (1 - sc.canopy_cover) * sc.understory_fraction * (pUnder - pGround)) / Math.sqrt(sc.clutter_shape);
  }

  function simulateTile(sc, s, t, rng) {
    const { x, y } = shotPositions(sc, s, rng);
    const n = x.length;
    let centre = null;
    if (t) {
      const half = Math.max(t.length_m, t.width_m) / 2;
      const lo = Math.min(half, sc.tile_m / 2), hi = Math.max(sc.tile_m - half, sc.tile_m / 2);
      centre = [rng.uniform(lo, hi), rng.uniform(lo, hi)];
    }
    const counts = new Float64Array(n), f = new Float64Array(n);
    const expected = expectedBandCount(sc, s, 0, sc.understory_fraction, 0, null);
    const variance = expected + clutterSd(sc, s) ** 2;
    const k = sc.clutter_shape;
    for (let j = 0; j < n; j++) {
      f[j] = t ? targetFraction(x[j], y[j], centre, t, s.footprint_m) : 0;
      const u = isFinite(k) ? Math.min(1, sc.understory_fraction * rng.gamma(k) / k) : sc.understory_fraction;
      const b = sc.prior_dem_error_m > 0 ? rng.normal(0, sc.prior_dem_error_m) : 0;
      counts[j] = rng.poisson(expectedBandCount(sc, s, f[j], u, b, t));
    }
    const tile = { x, y, f, counts, expected, variance, centre, cell_m: cellSize(s) };
    tile.stats = tileStatistics(sc, tile);
    return tile;
  }
  function tileStatistics(sc, tile) {
    const nc = Math.max(1, Math.floor(sc.tile_m / tile.cell_m));
    const cm = sc.tile_m / nc;
    const K = new Float64Array(nc * nc), M = new Float64Array(nc * nc), V = new Float64Array(nc * nc);
    for (let j = 0; j < tile.x.length; j++) {
      const ix = Math.min(nc - 1, Math.max(0, Math.floor(tile.x[j] / cm)));
      const iy = Math.min(nc - 1, Math.max(0, Math.floor(tile.y[j] / cm)));
      const id = iy * nc + ix;
      K[id] += tile.counts[j]; M[id] += tile.expected; V[id] += tile.variance;
    }
    const z = new Float64Array(nc * nc).fill(-Infinity);
    let best = 0, nHot = 0, kS = 0, mS = 0, vS = 0;
    for (let id = 0; id < nc * nc; id++) {
      kS += K[id]; mS += M[id]; vS += V[id];
      if (M[id] > 0) { z[id] = (K[id] - M[id]) / Math.sqrt(V[id] + 1); if (z[id] > 3) nHot++; }
      if (z[id] > z[best]) best = id;
    }
    let second = -Infinity;
    for (let id = 0; id < nc * nc; id++) if (id !== best && z[id] > second) second = z[id];
    return {
      z_max: z[best], z_second: isFinite(second) ? second : 0, n_hot: nHot,
      z_total: (kS - mS) / Math.sqrt(vS + 1), best_cell_centre: [(best % nc + 0.5) * cm, (Math.floor(best / nc) + 0.5) * cm],
      cell_m: cm, nc, z,
    };
  }
  const features = (tile) => [tile.stats.z_max, tile.stats.z_second, tile.stats.n_hot, tile.stats.z_total];
  function located(tile, t, s) {
    if (!tile.centre) return false;
    const [cx, cy] = tile.stats.best_cell_centre;
    const d = Math.hypot(cx - tile.centre[0], cy - tile.centre[1]);
    return d <= tile.stats.cell_m / Math.SQRT2 + s.footprint_m / 2 + Math.hypot(t.length_m, t.width_m) / 2;
  }
  function quantile(arr, q) { // numpy's default (linear) quantile
    const a = Float64Array.from(arr).sort();
    const pos = (a.length - 1) * q, i = Math.floor(pos), fr = pos - i;
    return i + 1 < a.length ? a[i] + fr * (a[i + 1] - a[i]) : a[i];
  }
  function cfarThreshold(sc, s, pFa, rng, nTiles) {
    nTiles = nTiles || Math.floor(Math.max(400, 20 / pFa));
    const zs = [];
    for (let k = 0; k < nTiles; k++) zs.push(simulateTile(sc, s, null, rng).stats.z_max);
    return quantile(zs, 1 - pFa);
  }
  function detectionProbability(sc, s, t, thr, rng, nTiles) {
    nTiles = nTiles || 200;
    let hits = 0;
    for (let k = 0; k < nTiles; k++) {
      const tile = simulateTile(sc, s, t, rng);
      if (tile.stats.z_max > thr && located(tile, t, s)) hits++;
    }
    return hits / nTiles;
  }
  function smallestDetectable(sc, s, o) {
    o = Object.assign({ height_m: 2.5, reflectance_ratio: 1, p_fa: 0.01, p_d: 0.9, sizes: DEFAULT_SIZES, n_tiles: 200 }, o || {});
    const rng = o.rng || makeRng();
    const thr = cfarThreshold(sc, s, o.p_fa, rng);
    const sizes = o.sizes.filter((x) => x <= sc.tile_m / 2);
    const pd = {};
    const ok = (i) => {
      const side = sizes[i];
      if (!(side in pd)) pd[side] = detectionProbability(sc, s, { length_m: side, width_m: side, height_m: o.height_m, reflectance_ratio: o.reflectance_ratio }, thr, rng, o.n_tiles);
      return pd[side] >= o.p_d;
    };
    let lo = 0, hi = sizes.length - 1;
    if (!ok(hi)) return { side: null, threshold: thr, pd };
    while (lo < hi) { const mid = (lo + hi) >> 1; if (ok(mid)) hi = mid; else lo = mid + 1; }
    return { side: sizes[lo], threshold: thr, pd };
  }

  // logistic regression (the "AI" classifier), as hidden.train_logistic
  const sigmoid = (v) => 1 / (1 + Math.exp(-Math.max(-40, Math.min(40, v))));
  function trainLogistic(X, y, o) {
    o = Object.assign({ iters: 800, lr: 0.5, l2: 1e-3 }, o || {});
    const n = X.length, d = X[0].length;
    const mean = new Array(d).fill(0), std = new Array(d).fill(0);
    for (const r of X) r.forEach((v, j) => { mean[j] += v / n; });
    for (const r of X) r.forEach((v, j) => { std[j] += (v - mean[j]) ** 2 / n; });
    for (let j = 0; j < d; j++) std[j] = Math.sqrt(std[j]) + 1e-9;
    const Xs = X.map((r) => r.map((v, j) => (v - mean[j]) / std[j]));
    const w = new Array(d).fill(0);
    let b = 0;
    for (let it = 0; it < o.iters; it++) {
      const gw = new Array(d).fill(0);
      let gb = 0;
      for (let i = 0; i < n; i++) {
        let zz = b;
        for (let j = 0; j < d; j++) zz += Xs[i][j] * w[j];
        const g = sigmoid(zz) - y[i];
        for (let j = 0; j < d; j++) gw[j] += Xs[i][j] * g;
        gb += g;
      }
      for (let j = 0; j < d; j++) w[j] -= o.lr * (gw[j] / n + o.l2 * w[j]);
      b -= o.lr * gb / n;
    }
    return { w, b, mean, std };
  }
  function predictLogistic(m, x) {
    let zz = m.b;
    for (let j = 0; j < x.length; j++) zz += (x[j] - m.mean[j]) / m.std[j] * m.w[j];
    return sigmoid(zz);
  }
  function scores(yTrue, yPred) {
    let tp = 0, tn = 0, fp = 0, fn = 0;
    for (let i = 0; i < yTrue.length; i++) {
      if (yTrue[i] && yPred[i]) tp++; else if (!yTrue[i] && !yPred[i]) tn++; else if (yPred[i]) fp++; else fn++;
    }
    const precision = tp + fp ? tp / (tp + fp) : 0, recall = tp + fn ? tp / (tp + fn) : 0;
    return { accuracy: (tp + tn) / yTrue.length, precision, recall,
      f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0, tp, tn, fp, fn };
  }
  function classifierStudy(sc, s, t, o) {
    o = Object.assign({ p_fa: 0.01, n_train: 400, n_test: 400 }, o || {});
    const rng = o.rng || makeRng();
    const thr = o.threshold !== undefined ? o.threshold : cfarThreshold(sc, s, o.p_fa, rng);
    const make = (n) => {
      const tiles = [], y = [];
      for (let i = 0; i < n; i++) { const has = i % 2 === 0; tiles.push(simulateTile(sc, s, has ? t : null, rng)); y.push(has); }
      return { tiles, y };
    };
    const tr = make(o.n_train), te = make(o.n_test);
    const model = trainLogistic(tr.tiles.map(features), tr.y.map(Number));
    const loc = te.tiles.map((tile) => (tile.centre ? located(tile, t, s) : true));
    const ai = te.tiles.map((tile, i) => predictLogistic(model, features(tile)) >= 0.5 && loc[i]);
    const cfar = te.tiles.map((tile, i) => tile.stats.z_max > thr && loc[i]);
    return { threshold: thr, ai: scores(te.y, ai), cfar: scores(te.y, cfar), model };
  }

  // photons for the cross-section picture only (not used in any statistic)
  function samplePhotons(sc, s, t, centre, x, y, rng, maxPerShot) {
    const sigR = s.range_noise_m, sigG = groundSigma(sc, s);
    const f = t ? targetFraction(x, y, centre, t, s.footprint_m) : 0;
    const c = sc.canopy_cover, u = sc.understory_fraction, rr = t ? t.reflectance_ratio : 1;
    const parts = [
      ['crown', c], ['understory', (1 - c) * u], ['target', (1 - c) * (1 - u) * f * rr], ['ground', (1 - c) * (1 - u) * (1 - f)],
    ];
    const tot = parts.reduce((a, p) => a + p[1], 0);
    const nPh = Math.min(maxPerShot, rng.poisson(s.photons_per_shot * tot));
    const out = [];
    for (let k = 0; k < nPh; k++) {
      let r = rng.random() * tot, kind = 'ground';
      for (const [name, w] of parts) { if (r < w) { kind = name; break; } r -= w; }
      let z;
      if (kind === 'crown') z = rng.uniform(sc.crown_base_m, sc.canopy_height_m) + rng.normal(0, sigR);
      else if (kind === 'understory') z = rng.uniform(0, sc.understory_height_m) + rng.normal(0, sigR);
      else if (kind === 'target') z = t.height_m + rng.normal(0, sigR);
      else z = rng.normal(0, sigG);
      out.push({ z, kind });
    }
    return out;
  }

  // ------------------------------------------------------------ export
  const BHU = {
    C_LIGHT, H_PLANCK, MU_EARTH, R_EARTH_MEAN, R_EARTH_EQ, FLATTENING, J2, OMEGA_EARTH, SECONDS_PER_YEAR, ARCSEC, D2R, R2D,
    makeRng, pageRng, erf, normCdf, lgamma,
    PLATFORM_DEFAULT, HANCOCK_REFERENCE, HANCOCK_TABLE3,
    energyPerShot, groundSpeed, prrSingleTrack, swathWidth, minResolution, overpassesNeeded, overpassesNeededRandom,
    latitudeCircumference, orbitPeriod, passesPerYear, constellation, bestConstellation, table3,
    orbit, groundTrack, sunSynchronousInclination, walker, randomConstellation, latitudeCrossings, latitudeMultiplicity,
    cloudFreeStats, fractionOfTimeInBox,
    REGIONS, areaFraction, dutyFraction, satellitesForLatitude, sizeRegion,
    SENSOR_DEFAULT, SCENE_DEFAULT, photonEnergy, footprintDiameter, signalPhotons, backgroundRate, poissonSf, linkBudget, beamSensitivity,
    rangeFromTime, timeFromRange, geodeticToEcef, localEnuBasis, errorBudget, monteCarloErrors,
    HIDDEN_SCENE, HIDDEN_TARGET, SAMPLING, DEFAULT_SIZES, targetFraction, expectedBandCount, clutterSd, simulateTile,
    tileStatistics, features, located, cfarThreshold, detectionProbability, smallestDetectable,
    trainLogistic, predictLogistic, scores, classifierStudy, samplePhotons, quantile, cellSize, band,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = BHU;
  else root.BHU = BHU;
})(typeof window !== 'undefined' ? window : globalThis);
