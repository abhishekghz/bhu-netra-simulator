function sc = indiaWatch(varargin)
%INDIAWATCH Radar satellites watching five sites across India.
%   sc = bhunetra.indiaWatch() gives 24 L-band radar satellites at 550 km,
%   45 deg inclination, pointing up to 30 deg off nadir, over the India box,
%   with ground stations at Bengaluru and Lucknow. Settings by name:
%     N, h (km), inc (deg), eta (deg off nadir), band, depth (m crown), rcs (dBsm)
%   Pass the result to bhunetra.simulate.
o.N = 24; o.h = 550; o.inc = 45; o.eta = 30; o.band = 'L'; o.depth = 10; o.rcs = 20;
o = bhunetra.setFields(o, varargin{:});
sites = {
    'Kosi floodplain, Darbhanga', 26.15, 85.90
    'Thar desert, Jaisalmer',     26.92, 70.90
    'Majuli, Brahmaputra',        26.95, 94.17
    'Western Ghats forest',       14.10, 74.80
    'Leh, Ladakh',                34.15, 77.58};
sc = bhunetra.radarScenario('India: radar watch over five sites', sites, 'india', o);
end
