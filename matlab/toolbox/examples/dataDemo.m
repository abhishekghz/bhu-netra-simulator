%% Your data, your model, then the mission
% 1. Read a LiDAR tile and the positions of the targets hidden in it.
% 2. Run your trained network over the tile and score it: P_d and false alarms.
% 3. Fly real satellites (TLE) over the sites with that P_d per look.
%
% Demo inputs: from a terminal, python -m bhunetra demo demo_data
% (writes points.las, truth.csv, satellites.tle and sites.csv).

folder = 'demo_data';
P = bhunetra.readPoints(fullfile(folder, 'points.las'));
truth = readmatrix(fullfile(folder, 'truth.csv'));          % x, y of each target
area = (max(P.x) - min(P.x))*(max(P.y) - min(P.y));

%% Your model
% A trained network: net = importNetworkFromONNX('model.onnx') (Deep Learning
% Toolbox), or load('model.mat'), or any function of a chip stack
% (16 x 16 x channels x N). The function below is a stand-in: share of the
% window centre more than 0.8 m above ground.
model = @(X) squeeze(mean(mean(X(7:10, 7:10, 1, :) > 0.8, 1), 2))';
dets = bhunetra.detect(P, model, 'threshold', 0.6);
ev = bhunetra.evaluate(dets, truth(:, 1:2), area);
fprintf('Found %d of %d targets (P_d %.1f %%), %.0f false alarms per km^2\n', ev.tp, ev.targets, 100*ev.pd, ev.farPerKm2);

[S, info] = bhunetra.rasterize(P, 0.5);
figure; imagesc(info.x0 + (0:size(S, 2) - 1)*0.5, info.y0 + (0:size(S, 1) - 1)*0.5, S(:, :, 1)); axis xy image; hold on
plot(truth(:, 1), truth(:, 2), 'wo', 'MarkerSize', 12);
plot([dets.x], [dets.y], 'r+', 'MarkerSize', 10);
title('Vehicle layer (m above ground): targets o, detections +'); colorbar

%% The mission with this P_d
sats = bhunetra.readTLE(fullfile(folder, 'satellites.tle'));
o = struct('N', 0, 'h', 0, 'inc', 0, 'eta', 30, 'band', 'L', 'depth', 10, 'rcs', 20);
sites = {'Rann of Kutch', 23.9, 69.9; 'Leh, Ladakh', 34.15, 77.58; 'Tawang', 27.59, 91.86};
sc = bhunetra.radarScenario('Border watch, your detector', sites, 'india', o, sats);
sc.pdRadar = ev.pd;
res = bhunetra.simulate(sc, 1);
bhunetra.report(res);
bhunetra.plotSimulation(res, 'hours', 2);
