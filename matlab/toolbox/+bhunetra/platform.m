function p = platform(varargin)
%PLATFORM Space LiDAR platform settings, with any field overridden by name.
%   p = bhunetra.platform() gives the default platform.
%   p = bhunetra.platform('altitude_m', 500e3, 'shot_energy_j', 5e-3)
p.output_power_w = 12;
p.telescope_area_m2 = 0.5;
p.detector_efficiency = 0.45;
p.altitude_m = 405e3;
p.reflectance = 0.4;
p.transmittance = 0.8;
p.detected_energy_j = 0.281e-15;
p.shot_energy_j = [];
p = bhunetra.setFields(p, varargin{:});
end
