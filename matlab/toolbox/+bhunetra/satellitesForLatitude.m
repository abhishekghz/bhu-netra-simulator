function N = satellitesForLatitude(lat, inc, swath, years, overpasses, h, ppo)
%SATELLITESFORLATITUDE Satellites needed to map the circle of latitude lat
%   (deg) with orbits of inclination inc (deg), swath (m), a new map every
%   `years`, `overpasses` looks per point, altitude h (m), ppo passes used
%   per orbit (1 or 2).
c = bhunetra.constants();
sinAz = cosd(inc) ./ cosd(lat);
if sinAz >= 1
    N = Inf;
    return
end
cosAz = sqrt(1 - sinAz.^2);
passesPerYear = ppo*c.year ./ bhunetra.orbitPeriod(h);
N = bhunetra.latitudeCircumference(lat).*cosAz*overpasses ./ (swath*passesPerYear*years);
end
