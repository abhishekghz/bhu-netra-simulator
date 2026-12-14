# BHU-NETRA simulator

An open, modular simulator for a spaceborne 3D LiDAR constellation. It answers
the project's three research questions: RQ1 (how many satellites), RQ2 (how
accurate each point is) and RQ3 (the smallest hidden target the data reveals).

**Use it in a browser:** open `web/index.html`. The website needs no server
and no install and works offline; to share it, send the `web` folder (or a zip
of it). Its Validation tab runs 30 checks live. Tabs: RQ1, RQ2, RQ3, the
Mission view (region → satellites on a 3D globe → passes over a site → space
LiDAR flag → drone confirmation), Validation, and About.

## Quick start (Python)

```bash
pip install numpy matplotlib pytest
python -m pytest                         # 33 tests
python examples/module_a_results.py      # Table 3 check, overlap study, India sizing
python examples/module_bc_results.py     # link budget, beam sensitivity, geolocation errors
node web/check.js                        # the website's 30 checks, from a terminal
python web/make_reference.py             # refresh the Python values the website is checked against
```

Results (CSV tables and PNG figures) are written to `results/`. MATLAB users:
see `matlab/README.md`.

## Updating and hosting the website

After changing `web/`, run `node web/check.js`. GitHub Pages is free only for
public repositories (or on a paid plan): once a repository holding `web/` is
public, Settings → Pages → Deploy from a branch serves it at a github.io
address. Until then, share the folder: it runs from the file system.

## Modules

| File | Module | What it does |
|---|---|---|
| `bhunetra/hancock.py` | A (analytic) | Hancock et al. (2021) eqs. 2.1–2.13: shot energy → swath → cloud-free overpasses → number of satellites |
| `bhunetra/orbit.py` | A (numerical) | Circular J2-perturbed orbits, ground tracks, Walker and random constellations, and measured coverage of each point on a circle of latitude |
| `bhunetra/regional.py` | A (regional) | Sizing for one region (India) instead of the globe, including a duty-cycle option |
| `bhunetra/linkbudget.py` | B | Photon link budget: signal and sunlight photons, detection probability, false alarms, range precision, canopy and beam sensitivity |
| `bhunetra/geolocation.py` | C (core) | R = c·Δt/2, P = P_sat + R·d̂, WGS84 conversions, error budget and Monte Carlo check |
| `bhunetra/hidden.py` | E | Hidden targets under canopy: Gaussian footprints over a forest tile, CFAR detector, logistic-regression classifier, smallest detectable target |
| `web/` | All | The browser simulator: `core.js` is a port of the Python modules, `checks.js` the validation suite, `app.js` the interface, `usecase.js` the Mission view, `land.js` coastlines (Natural Earth, public domain) |
| `matlab/` | All | Calling the Python package from MATLAB |

## Validation

| Check | Result |
|---|---|
| Hancock et al. Table 3 (20 cells) | **20 / 20 exact** (`results/table3_reproduction.csv`) |
| Hancock: 5 mJ shot, 300 m swath at 30 m, 3 m finest resolution, 2.7 overpasses | reproduced |
| Hancock Table 2: 0.281 fJ = 1505 photons at 1064 nm | reproduced |
| Ground-track time below a latitude vs analytic formula | agrees to < 0.5 % |
| Sun-synchronous inclination at 405 km | 97.0° |
| One satellite's measured coverage vs analytic | agrees to < 0.2 % |
| Deck's worked example: 3.3 ms, 15 cm per ns, 2.4 m per arc-second | reproduced |
| Geolocation error budget vs Monte Carlo (flat and 10° slope) | agrees to < 8 % |

### Two details needed to reproduce Table 3

Neither is stated in the paper. They were found by testing against its table.

1. **One useful pass per orbit.** Eq. 2.10 counts two passes of each latitude
   band per orbit. The table only matches with one, which is what a night-only
   lidar gets. This fits the paper sizing its system for 98 % beam sensitivity
   *by night*.
2. **Shot energy of exactly 5 mJ.** This is GEDI's coverage-beam energy.
   Eq. 2.1 with the paper's own values gives 5.03 mJ, which makes the swath
   297.9 m instead of 299.5 m and shifts several cells by one satellite.

## First results

### 1. Hancock's satellite count is optimistic by about 33 %

The paper assumes swaths never overlap, so every point gets exactly the
average number of looks. On real orbits, simulated here, swaths overlap in
some places and leave gaps in others. The number of looks a point gets
behaves like a random (Poisson) count:

* no overlap (paper): looks needed for an 80 % cloud-free chance = ln(1−p) / ln(c) = **2.69**
* random overlap (real orbits): looks needed = −ln(1−p) / (1−c) = **3.58**, i.e. **×1.33 satellites**

Flown on random constellation geometries, the paper's 12-satellite design
(30 m, every 5 years) gives an average 73 % cloud-free chance at the equator,
not 80 % (`fig_a2_overlap_penalty.png`). The spread of simulated points shows
that orbit geometry matters as well: some constellation layouts share ground
tracks and do clearly worse. Choosing the layout is a design question the
simulator can now answer.

