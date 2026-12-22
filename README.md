# GAGANAKSH simulator

Developed by **Abhishek Gautam**.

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

Examples: *India: radar watch over five sites* · *India: border watch* ·
*Map a region* · *Satellite to point distance* · *Radar + LiDAR: hidden
vehicle* · *Formula from a paper*. For each site the side panel gives the
revisit flown and from the formula, the expected time to find a hidden target,
and the chance of finding it within 24 hours.

![India](results/screenshots/simulate_india.png)

## Your data and your model

Drop files on the board, or use **Open**:

* **Satellites from TLE**: real satellites (CelesTrak, Space-Track) fly on their own orbits.
* **LiDAR points**: LAS or text `x y z`; shown from above with point count and density.
* **Detector results**: what your trained model scored on your data (P_d,
  false alarms per km², ROC). Its P_d replaces the radar model in the simulation.

The command bar above the board runs commands: `help`, `scenario border`,
`set s.N 48`, `run 2`, `dist 550 40`, `revisit 24 550 45 26 30`, `need 1 26`,
`find 1.14 52`.

![Data](results/screenshots/workbench_data.png)

Your model runs in Python (ONNX, TorchScript, Keras, or a `predict` function)
or in MATLAB (any trained network):

```bash
pip install numpy scipy onnxruntime
python -m bhunetra demo demo_data                       # sample LAS, targets, TLE, sites
python -m bhunetra detect demo_data/points.las --model my_cnn.onnx --truth demo_data/truth.csv --json results.json
python -m bhunetra mission demo_data/points.las --model my_cnn.onnx --truth demo_data/truth.csv \
       --tle demo_data/satellites.tle --sites demo_data/sites.csv --days 2
```

`model.json` next to the model says what it expects (channels, cell size,
window, threshold); see [examples/models](examples/models/README.md) and
[SIMULATOR.md](SIMULATOR.md#your-data-your-model-and-commands).

## MATLAB

`matlab/toolbox` is a native package: the formulas, the orbit simulation, TLE
and LAS readers, your network on the data, and the Workbench in a MATLAB window
(`bhunetra.workbench`, with a *Send to MATLAB* button).

```matlab
addpath('matlab/toolbox')
res = bhunetra.simulate(bhunetra.indiaWatch(), 2);
bhunetra.report(res); bhunetra.plotSimulation(res)
```

Install as a toolbox: `buildToolbox` in `matlab/` (R2023a or later) writes
`BHU-NETRA-1.0.0.mltbx`. See [matlab/README.md](matlab/README.md).

## Other tabs

Constellation · Accuracy · Hidden targets · Terrain · Flood · Drone ·
Mission · Validation (64 checks, run live) · About

## Python

```bash
pip install numpy scipy matplotlib pytest
python -m pytest           # 56 tests
node web/check.js          # the website's 64 checks
```

Method and assumptions:
[SIMULATOR.md](SIMULATOR.md). Key numbers: [RESULTS.md](RESULTS.md).

Abhishek Gautam and Arti · AcSIR Societal Programme 2026 · CSIR–CSIO

To cite it, see [CITATION.cff](CITATION.cff). Contributions are welcome: see
[CONTRIBUTING.md](CONTRIBUTING.md).

Coastlines: Natural Earth (public domain); no national borders drawn. Sites:
Copernicus GLO-30 DEM (© DLR e.V. 2010-2014 and © Airbus Defence and Space
GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA),
Meta and WRI Global Canopy Height (CC BY 4.0), ESA WorldCover 2021 (CC BY 4.0).
Code: MIT License.
