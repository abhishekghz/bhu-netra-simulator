function rings = coastlines()
%COASTLINES Land outlines (Natural Earth 1:110m, public domain) as a cell
%   array of [lon lat] rings in degrees. Coastlines only.
persistent cache
if isempty(cache)
    txt = fileread(fullfile(bhunetra.webFolder(), 'land.js'));
    a = strfind(txt, '=');
    raw = jsondecode(strtrim(strrep(txt(a(1)+1:end), ';', '')));
    if ~iscell(raw), raw = num2cell(raw, 2); end
    cache = cellfun(@(v) reshape(v(:), 2, [])', raw, 'UniformOutput', false);
end
rings = cache;
end
