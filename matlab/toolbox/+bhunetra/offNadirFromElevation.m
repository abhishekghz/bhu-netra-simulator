function eta = offNadirFromElevation(h, el)
%OFFNADIRFROMELEVATION Off-nadir angle (deg) at the satellite for a point seen at elevation el (deg).
c = bhunetra.constants();
eta = asind(c.Re*cosd(el) ./ (c.Re + h));
end
