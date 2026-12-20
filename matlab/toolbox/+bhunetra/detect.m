function dets = detect(P, model, varargin)
%DETECT Find hidden targets in a LiDAR point cloud or an image with your model.
%   dets = bhunetra.detect(P, model) slides a window over the data and asks
%   the model for a score per window; local maxima above the threshold are
%   the detections (struct array with x, y, score).
%
%   P      point cloud from bhunetra.readPoints, or an image array
%          (rows x cols x bands; row 1 = y0) with 'pixel' set
%   model  - a trained network (dlnetwork, SeriesNetwork, DAGNetwork): predict
%          - a function handle f(X) -> scores, X is chip x chip x channels x N
%          - a file: .onnx (importNetworkFromONNX, Deep Learning Toolbox) or
%            .mat holding a network; a .json spec with the same name is read
%            for the settings below (the same file the Python code uses)
%
%   Options (name, value): 'channels' (rasterize channels, default 1, the
%   vehicle layer), 'cell' (0.5 m), 'chip' (16), 'stride' (2), 'threshold'
%   (0.5), 'minGap' (4 m), 'scale', 'offset' (per channel), 'pixel' (m, for
%   images), 'output' ('score' or 'logits2'), 'classIndex' (2, for logits2).
%   Score the result with bhunetra.evaluate.
o = struct('channels', 1, 'cell', 0.5, 'chip', 16, 'stride', 2, 'threshold', 0.5, 'minGap', 4, ...
    'scale', [], 'offset', [], 'pixel', [], 'output', 'score', 'classIndex', 2);
if ischar(model)
    [o, model] = fromFile(o, model);
end
o = bhunetra.setFields(o, varargin{:});
run = runner(model);

if isstruct(P)
    [S, info] = bhunetra.rasterize(P, o.cell);
    S = S(:, :, o.channels);
else
    S = double(P);
    info = struct('x0', 0, 'y0', 0, 'cell', o.pixel);
    if isempty(o.pixel), info.cell = o.cell; end
end
for k = 1:size(S, 3)
    if k <= numel(o.offset), S(:, :, k) = S(:, :, k) - o.offset(k); end
    if k <= numel(o.scale), S(:, :, k) = S(:, :, k)*o.scale(k); end
end
[H, W, C] = size(S);
if H < o.chip || W < o.chip
    S(max(H, o.chip), max(W, o.chip), C) = 0; [H, W, C] = size(S);
end
js = 1:o.stride:H - o.chip + 1; is = 1:o.stride:W - o.chip + 1;
score = zeros(numel(js), numel(is));
[A, Bm] = ndgrid(1:numel(js), 1:numel(is));
A = A(:); Bm = Bm(:);
for k0 = 1:256:numel(A)
    idx = k0:min(numel(A), k0 + 255);
    X = zeros(o.chip, o.chip, C, numel(idx), 'single');
    for m = 1:numel(idx)
        X(:, :, :, m) = S(js(A(idx(m))) + (0:o.chip-1), is(Bm(idx(m))) + (0:o.chip-1), :);
    end
    y = double(run(X));
    y = reshape(y, [], numel(idx));      % one column per window
    if strcmp(o.output, 'logits2')
        e = exp(y - max(y, [], 1)); y = e(o.classIndex, :)./sum(e, 1);
    else
        y = y(1, :);
    end
    score(sub2ind(size(score), A(idx), Bm(idx))) = y;
end

gap = max(1, round(o.minGap/(info.cell*o.stride)));
mx = -Inf(size(score));
pad = -Inf(size(score) + 2*gap); pad(gap+1:end-gap, gap+1:end-gap) = score;
for b = -gap:gap
    for a = -gap:gap
        mx = max(mx, pad(gap+1+b:gap+b+size(score, 1), gap+1+a:gap+a+size(score, 2)));
    end
end
[jj, ii] = find(score >= mx & score > o.threshold);
v = score(sub2ind(size(score), jj, ii));
[v, order] = sort(v, 'descend'); jj = jj(order); ii = ii(order);
keep = true(size(v));                 % flat tops: keep the first, drop others within the gap
for k = 2:numel(v)
    prev = find(keep(1:k-1));
    keep(k) = ~any((jj(prev) - jj(k)).^2 + (ii(prev) - ii(k)).^2 < gap^2);
end
v = v(keep); jj = jj(keep); ii = ii(keep);
x = info.x0 + ((is(ii) - 1) + o.chip/2)*info.cell;
y = info.y0 + ((js(jj) - 1) + o.chip/2)*info.cell;
dets = struct('x', num2cell(x(:)), 'y', num2cell(y(:)), 'score', num2cell(v(:)));
end

function run = runner(model)
if isa(model, 'function_handle')
    run = model;
elseif isa(model, 'dlnetwork')
    run = @(X) extractdata(predict(model, dlarray(X, 'SSCB')));
else
    run = @(X) predict(model, X);   % SeriesNetwork, DAGNetwork
end
end

function [o, model] = fromFile(o, file)
[d, n, ext] = fileparts(file);
spec = fullfile(d, [n '.json']);
if exist(spec, 'file')
    s = jsondecode(fileread(spec));
    names = {'hag', 'dsm', 'density', 'under'};
    if isfield(s, 'channels'), o.channels = find(ismember(names, s.channels))'; end
    map = {'cell', 'cell'; 'chip', 'chip'; 'stride', 'stride'; 'threshold', 'threshold'; 'min_gap', 'minGap'; ...
        'scale', 'scale'; 'offset', 'offset'; 'output', 'output'};
    for k = 1:size(map, 1)
        if isfield(s, map{k, 1}), o.(map{k, 2}) = s.(map{k, 1}); end
    end
    if isfield(s, 'class_index'), o.classIndex = s.class_index + 1; end
end
switch lower(ext)
    case '.onnx', model = importNetworkFromONNX(file);
    case '.mat'
        m = load(file); f = fieldnames(m); model = m.(f{1});
    otherwise, error('bhunetra:model', 'Model files: .onnx or .mat (or pass the network itself).');
end
end
