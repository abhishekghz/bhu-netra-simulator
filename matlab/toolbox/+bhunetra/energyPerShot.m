function E = energyPerShot(p)
%ENERGYPERSHOT Laser energy per shot (J) for a platform struct p.
%   Uses p.shot_energy_j when it is set, otherwise the link budget
%   E = Edet 2 pi h^2 / (q A rho tau^2)  (Hancock et al. 2021, eq. 2.1).
%   See bhunetra.platform for the fields.
if isfield(p, 'shot_energy_j') && ~isempty(p.shot_energy_j)
    E = p.shot_energy_j;
    return
end
h = p.altitude_m;
E = p.detected_energy_j*2*pi*h.^2 ./ ...
    (p.detector_efficiency*p.telescope_area_m2*p.reflectance*p.transmittance^2);
end
