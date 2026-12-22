# BHU-NETRA simulator

An open, modular simulator for a spaceborne 3D LiDAR constellation. It answers
the project's three research questions: RQ1 (how many satellites), RQ2 (how
accurate each point is) and RQ3 (the smallest hidden target the data reveals),
and runs the applications: a terrain map of a real site, flood maps from it, and
drone recognition of what is hidden under trees.

**Use it in a browser:** open `web/index.html`. The website needs no server
and no install and works offline; to share it, send the `web` folder (or a zip
of it). Its Validation tab runs 64 checks live.

The first tab is the **Workbench**: pick blocks from a toolbox (satellite,
region, ground point, LiDAR, radar, cloud, revisit, distance, detection,
formula, display, sweep plot), join them with wires and read the results.
A Formula block takes any expression or one from the formula library
(Hancock et al. 2021, Degnan 2002, Weissberger 1982, radar and orbit
equations); each variable of the formula becomes an input that can be wired.
Examples: mapping a region, satellite-to-point distance, radar + LiDAR for a
hidden vehicle, a formula from a paper. Designs can be saved and opened as
JSON files. The board zooms with the − / + / Fit buttons or Ctrl + mouse wheel.

**Simulate** flies the design. The satellites of the board (or the
constellation from "Satellites to map a region") move on their orbits over a
turning Earth, on a map or a globe, at real time up to 10 days a second. When
a site comes within the sensor's reach the radar signal or laser pulse is
drawn and logged with its distance, elevation and round trip; looks blocked by
cloud and targets found are marked; the data goes down when the satellite next
sees a ground station. A region fills in as the swaths cross it. For each site
the side panel puts the revisit flown next to the revisit formula, and gives
the expected time to find a hidden target and the chance of finding it within
24 hours.

Two examples cover India: **India: radar watch over five sites** (24 L-band
radar satellites, sites from the Western Ghats to Leh, ground stations at
Bengaluru and Lucknow) and **India: border watch** (36 satellites, seven points
from the Rann of Kutch to Tawang). The other tabs: Constellation, Accuracy, Hidden targets, Terrain,
Flood, Drone, Mission, Validation, About.

## Quick start (Python)

```bash
pip install numpy scipy matplotlib pytest
python -m pytest                         # 56 tests
python examples/module_a_results.py      # Table 3 check, overlap study, India sizing
python examples/module_bc_results.py     # link budget, beam sensitivity, geolocation errors
node web/check.js                        # the website's 64 checks, from a terminal
python web/make_reference.py             # refresh the Python values the website is checked against
python tools/make_sites.py               # rebuild web/sites.js from open data (needs rasterio, pyproj)
```

Results (CSV tables and PNG figures) are written to `results/`.

MATLAB: `matlab/toolbox` is a native package with the same models, the orbit
simulation and the Workbench in a MATLAB window (`bhunetra.workbench`); see
`matlab/README.md`.

## Your data, your model, and commands

The simulator takes outside data and a trained model, measures how well the
model finds hidden targets on that data, and flies the constellation with that
result:

```
LiDAR tile / radar image ──► your model ──► P_d, false alarms per km² (scored on known targets)
TLE of real satellites, or a designed constellation ──► flight over the sites ──► looks, revisit, time to find
```

| Input | Formats |
|---|---|
| LiDAR points | LAS 1.0–1.4 (uncompressed), LAZ with `laspy`, text `x y z [class]`, `.npy` |
| Images (radar or optical chips) | `.npy`, PNG, JPEG, TIFF (`--pixel` gives the size in m) |
| Satellites | two-line elements (TLE) from CelesTrak or Space-Track |
| Known targets | CSV `x, y [, class]` in the same coordinates as the data |
| Sites | CSV `name, lat, lon` |
| Model | ONNX (`onnxruntime`), TorchScript `.pt` (`torch`), Keras `.keras`/`.h5` (`tensorflow`), a `.py` file with `predict(x)`, or `baseline` |

How a model wants its input is written once in `model.json` next to it:

```json
{ "channels": ["hag"], "cell": 0.5, "chip": 16, "stride": 2, "layout": "NCHW",
  "output": "score", "threshold": 0.5, "min_gap": 4.0, "scale": [], "offset": [] }
```

`channels` picks from `hag` (highest return 0.25 to 4 m above the ground, the
layer where vehicles sit), `dsm` (highest return above ground), `density`
(returns per m²) and `under` (share of returns under the crown); `output` is
`score` (one number per window), `logits2` (two classes) or `heatmap`. The
model sees windows of `chip × chip`; `examples/models/hag_cnn.onnx` is a small
hand-set convolution network that shows the format (it is not trained).