### 2. India alone needs fewer satellites, and far fewer with duty cycling

A new map every year (random-overlap model, 55 % cloud, 80 % cloud-free target):

| Resolution | Globe (no overlap, paper) | Globe (random overlap) | India | India, laser fired only over India at 5× peak power |
|---|---|---|---|---|
| 30 m | 58 | 78 | **51** | **11** |
| 20 m | 131 | 174 | 114 | 23 |
| 10 m | 522 | 693 | 455 | 91 |
| 5 m | 2086 | 2771 | 1818 | 364 |

The full table (6-month, 1, 2 and 5-year refresh, both overlap models) is in
`results/india_regional_sizing.csv`, and the chart in `fig_a3_india_vs_global.png`.

* A single shell inclined at about 38° covers India (8°–37° N) with no polar satellites.
* A satellite at that inclination spends only about **3 %** of its time over
  India. A laser that fires only there can run at a higher peak power on the
  same average power. Swath grows with output power, so the number of
  satellites falls. The gain is capped by what the laser can deliver
  (`peak_power_ratio`, 5× above).
* The India result was checked by flying 51 random satellites for one year:
  the cloud-free chance at 8° N (India's hardest latitude) is 0.81, meeting the target.

### 2b. The whole Earth, or half of it

For a new 30 m map every year (random overlap, 55 % cloud, 80 % target):

| Area | Satellites | With the laser fired only over the area (5× peak power) |
|---|---|---|
| Whole Earth | 78 | 78 |
| Northern hemisphere (half the Earth) | 78 | 39 |
| 30°S–30°N band (also half the Earth's area) | 44 | 29 |
| India (study box, 1.9 % of the Earth) | 51 | 11 |

A hemisphere needs as many satellites as the whole Earth, because every orbit
passes over both halves. The saving comes only from firing the laser over the
chosen half. A band around the equator is cheaper because inclined orbits
spend all their time over it.

### 3. Pointing knowledge dominates the error budget

From 500 km, 1 arc-second of pointing error moves each point **2.4 m**
sideways. On flat ground the height error is only about 0.16 m, mostly from
the 1 ns timing. On a 30° slope that sideways error becomes **1.4 m** of
height error (`fig_c1_geolocation_error_vs_slope.png`).

### 4. Hidden targets: shot spacing sets the smallest target (RQ3)

Default scene: 70 % canopy, 15 m trees, uneven understory, a 2.5 m tall target,
1 500 signal photons per shot, 1 % false alarms per 60 m tile, 90 % detection
wanted.

* A 10 m footprint at 10 m spacing reveals square targets of about **8 m**
  (a 6 × 2.5 m vehicle is found about 20 % of the time).
* Across designs (website heatmap), the smallest target is close to the shot
  spacing: about 2–4 m at 2 m spacing, 15–20 m at 20 m spacing. A larger
  footprint helps a little at coarse spacing, because it fills the gaps.
* A trained classifier (logistic regression on four point-cloud features)
  beats the threshold detector on F1 for marginal targets.

These are model results with stated assumptions (see `bhunetra/hidden.py`),
not measurements; they show which design choices matter.

## Assumptions and limits (read before quoting numbers)

* **Cloud:** a single cloud fraction (55 %, the global land mean from the
  paper) is used everywhere. India's cloud varies strongly with season
  (monsoon versus pre-monsoon). The next step is an India cloud map by month
  (for example from CALIPSO, as Hancock et al. did globally).
* **Region:** India is modelled as a latitude/longitude box (8.0–37.1° N,
  68.1–97.4° E). It includes some neighbouring land and sea, which makes the
  duty-cycle estimate conservative. It is a study box, not a boundary.
* **Duty cycling:** this assumes the satellite can store energy and the laser
  can be run at up to 5× its average power over the target. That is a design
  assumption to test (thermal limits, laser lifetime), not a proven capability.
* **Orbits:** circular, secular J2 only, spherical Earth for ground tracks.
  "One useful pass per orbit" is used as a proxy for night-only operation.
  No drag or station-keeping.
* **Link budget:** an idealised photon-counting model with Poisson statistics
  and no link margin. Its beam sensitivity (99.9 % night, 99.3 % day at 5 mJ)
  is higher than GEDI's published 98 % / 96 %, which come from analogue
  waveform detection with margins. Treat it as an upper bound until
  waveform and canopy-structure effects are added.

## Next steps (Phase 0 work plan)

1. India cloud climatology by month, giving the seasonal (pre-monsoon) mapping window.
2. Constellation layout optimisation: avoid shared ground tracks (the spread in `fig_a2`).
3. Module C: simulated point clouds over a real DEM tile (e.g. SRTM over a Ganga basin district) → bare-earth DEM and error map.
4. Module D: flood-model demonstration on that DEM.

## Reference

S. Hancock, C. McGrath, C. Lowe, I. Davenport, I. Woodhouse, *Requirements for a
global lidar system: spaceborne lidar with wall-to-wall coverage*, Royal Society
Open Science 8:211166 (2021). The PDF is in the repository root.
