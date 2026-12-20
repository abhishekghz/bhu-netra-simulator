function T = revisitHours(n, h, inc, lat, width, perOrbit)
%REVISITHOURS Mean hours between looks at latitude lat (deg) for n
%   satellites in random phase. See bhunetra.looksPerSecond.
if nargin < 6, perOrbit = 2; end
T = 1 ./ (n*bhunetra.looksPerSecond(h, inc, lat, width, perOrbit)) / 3600;
end
