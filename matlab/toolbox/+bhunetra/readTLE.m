function sats = readTLE(source, startTime)
%READTLE Satellites from two-line element sets, ready for bhunetra.simulate.
%   sats = bhunetra.readTLE('active.tle')   or a char array holding the text.
%   Each satellite becomes a circular orbit: altitude from the mean motion,
%   inclination, and node and position along the orbit carried to a common
%   start (the latest epoch, or startTime as a datenum in UTC) with the J2
%   drift of the node. Returns a struct array with name, h (km), inc, raan,
%   u0 (deg, Earth-fixed at the start) and start (datenum, UTC).
%   Use: sc = bhunetra.radarScenario(name, sites, 'india', o, sats)
c = bhunetra.constants(); J2 = 1.08262668e-3;
if exist(source, 'file') == 2, txt = fileread(source); else, txt = source; end
lines = strtrim(regexp(txt, '\r?\n', 'split'));
lines = lines(~cellfun(@isempty, lines));
sats = struct('name', {}, 'h', {}, 'inc', {}, 'raan', {}, 'u0', {}, 'start', {});
raw = struct('name', {}, 'inc', {}, 'raanI', {}, 'argp', {}, 'M', {}, 'n', {}, 'a', {}, 'epoch', {});
name = '';
k = 1;
while k <= numel(lines)
    l = lines{k};
    if strncmp(l, '1 ', 2) && k < numel(lines) && strncmp(lines{k+1}, '2 ', 2)
        l2 = [lines{k+1} blanks(69)];
        n = str2double(l2(53:63))*2*pi/86400;
        a = (c.mu/n^2)^(1/3);
        ep = l(19:32); yy = str2double(ep(1:2));
        if yy < 57, yy = yy + 2000; else, yy = yy + 1900; end
        if isempty(name), name = strtrim(l(3:7)); end
        raw(end+1) = struct('name', name, 'inc', str2double(l2(9:16)), 'raanI', str2double(l2(18:25)), ...
            'argp', str2double(l2(35:42)), 'M', str2double(l2(44:51)), 'n', n, 'a', a, ...
            'epoch', datenum(yy, 1, 1) + str2double(ep(3:end)) - 1); %#ok<AGROW>
        name = ''; k = k + 2;
    else
        if strncmp(l, '0 ', 2), l = l(3:end); end
        name = strtrim(l); k = k + 1;
    end
end
if isempty(raw), error('bhunetra:tle', 'No two-line element sets found.'); end
if nargin < 2, startTime = max([raw.epoch]); end
gmst = mod(280.46061837 + 360.98564736629*(startTime + 1721058.5 - 2451545.0), 360);
for s = raw
    dt = (startTime - s.epoch)*86400;
    rate = -1.5*J2*(c.ReEq/s.a)^2*s.n*cosd(s.inc);
    sats(end+1) = struct('name', s.name, 'h', (s.a - c.Re)/1e3, 'inc', s.inc, ...
        'raan', mod(s.raanI + rad2deg(rate*dt) - gmst, 360), ...
        'u0', mod(s.argp + s.M + rad2deg(s.n*dt), 360), 'start', startTime); %#ok<AGROW>
end
end
