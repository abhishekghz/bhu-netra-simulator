function n = overpassesNeeded(pObs, cloud, overlap)
%OVERPASSESNEEDED Passes needed for a clear look with chance pObs under
%   cloud fraction cloud. overlap = 'none' (default): ln(1-p)/ln(c);
%   'random': -ln(1-p)/(1-c).
if nargin < 3, overlap = 'none'; end
if strcmp(overlap, 'random')
    n = -log(1 - pObs) ./ (1 - cloud);
else
    n = log(1 - pObs) ./ log(cloud);
end
end
