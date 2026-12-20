%% India: radar satellites looking for hidden targets
% 24 L-band radar satellites at 550 km fly for two days over India. Five
% sites are watched; at each one a vehicle sits under 10 m of tree crown.
% Every pass that brings a site within reach is a look; a look finds the
% vehicle with the chance worked out from the radar link (about 52 %).
% Looks are sent down at Bengaluru or Lucknow.

sc = bhunetra.indiaWatch();
fprintf('Chance one look finds the vehicle: %.1f %%\n', 100*sc.pdRadar);

res = bhunetra.simulate(sc, 2);
bhunetra.report(res);
bhunetra.plotSimulation(res, 'hours', 3);

%% Change the design
% More satellites, or a different band, and run again.
sc = bhunetra.indiaWatch('N', 48, 'band', 'P');
res = bhunetra.simulate(sc, 1);
bhunetra.report(res);

%% Expected numbers without flying
% The formulas alone, for a site at 26 deg N.
L = bhunetra.looksPerSecond(550e3, 45, 26, 2*bhunetra.groundDistance(550e3, 30), 2);
revisit = 1/(24*L)/3600;
[tFind, p24] = bhunetra.timeToFind(revisit, sc.pdRadar, 24);
fprintf('Revisit %.2f h, time to find %.2f h, chance in 24 h %.1f %%\n', revisit, tFind, 100*p24);
