function c = constellation(sc, k)
%CONSTELLATION The k-th constellation of a set-up (struct array or, from JSON
%   with mixed fields, a cell array).
if iscell(sc.cons), c = sc.cons{k}; else, c = sc.cons(k); end
end
