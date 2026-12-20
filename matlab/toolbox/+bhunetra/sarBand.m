function p = sarBand(band, varargin)
%SARBAND Radar settings for a band, with any field overridden by name.
%   p = bhunetra.sarBand('L')            NISAR-like L band (default)
%   p = bhunetra.sarBand('C')            Sentinel-1-like C band
%   p = bhunetra.sarBand('P')            BIOMASS-like P band
%   p = bhunetra.sarBand('L', 'power_w', 300, 'incidence_deg', 40)
if nargin < 1 || isempty(band), band = 'L'; end
switch upper(band)
    case 'C', b = [5.405, 56, 12.3, 0.82, 360, -7];
    case 'L', b = [1.257, 80, 12, 3, 150, -9];
    case 'P', b = [0.435, 6, 12, 6, 20, -10];
    otherwise, error('bhunetra:band', 'Band must be C, L or P.');
end
p.band = upper(band);
p.freq_ghz = b(1);
p.bandwidth_mhz = b(2);
p.antenna_length_m = b(3);
p.antenna_width_m = b(4);
p.power_w = b(5);
p.forest_sigma0_db = b(6);
p.incidence_deg = 35;
p.noise_figure_db = 3;
p.losses_db = 4;
p.temperature_k = 290;
p.efficiency = 0.6;
p = bhunetra.setFields(p, varargin{:});
end
