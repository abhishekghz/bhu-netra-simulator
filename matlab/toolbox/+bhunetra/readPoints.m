function P = readPoints(file)
%READPOINTS LiDAR point cloud from LAS (1.0-1.4, uncompressed) or text.
%   P = bhunetra.readPoints('tile.las') returns a struct with x, y, z (m)
%   and cls (class code). Text files: x y z [class], comma or space
%   separated, header lines allowed. For LAZ, read it with lasFileReader
%   (Lidar Toolbox) and pass x, y, z in a struct.
[~, ~, ext] = fileparts(file);
if strcmpi(ext, '.las')
    fid = fopen(file, 'r', 'ieee-le'); cleaner = onCleanup(@() fclose(fid));
    sig = fread(fid, 4, '*char')';
    if ~strcmp(sig, 'LASF'), error('bhunetra:las', 'Not a LAS file.'); end
    fseek(fid, 25, 'bof'); minor = fread(fid, 1, 'uint8');
    fseek(fid, 96, 'bof'); offset = fread(fid, 1, 'uint32');
    fseek(fid, 104, 'bof'); fmt = fread(fid, 1, 'uint8'); rec = fread(fid, 1, 'uint16'); n = fread(fid, 1, 'uint32');
    if bitand(fmt, 128), error('bhunetra:las', 'Compressed LAS: save it as plain LAS first.'); end
    fmt = bitand(fmt, 63);
    if minor >= 4 && n == 0, fseek(fid, 247, 'bof'); n = fread(fid, 1, 'uint64'); end
    fseek(fid, 131, 'bof'); sc = fread(fid, 3, 'double'); of = fread(fid, 3, 'double');
    fseek(fid, offset, 'bof');
    raw = fread(fid, [rec, n], '*uint8');
    xyz = double(typecast(reshape(raw(1:12, :), [], 1), 'int32'));
    xyz = reshape(xyz, 3, []);
    P.x = xyz(1, :)'*sc(1) + of(1); P.y = xyz(2, :)'*sc(2) + of(2); P.z = xyz(3, :)'*sc(3) + of(3);
    if fmt >= 6, P.cls = double(raw(17, :))'; else, P.cls = double(bitand(raw(16, :), 31))'; end
    return
end
txt = fileread(file);
rows = regexp(txt, '\r?\n', 'split');
A = [];
for k = 1:numel(rows)
    v = str2double(regexp(strtrim(rows{k}), '[\s,;]+', 'split'));
    if numel(v) >= 3 && all(isfinite(v(1:3)))
        if isempty(A), A = zeros(numel(rows), numel(v)); m = 0; end
        m = m + 1; A(m, 1:min(end, numel(v))) = v(1:min(size(A, 2), numel(v)));
    end
end
if isempty(A), error('bhunetra:points', 'No x y z rows in %s.', file); end
A = A(1:m, :);
P.x = A(:, 1); P.y = A(:, 2); P.z = A(:, 3);
if size(A, 2) > 3, P.cls = A(:, 4); else, P.cls = zeros(m, 1); end
end
