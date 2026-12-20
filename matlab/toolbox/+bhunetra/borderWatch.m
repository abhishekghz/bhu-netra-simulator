function sc = borderWatch(varargin)
%BORDERWATCH Radar satellites watching posts along India's land frontier.
%   sc = bhunetra.borderWatch() gives 36 L-band radar satellites at 550 km,
%   45 deg inclination, pointing up to 35 deg off nadir, watching seven
%   points from the Rann of Kutch to Tawang. Same settings as
%   bhunetra.indiaWatch. Pass the result to bhunetra.simulate.
o.N = 36; o.h = 550; o.inc = 45; o.eta = 35; o.band = 'L'; o.depth = 10; o.rcs = 20;
o = bhunetra.setFields(o, varargin{:});
sites = {
    'Rann of Kutch',     23.90, 69.90
    'Barmer',            25.75, 71.40
    'Jaisalmer',         26.92, 70.90
    'Attari, Amritsar',  31.60, 74.60
    'Leh, Ladakh',       34.15, 77.58
    'Nathu La, Sikkim',  27.39, 88.83
    'Tawang',            27.59, 91.86};
sc = bhunetra.radarScenario('India: border watch', sites, 'india', o);
end
