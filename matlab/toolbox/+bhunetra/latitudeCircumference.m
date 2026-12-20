function C = latitudeCircumference(lat)
%LATITUDECIRCUMFERENCE Length (m) of the circle of latitude lat (deg) on the ellipsoid.
c = bhunetra.constants();
k = 1/(1 - c.flattening)^2 - 1;
C = 2*pi*cosd(lat) .* sqrt(c.ReEq^2 ./ (1 + sind(lat)*k));
end
