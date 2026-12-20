function W = swathWidth(p, r)
%SWATHWIDTH LiDAR swath (m) for platform p at ground resolution r (m):
%   W = P r / ((vg / r) E).
W = p.output_power_w*r ./ (bhunetra.groundSpeed(p.altitude_m)./r * bhunetra.energyPerShot(p));
end
