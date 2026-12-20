function [stack, info] = rasterize(P, cell)
%RASTERIZE Point cloud to image channels for a detector.
%   [stack, info] = bhunetra.rasterize(P, cell) with cell in m (default 0.5).
%   stack(:,:,1) highest return 0.25-4 m above ground (vehicle layer)
%   stack(:,:,2) highest return above ground
%   stack(:,:,3) returns per m^2
%   stack(:,:,4) share of returns 0.25-4 m above ground
%   Row 1 is the south edge. info holds x0, y0, cell and each point's
%   height above ground (hag). Ground: lowest return per 2 m cell, cells
%   above their neighbours by more than a 0.1 slope dropped, gaps filled
%   from the nearest ground cell.
if nargin < 2, cell = 0.5; end
gc = 2; radius = 4; slope = 0.1; tol = 0.25;
x0 = floor(min(P.x)); y0 = floor(min(P.y));
gx = max(1, ceil((max(P.x) - x0)/gc + 1e-9)); gy = max(1, ceil((max(P.y) - y0)/gc + 1e-9));
ci = min(gx, floor((P.x - x0)/gc) + 1); cj = min(gy, floor((P.y - y0)/gc) + 1);
mn = accumarray([cj ci], P.z, [gy gx], @min, Inf);
lim = Inf(gy, gx);
pad = Inf(gy + 2*radius, gx + 2*radius); pad(radius+1:end-radius, radius+1:end-radius) = mn;
for b = -radius:radius
    for a = -radius:radius
        if a || b
            lim = min(lim, pad(radius+1+b:radius+b+gy, radius+1+a:radius+a+gx) + slope*gc*hypot(a, b));
        end
    end
end
ok = isfinite(mn) & mn <= lim + tol;
[J, I] = ndgrid(1:gy, 1:gx);
gz = griddata(I(ok), J(ok), mn(ok), I, J, 'nearest');
gz = conv2(padarray3(gz), ones(3)/9, 'valid');
hag = P.z - gz(sub2ind([gy gx], cj, ci));
nx = max(1, ceil((max(P.x) - x0)/cell + 1e-9)); ny = max(1, ceil((max(P.y) - y0)/cell + 1e-9));
ci = min(nx, floor((P.x - x0)/cell) + 1); cj = min(ny, floor((P.y - y0)/cell) + 1);
low = hag > 0.25 & hag < 4;
H = accumarray([cj(low) ci(low)], hag(low), [ny nx], @max, 0);
Dm = accumarray([cj ci], max(hag, 0), [ny nx], @max, 0);
n = accumarray([cj ci], 1, [ny nx]);
u = accumarray([cj(low) ci(low)], 1, [ny nx]);
share = zeros(ny, nx); share(n > 0) = u(n > 0)./n(n > 0);
stack = cat(3, H, Dm, n/cell^2, share);
info = struct('x0', x0, 'y0', y0, 'cell', cell, 'hag', hag);
end

function B = padarray3(A)
% replicate the edge once on each side (no Image Processing Toolbox needed)
B = A([1 1:end end], [1 1:end end]);
end
