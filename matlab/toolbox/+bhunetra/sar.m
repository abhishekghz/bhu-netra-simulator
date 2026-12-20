function out = sar(p, h)
%SAR Resolution, swath, gain and noise floor of a stripmap radar.
%   out = bhunetra.sar(p, h) with p from bhunetra.sarBand and altitude h (m).
%   NESZ = 256 pi^3 R^3 k T F L B v sin(theta) / (P G^2 lambda^3 c)
if nargin < 1 || isempty(p), p = bhunetra.sarBand('L'); end
c = bhunetra.constants();
lam = c.c/(p.freq_ghz*1e9);
th = p.incidence_deg;
B = p.bandwidth_mhz*1e6;
eta = bhunetra.offNadirFromIncidence(h, th);
R = bhunetra.slantRange(h, bhunetra.elevationFromOffNadir(h, eta));
v = bhunetra.orbitalVelocity(h);
G = 4*pi*p.efficiency*p.antenna_length_m*p.antenna_width_m/lam^2;
nesz = 256*pi^3*R^3*c.kB*p.temperature_k*10^(p.noise_figure_db/10)*10^(p.losses_db/10)*B*v*sind(th) ...
    / (p.power_w*G^2*lam^3*c.c);
out.wavelength_m = lam;
out.off_nadir_deg = eta;
out.slant_range_m = R;
out.velocity_ms = v;
out.gain_db = 10*log10(G);
out.slant_res_m = c.c/(2*B);
out.ground_res_m = c.c/(2*B*sind(th));
out.azimuth_res_m = p.antenna_length_m/2;
out.cell_m2 = out.ground_res_m*out.azimuth_res_m;
out.swath_m = lam*R/(p.antenna_width_m*cosd(th));
out.nesz_db = 10*log10(nesz);
end