```bash
python -m bhunetra demo demo_data                                   # sample LAS, targets, TLE, sites
python -m bhunetra detect demo_data/points.las --model my_cnn.onnx --truth demo_data/truth.csv --json results.json
python -m bhunetra mission demo_data/points.las --model my_cnn.onnx --truth demo_data/truth.csv \
       --tle demo_data/satellites.tle --sites demo_data/sites.csv --days 2
python -m bhunetra simulate border --days 2 --N 48 --band P         # examples: india, border
python -m bhunetra distance --h 550 --el 40                         # 812.07 km
python -m bhunetra revisit --lat 26 --hours 1                       # 28 satellites
```

`mission` runs the model, scores it, then flies the satellites with the P_d it
measured and prints how many satellites a 24-hour find would need.

In the browser, the Workbench has three data blocks: **Satellites from TLE**,
**LiDAR points (file)** and **Detector results** (the `results.json` above;
its P_d replaces the radar model in the simulation, and a false-alarm limit
picks the operating point on its curve). Files can also be dropped on the board.
The command bar above the board runs the same kind of commands: `help`,
`scenario border`, `set s.N 48`, `run 2`, `dist 550 40`, `revisit 24 550 45 26 30`,
`need 1 26`, `find 1.14 52`.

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
| `bhunetra/terrain.py` | C, D | Real sites, slope-based ground filter, depression filling (priority-flood), height above the nearest river, flood maps |
| `bhunetra/radar.py` | Radar | Viewing geometry (slant range, look and incidence angles, reach), revisit vs number of satellites, stripmap SAR (resolution, swath, NESZ), foliage loss, CFAR detection, fusion of sensors |
| `bhunetra/data.py` | Data | Readers for LAS / text point clouds, images, TLE and target lists; LAS and TLE writers |
| `bhunetra/detector.py` | Data | Points to image channels, the model slot (ONNX, TorchScript, Keras, Python), detections, scoring and ROC |
| `bhunetra/mission.py` | Simulate | Orbits over a rotating Earth (designed or from TLE), looks, finds, downlinks; same model as `web/simulate.js` |
| `bhunetra/__main__.py` | All | Command line: `python -m bhunetra simulate / detect / mission / distance / revisit / demo` |
| `bhunetra/drone.py` | Tier 2 | Drone LiDAR over forest plots with hidden objects; ground removal, grouping, shape features, softmax classifier |
| `tools/make_sites.py` | C, D | Builds `web/sites.js` from Copernicus GLO-30, the Meta/WRI canopy height map and ESA WorldCover |
| `web/` | All | The browser simulator: `core.js` is a port of the Python modules, `terrain.js` and `drone.js` the Terrain, Flood and Drone code, `radar.js` the radar and revisit model, `workbench.js` the block editor and formula library, `simulate.js` the mission simulation (orbits, looks, downlinks), `data.js` the TLE and point-cloud readers, `checks.js` the validation suite, `app.js` the interface, `ui_terrain.js` and `ui_drone.js` the new tabs, `usecase.js` the Mission view, `sites.js` the real sites, `land.js` coastlines (Natural Earth, public domain) |
| `matlab/` | All | MATLAB toolbox (`+bhunetra`): formulas, orbit simulation, Workbench, tests, `.mltbx` build |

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
| Flood fill of a closed bowl; height above the river on a V-shaped valley | exact; within 2 % |
| Ground filter on sloping ground with 30 % trees | over 99 % right |
| Flood area on 3 real sites, browser vs Python | within 0.5 % |
| Drone: 5 × 2 × 2 m box measured from its points | within 15 % |
| C-band SAR (Sentinel-1-like): resolution, swath, NESZ | about 5 m, about 200 km, −27 dB |
| Radar detection formula vs random trials; revisit formula vs flown orbits | within 5 %; within 10 % |
| Workbench: formula library vs simulator, example design vs Constellation tab | identical |
| Simulation: ground track, distance at every look vs slant-range formula | exact |
| Simulation: revisit flown for 20 days vs revisit formula; region mapped in a year | within 10 %; above 80 % |
| India example: revisit flown at five sites from 14° to 34° N vs formula | within 4 % |
| India and border examples: time to find a vehicle under trees, flown vs formula | within 5 %; found at every site in a day |
| MATLAB toolbox vs web simulator: formulas and simulation | same to 1e-9 (`matlab/tests`) |
| A Walker constellation written as TLE and read back, flown 1 day | same looks as the design, in Python and in the browser |
| LAS written and read back; Python and browser TLE readers on one file | to the millimetre; same orbits |
| Detector slot: ONNX example and a Python model on simulated plots | vehicles found ≥ 50 %; baseline ≥ 60 % |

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

