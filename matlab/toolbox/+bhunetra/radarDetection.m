function [pd, scrDb] = radarDetection(varargin)
%RADARDETECTION Chance one radar look finds a vehicle under trees.
%   pd = bhunetra.radarDetection() uses an L-band radar at 550 km looking at
%   a 20 dBsm vehicle under a 10 m crown, comparing two passes (change
%   detection, coherence 0.9) at a false alarm rate of 1e-4.
%   Any setting can be changed by name:
%     h (m), band, rcs (dBsm), depth (m), coherence, pfa, mode ('change' or 'single')
o.h = 550e3; o.band = 'L'; o.rcs = 20; o.depth = 10;
o.coherence = 0.9; o.pfa = 1e-4; o.mode = 'change';
o = bhunetra.setFields(o, varargin{:});
p = bhunetra.sarBand(o.band);
s = bhunetra.sar(p, o.h);
loss = bhunetra.foliageLoss(p.freq_ghz, o.depth, p.incidence_deg);
s0 = p.forest_sigma0_db;
if strcmp(o.mode, 'change')
    s0 = s0 + 10*log10(max(1e-6, 2*(1 - o.coherence)));
end
scr = bhunetra.targetToClutter(o.rcs, loss, s0, s.nesz_db, s.cell_m2);
pd = bhunetra.detectionCfar(scr, o.pfa);
scrDb = 10*log10(scr);
end
