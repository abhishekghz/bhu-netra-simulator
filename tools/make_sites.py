"""Build web/sites.js: three 6 km x 6 km real sites on a 30 m UTM grid, from open data read
straight from the cloud (no login):

* Copernicus GLO-30 DEM (surface: ground plus trees and buildings),
* Meta / WRI 1 m Global Canopy Height Map (tree cover and height),
* ESA WorldCover 2021 (land cover: trees, crops, built-up, water ...).

Per site the file holds
  ground  GLO-30 with trees and buildings taken out (cm above ``base``),
  surf    what GLO-30 adds on top of that ground (dm),
  cover   tree cover share from the 1 m canopy map (%),
  height  mean tree height (0.2 m units),
  lc      WorldCover class,
  facts   measured numbers shown on the Terrain tab.

Needs: numpy, scipy, rasterio, pyproj.   Run from the simulator folder:
    python tools/make_sites.py
"""
import base64
import json
import pathlib

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject
from rasterio.windows import from_bounds
from scipy import ndimage

OUT = pathlib.Path(__file__).resolve().parent.parent / "web" / "sites.js"
N, RES = 200, 30.0
HALF = N * RES / 2 + 200  # metres read around the centre (a margin for reprojection)

# key: (name, lat, lon, canopy-map quadkey, WorldCover tile)
SITES = {
    "darbhanga": ("Kosi floodplain near Darbhanga, Bihar", 26.164, 86.400, "123133012", "N24E084"),
    "bahraich": ("Ghaghara river near Bahraich, Uttar Pradesh", 27.536, 81.628, "123130322", "N27E081"),
    "majuli": ("Brahmaputra at Majuli, Assam", 26.844, 94.172, "132022101", "N24E093"),
}
GLO = "/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/{n}/{n}.tif"
CHM = "/vsicurl/https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/{q}.tif"
WC = "/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{t}_Map.tif"


def b64(a):
    return base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()


def read_window(url, crs_xy, lat, lon, half):
    """Read the part of a raster around (lat, lon); returns the array and its transform."""
    with rasterio.open(url) as d:
        x, y = Transformer.from_crs("EPSG:4326", d.crs, always_xy=True).transform(lon, lat)
        if d.crs.to_epsg() == 4326:
            hy = half / 111320
            hx = hy / np.cos(np.radians(lat))
        else:  # web mercator stretches by 1/cos(lat)
            hx = hy = half / np.cos(np.radians(lat))
        win = from_bounds(x - hx, y - hy, x + hx, y + hy, d.transform)
        return d.read(1, window=win, boundless=True, fill_value=0), d.window_transform(win), d.crs


def build_site(name, lat, lon, quadkey, wc_tile):
    zone = int((lon + 180) // 6) + 1
    crs = f"EPSG:{32600 + zone}"
    x0, y0 = Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform(lon, lat)
    tr = from_origin(x0 - N * RES / 2, y0 + N * RES / 2, RES, RES)

    def warp(arr, src_tr, src_crs, how, dtype=np.float32):
        dst = np.zeros((N, N), dtype)
        reproject(arr, dst, src_transform=src_tr, src_crs=src_crs, dst_transform=tr, dst_crs=crs, resampling=how)
        return dst

    tile = f"Copernicus_DSM_COG_10_N{int(np.floor(lat)):02d}_00_E{int(np.floor(lon)):03d}_00_DEM"
    a, t, c = read_window(GLO.format(n=tile), crs, lat, lon, HALF)
    dsm = warp(a.astype(np.float32), t, c, Resampling.bilinear)

    a, t, c = read_window(CHM.format(q=quadkey), crs, lat, lon, HALF)
    trees = (a >= 3).astype(np.float32)
    cover = warp(trees, t, c, Resampling.average)
    hsum = warp(a.astype(np.float32) * trees, t, c, Resampling.average)
    height = np.where(cover > 0.01, hsum / np.maximum(cover, 1e-6), 0)

    a, t, c = read_window(WC.format(t=wc_tile), crs, lat, lon, HALF)
    lc = warp(a, t, c, Resampling.mode, np.uint8)
    built = warp((a == 50).astype(np.float32), t, c, Resampling.average)

    # take trees and buildings out of the surface: where the canopy map or WorldCover says so
    # and the surface stands more than 1 m above its smoothed lower envelope
    env = ndimage.uniform_filter(ndimage.grey_opening(dsm, size=(7, 7)), 3)
    obj = ((dsm - env) > 1.0) & ((cover > 0.15) | (built > 0.2))
    ground = np.where(obj, env, dsm)
    surf = np.clip(dsm - ground, 0, 25)
    base = float(np.floor(ground.min()))

    excess = dsm - env
    trees_c = cover > 0.5
    open_c = (cover < 0.05) & (built < 0.05) & (lc != 80)
    facts = {
        "surf_over_trees": float(excess[trees_c].mean()),  # GLO-30 above the ground, under trees
        "surf_over_open": float(excess[open_c].mean()),
        "tree_height": float(height[cover > 0.3].mean()),  # from the 1 m canopy map
        "tree_share": float((cover > 0.3).mean()),
        "water_share": float((lc == 80).mean()),
        "built_share": float((lc == 50).mean()),
    }
    print(name, {k: round(v, 2) for k, v in facts.items()})
    return {
        "name": name, "lat": lat, "lon": lon, "n": N, "res": RES, "base": base, "facts": facts,
        "ground": b64(np.round((ground - base) * 100).astype("<i2")),
        "surf": b64(np.round(surf * 10).astype("u1")),
        "cover": b64(np.round(np.clip(cover, 0, 1) * 100).astype("u1")),
        "height": b64(np.round(np.clip(height, 0, 50) * 5).astype("u1")),
        "lc": b64(lc),
    }


if __name__ == "__main__":
    out = {key: build_site(*v) for key, v in SITES.items()}
    OUT.write_text(
        "// BHU-NETRA sites: 6 km x 6 km, 30 m grid (UTM), built by tools/make_sites.py from open data:\n"
        "// Copernicus GLO-30 DEM (c) DLR e.V. 2010-2014 and (c) Airbus Defence and Space GmbH 2014-2018, "
        "provided under COPERNICUS by the European Union and ESA;\n"
        "// Meta and World Resources Institute 1 m Global Canopy Height Map (CC BY 4.0); ESA WorldCover 2021 v200 (CC BY 4.0).\n"
        "globalThis.BHU_SITES = " + json.dumps(out) + ";\n")
    print("wrote", OUT)