### 5. Mapping season and orbit layout

* Mapping India only in the dry season (Nov to Mar, about 25 % cloud) needs
  **73** satellites for a yearly 30 m map, against 51 all year at 55 % cloud:
  clearer skies do not make up for having only 5 months. Monsoon only: 273.
* Flown with evenly spaced orbit planes instead of random ones, the same 51
  satellites give an **88 %** cloud-free chance instead of 79 %, so a planned
  layout could save satellites.

### 6. Terrain map of a real site (Module C)

Three 6 km sites (Kosi floodplain near Darbhanga, Ghaghara near Bahraich,
Brahmaputra at Majuli). Laser from RQ2, one shot every 30 m, 80 % cloud-free
(website defaults):

| Site | LiDAR terrain, where measured | with cloud gaps filled | today's free DEM (GLO-30) | flood map match, LiDAR / free DEM (river up 2 m) |
|---|---|---|---|---|
| Kosi | ± 0.36 m | ± 0.51 m | ± 2.67 m | 0.90 / 0.63 |
| Ghaghara | ± 0.32 m | ± 0.72 m | ± 2.00 m | 0.85 / 0.59 |
| Majuli | ± 0.29 m | ± 0.78 m | ± 1.85 m | 0.84 / 0.59 |

Real data check: Copernicus GLO-30 sits 2.5 to 4.9 m above the ground under
trees whose mean height is 6.7 to 8.5 m (Meta/WRI 1 m canopy map), so the free
DEM maps tree tops, not the ground. The LiDAR finds the ground under trees.

### 7. Floods (Module D)

The match is the overlap of the flooded areas (1 = perfect). On the Kosi site
a model trained on past floods lifts the free DEM from 0.63 to 0.81, but it
cannot see what the DEM does not hold; the LiDAR terrain stays at 0.90.

### 8. Drone recognition (Tier 2)

Drone LiDAR at 50 points per m², 60 % tree cover, half the vehicles under
camouflage nets: about 85 to 90 % of the objects are found and about 94 % of those are
named correctly. Vehicles are always found; people under dense crowns are
the ones missed.

### 9. More satellites, radar, and hidden targets

A single LEO LiDAR sees a given site rarely: with a 300 m swath one satellite
passes over a point at 22° N about once in years. Pointing helps, and radar
helps more. Radar works at night and through cloud, and a radar that can look
30° to either side reaches a 645 km wide strip. Twelve such satellites at
550 km revisit a site at 26° N about every 2.3 hours (Workbench example
"Radar + LiDAR"). An L- or P-band radar loses less signal in tree crowns than
C band (about 12 and 9 dB against 18 dB through a 10 m crown), and comparing
each pass with the last one (change detection) cancels most of the forest
clutter. The radar cues the place and time; the space LiDAR and then a drone
LiDAR confirm and measure what is there. Combining the sensors raises the
chance of finding the target above that of any one of them.

Over India, 24 L-band radar satellites at 550 km and 45° (pointing up to 30°)
revisit each of five sites every 0.9 to 1.4 hours; one look finds a vehicle
under 10 m of crown about half the time (change detection), so a find is
expected within 1.7 to 2.6 hours. Flown for 20 days, the revisit agrees with
the formula to within 4 % at every site.

## Assumptions and limits (read before quoting numbers)

* **Cloud:** a single cloud fraction (55 %, the global land mean from the
  paper) is used everywhere, or a season: about 25 % (Nov to Mar) or 75 %
  (Jun to Sep) over India, approximate values.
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

* **Terrain and flood:** the true ground is GLO-30 with trees and buildings
  taken out, smoothed to 10 m; floods use height above the nearest river, with
  no flow speed or rainfall.
* **Drone:** simple shapes and round crowns; a real point cloud has more clutter.
* **Radar:** stripmap SAR on a spherical Earth, a Swerling 1 target in
  exponential forest clutter, foliage loss from Weissberger's empirical model,
  change detection as clutter reduced by 2(1 − coherence). Revisit assumes
  satellites spread at random in their orbits.
* **Random numbers:** every run draws new random numbers; results that come
  from Monte Carlo vary slightly from run to run, and the checks allow for it.

## Next steps

1. Check the terrain model against ICESat-2 ground heights over the sites (needs a free NASA Earthdata login).
2. India cloud by month from satellite records, in place of the two season values.
3. Train the drone classifier on real drone LiDAR when available.

## Reference

S. Hancock, C. McGrath, C. Lowe, I. Davenport, I. Woodhouse, *Requirements for a
global lidar system: spaceborne lidar with wall-to-wall coverage*, Royal Society
Open Science 8:211166 (2021).
