% Tests for the BHU-NETRA toolbox. In MATLAB: runtests('toolboxTests').
% Each section is one test. The expected values come from the web
% simulator (web/core.js and web/radar.js), so both stay in step.

here = fileparts(mfilename('fullpath'));
addpath(fullfile(here, '..', 'toolbox'));
near = @(a, b, tol) abs(a - b) <= tol*max(1, abs(b));

%% Orbit period and ground speed
assert(near(bhunetra.orbitPeriod(550e3), 5730.13026491, 1e-9));
assert(near(bhunetra.groundSpeed(405e3), 7211.34305753, 1e-9));
assert(near(bhunetra.latitudeCircumference(26), 35965324.0826, 1e-9));

%% Viewing geometry
assert(near(bhunetra.slantRange(550e3, 40), 812066.373985, 1e-9));
assert(near(bhunetra.offNadirFromElevation(550e3, 40), 44.8431346823, 1e-9));
assert(near(bhunetra.groundDistance(550e3, 30), 322388.561613, 1e-9));
% elevation and off-nadir are inverses of each other
assert(near(bhunetra.offNadirFromElevation(550e3, bhunetra.elevationFromOffNadir(550e3, 25)), 25, 1e-9));
% straight down: distance equals altitude
assert(near(bhunetra.slantRange(550e3, 90), 550e3, 1e-9));

%% Space LiDAR sizing (Hancock et al. 2021)
assert(near(bhunetra.energyPerShot(bhunetra.platform()), 0.00502775088668, 1e-9));
W = bhunetra.swathWidth(bhunetra.platform('shot_energy_j', 5e-3), 30);
assert(near(W, 299.528116021, 1e-9));
n = bhunetra.overpassesNeeded(0.8, 0.55);
assert(near(n, 2.69210154340, 1e-9));
assert(near(bhunetra.overpassesNeeded(0.8, 0.55, 'random'), 3.57652869430, 1e-9));
assert(near(bhunetra.satellitesForLatitude(0, 90, W, 1, n, 405e3, 1), 63.3910365944, 1e-9));

%% Revisit and time to find
w = 2*bhunetra.groundDistance(550e3, 30);
assert(near(bhunetra.looksPerSecond(550e3, 45, 26.15, w, 2), 1.01709595281e-5, 1e-9));
assert(near(bhunetra.revisitHours(24, 550e3, 45, 26.15, w, 2), 1.13795301634, 1e-9));
assert(bhunetra.looksPerSecond(550e3, 45, 50, w, 2) == 0);   % never reached above the inclination
[tf, p] = bhunetra.timeToFind(2, 0.5, 24);
assert(near(tf, 4, 1e-12) && near(p, 1 - exp(-6), 1e-12));

%% Radar through trees
s = bhunetra.sar(bhunetra.sarBand('L'), 550e3);
assert(near(s.nesz_db, -29.4241146812, 1e-9));
assert(near(s.swath_m, 63939.3611138, 1e-9));
assert(near(s.ground_res_m, 3.26670125157, 1e-9));
assert(near(bhunetra.foliageLoss(1.257, 10, 35), 11.7243617214, 1e-9));
assert(near(bhunetra.foliageLoss(1.257, 20), 8.26168243232, 1e-9));
assert(near(bhunetra.radarDetection(), 0.518725987992, 1e-9));
assert(near(bhunetra.fuse([0.5 0.5]), 0.75, 1e-12));

%% Simulation: ground track and distances
sc = bhunetra.indiaWatch('N', 1, 'inc', 45);
res = bhunetra.simulate(sc, 0.2);
assert(abs(max(res.track.lat(:)) - 45) < 0.05);               % highest latitude = inclination
looks = res.events(strcmp({res.events.kind}, 'look'));
for e = looks'
    % every look: distance agrees with the slant range for its elevation
    assert(near(e.range_km, bhunetra.slantRange(550e3, e.elevation_deg)/1e3, 1e-9));
end

%% Simulation: India, flown revisit agrees with the formula
res = bhunetra.simulate(bhunetra.indiaWatch(), 4);
ratio = res.revisitFlown./res.revisitFormula;
assert(all(abs(ratio - 1) < 0.15), sprintf('flown / formula: %s', mat2str(ratio, 3)));
assert(all(res.found > 0) && res.downlinks > 0);
assert(res.regions(1).seen > 0.5);

%% Real satellites from two-line elements (values from the Python reader)
tle = sprintf(['SAT-A\n1 90001U 26001A   26354.25000000  .00000000  00000-0  00000-0 0  9996\n' ...
    '2 90001  45.0000  10.0000 0001000   0.0000  20.0000 15.07819125    15\n' ...
    'SAT-B\n1 90002U 26001A   26353.75000000  .00000000  00000-0  00000-0 0  9991\n' ...
    '2 90002  97.8000 200.0000 0001000   0.0000 300.0000 14.91625837    10\n']);
s = bhunetra.readTLE(tle);
assert(strcmp(s(2).name, 'SAT-B'));
assert(near(s(1).h, 549.9999988390067, 1e-9) && near(s(2).h, 599.9999986014059, 1e-9));
assert(abs(s(1).raan - 191.15923551516607) < 1e-6 && abs(s(2).raan - 21.65458410888982) < 1e-6);
assert(abs(s(2).u0 - 104.92650659999981) < 1e-6);
o = struct('N', 0, 'h', 0, 'inc', 0, 'eta', 30, 'band', 'L', 'depth', 10, 'rcs', 20);
sc = bhunetra.radarScenario('TLE', {'Leh', 34.15, 77.58}, '', o, s);
res = bhunetra.simulate(sc, 1);
assert(res.looks(1) > 0 && sc.cons.N == 2);

%% Your model on a point cloud: detect and score
x = []; y = []; z = [];
[gx, gy] = meshgrid(0.1:0.2:40, 0.1:0.2:40);
x = gx(:); y = gy(:); z = 0.02*gx(:);                       % gently sloping ground
cars = [10 10; 30 12; 20 30];
for k = 1:3                                                  % three 5 x 2 m boxes, 2 m tall
    [bx, by] = meshgrid(cars(k, 1) - 2.5:0.2:cars(k, 1) + 2.5, cars(k, 2) - 1:0.2:cars(k, 2) + 1);
    x = [x; bx(:)]; y = [y; by(:)]; z = [z; 0.02*bx(:) + 2]; %#ok<AGROW>
end
P = struct('x', x, 'y', y, 'z', z, 'cls', zeros(size(x)));
model = @(X) squeeze(mean(mean(X(7:10, 7:10, 1, :) > 0.8, 1), 2))';
d = bhunetra.detect(P, model, 'threshold', 0.6);
ev = bhunetra.evaluate(d, cars, 40*40);
assert(ev.tp == 3 && ev.fp == 0, sprintf('tp %d fp %d', ev.tp, ev.fp));
