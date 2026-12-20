function ax = plotSimulation(res, varargin)
%PLOTSIMULATION Map of a simulation: ground tracks, sites, stations and links.
%   bhunetra.plotSimulation(res) draws the last 3 hours of the run.
%   Options (name, value):
%     'hours'  ground track shown, hours before 'at' (default 3)
%     'at'     time shown, s from the start (default: end of the run)
%     'area'   'region' (default, zoom to the first region) or 'world'
%     'axes'   axes to draw in
%   Orange lines are radar looks at the sites, red lines data sent to a
%   ground station, both from the time window shown.
o.hours = 3; o.at = res.track.t(end); o.area = 'region'; o.axes = [];
o = bhunetra.setFields(o, varargin{:});
sc = res.scenario;
if isempty(o.axes), figure('Color', 'w'); ax = gca; else, ax = o.axes; end
cla(ax); hold(ax, 'on');

for r = bhunetra.coastlines()'
    v = r{1};
    patch(ax, v(:, 1), v(:, 2), [0.88 0.91 0.86], 'EdgeColor', [0.55 0.62 0.55], 'LineWidth', 0.5);
end
for k = 1:numel(sc.regions)
    g = sc.regions(k);
    plot(ax, g.lon([1 2 2 1 1]), g.lat([1 1 2 2 1]), '--', 'Color', [0.85 0.1 0.4], 'LineWidth', 1);
end

% ground tracks in the window, broken where they cross the date line
t = res.track.t;
w = t >= o.at - o.hours*3600 & t <= o.at;
lat = res.track.lat(w, :); lon = res.track.lon(w, :);
jump = [false(1, size(lon, 2)); abs(diff(lon)) > 180];
lat(jump) = NaN;
plot(ax, lon, lat, '-', 'Color', [0.2 0.3 0.6 0.35]);
[~, k] = min(abs(t - o.at));
plot(ax, res.track.lon(k, :), res.track.lat(k, :), 'o', 'MarkerSize', 5, ...
    'MarkerFaceColor', [0.1 0.15 0.35], 'MarkerEdgeColor', 'w');

% links in the window
ev = res.events;
if ~isempty(ev)
    tt = [ev.t]; inWin = tt >= o.at - o.hours*3600 & tt <= o.at;
    for e = ev(inWin)'
        [sla, slo] = subPoint(res, e.sat, e.t);
        if strcmp(e.kind, 'look')
            q = sc.sites(e.site); col = [0.91 0.53 0.12];
        else
            q = sc.stations(e.station); col = [0.85 0.1 0.4];
        end
        plot(ax, [slo q.lon], [sla q.lat], '-', 'Color', col, 'LineWidth', 1);
    end
end

if ~isempty(sc.sites)
    plot(ax, [sc.sites.lon], [sc.sites.lat], 'p', 'MarkerSize', 11, 'MarkerFaceColor', [0.91 0.53 0.12], 'MarkerEdgeColor', 'k');
    text(ax, [sc.sites.lon] + 0.6, [sc.sites.lat], {sc.sites.name}, 'FontSize', 8);
end
if ~isempty(sc.stations)
    plot(ax, [sc.stations.lon], [sc.stations.lat], '^', 'MarkerSize', 8, 'MarkerFaceColor', [0.85 0.1 0.4], 'MarkerEdgeColor', 'k');
    text(ax, [sc.stations.lon] + 0.6, [sc.stations.lat] - 0.8, {sc.stations.name}, 'FontSize', 8, 'Color', [0.6 0 0.25]);
end

if strcmp(o.area, 'region') && ~isempty(sc.regions)
    g = sc.regions(1); pad = 4;
    xlim(ax, [g.lon(1) - pad, g.lon(2) + pad]); ylim(ax, [g.lat(1) - pad, g.lat(2) + pad]);
else
    xlim(ax, [-180 180]); ylim(ax, [-90 90]);
end
daspect(ax, [1 1 1]); box(ax, 'on'); grid(ax, 'on');
xlabel(ax, 'Longitude (deg)'); ylabel(ax, 'Latitude (deg)');
title(ax, sprintf('%s: day %.2f, last %g h', sc.name, o.at/86400, o.hours));
hold(ax, 'off');
end

function [lat, lon] = subPoint(res, s, t)
el = res.satellites; c = bhunetra.constants();
u = el.u0(s) + el.n(s)*t;
lat = asind(sin(el.i(s))*sin(u));
lon = rad2deg(mod(el.raan(s) + atan2(cos(el.i(s))*sin(u), cos(u)) - c.omegaE*t + pi, 2*pi) - pi);
end
