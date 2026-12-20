function [tFind, pWithin] = timeToFind(revisit, pd, window)
%TIMETOFIND Expected time to the first find, and the chance of a find in a window.
%   [tFind, p] = bhunetra.timeToFind(revisit, pd, window)
%   revisit  mean time between looks (any unit, e.g. hours)
%   pd       chance one look finds the target (0..1)
%   window   time window, same unit as revisit
%   Looks arrive at random (Poisson), so finds arrive at rate pd/revisit:
%   tFind = revisit/pd and p = 1 - exp(-window pd/revisit).
rate = pd ./ revisit;
tFind = 1 ./ rate;
if nargin > 2
    pWithin = 1 - exp(-rate .* window);
else
    pWithin = [];
end
end
