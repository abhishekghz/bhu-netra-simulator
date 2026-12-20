function L = looksPerSecond(h, inc, lat, width, perOrbit)
%LOOKSPERSECOND Looks per second one satellite gets at latitude lat (deg).
%   h altitude (m), inc inclination (deg), width of ground the sensor can
%   see across track (m), perOrbit = 2 counts both the northbound and the
%   southbound pass (default).
if nargin < 5, perOrbit = 2; end
L = zeros(size(lat));
for k = 1:numel(lat)
    if abs(lat(k)) > min(inc, 180 - inc) + 1e-9
        continue
    end
    cosAz = sqrt(max(1e-6, 1 - (cosd(inc)/cosd(lat(k)))^2));
    share = min(1, width/cosAz/bhunetra.latitudeCircumference(lat(k)));
    L(k) = perOrbit*share/bhunetra.orbitPeriod(h);
end
end
