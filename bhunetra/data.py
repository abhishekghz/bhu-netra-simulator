"""Reading outside data: LiDAR point clouds, satellite orbits (TLE), images and truth labels.

* ``read_points``  LAS 1.0-1.4 (uncompressed, any point format), LAZ if ``laspy`` is
  installed, or text (CSV / XYZ / TXT: x y z [class], header optional), or ``.npy``.
* ``read_tle``     two-line element sets (CelesTrak, Space-Track) -> orbits to simulate.
* ``read_raster``  an image or radar chip (``.npy``, PNG/JPEG/TIFF) as a float array.
* ``read_truth``   where the real targets are (CSV: x, y [, class]) to score a detector.
* ``write_las``    a small LAS 1.2 writer, used for the demo data.
"""
from __future__ import annotations

import csv
import math
import struct
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

from .constants import J2, MU_EARTH, R_EARTH_EQ, R_EARTH_MEAN

# ------------------------------------------------------------------ point clouds


def read_points(path):
    """Point cloud as a dict of arrays: x, y, z (m) and cls (class code, 0 if none)."""
    path = Path(path)
    ext = path.suffix.lower()
    if ext == ".las":
        return _read_las(path)
    if ext == ".laz":
        try:
            import laspy
        except ImportError as e:
            raise RuntimeError("LAZ needs laspy with lazrs: pip install 'laspy[lazrs]'; or convert to LAS") from e
        f = laspy.read(path)
        return dict(x=np.asarray(f.x, float), y=np.asarray(f.y, float), z=np.asarray(f.z, float),
                    cls=np.asarray(f.classification, int))
    if ext == ".npy":
        a = np.load(path)
        return _from_columns(a)
    return _from_columns(_read_table(path))


def _read_table(path):
    rows = []
    with open(path, newline="") as fh:
        for line in fh:
            parts = line.replace(",", " ").replace(";", " ").split()
            if not parts:
                continue
            try:
                rows.append([float(p) for p in parts])
            except ValueError:
                if rows:  # a text line after the data starts is an error; before it, a header
                    raise
    if not rows:
        raise ValueError(f"no numbers in {path}")
    n = min(len(r) for r in rows)
    return np.array([r[:n] for r in rows])


def _from_columns(a):
    a = np.atleast_2d(np.asarray(a, float))
    if a.shape[1] < 3:
        raise ValueError("point files need at least x, y, z columns")
    cls = a[:, 3].astype(int) if a.shape[1] > 3 else np.zeros(len(a), int)
    return dict(x=a[:, 0].copy(), y=a[:, 1].copy(), z=a[:, 2].copy(), cls=cls)


def _read_las(path):
    raw = Path(path).read_bytes()
    if raw[:4] != b"LASF":
        raise ValueError(f"{path} is not a LAS file")
    minor = raw[25]
    offset = struct.unpack_from("<I", raw, 96)[0]
    fmt = raw[104] & 0x3F  # top bits flag compression
    if raw[104] & 0x80:
        raise ValueError("compressed LAS; open it with laspy or save as plain LAS")
    rec = struct.unpack_from("<H", raw, 105)[0]
    n = struct.unpack_from("<I", raw, 107)[0]
    if minor >= 4 and n == 0:
        n = struct.unpack_from("<Q", raw, 247)[0]
    sx, sy, sz = struct.unpack_from("<3d", raw, 131)
    ox, oy, oz = struct.unpack_from("<3d", raw, 155)
    body = np.frombuffer(raw, np.uint8, count=n * rec, offset=offset).reshape(n, rec)
    xyz = body[:, :12].copy().view("<i4").reshape(n, 3)
    cls = (body[:, 16] if fmt >= 6 else body[:, 15] & 0x1F).astype(int)
    return dict(x=xyz[:, 0] * sx + ox, y=xyz[:, 1] * sy + oy, z=xyz[:, 2] * sz + oz, cls=cls)


def write_las(path, P, scale=0.001):
    """Writes x, y, z and cls of P as LAS 1.2, point format 0."""
    x, y, z = (np.asarray(P[k], float) for k in "xyz")
    cls = np.asarray(P.get("cls", np.zeros(len(x))), int)
    n = len(x)
    off = [math.floor(v.min()) if n else 0.0 for v in (x, y, z)]
    hdr = bytearray(227)
    hdr[0:4] = b"LASF"
    hdr[24], hdr[25] = 1, 2
    hdr[26:58] = b"BHU-NETRA".ljust(32, b"\0")
    hdr[58:90] = b"bhunetra.data.write_las".ljust(32, b"\0")
    struct.pack_into("<HHHI", hdr, 90, 1, 1, 227, 227)  # day, year, header size, point offset
    struct.pack_into("<IBHI", hdr, 100, 0, 0, 20, n)
    struct.pack_into("<3d3d", hdr, 131, scale, scale, scale, *off)
    lim = [f(v) if n else 0.0 for v in (x, y, z) for f in (np.max, np.min)]
    struct.pack_into("<6d", hdr, 179, *lim)
    rec = np.zeros(n, dtype=[("X", "<i4"), ("Y", "<i4"), ("Z", "<i4"), ("i", "<u2"), ("f", "u1"),
                             ("c", "u1"), ("a", "i1"), ("u", "u1"), ("s", "<u2")])
    rec["X"], rec["Y"], rec["Z"] = [np.round((v - o) / scale) for v, o in zip((x, y, z), off)]
    rec["f"] = 0b00001001  # return 1 of 1
    rec["c"] = cls & 0x1F
    Path(path).write_bytes(bytes(hdr) + rec.tobytes())


