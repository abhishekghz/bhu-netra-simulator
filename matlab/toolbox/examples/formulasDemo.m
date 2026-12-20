%% Formulas from the papers
% The building blocks of the Workbench, called directly.

%% Space LiDAR (Hancock et al. 2021)
p = bhunetra.platform('shot_energy_j', 5e-3);
W = bhunetra.swathWidth(p, 30);                     % swath at 30 m resolution
n = bhunetra.overpassesNeeded(0.8, 0.55);           % passes for an 80 % clear look
N = bhunetra.satellitesForLatitude(0, 90, W, 1, n, p.altitude_m, 1);
fprintf('Swath %.0f m, %.2f passes, %.0f satellites for the equator\n', W, n, ceil(N));

%% Viewing geometry
h = 550e3;
R = bhunetra.slantRange(h, 40);
fprintf('At 40 deg elevation the satellite is %.1f km away, %.1f deg off nadir\n', R/1e3, bhunetra.offNadirFromElevation(h, 40));

%% Radar through trees
s = bhunetra.sar(bhunetra.sarBand('L'), h);
loss = bhunetra.foliageLoss(1.257, 10, 35);
fprintf('L band: %.1f m ground resolution, %.1f km swath, noise floor %.1f dB, foliage loss %.1f dB\n', ...
    s.ground_res_m, s.swath_m/1e3, s.nesz_db, loss);
for band = {'C', 'L', 'P'}
    fprintf('%s band: one look finds the vehicle with chance %.1f %%\n', band{1}, 100*bhunetra.radarDetection('band', band{1}));
end
