function res = simulate(sc, days, varargin)
%SIMULATE Fly a constellation over a spherical, rotating Earth.
%   res = bhunetra.simulate(sc, days) flies the set-up sc (from
%   bhunetra.indiaWatch, bhunetra.borderWatch, or the Workbench "Send to
%   MATLAB" button) for the given number of days.
%
%   Each satellite is on a circular orbit; a constellation is spread evenly
%   in planes (Walker delta, phasing 1). A look happens when a site comes
%   within the sensor's reach of the point below a satellite. Radar looks
%   find the target with chance sc.pdRadar; LiDAR looks can be blocked by
%   cloud. Looks are sent down when the satellite next sees a ground
%   station above its elevation mask.
%
%   Options (name, value): 'step' (s, default 20), 'trackEvery' (s, 60).
%
%   res holds, per site: looks, found, firstFound (s), revisitFlown and
%   revisitFormula (h), findFormula (h), p24; the event list; downlinks;
%   the share of each region seen; and the ground tracks.
%   See also bhunetra.plotSimulation, bhunetra.predict.

o.step = 20; o.trackEvery = 60;
o = bhunetra.setFields(o, varargin{:});
c = bhunetra.constants();
Re = c.Re/1e3; MU = c.mu/1e9; WE = c.omegaE;   % km, km^3/s^2, rad/s

% ---------------------------------------------------------------- satellites
el = struct('r', [], 'n', [], 'i', [], 'raan', [], 'u0', [], 'reach', [], 'radar', [], 'lidar', [], 'con', []);

for ci = 1:numel(sc.cons)
    cn = bhunetra.constellation(sc, ci);
    if isfield(cn, 'sats') && ~isempty(cn.sats)
        sv = cn.sats(:);
        N = numel(sv);
        r = Re + [sv.h]';
        el.r = [el.r; r];
        el.n = [el.n; sqrt(MU./r.^3)];
        el.i = [el.i; deg2rad([sv.inc]')];
        el.raan = [el.raan; deg2rad([sv.raan]')];
        el.u0 = [el.u0; deg2rad([sv.u0]')];
        el.reach = [el.reach; repmat(cn.reach/Re, N, 1)];
        el.radar = [el.radar; repmat(strcmp(cn.sensor, 'radar'), N, 1)];
        el.lidar = [el.lidar; repmat(strcmp(cn.sensor, 'lidar'), N, 1)];
        el.con = [el.con; repmat(ci, N, 1)];
        continue
    end
    N = round(cn.N);
    if N <= 3, P = N; else, P = max(1, round(sqrt(N))); end
    S = ceil(N/P);
    k = (0:N-1)';
    p = floor(k/S); s = mod(k, S);
    r = Re + cn.h;
    el.r = [el.r; repmat(r, N, 1)];
    el.n = [el.n; repmat(sqrt(MU/r^3), N, 1)];
    el.i = [el.i; repmat(deg2rad(cn.inc), N, 1)];
    el.raan = [el.raan; 2*pi*p/P];
    el.u0 = [el.u0; 2*pi*s/S + 2*pi*p/(P*S)];
    el.reach = [el.reach; repmat(cn.reach/Re, N, 1)];
    el.radar = [el.radar; repmat(strcmp(cn.sensor, 'radar'), N, 1)];
    el.lidar = [el.lidar; repmat(strcmp(cn.sensor, 'lidar'), N, 1)];
    el.con = [el.con; repmat(ci, N, 1)];
end
ns = numel(el.r);
if ns == 0, error('bhunetra:empty', 'The set-up has no satellites.'); end

nSite = numel(sc.sites); nSt = numel(sc.stations); nReg = numel(sc.regions);
Q = unitVec([sc.sites.lat], [sc.sites.lon]);            % sites, one row each
G = unitVec([sc.stations.lat], [sc.stations.lon]);
mask = [sc.stations.mask];
pdLidar = sc.pdLidar;

% ---------------------------------------------------------------- state
inView = false(ns, nSite);
pending = zeros(ns, 1);
looks = zeros(1, nSite); found = zeros(1, nSite); clouded = zeros(1, nSite);
firstFound = nan(1, nSite);
ev = zeros(1024, 12); ne = 0;   % t kind sat site station R el off found cloud rt sent
downlinks = 0;
grids = cell(1, nReg);
for k = 1:nReg, grids{k} = makeGrid(sc.regions(k), Re); end

T = days*86400;
nTrack = floor(T/o.trackEvery) + 1;
track.t = (0:nTrack-1)'*o.trackEvery;
track.lat = nan(nTrack, ns); track.lon = nan(nTrack, ns);
[lat0, lon0, A] = position(el, 0, WE);
track.lat(1, :) = rad2deg(lat0)'; track.lon(1, :) = rad2deg(lon0)'; nextTrack = 2;

t = 0;
while t < T - 1e-9
    h = min(o.step, T - t); t1 = t + h;
    [la, lo, B] = position(el, t1, WE);

    % looks: rising edge of "site within reach" along the arc just flown
    for k = 1:nSite
        now = arcMin(A, B, Q(k, :)) <= el.reach;
        for s = find(now & ~inView(:, k))'
            psi = acos(max(-1, min(1, B(s, :)*Q(k, :)')));
            R = slant(el.r(s), psi, Re); e = elevation(el.r(s), psi, Re);
            off = asind(Re*sin(psi)/R);
            looks(k) = looks(k) + 1;
            isFound = NaN; isCloud = 0;
            if el.lidar(s) && rand < sc.cloud
                isCloud = 1; clouded(k) = clouded(k) + 1;
            else
                if el.radar(s), pd = sc.pdRadar; else, pd = pdLidar; end
                if ~isempty(pd)
                    isFound = rand < pd;
                    if isFound
                        found(k) = found(k) + 1;
                        if isnan(firstFound(k)), firstFound(k) = t1; end
                    end
                end
                pending(s) = pending(s) + 1;
            end
            [ev, ne] = push(ev, ne, [t1 1 s k 0 R e off isFound isCloud 2*R/299792.458*1e3 0]);
        end
        inView(:, k) = now;
    end

    % downlinks: a satellite with looks on board sees a station above its mask
    for k = 1:nSt
        psi = acos(max(-1, min(1, B*G(k, :)')));
        e = elevation(el.r, psi, Re);
        for s = find(e >= mask(k) & pending > 0)'
            R = slant(el.r(s), psi(s), Re);
            [ev, ne] = push(ev, ne, [t1 2 s 0 k R e(s) NaN NaN NaN NaN pending(s)]);
            downlinks = downlinks + 1; pending(s) = 0;
        end
    end

    % region coverage: swath area swept across each cell
    if nReg
        latd = rad2deg(la); lond = rad2deg(lo);
        for k = 1:nReg
            g = grids{k}; rg = sc.regions(k);
            in = find(latd >= rg.lat(1) & latd <= rg.lat(2) & lond >= rg.lon(1) & lond <= rg.lon(2));
            for s = in'
                cn = bhunetra.constellation(sc, el.con(s));
                a = el.n(s)*Re*h*cn.swath*(cn.passes/2);
                if el.lidar(s), a = a*(1 - sc.cloud); end
                ix = min(g.nx, floor((lond(s) - rg.lon(1))/g.dx) + 1);
                iy = min(g.ny, floor((latd(s) - rg.lat(1))/g.dy) + 1);
                g.v(iy, ix) = g.v(iy, ix) + a/g.cell(iy);
            end
            grids{k} = g;
        end
    end

    if nextTrack <= nTrack && t1 >= track.t(nextTrack) - 1e-9
        track.lat(nextTrack, :) = rad2deg(la)'; track.lon(nextTrack, :) = rad2deg(lo)';
        nextTrack = nextTrack + 1;
    end
    A = B; t = t1;
end

% ---------------------------------------------------------------- results
pr = bhunetra.predict(sc);
res.scenario = sc;
res.days = days;
res.satellites = el;
res.sites = {sc.sites.name};
res.looks = looks;
res.found = found;
res.clouded = clouded;
res.firstFound = firstFound;
res.revisitFlown = days*24./looks;
res.revisitFormula = [pr.revisit]/3600;
res.findFormula = [pr.find]/3600;
res.p24 = [pr.p24];
res.downlinks = downlinks;
res.events = toEvents(ev(1:ne, :));
res.regions = struct('name', {}, 'grid', {}, 'seen', {});
for k = 1:nReg
    g = grids{k};
    w = repmat(g.cell, 1, g.nx);
    res.regions(k).name = sc.regions(k).name;
    res.regions(k).grid = g;
    res.regions(k).seen = sum(sum(w.*(1 - exp(-g.v))))/sum(w(:));
end
res.track = track;
end

% ==================================================================== helpers
function U = unitVec(latd, lond)
U = [cosd(latd(:)).*cosd(lond(:)), cosd(latd(:)).*sind(lond(:)), sind(latd(:))];
if isempty(latd), U = zeros(0, 3); end
end

function [lat, lon, U] = position(el, t, WE)
u = el.u0 + el.n*t;
lat = asin(sin(el.i).*sin(u));
lon = el.raan + atan2(cos(el.i).*sin(u), cos(u)) - WE*t;
lon = mod(lon + pi, 2*pi) - pi;
U = [cos(lat).*cos(lon), cos(lat).*sin(lon), sin(lat)];
end

function m = arcMin(A, B, q)
% smallest angle between point q and each great-circle arc A(i,:) -> B(i,:)
ang = @(X, y) acos(max(-1, min(1, X*y')));
m = min(ang(A, q), ang(B, q));
n = cross(A, B, 2); nl = sqrt(sum(n.^2, 2));
ok = nl > 1e-12;
if ~any(ok), return, end
nn = n(ok, :)./nl(ok);
d = nn*q';
c = q - nn.*d; c = c./sqrt(sum(c.^2, 2));
a = A(ok, :); b = B(ok, :);
ac = acos(max(-1, min(1, sum(a.*c, 2))));
cb = acos(max(-1, min(1, sum(c.*b, 2))));
ab = acos(max(-1, min(1, sum(a.*b, 2))));
onArc = ac + cb <= ab + 1e-9;
mo = m(ok);
mo(onArc) = min(mo(onArc), abs(asin(max(-1, min(1, d(onArc))))));
m(ok) = mo;
end

function R = slant(r, psi, Re)
R = sqrt(Re^2 + r.^2 - 2*Re*r.*cos(psi));
end

function e = elevation(r, psi, Re)
e = atan2d(cos(psi) - Re./r, sin(psi));
end

function g = makeGrid(rg, Re)
w = rg.lon(2) - rg.lon(1); hgt = rg.lat(2) - rg.lat(1); d = max(w, hgt)/60;
g.nx = max(1, round(w/d)); g.ny = max(1, round(hgt/d));
g.dx = w/g.nx; g.dy = hgt/g.ny;
j = (0:g.ny-1)';
g.cell = Re^2*deg2rad(g.dx)*(sind(rg.lat(1) + (j+1)*g.dy) - sind(rg.lat(1) + j*g.dy));
g.v = zeros(g.ny, g.nx);
g.lat = rg.lat; g.lon = rg.lon;
end

function [ev, ne] = push(ev, ne, row)
if ne == size(ev, 1), ev = [ev; zeros(size(ev))]; end
ne = ne + 1; ev(ne, :) = row;
end

function e = toEvents(m)
kinds = {'look', 'downlink'};
e = struct('t', num2cell(m(:, 1)), 'kind', kinds(m(:, 2))', 'sat', num2cell(m(:, 3)), ...
    'site', num2cell(m(:, 4)), 'station', num2cell(m(:, 5)), 'range_km', num2cell(m(:, 6)), ...
    'elevation_deg', num2cell(m(:, 7)), 'offnadir_deg', num2cell(m(:, 8)), 'found', num2cell(m(:, 9)), ...
    'cloud', num2cell(m(:, 10)), 'roundtrip_ms', num2cell(m(:, 11)), 'sent', num2cell(m(:, 12)));
end