def read_truth(path):
    """Target positions (and class if given) from a CSV or text file: x, y [, class]."""
    xs, ys, cs = [], [], []
    with open(path, newline="") as fh:
        for row in csv.reader(fh):
            row = [c.strip() for c in row if c.strip()]
            if len(row) < 2:
                continue
            try:
                x, y = float(row[0]), float(row[1])
            except ValueError:
                continue  # header
            xs.append(x)
            ys.append(y)
            cs.append(row[2] if len(row) > 2 else "target")
    return dict(x=np.array(xs), y=np.array(ys), cls=np.array(cs))


# ------------------------------------------------------------------ images


def read_raster(path):
    """An image or radar chip as a float array (rows, cols[, bands])."""
    path = Path(path)
    ext = path.suffix.lower()
    if ext == ".npy":
        return np.load(path).astype(float)
    if ext in (".tif", ".tiff"):
        try:
            import tifffile
            return np.asarray(tifffile.imread(path), float)
        except ImportError:
            pass
    from PIL import Image
    return np.asarray(Image.open(path), float)


# ------------------------------------------------------------------ orbits


def _tle_epoch(field):
    yy = int(field[:2])
    year = 2000 + yy if yy < 57 else 1900 + yy
    return datetime(year, 1, 1, tzinfo=timezone.utc) + timedelta(days=float(field[2:]) - 1)


def _gmst_deg(t):
    jd = (t - datetime(2000, 1, 1, 12, tzinfo=timezone.utc)).total_seconds() / 86400
    return (280.46061837 + 360.98564736629 * jd) % 360


def read_tle(source, start=None):
    """Satellites from two-line element sets (a file path or the text itself).

    Each satellite becomes a circular orbit for the simulator: altitude from the mean
    motion, inclination, and node and position along the orbit carried to a common
    start time (the latest epoch, or ``start``) with the J2 drift of the node.
    Returns a list of dicts: name, h (km), inc, raan, u0 (deg, Earth-fixed at the start),
    ecc, epoch, and the start time.
    """
    text = Path(source).read_text() if "\n" not in str(source) and Path(str(source)).exists() else str(source)
    lines = [l.rstrip() for l in text.splitlines() if l.strip()]
    sats, name = [], None
    i = 0
    while i < len(lines):
        l = lines[i]
        if l.startswith("1 ") and i + 1 < len(lines) and lines[i + 1].startswith("2 "):
            l1, l2 = l, lines[i + 1]
            n_rev = float(l2[52:63])
            n = n_rev * 2 * math.pi / 86400
            a = (MU_EARTH / n**2) ** (1 / 3)
            sats.append(dict(name=name or l1[2:7].strip(), inc=float(l2[8:16]), raan_i=float(l2[17:25]),
                             ecc=float("0." + l2[26:33].strip()), argp=float(l2[34:42]), M=float(l2[43:51]),
                             n=n, a=a, h=(a - R_EARTH_MEAN) / 1e3, epoch=_tle_epoch(l1[18:32].strip())))
            name = None
            i += 2
        else:
            name = l[2:].strip() if l.startswith("0 ") else l.strip()
            i += 1
    if not sats:
        raise ValueError("no two-line element sets found")
    t0 = start or max(s["epoch"] for s in sats)
    for s in sats:
        dt = (t0 - s["epoch"]).total_seconds()
        ci = math.cos(math.radians(s["inc"]))
        raan_rate = -1.5 * J2 * (R_EARTH_EQ / s["a"]) ** 2 * s["n"] * ci
        raan_inertial = s["raan_i"] + math.degrees(raan_rate * dt)
        s["raan"] = (raan_inertial - _gmst_deg(t0)) % 360          # node in Earth-fixed axes at the start
        s["u0"] = (s["argp"] + s["M"] + math.degrees(s["n"] * dt)) % 360
        s["start"] = t0
    return sats


def tle_checksum(line):
    return sum(int(c) if c.isdigit() else (1 if c == "-" else 0) for c in line[:68]) % 10


def write_tle(sats, epoch):
    """TLE text for circular orbits given as dicts with name, h (km), inc, raan, M (deg)."""
    doy = (epoch - datetime(epoch.year, 1, 1, tzinfo=timezone.utc)).total_seconds() / 86400 + 1
    ep = epoch.strftime("%y") + f"{doy:012.8f}"
    out = []
    for k, s in enumerate(sats, 1):
        n = math.sqrt(MU_EARTH / (R_EARTH_MEAN + s["h"] * 1e3) ** 3) * 86400 / (2 * math.pi)
        num = f"{90000 + k:05d}"
        l1 = f"1 {num}U 26001A   {ep}  .00000000  00000-0  00000-0 0  999"
        l2 = f"2 {num} {s['inc']:8.4f} {s['raan'] % 360:8.4f} 0001000 {0:8.4f} {s['M'] % 360:8.4f} {n:11.8f}{1:5d}"
        assert len(l1) == len(l2) == 68, (l1, l2)
        out += [s["name"], l1 + str(tle_checksum(l1)), l2 + str(tle_checksum(l2))]
    return "\n".join(out) + "\n"
