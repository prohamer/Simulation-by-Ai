"""
Fetch real NOAA/NCEP GODAS 5m surface ocean currents (ucur, vcur) across 4 recent years
(2017, 2018, 2019, 2022), compute a smooth 12-month climatology on a 2°x2° global grid
(91 lats x 180 lons), and pack into data/ocean_currents.bin (~768 KB Int16).
"""
import json
import math
import os
import struct
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
BASE = "https://psl.noaa.gov/thredds/dodsC/Datasets/godas/"

YEARS = [2017, 2018, 2019, 2022]
OUT_NLAT = 91   # +90 to -90 step 2 deg
OUT_NLON = 180  # 0 to 358 step 2 deg
OUT_GRID = OUT_NLAT * OUT_NLON

SESSION = requests.Session()
SESSION.headers.update({"User-Agent": "Antigravity-Atmospheric-Sim-Builder/1.0"})


def fetch_godas_coords():
    r_lat = SESSION.get(f"{BASE}ucur.2019.nc.ascii?lat[0:3:417]", timeout=15)
    r_lat.raise_for_status()
    lats = [float(x) for x in [l for l in r_lat.text.splitlines() if l.strip()][-1].split(",")]

    r_lon = SESSION.get(f"{BASE}ucur.2019.nc.ascii?lon[0:2:359]", timeout=15)
    r_lon.raise_for_status()
    lons = [float(x) for x in [l for l in r_lon.text.splitlines() if l.strip()][-1].split(",")]
    return lats, lons


def fetch_year_var(var, year, nlat_s, nlon_s):
    url = f"{BASE}{var}.{year}.nc.dods?{var}[0:1:11][0:1:0][0:3:417][0:2:359]"
    for attempt in range(3):
        try:
            r = SESSION.get(url, timeout=45)
            r.raise_for_status()
            raw = r.content
            marker = raw.find(b"Data:\n")
            body = raw[marker + 6:]
            n0, n1 = struct.unpack_from(">II", body, 0)
            expected = 12 * nlat_s * nlon_s
            if n0 != expected:
                raise RuntimeError(f"{var}.{year}: got {n0}, expected {expected}")
            vals = struct.unpack_from(f">{n0}f", body, 8)
            return vals
        except Exception as e:
            if attempt == 2:
                raise
            time.sleep(1.5 * (attempt + 1))


def is_valid(v):
    return math.isfinite(v) and abs(v) < 10.0


