%% Border watch
% 36 radar satellites watch seven points along India's land frontier, from
% the Rann of Kutch to Tawang. The map shows where each look came from and
% when the data reached a ground station.

sc = bhunetra.borderWatch();
res = bhunetra.simulate(sc, 2);
bhunetra.report(res);
bhunetra.plotSimulation(res, 'hours', 2);

%% How long until a site is looked at again?
% Gaps between looks at the first site, from the event list.
looks = res.events(strcmp({res.events.kind}, 'look') & [res.events.site] == 1);
gaps = diff([looks.t])/3600;
fprintf('%s: %d looks, gap median %.2f h, longest %.2f h\n', res.sites{1}, numel(looks), median(gaps), max(gaps));

%% Downlinks
% Each downlink carries the looks stored since the last one.
down = res.events(strcmp({res.events.kind}, 'downlink'));
fprintf('%d downlinks, %.0f looks each on average\n', numel(down), mean([down.sent]));
