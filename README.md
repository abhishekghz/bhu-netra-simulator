# BHU-NETRA simulator

Simulator for a spaceborne 3D LiDAR and radar constellation: mapping terrain
and finding objects hidden under trees.

**Open it:** https://abhishekghz.github.io/bhu-netra-simulator/web/
(or download the repository and open `web/index.html`; works offline).

![Workbench](results/screenshots/workbench_radar.png)

## Workbench

1. Pick a block from the toolbox (satellite, region, ground point, LiDAR,
   radar, cloud, distance, revisit, detection, formula, display, sweep plot).
2. Drag from an output ● to an input ● to wire blocks together.
3. Click a block to change its values and see the equations it uses.

A **Formula** block takes any expression, or one from the library (Hancock
et al. 2021, Degnan 2002, Weissberger 1982, orbit and radar equations). Every
variable becomes an input that can be wired. A **Region** block is drawn on a
map. **Save** and **Open** keep a design as a JSON file. Zoom the board with
− / + / Fit or Ctrl + mouse wheel.

## Simulate

Press **▶ Simulate** to fly the design: satellites move over a turning Earth
(map or globe, real time up to 10 days a second), signals are drawn when a site
comes into reach, data goes down to the ground station, and a region fills in
as the swaths cross it. The side panel logs every look (distance, elevation,
round trip, found or not) and compares the revisit flown with the formula.

![Simulate](results/screenshots/simulate_map.png)

Examples: *Map a region* · *Satellite to point distance* · *Radar + LiDAR:
hidden vehicle* · *Formula from a paper*.

## Other tabs

Constellation · Accuracy · Hidden targets · Terrain · Flood · Drone ·
Mission · Validation (60 checks, run live) · About

## Python

```bash
pip install numpy scipy matplotlib pytest
python -m pytest           # 47 tests
node web/check.js          # the website's checks
```

MATLAB: see `matlab/README.md`. Method and assumptions:
[SIMULATOR.md](SIMULATOR.md). Key numbers: [RESULTS.md](RESULTS.md).

Abhishek Gautam and Arti · AcSIR Societal Programme 2026 · CSIR–CSIO

Coastlines: Natural Earth (public domain); no national borders drawn. Sites:
Copernicus GLO-30 DEM (© DLR e.V. 2010-2014 and © Airbus Defence and Space
GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA),
Meta and WRI Global Canopy Height (CC BY 4.0), ESA WorldCover 2021 (CC BY 4.0).
Code: MIT License.
