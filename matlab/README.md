# BHU-NETRA toolbox for MATLAB

A native MATLAB package (`+bhunetra`) with the same models as the web
simulator, the orbit simulation, and the Workbench running inside MATLAB.
No other toolboxes are needed. The numerics also run in GNU Octave 8.

## Install

Either install the packaged toolbox (double-click `BHU-NETRA-1.0.0.mltbx`,
or `matlab.addons.install('BHU-NETRA-1.0.0.mltbx')`), or add the folder:

```matlab
addpath('matlab/toolbox')          % from the top of this repository
```

## Quick start

```matlab
sc  = bhunetra.indiaWatch();       % 24 L-band radar satellites, five sites across India
res = bhunetra.simulate(sc, 2);    % fly two days
bhunetra.report(res)               % looks, revisit and time to find: flown vs formula
bhunetra.plotSimulation(res)       % tracks, sites, ground stations, links
```

```
India: radar watch over five sites, 2 days flown
Site                          Looks Rev flown  Rev form  Found First (h) Find form    24 h
Kosi floodplain, Darbhanga       41     1.17h     1.14h     22       2.1     2.19h  100.0%
...
```

`bhunetra.borderWatch()` watches seven points along the land frontier from
the Rann of Kutch to Tawang. Both take settings by name, for example
`bhunetra.indiaWatch('N', 48, 'band', 'P', 'eta', 35)`.

## Your data and your model

```matlab
P     = bhunetra.readPoints('tile.las');            % LAS or text x y z [class]
net   = importNetworkFromONNX('model.onnx');        % or load a .mat network, or a function handle
dets  = bhunetra.detect(P, net, 'chip', 16, 'threshold', 0.5);
ev    = bhunetra.evaluate(dets, truth, area_m2);    % P_d, false alarms per km^2, ROC
sats  = bhunetra.readTLE('satellites.tle');         % real satellites
sc    = bhunetra.radarScenario('My mission', sites, 'india', o, sats);
sc.pdRadar = ev.pd;                                 % what one look achieves on your data
res   = bhunetra.simulate(sc, 2);
```

`detect` reads `model.json` next to `model.onnx` if there is one (the same
spec the Python code uses: channels, cell size, window, threshold). The model
sees windows of `chip x chip x channels x N`; channel 1 is the vehicle layer
(highest return 0.25 to 4 m above the ground), then surface height, point
density and the share of returns under the crown. See `examples/dataDemo.m`.

## Workbench in MATLAB

```matlab
bhunetra.workbench
```

opens the Workbench in a MATLAB window (R2019b or later). Build a design or
load an example, then press **Send to MATLAB**: `bhuDesign`, `bhuResults` and
`bhuScenario` appear in the workspace, and

```matlab
res = bhunetra.simulate(bhuScenario, 2);
```

flies it.

## Functions

`help bhunetra` lists them. Orbit and geometry (`orbitPeriod`, `slantRange`,
`groundDistance`, ...), coverage (`swathWidth`, `overpassesNeeded`,
`satellitesForLatitude`, `looksPerSecond`, `revisitHours`), radar and detection
(`sar`, `foliageLoss`, `targetToClutter`, `detectionCfar`, `radarDetection`,
`timeToFind`, `fuse`), and simulation (`simulate`, `predict`, `report`,
`plotSimulation`). Examples are in `toolbox/examples`.

## Tests

```matlab
results = runtests('matlab/tests/toolboxTests.m')
```

Expected values come from the web simulator, so the two stay in step.
In Octave: `cd matlab/tests; toolboxTests`.

## Build the .mltbx

```matlab
cd matlab
buildToolbox('1.0.0')              % needs R2023a or later
```

writes `matlab/build/BHU-NETRA-1.0.0.mltbx`, with the Workbench pages copied in.

## Python route

`python/bhunetra_demo.m` calls the Python package from MATLAB through
`pyenv`, for the parts not ported (terrain, flood, drone recognition).
