function sc = radarScenario(name, sites, regionName, o, sats)
%RADARSCENARIO Build a simulation set-up for one radar constellation.
%   sc = bhunetra.radarScenario(name, sites, region, o)
%   sites   cell array {name, lat, lon; ...}
%   region  region name for bhunetra.region, or '' for none
%   o       struct with N, h (km), inc (deg), eta (deg off nadir), band,
%           depth (m crown), rcs (dBsm)
%   sats    optional: real satellites from bhunetra.readTLE (then o.N, o.h
%           and o.inc are taken from them)
%   Ground stations are Bengaluru and Lucknow with a 5 deg mask; edit
%   sc.stations to change them.
if nargin > 4 && ~isempty(sats)
    o.N = numel(sats); o.h = mean([sats.h]); o.inc = mean([sats.inc]);
end
reach = bhunetra.groundDistance(o.h*1e3, o.eta)/1e3;
p = bhunetra.sarBand(o.band);
s = bhunetra.sar(p, o.h*1e3);
sc.name = name;
sc.cons = struct('name', 'Radar satellites', 'N', o.N, 'h', o.h, 'inc', o.inc, 'sensor', 'radar', ...
    'reach', reach, 'how', sprintf('pointing up to %g deg off nadir', o.eta), 'swath', s.swath_m/1e3, 'passes', 2);
if nargin > 4 && ~isempty(sats)
    sc.cons.name = 'Imported satellites';
    sc.cons.sats = rmfield(sats, 'start');
end
sc.sites = struct('name', sites(:, 1)', 'lat', sites(:, 2)', 'lon', sites(:, 3)');
sc.stations = struct('name', {'Ground station, Bengaluru', 'Ground station, Lucknow'}, ...
    'lat', {13.03, 26.85}, 'lon', {77.51, 80.95}, 'mask', {5, 5});
if isempty(regionName)
    sc.regions = struct('name', {}, 'lat', {}, 'lon', {});
else
    r = bhunetra.region(regionName);
    sc.regions = struct('name', r.name, 'lat', r.lat, 'lon', r.lon);
end
sc.notes = {};
sc.cloud = 0;
sc.pobs = 0.8;
sc.pdRadar = bhunetra.radarDetection('h', o.h*1e3, 'band', o.band, 'depth', o.depth, 'rcs', o.rcs);
sc.pdLidar = [];
end
