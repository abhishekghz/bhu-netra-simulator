function ev = evaluate(dets, truth, areaM2, radius)
%EVALUATE Score detections against the known targets.
%   ev = bhunetra.evaluate(dets, truth, areaM2) matches detections (best
%   score first) with targets within radius m (default 3). truth is a struct
%   with x and y (vectors), or an N x 2 matrix. Returns pd (share of targets
%   found), farPerKm2 (false alarms per km^2), precision, counts, and the
%   curve of pd and false alarms over thresholds (roc: threshold, pd, far).
%   ev.pd is what one look achieves: pass it to a scenario as sc.pdRadar.
if nargin < 4, radius = 3; end
if isnumeric(truth), tx = truth(:, 1); ty = truth(:, 2); else, tx = truth.x(:); ty = truth.y(:); end
s = [dets.score]; [s, order] = sort(s, 'descend'); dets = dets(order);
used = false(numel(tx), 1); hit = false(1, numel(dets));
for k = 1:numel(dets)
    d = hypot(tx - dets(k).x, ty - dets(k).y); d(used) = Inf;
    [m, j] = min(d);
    if ~isempty(m) && m <= radius, used(j) = true; hit(k) = true; end
end
km2 = areaM2/1e6;
tp = sum(hit); fp = numel(hit) - tp; nT = numel(tx);
ev = struct('targets', nT, 'detections', numel(dets), 'tp', tp, 'fp', fp, 'fn', nT - tp, ...
    'pd', tp/max(1, nT), 'farPerKm2', fp/km2, 'precision', tp/max(1, tp + fp), 'areaKm2', km2);
ev.roc = [NaN 0 0; s(:), cumsum(hit(:))/max(1, nT), cumsum(~hit(:))/km2];
end
