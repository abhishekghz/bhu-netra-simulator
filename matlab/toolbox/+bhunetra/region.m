function r = region(name)
%REGION Named latitude/longitude boxes (deg). With no input, lists them.
%   r = bhunetra.region('india') returns a struct with name, lat [S N], lon [W E].
%   Boxes: india, ganga, brahmaputra, western, northern, eastern
%   (the last three are strips along India's land frontier, for border watch).
names = {'india', 'ganga', 'brahmaputra', 'western', 'northern', 'eastern'};
if nargin < 1
    r = names;
    return
end
switch lower(name)
    case 'india',       r = box('India (study box)', [8.0 37.1], [68.1 97.4]);
    case 'ganga',       r = box('Ganga basin', [21.5 31.5], [73.5 89.0]);
    case 'brahmaputra', r = box('Assam and Brahmaputra valley', [24.0 28.5], [89.5 96.5]);
    case 'western',     r = box('Western frontier strip', [23.5 32.5], [68.5 75.5]);
    case 'northern',    r = box('Northern frontier strip', [30.0 37.1], [73.0 81.0]);
    case 'eastern',     r = box('Eastern frontier strip', [26.5 29.5], [88.0 97.4]);
    otherwise, error('bhunetra:region', 'Unknown region "%s".', name);
end
end

function r = box(name, lat, lon)
r.name = name; r.lat = lat; r.lon = lon;
end
