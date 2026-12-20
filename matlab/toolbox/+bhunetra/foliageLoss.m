function L = foliageLoss(fGhz, depth, incidence)
%FOLIAGELOSS Radar loss (dB) through tree crowns (Weissberger 1982).
%   L = bhunetra.foliageLoss(fGhz, d) is the one-way loss through d m of trees.
%   L = bhunetra.foliageLoss(fGhz, depth, incidence) is the two-way loss for a
%   crown layer `depth` m deep seen at `incidence` deg: path depth/cos, there and back.
if nargin > 2
    L = 2*oneWay(fGhz, depth./cosd(incidence));
else
    L = oneWay(fGhz, depth);
end
end

function L = oneWay(f, d)
L = 0.45*f.^0.284.*d;
far = d > 14;
L(far) = 1.33*f.^0.284.*d(far).^0.588;
end
