function pr = predict(sc)
%PREDICT What the formulas expect at each site of a simulation set-up.
%   pr = bhunetra.predict(sc) returns a struct array, one per site, with
%   revisit (s) mean time between looks, find (s) mean time to the first
%   find, and p24 the chance of a find within 24 hours. Looks are taken to
%   arrive at random times (Poisson), so a find comes at rate sum(N L pd).
pr = struct('revisit', {}, 'find', {}, 'p24', {});
for k = 1:numel(sc.sites)
    look = 0; find = 0;
    for ci = 1:numel(sc.cons)
        c = bhunetra.constellation(sc, ci);
        if isfield(c, 'sats') && ~isempty(c.sats)
            L = 0;
            for o = c.sats(:)'
                L = L + bhunetra.looksPerSecond(o.h*1e3, o.inc, sc.sites(k).lat, 2*c.reach*1e3, 2);
            end
        else
            L = c.N*bhunetra.looksPerSecond(c.h*1e3, c.inc, sc.sites(k).lat, 2*c.reach*1e3, 2);
        end
        pd = sensorPd(sc, c.sensor);
        look = look + L;
        if ~isempty(pd), find = find + L*pd; end
    end
    pr(k).revisit = 1/look;
    if find > 0
        pr(k).find = 1/find;
        pr(k).p24 = 1 - exp(-find*86400);
    else
        pr(k).find = Inf;
        pr(k).p24 = 0;
    end
end
end

function pd = sensorPd(sc, sensor)
pd = [];
if strcmp(sensor, 'radar')
    pd = sc.pdRadar;
elseif strcmp(sensor, 'lidar') && ~isempty(sc.pdLidar)
    pd = sc.pdLidar*(1 - sc.cloud);
end
end
