function eta = offNadirFromIncidence(h, th)
%OFFNADIRFROMINCIDENCE Off-nadir look angle (deg) that gives incidence th (deg) on the ground.
c = bhunetra.constants();
eta = asind(c.Re ./ (c.Re + h) .* sind(th));
end
