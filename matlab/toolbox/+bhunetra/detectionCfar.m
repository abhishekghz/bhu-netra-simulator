function pd = detectionCfar(scr, pfa, looks)
%DETECTIONCFAR Chance of finding a Swerling 1 target in exponential clutter.
%   pd = bhunetra.detectionCfar(scr, pfa)         one look: Pfa^(1/(1+SCR))
%   pd = bhunetra.detectionCfar(scr, pfa, k)      at least once in k looks
pd = pfa.^(1./(1 + scr));
if nargin > 2
    pd = 1 - (1 - pd).^max(1, looks);
end
end
