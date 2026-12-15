# BHU-NETRA simulator

Simulator for a spaceborne 3D LiDAR constellation that maps terrain and looks
for objects hidden under trees. It answers three research questions:

- **RQ1:** how many satellites a map needs.
- **RQ2:** how accurate each height is.
- **RQ3:** the smallest hidden target the data reveals.

It also runs the applications on real places: a **terrain map**, **flood
maps** and **drone recognition** of objects under trees, and follows one design
end to end in a **Mission view**. This is a model
study by Abhishek Gautam and Arti (AcSIR Societal Programme 2026, CSIR–CSIO).
It is not a flight design.

**Results at a glance:** [RESULTS.md](RESULTS.md) has every key number and a
screenshot of each step. **Method, validation and assumptions:**
[SIMULATOR.md](SIMULATOR.md).

## How to test it

### 1. In a browser (no install, works offline)

Download the repository (**Code → Download ZIP**), unzip it, and open
`web/index.html` in Chrome, Edge, Firefox or Safari. Nothing is uploaded and
no server is needed.

- **RQ1 Constellation:** choose a region (whole Earth, a hemisphere, the
  30°S–30°N band, India, a river basin or a custom box), a map resolution and
  a refresh period. You get the number of satellites, the orbit inclination
  and the cost. Choose to map all year, in the dry season or in the monsoon.
  *Fly the constellation* checks the answer by flying random or evenly spaced
  orbits.
- **RQ2 Accuracy:** a photon link budget and a geolocation error budget,
  checked by Monte Carlo.
- **RQ3 Hidden targets:** Monte Carlo laser shots over a forest tile with a
  hidden vehicle, tent, camouflage net or person. A CFAR detector and a
  trained classifier look for it.
- **Terrain:** laser shots over a real 6 km site (Kosi, Ghaghara or
  Brahmaputra floodplain), the ground found under the trees, and the terrain
  model compared with the truth and with today's free DEM.
- **Flood:** the river rises; see the flood spread on each terrain model, by
  physics or by a model trained on past floods. Press *Play*.
- **Drone:** a drone LiDAR scans forest plots with hidden vehicles (some under
  camouflage nets), tents, people and bushes. Tick *Hide the trees* to see under
  them. A trained classifier names each object.
- **Mission view:** one design followed end to end:
  1. Choose a region and see how many satellites it takes.
  2. See their orbits on a 3D globe you can drag, or as ground tracks on a
     flat map. Press *Play* to watch them move.
  3. Pick a site. See when the satellites pass over it, with the laser
     pointed straight down or steered off nadir, and with clouds.
  4. See whether the space LiDAR flags the hidden object at that site, and the
     chance of a flag within one mapping cycle or within 30 days.
  5. See a drone LiDAR over the flagged spot measure the object's outline and
     height.
  6. Identification: the team's published CNN result.

  Below these are the map filling in through clouds and a summary you can copy.
- **Validation:** 39 checks run live in the page: published values from
  Hancock et al. (2021), physics, real data, and agreement with the Python
  package.

Inputs are kept in the browser between visits. *Reset* on each tab restores
the defaults.

### 2. From a terminal (Node.js): the same 39 checks

```bash
node web/check.js
```

### 3. The Python package (the reference implementation)

```bash
pip install numpy scipy matplotlib pytest
python -m pytest                       # 42 tests
python examples/module_a_results.py    # Table 3 check, overlap study, regional sizing
python examples/module_bc_results.py   # link budget, beam sensitivity, geolocation
```

Tables and figures are written to `results/`.

### 4. MATLAB

`matlab/bhunetra_demo.m` calls the Python package from MATLAB R2022a or later.
See `matlab/README.md`.

## Making changes

The website is plain HTML and JavaScript with no build step. Edit a file,
reload `web/index.html` in the browser, and the change shows at once.

| To change | Edit |
|---|---|
| Default inputs, input ranges, presets (laser, orbit, canopy, target) | `web/app.js`: the `FORMS` list near the top and `PRESETS` below it |
| Physics and formulas (orbits, link budget, geolocation, hidden targets) | `bhunetra/*.py` (reference) and the same function in `web/core.js` |
| Terrain and Flood tabs | `web/terrain.js` (method), `web/ui_terrain.js` (display); `bhunetra/terrain.py` |
| Drone tab: objects, trees, classifier | `web/drone.js` (method), `web/ui_drone.js` (display); `bhunetra/drone.py` |
| The real sites | `tools/make_sites.py` rebuilds `web/sites.js` from open data |
| Mission view: sites, hidden objects, drone settings | `web/usecase.js`: `SITES`, `OBJECTS`, `UAV` |
| Regions (India, basins, hemispheres) | `REGIONS` in `web/core.js` and `bhunetra/regional.py` |
| Page text, tabs and layout | `web/index.html` |

After changing a formula, keep the website and the Python package in step:

```bash
python -m pytest                 # Python tests
python web/make_reference.py     # refresh the Python values the website is checked against
node web/check.js                # website checks; all should pass
```

To edit on GitHub without installing anything: open a file, click the pencil
icon, change it, and press **Commit changes**. If GitHub Pages is on, the web
page updates by itself a minute or two later.

## Making it a web page

GitHub Pages is free for public repositories. Turn it on under **Settings →
Pages → Deploy from a branch**, branch `main`, folder `/ (root)`. The
simulator is then at `https://abhishekghz.github.io/bhu-netra-simulator/web/`,
and every push to `main` updates it.

## Contents

| Folder | What it holds |
|---|---|
| `web/` | The browser simulator (open `index.html`) |
| `bhunetra/` | Python package: orbits and constellation sizing (A), link budget (B), geolocation (C), terrain and flood (C, D), hidden targets (E), drone recognition |
| `tests/` | 42 Python tests |
| `tools/` | Builds the real sites from open data |
| `examples/` | Scripts that write the tables and figures in `results/` |
| `results/` | CSV tables, figures, and screenshots of each step of the Mission view |
| `matlab/` | Calling the Python package from MATLAB |

Coastlines: Natural Earth 1:110m (public domain). National borders are not
drawn. Sites: Copernicus GLO-30 DEM (© DLR e.V. 2010-2014 and © Airbus Defence
and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and
ESA), Meta and WRI Global Canopy Height (CC BY 4.0), ESA WorldCover 2021
(CC BY 4.0). Code: MIT License.
