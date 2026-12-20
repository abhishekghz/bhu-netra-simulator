function s = setFields(s, varargin)
%SETFIELDS Overwrite fields of struct s from name/value pairs or a struct.
if numel(varargin) == 1 && isstruct(varargin{1})
    f = fieldnames(varargin{1});
    for k = 1:numel(f)
        s.(f{k}) = varargin{1}.(f{k});
    end
    return
end
if mod(numel(varargin), 2)
    error('bhunetra:args', 'Settings come in name, value pairs.');
end
for k = 1:2:numel(varargin)
    s.(varargin{k}) = varargin{k+1};
end
end