def main():
    t0 = time.time()
    print("Fetching NOAA/NCEP GODAS 5m surface ocean currents (2017-2022 climatology)...")
    src_lats, src_lons = fetch_godas_coords()
    nlat_s = len(src_lats)
    nlon_s = len(src_lons)
    print(f"  Source strided grid: {nlat_s} lats ({src_lats[0]:.1f}..{src_lats[-1]:.1f}) x {nlon_s} lons ({src_lons[0]:.1f}..{src_lons[-1]:.1f})")

    # Fetch all (var, year) concurrently
    raw_data = {"ucur": [], "vcur": []}
    with ThreadPoolExecutor(max_workers=6) as ex:
        futs = {}
        for var in ("ucur", "vcur"):
            for yr in YEARS:
                futs[ex.submit(fetch_year_var, var, yr, nlat_s, nlon_s)] = (var, yr)
        for fut in as_completed(futs):
            var, yr = futs[fut]
            raw_data[var].append(fut.result())
            print(f"  [OK] {var}.{yr}")

    # Average across years on source grid -> [month][j_s * nlon_s + i_s]
    nslice = nlat_s * nlon_s
    mean_src = {}
    for var in ("ucur", "vcur"):
        months = []
        arrs = raw_data[var]
        for m in range(12):
            off = m * nslice
            out = [float("nan")] * nslice
            for k in range(nslice):
                s = 0.0
                c = 0
                for a in arrs:
                    v = a[off + k]
                    if is_valid(v):
                        s += v
                        c += 1
                if c > 0:
                    out[k] = s / c
            months.append(out)
        mean_src[var] = months

    # Precompute bilinear mapping from src_lats (ascending -74..+65) and src_lons (1..359 step 2)
    # onto OUT_NLAT (90..-90 step -2) x OUT_NLON (0..358 step 2)
    lat_map = []
    for j in range(OUT_NLAT):
        lat = 90.0 - 2.0 * j
        if lat < src_lats[0] - 0.5 or lat > src_lats[-1] + 0.5:
            lat_map.append(None)
            continue
        if lat <= src_lats[0]:
            lat_map.append((0, 0, 0.0))
        elif lat >= src_lats[-1]:
            lat_map.append((nlat_s - 1, nlat_s - 1, 0.0))
        else:
            lo, hi = 0, nlat_s - 1
            while hi - lo > 1:
                mid = (lo + hi) // 2
                if src_lats[mid] <= lat:
                    lo = mid
                else:
                    hi = mid
            frac = (lat - src_lats[lo]) / (src_lats[hi] - src_lats[lo] or 1.0)
            lat_map.append((lo, hi, frac))

    lon0 = src_lons[0]
    dlon = src_lons[1] - src_lons[0]
    lon_map = []
    for i in range(OUT_NLON):
        lon = 2.0 * i
        rel = (lon - lon0) % 360.0
        fidx = rel / dlon
        i0 = int(math.floor(fidx)) % nlon_s
        i1 = (i0 + 1) % nlon_s
        fx = fidx - math.floor(fidx)
        lon_map.append((i0, i1, fx))

    def regrid_slice(src_flat):
        out = [float("nan")] * OUT_GRID
        for j in range(OUT_NLAT):
            lm = lat_map[j]
            if lm is None:
                continue
            j0, j1, fy = lm
            r0 = j0 * nlon_s
            r1 = j1 * nlon_s
            dst_r = j * OUT_NLON
            for i in range(OUT_NLON):
                i0, i1, fx = lon_map[i]
                v00 = src_flat[r0 + i0]
                v10 = src_flat[r0 + i1]
                v01 = src_flat[r1 + i0]
                v11 = src_flat[r1 + i1]
                s_v = 0.0
                s_w = 0.0
                for v, w in (
                    (v00, (1 - fx) * (1 - fy)),
                    (v10, fx * (1 - fy)),
                    (v01, (1 - fx) * fy),
                    (v11, fx * fy),
                ):
                    if math.isfinite(v):
                        s_v += v * w
                        s_w += w
                if s_w >= 0.4:
                    out[dst_r + i] = s_v / s_w
        return out

    # Pack binary: 12 months x [ucur, vcur] in Int16 (scale = 0.001 m/s, NaN = -32768)
    bin_path = os.path.join(DATA, "ocean_currents.bin")
    regridded = {"ucur": [], "vcur": []}
    with open(bin_path, "wb") as f:
        for m in range(12):
            u_out = regrid_slice(mean_src["ucur"][m])
            v_out = regrid_slice(mean_src["vcur"][m])
            regridded["ucur"].append(u_out)
            regridded["vcur"].append(v_out)
            for arr in (u_out, v_out):
                packed = []
                for v in arr:
                    if not math.isfinite(v):
                        packed.append(-32768)
                    else:
                        q = int(round(v * 1000.0))
                        packed.append(max(-32767, min(32767, q)))
                f.write(struct.pack(f"<{OUT_GRID}h", *packed))

    meta = {
        "source": "NOAA/NCEP GODAS 5m Surface Ocean Currents (2017-2022 Monthly Mean)",
        "nLat": OUT_NLAT,
        "nLon": OUT_NLON,
        "latStart": 90.0,
        "latStep": -2.0,
        "lonStart": 0.0,
        "lonStep": 2.0,
        "scale": 0.001,
        "missingInt16": -32768,
        "unit": "m/s",
        "namedCurrents": [
            {"name": "黑潮暖流",     "lat": 25.5,  "lon": 124.5,  "type": "warm"},
            {"name": "親潮寒流",     "lat": 43.0,  "lon": 149.0,  "type": "cold"},
            {"name": "北太平洋暖流", "lat": 42.0,  "lon": -170.0, "type": "warm"},
            {"name": "加利福尼亞寒流", "lat": 31.0, "lon": -123.0, "type": "cold"},
            {"name": "北赤道暖流",   "lat": 12.0,  "lon": -150.0, "type": "warm"},
            {"name": "南赤道暖流",   "lat": -6.0,  "lon": -145.0, "type": "warm"},
            {"name": "秘魯（洪堡）寒流", "lat": -16.0, "lon": -78.0, "type": "cold"},
            {"name": "東澳暖流",     "lat": -28.0, "lon": 156.0,  "type": "warm"},
            {"name": "墨西哥灣流",   "lat": 35.0,  "lon": -70.0,  "type": "warm"},
            {"name": "北大西洋暖流", "lat": 52.0,  "lon": -28.0,  "type": "warm"},
            {"name": "加那利寒流",   "lat": 24.0,  "lon": -20.0,  "type": "cold"},
            {"name": "拉布拉多寒流", "lat": 53.0,  "lon": -52.0,  "type": "cold"},
            {"name": "本吉拉寒流",   "lat": -22.0, "lon": 9.0,    "type": "cold"},
            {"name": "阿古拉斯暖流", "lat": -32.0, "lon": 31.0,   "type": "warm"},
            {"name": "西風漂流（南極繞極流）", "lat": -52.0, "lon": 110.0, "type": "cold"},
            {"name": "印度洋季風洋流", "lat": 8.0,  "lon": 62.0,   "type": "seasonal"},
        ],
    }
    meta_path = os.path.join(DATA, "ocean_currents_meta.json")
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)

    # Sanity check real Kuroshio, Gulf Stream, Somali seasonal reversal, Peru Current!
    def chk(name, m, lat, lon):
        j = int(round((90.0 - lat) / 2.0))
        i = int(round((lon % 360.0) / 2.0)) % OUT_NLON
        u = regridded["ucur"][m][j * OUT_NLON + i]
        v = regridded["vcur"][m][j * OUT_NLON + i]
        spd = math.hypot(u, v) if math.isfinite(u) else float("nan")
        print(f"  {name:24s} (m={m+1:2d}): u={u:+.2f}, v={v:+.2f} m/s (spd={spd:.2f} m/s)")

    print("\n=== Real Ocean Currents Sanity Check ===")
    chk("Kuroshio (East Taiwan)", 6, 24.0, 122.0)
    chk("Gulf Stream",            6, 36.0, -72.0)
    chk("Somali Current (Jan)",   0, 6.0,  52.0)
    chk("Somali Current (Jul)",   6, 6.0,  52.0)
    chk("Peru Current",           6, -14.0, -78.0)
    chk("ACC (Southern Ocean)",   6, -50.0, 110.0)
    print(f"\nDone in {time.time()-t0:.1f}s! ocean_currents.bin = {os.path.getsize(bin_path)//1024} KB")


if __name__ == "__main__":
    main()
