function d = groundDistance(h, eta)
%GROUNDDISTANCE Ground distance (m) from the point below the satellite to
%   the point it sees eta (deg) off nadir. Twice this is the access width.
c = bhunetra.constants();
d = c.Re * deg2rad(90 - bhunetra.elevationFromOffNadir(h, eta) - eta);
end
