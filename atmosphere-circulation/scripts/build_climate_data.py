"""
Fetch and pack real NOAA/NCEP-NCAR Reanalysis (1991-2020) & NOAA OISST v2
monthly climatology, vertical cross-sections, 4 real historical East Asian
synoptic weather cases, and Natural Earth coastline/land textures.

Run: python scripts/build_climate_data.py
Zero third-party numeric deps required (uses only stdlib + requests + Pillow).
"""
import os
import json
import math
import struct
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
import requests
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")
os.makedirs(DATA_DIR, exist_ok=True)

BASE = "https://psl.noaa.gov/thredds/dodsC/Datasets/"
NLAT = 73   # 90 to -90 step 2.5
NLON = 144  # 0 to 357.5 step 2.5
NGRID = NLAT * NLON

SESSION = requests.Session()
SESSION.headers.update({"User-Agent": "Antigravity-Atmospheric-Sim-Builder/1.0"})


def fetch_opendap_ascii(rel_path, query, retries=3):
    url = f"{BASE}{rel_path}.ascii?{query}"
    last_err = None
    for attempt in range(retries):
        try:
            r = SESSION.get(url, timeout=45)
            r.raise_for_status()
            return r.text
        except Exception as e:
            last_err = e
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Failed fetching {url}: {last_err}")


def parse_opendap_array(text, var_name):
    """
    Parse OPeNDAP .ascii output for a gridded variable.
    Lines look like:
      [0][0], 1012.3, 1012.5, ...
    or for 1D:
      lat[73]
      90.0, 87.5, ...
    Returns dict { index_tuple: [floats...] } or flat list for 1D.
    """
    lines = text.splitlines()
    # Find the section after '---------------------------------------------'
    start = 0
    for idx, line in enumerate(lines):
        if line.startswith("-----"):
            start = idx + 1
            break

    # Find header for var_name (e.g., "slp.slp[12][73][144]" or "lat[73]")
    sec_start = None
    for idx in range(start, len(lines)):
        s = lines[idx].strip()
        if s.startswith(f"{var_name}.{var_name}[") or s.startswith(f"{var_name}["):
            sec_start = idx + 1
            break
    if sec_start is None:
        raise ValueError(f"Variable {var_name} not found in OPeNDAP response")

    rows = []
    for idx in range(sec_start, len(lines)):
        s = lines[idx].strip()
        if not s:
            if rows:
                break
            continue
        if not s.startswith("[") and "[" in s and s.endswith("]"):
            # Next variable header
            break
        if s.startswith("["):
            parts = s.split(",")
            # First part is like "[0][0]"
            vals = [float(x) for x in parts[1:] if x.strip()]
            rows.append(vals)
        else:
            vals = [float(x) for x in s.split(",") if x.strip()]
            rows.append(vals)
    return rows


def fetch_1d(rel_path, var_name):
    txt = fetch_opendap_ascii(rel_path, var_name)
    rows = parse_opendap_array(txt, var_name)
    out = []
    for r in rows:
        out.extend(r)
    return out


def fetch_3d_monthly(rel_path, var_name, t_count=12, lat_max=72, lon_max=143, level_idx=None):
    """Return list of t_count flat arrays (row-major [lat][lon])."""
    if level_idx is None:
        q = f"{var_name}[0:1:{t_count-1}][0:1:{lat_max}][0:1:{lon_max}]"
    else:
        q = f"{var_name}[0:1:{t_count-1}][{level_idx}:1:{level_idx}][0:1:{lat_max}][0:1:{lon_max}]"
    txt = fetch_opendap_ascii(rel_path, q)
    rows = parse_opendap_array(txt, var_name)
    nlat = lat_max + 1
    nlon = lon_max + 1
    expected_rows = t_count * nlat
    if len(rows) != expected_rows:
        raise ValueError(f"{var_name}: expected {expected_rows} rows, got {len(rows)}")
    months = []
    for t in range(t_count):
        flat = []
        base_r = t * nlat
        for j in range(nlat):
            row = rows[base_r + j]
            if len(row) != nlon:
                raise ValueError(f"{var_name}: expected {nlon} cols, got {len(row)}")
            flat.extend(row)
        months.append(flat)
    return months


def is_missing(v):
    return (not math.isfinite(v)) or abs(v) > 1e15 or v < -9000.0


def regrid_bilinear(src_flat, src_lats, src_lons):
    """
    Regrid a 2D field on (src_lats, src_lons) to standard 73x144 (90..-90, 0..357.5).
    Handles missing values (like land in SST) gracefully.
    """
    n_slat = len(src_lats)
    n_slon = len(src_lons)
    # Determine if src_lats is descending or ascending
    lat_desc = src_lats[0] > src_lats[-1]

    def find_lat_bracket(lat):
        if lat_desc:
            if lat >= src_lats[0]:
                return 0, 0, 0.0
            if lat <= src_lats[-1]:
                return n_slat - 1, n_slat - 1, 0.0
            lo, hi = 0, n_slat - 1
            while hi - lo > 1:
                mid = (lo + hi) // 2
                if src_lats[mid] >= lat:
                    lo = mid
                else:
                    hi = mid
            denom = src_lats[lo] - src_lats[hi]
            frac = (src_lats[lo] - lat) / denom if denom != 0 else 0.0
            return lo, hi, frac
        else:
            if lat <= src_lats[0]:
                return 0, 0, 0.0
            if lat >= src_lats[-1]:
                return n_slat - 1, n_slat - 1, 0.0
            lo, hi = 0, n_slat - 1
            while hi - lo > 1:
                mid = (lo + hi) // 2
                if src_lats[mid] <= lat:
                    lo = mid
                else:
                    hi = mid
            denom = src_lats[hi] - src_lats[lo]
            frac = (lat - src_lats[lo]) / denom if denom != 0 else 0.0
            return lo, hi, frac

    # Lon spacing assumed uniform cyclic on [0, 360)
    lon0 = src_lons[0]
    dlon = src_lons[1] - src_lons[0]

    lat_map = [find_lat_bracket(90.0 - 2.5 * j) for j in range(NLAT)]
    lon_map = []
    for i in range(NLON):
        lon = 2.5 * i
        rel = (lon - lon0) % 360.0
        fidx = rel / dlon
        i0 = int(math.floor(fidx)) % n_slon
        i1 = (i0 + 1) % n_slon
        fx = fidx - math.floor(fidx)
        lon_map.append((i0, i1, fx))

    out = [float("nan")] * NGRID
    for j in range(NLAT):
        j0, j1, fy = lat_map[j]
        r0 = j0 * n_slon
        r1 = j1 * n_slon
        row_off = j * NLON
        for i in range(NLON):
            i0, i1, fx = lon_map[i]
            v00 = src_flat[r0 + i0]
            v10 = src_flat[r0 + i1]
            v01 = src_flat[r1 + i0]
            v11 = src_flat[r1 + i1]
            w00 = (1.0 - fx) * (1.0 - fy)
            w10 = fx * (1.0 - fy)
            w01 = (1.0 - fx) * fy
            w11 = fx * fy
            s_val = 0.0
            s_w = 0.0
            for v, w in ((v00, w00), (v10, w10), (v01, w01), (v11, w11)):
                if not is_missing(v):
                    s_val += v * w
                    s_w += w
            if s_w >= 0.35:
                out[row_off + i] = s_val / s_w
            else:
                out[row_off + i] = float("nan")
    return out


def pack_field_int16(flat, offset, scale):
    """Pack NGRID floats into Int16 bytes. NaN -> -32768."""
    vals = []
    for v in flat:
        if is_missing(v):
            vals.append(-32768)
        else:
            q = int(round((v - offset) / scale))
            if q < -32767:
                q = -32767
            elif q > 32767:
                q = 32767
            vals.append(q)
    return struct.pack(f"<{len(vals)}h", *vals)


def fetch_all_monthly():
    print("Fetching NOAA/NCEP-NCAR 1991-2020 monthly climatology & NOAA OISST v2...")

    # Pre-fetch coordinates for non-standard grids
    tcdc_lats = fetch_1d("ncep.reanalysis.derived/other_gauss/tcdc.eatm.mon.ltm.1991-2020.nc", "lat")
    tcdc_lons = fetch_1d("ncep.reanalysis.derived/other_gauss/tcdc.eatm.mon.ltm.1991-2020.nc", "lon")
    cmap_lats = fetch_1d("cmap/std/precip.mon.ltm.1991-2020.nc", "lat")
    cmap_lons = fetch_1d("cmap/std/precip.mon.ltm.1991-2020.nc", "lon")
    sst_lats = fetch_1d("noaa.oisst.v2/sst.ltm.1991-2020.nc", "lat")
    sst_lons = fetch_1d("noaa.oisst.v2/sst.ltm.1991-2020.nc", "lon")

    # Stride SST by 2 (90x180) so transfer is fast & regrid to 73x144
    sst_lats_s = sst_lats[0::2]
    sst_lons_s = sst_lons[0::2]

    def fetch_sst():
        q = "sst[0:1:11][0:2:179][0:2:359]"
        txt = fetch_opendap_ascii("noaa.oisst.v2/sst.ltm.1991-2020.nc", q)
        rows = parse_opendap_array(txt, "sst")
        nlat_s, nlon_s = len(sst_lats_s), len(sst_lons_s)
        out = []
        for m in range(12):
            flat = []
            for j in range(nlat_s):
                flat.extend(rows[m * nlat_s + j])
            out.append(regrid_bilinear(flat, sst_lats_s, sst_lons_s))
        return out

    def fetch_tcdc():
        raw = fetch_3d_monthly("ncep.reanalysis.derived/other_gauss/tcdc.eatm.mon.ltm.1991-2020.nc",
                               "tcdc", 12, len(tcdc_lats) - 1, len(tcdc_lons) - 1)
        return [regrid_bilinear(m, tcdc_lats, tcdc_lons) for m in raw]

    def fetch_precip():
        raw = fetch_3d_monthly("cmap/std/precip.mon.ltm.1991-2020.nc",
                               "precip", 12, len(cmap_lats) - 1, len(cmap_lons) - 1)
        return [regrid_bilinear(m, cmap_lats, cmap_lons) for m in raw]

    def fetch_elev():
        raw = fetch_3d_monthly("ncep.reanalysis.derived/surface/hgt.sfc.nc", "hgt", 1, 72, 143)
        return raw[0]

    tasks = {
        "t2m": lambda: fetch_3d_monthly("ncep.reanalysis.derived/surface/air.sig995.mon.ltm.1991-2020.nc", "air"),
        "sst": fetch_sst,
        "slp": lambda: fetch_3d_monthly("ncep.reanalysis.derived/surface/slp.mon.ltm.1991-2020.nc", "slp"),
        "hgt500": lambda: fetch_3d_monthly("ncep.reanalysis.derived/pressure/hgt.mon.ltm.1991-2020.nc", "hgt", level_idx=5),
        "t500": lambda: fetch_3d_monthly("ncep.reanalysis.derived/pressure/air.mon.ltm.1991-2020.nc", "air", level_idx=5),
        "omega500": lambda: fetch_3d_monthly("ncep.reanalysis.derived/pressure/omega.mon.ltm.1991-2020.nc", "omega", level_idx=5),
        "cloud": fetch_tcdc,
        "precip": fetch_precip,
        "u1000": lambda: fetch_3d_monthly("ncep.reanalysis.derived/pressure/uwnd.mon.ltm.1991-2020.nc", "uwnd", level_idx=0),
        "v1000": lambda: fetch_3d_monthly("ncep.reanalysis.derived/pressure/vwnd.mon.ltm.1991-2020.nc", "vwnd", level_idx=0),
        "u850": lambda: fetch_3d_monthly("ncep.reanalysis.derived/pressure/uwnd.mon.ltm.1991-2020.nc", "uwnd", level_idx=2),
        "v850": lambda: fetch_3d_monthly("ncep.reanalysis.derived/pressure/vwnd.mon.ltm.1991-2020.nc", "vwnd", level_idx=2),
        "u500": lambda: fetch_3d_monthly("ncep.reanalysis.derived/pressure/uwnd.mon.ltm.1991-2020.nc", "uwnd", level_idx=5),
        "v500": lambda: fetch_3d_monthly("ncep.reanalysis.derived/pressure/vwnd.mon.ltm.1991-2020.nc", "vwnd", level_idx=5),
        "u250": lambda: fetch_3d_monthly("ncep.reanalysis.derived/pressure/uwnd.mon.ltm.1991-2020.nc", "uwnd", level_idx=8),
        "v250": lambda: fetch_3d_monthly("ncep.reanalysis.derived/pressure/vwnd.mon.ltm.1991-2020.nc", "vwnd", level_idx=8),
        "elev": fetch_elev,
    }

    results = {}
    with ThreadPoolExecutor(max_workers=6) as ex:
        futs = {ex.submit(fn): name for name, fn in tasks.items()}
        for fut in as_completed(futs):
            name = futs[fut]
            results[name] = fut.result()
            print(f"  [OK] {name}")

    return results


def fetch_cross_sections():
    """
    Fetch 8 vertical levels (1000, 850, 700, 500, 400, 300, 250, 150 hPa)
    for u, v, omega, air to build real zonal-mean and 12 regional meridional
    cross-sections (every 30 deg lon, 37 lat points every 5 deg).
    """
    print("Fetching 8-level vertical cross-section profiles...")
    levels_hpa = [1000, 850, 700, 500, 400, 300, 250, 150]
    level_idxs = [0, 2, 3, 5, 6, 7, 8, 10]
    lat_stride = 2  # 37 lats: 90, 85, ..., -90

    def fetch_var_level(var, path, lidx):
        q = f"{var}[0:1:11][{lidx}:1:{lidx}][0:{lat_stride}:72][0:1:143]"
        txt = fetch_opendap_ascii(path, q)
        rows = parse_opendap_array(txt, var)
        nlat_s = 37
        # Compute zonal mean + 12 longitude sector means (each +-7.5 deg = 7 cols)
        zonal = []
        sectors = [[] for _ in range(12)]
        for m in range(12):
            zm_lat = []
            sec_lat = [[] for _ in range(12)]
            for j in range(nlat_s):
                row = rows[m * nlat_s + j]
                # Zonal mean
                valid = [v for v in row if not is_missing(v)]
                zm_lat.append(round(sum(valid) / len(valid), 4) if valid else 0.0)
                # 12 sectors centered at 0, 30, 60, ..., 330 deg
                for s in range(12):
                    center_i = (s * 12) % NLON  # 30 deg / 2.5 = 12
                    vals = []
                    for di in range(-3, 4):
                        v = row[(center_i + di) % NLON]
                        if not is_missing(v):
                            vals.append(v)
                    sec_lat[s].append(round(sum(vals) / len(vals), 4) if vals else 0.0)
            zonal.append(zm_lat)
            for s in range(12):
                sectors[s].append(sec_lat[s])
        return zonal, sectors

    var_specs = [
        ("u", "uwnd", "ncep.reanalysis.derived/pressure/uwnd.mon.ltm.1991-2020.nc"),
        ("v", "vwnd", "ncep.reanalysis.derived/pressure/vwnd.mon.ltm.1991-2020.nc"),
        ("w", "omega", "ncep.reanalysis.derived/pressure/omega.mon.ltm.1991-2020.nc"),
        ("t", "air", "ncep.reanalysis.derived/pressure/air.mon.ltm.1991-2020.nc"),
    ]

    data = {
        "levels": levels_hpa,
        "lats": [90 - 5 * j for j in range(37)],
        "sectorLons": [s * 30 for s in range(12)],
        "zonal": {k: [[None] * len(levels_hpa) for _ in range(12)] for k, _, _ in var_specs},
        "sectors": {k: [[[None] * len(levels_hpa) for _ in range(12)] for _ in range(12)] for k, _, _ in var_specs},
    }

    with ThreadPoolExecutor(max_workers=8) as ex:
        futs = {}
        for short_k, nc_var, path in var_specs:
            for li, lidx in enumerate(level_idxs):
                futs[ex.submit(fetch_var_level, nc_var, path, lidx)] = (short_k, li)
        for fut in as_completed(futs):
            short_k, li = futs[fut]
            zm, secs = fut.result()
            for m in range(12):
                data["zonal"][short_k][m][li] = zm[m]
                for s in range(12):
                    data["sectors"][short_k][s][m][li] = secs[s][m]
    print("  [OK] 8-level vertical cross-sections done.")
    return data


def fetch_synoptic_cases():
    """
    Fetch 4 real historical East Asian synoptic weather events from NOAA NCEP Daily Reanalysis.
    """
    print("Fetching 4 real historical East Asian synoptic weather cases...")
    cases_spec = [
        {
            "id": "cold_surge",
            "title": "冬季霸王寒流爆發",
            "date": "2016-01-23",
            "year": 2016,
            "doy": 22,  # 0-based Jan 23
            "monthHint": 0,
            "focus": {"lat": 30, "lon": 120, "zoom": 2.1},
            "summary": "蒙古／西伯利亞冷高壓中心逾 1050 hPa 強力南壓，東亞等壓線極度密集，500 hPa 高空東亞大槽深邃，冷空氣直衝台灣造成極端低溫與強勁東北風。",
            "fronts": [
                {"type": "cold", "coords": [[31, 138], [27, 131], [23, 123], [19, 115], [17, 108]]}
            ],
        },
        {
            "id": "meiyu",
            "title": "初夏梅雨滯留鋒面",
            "date": "2020-05-22",
            "year": 2020,
            "doy": 142,  # leap year May 22
            "monthHint": 4,
            "focus": {"lat": 26, "lon": 120, "zoom": 2.1},
            "summary": "北方涼空氣與南方溫暖潮濕的西南季風（850 hPa 低空噴流）在台灣與華南上空勢均力敵形成滯留鋒，500 hPa 太平洋高壓 5880 gpm 脊線位於台灣南側，帶來持續性致災降雨。",
            "fronts": [
                {"type": "stationary", "coords": [[30, 136], [26.5, 128], [24.2, 121], [23.0, 114], [22.5, 106]]}
            ],
        },
        {
            "id": "pacific_high",
            "title": "盛夏太平洋副高籠罩",
            "date": "2022-07-23",
            "year": 2022,
            "doy": 203,  # Jul 23
            "monthHint": 6,
            "focus": {"lat": 28, "lon": 125, "zoom": 2.1},
            "summary": "500 hPa 太平洋副熱帶高壓（5880 gpm 線）大幅西伸覆蓋台灣、華南與日本，強烈下沉氣流抑制對流雲系發展，各地晴朗酷熱。",
            "fronts": [],
        },
        {
            "id": "typhoon",
            "title": "夏秋典型颱風系統（蘇迪勒）",
            "date": "2015-08-08",
            "year": 2015,
            "doy": 219,  # Aug 8
            "monthHint": 7,
            "focus": {"lat": 24, "lon": 122, "zoom": 2.1},
            "summary": "熱帶洋面形成強烈封閉低壓渦旋（逆時針內旋風場），在 500 hPa 太平洋高壓南緣東南至偏東導引氣流推動下直撲台灣。",
            "fronts": [],
        },
    ]

    def fetch_single_case(c):
        yr = c["year"]
        d = c["doy"]

        def get_2d(subpath, var, level_idx=None):
            if level_idx is None:
                q = f"{var}[{d}:1:{d}][0:1:72][0:1:143]"
            else:
                q = f"{var}[{d}:1:{d}][{level_idx}:1:{level_idx}][0:1:72][0:1:143]"
            txt = fetch_opendap_ascii(f"ncep.reanalysis.dailyavgs/{subpath}", q)
            rows = parse_opendap_array(txt, var)
            flat = []
            for r in rows:
                flat.extend(r)
            return flat

        slp = get_2d(f"surface/slp.{yr}.nc", "slp")
        if max(slp) > 20000:
            slp = [v / 100.0 for v in slp]

        t2m = get_2d(f"surface/air.sig995.{yr}.nc", "air")
        if max(t2m) > 150:
            t2m = [v - 273.15 for v in t2m]

        hgt500 = get_2d(f"pressure/hgt.{yr}.nc", "hgt", 5)
        t500 = get_2d(f"pressure/air.{yr}.nc", "air", 5)
        if max(t500) > 150:
            t500 = [v - 273.15 for v in t500]
        omega500 = get_2d(f"pressure/omega.{yr}.nc", "omega", 5)
        u1000 = get_2d(f"pressure/uwnd.{yr}.nc", "uwnd", 0)
        v1000 = get_2d(f"pressure/vwnd.{yr}.nc", "vwnd", 0)
        u850 = get_2d(f"pressure/uwnd.{yr}.nc", "uwnd", 2)
        v850 = get_2d(f"pressure/vwnd.{yr}.nc", "vwnd", 2)
        u500 = get_2d(f"pressure/uwnd.{yr}.nc", "uwnd", 5)
        v500 = get_2d(f"pressure/vwnd.{yr}.nc", "vwnd", 5)
        u250 = get_2d(f"pressure/uwnd.{yr}.nc", "uwnd", 8)
        v250 = get_2d(f"pressure/vwnd.{yr}.nc", "vwnd", 8)

        # Derive realistic cloud & precip proxy from omega500 (rising motion -> clouds/rain)
        cloud = []
        precip = []
        for idx in range(NGRID):
            w = omega500[idx]
            # Negative omega = upward motion
            c_val = max(5.0, min(98.0, 48.0 - w * 280.0))
            p_val = max(0.0, min(35.0, (-w - 0.015) * 65.0)) if w < -0.015 else 0.0
            cloud.append(c_val)
            precip.append(p_val)

        return {
            "t2m": t2m, "slp": slp, "hgt500": hgt500, "t500": t500,
            "omega500": omega500, "cloud": cloud, "precip": precip,
            "u1000": u1000, "v1000": v1000,
            "u850": u850, "v850": v850,
            "u500": u500, "v500": v500,
            "u250": u250, "v250": v250,
        }

    case_fields = {}
    with ThreadPoolExecutor(max_workers=4) as ex:
        futs = {ex.submit(fetch_single_case, c): c["id"] for c in cases_spec}
        for fut in as_completed(futs):
            cid = futs[fut]
            case_fields[cid] = fut.result()
            print(f"  [OK] Case: {cid}")

    return cases_spec, case_fields


def build_earth_textures_and_coastlines(elev_flat):
    """
    Build:
      1) data/earth_land_topo.png (1440x720 RGB: R=landMask, G=elevation, B=coastlineEdge)
      2) data/coastlines.json (compact [[lon, lat], ...] polylines for crisp vector overlay)
    """
    print("Generating Earth land/topography texture and compact vector coastlines...")
    land_path = os.path.join(DATA_DIR, "ne_110m_land.geojson")
    coast_path = os.path.join(DATA_DIR, "ne_110m_coastline.geojson")
    land_geo = json.load(open(land_path, "r", encoding="utf-8"))
    coast_geo = json.load(open(coast_path, "r", encoding="utf-8"))

    W, H = 1440, 720
    # Coordinate mapping: lon in [-180, 180] -> x in [0, W], lat in [90, -90] -> y in [0, H]
    def lonlat_to_xy(lon, lat):
        x = (lon + 180.0) / 360.0 * W
        y = (90.0 - lat) / 180.0 * H
        return (x, y)

    land_img = Image.new("L", (W, H), 0)
    draw_l = ImageDraw.Draw(land_img)
    for feat in land_geo["features"]:
        geom = feat["geometry"]
        polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
        for poly in polys:
            ring = poly[0]
            pts = [lonlat_to_xy(p[0], p[1]) for p in ring]
            if len(pts) >= 3:
                draw_l.polygon(pts, fill=255)

    coast_img = Image.new("L", (W, H), 0)
    draw_c = ImageDraw.Draw(coast_img)
    compact_lines = []
    for feat in coast_geo["features"]:
        geom = feat["geometry"]
        lines = [geom["coordinates"]] if geom["type"] == "LineString" else geom["coordinates"]
        for line in lines:
            pts = [lonlat_to_xy(p[0], p[1]) for p in line]
            if len(pts) >= 2:
                draw_c.line(pts, fill=255, width=2)
                compact_lines.append([[round(p[0], 2), round(p[1], 2)] for p in line])

    # Elevation raster (bilinearly sampled from 73x144 NCEP hgt.sfc onto 1440x720 with lon in [-180, 180])
    elev_img = Image.new("L", (W, H), 0)
    epix = elev_img.load()
    for y in range(H):
        lat = 90.0 - (y + 0.5) / H * 180.0
        fj = (90.0 - lat) / 2.5
        j0 = max(0, min(NLAT - 1, int(math.floor(fj))))
        j1 = min(NLAT - 1, j0 + 1)
        fy = fj - j0
        r0 = j0 * NLON
        r1 = j1 * NLON
        for x in range(W):
            lon = -180.0 + (x + 0.5) / W * 360.0
            lon360 = lon % 360.0
            fi = lon360 / 2.5
            i0 = int(math.floor(fi)) % NLON
            i1 = (i0 + 1) % NLON
            fx = fi - math.floor(fi)
            v = (
                elev_flat[r0 + i0] * (1 - fx) * (1 - fy)
                + elev_flat[r0 + i1] * fx * (1 - fy)
                + elev_flat[r1 + i0] * (1 - fx) * fy
                + elev_flat[r1 + i1] * fx * fy
            )
            e_norm = max(0, min(255, int(round(max(0.0, v) / 5500.0 * 255.0))))
            epix[x, y] = e_norm

    # Slight antialias on land & coast
    land_smooth = land_img.filter(ImageFilter.GaussianBlur(radius=0.6))
    coast_smooth = coast_img.filter(ImageFilter.GaussianBlur(radius=0.5))

    rgb = Image.merge("RGB", (land_smooth, elev_img, coast_smooth))
    out_png = os.path.join(DATA_DIR, "earth_land_topo.png")
    rgb.save(out_png, optimize=True)

    out_coast = os.path.join(DATA_DIR, "coastlines.json")
    with open(out_coast, "w", encoding="utf-8") as f:
        json.dump(compact_lines, f, separators=(",", ":"))
    print(f"  [OK] Saved {out_png} ({os.path.getsize(out_png)//1024} KB) and coastlines.json ({os.path.getsize(out_coast)//1024} KB)")


def main():
    t0 = time.time()
    monthly = fetch_all_monthly()
    cross = fetch_cross_sections()
    cases_spec, case_fields = fetch_synoptic_cases()

    field_defs = [
        {"name": "t2m",      "offset": 0.0,    "scale": 0.01,   "unit": "°C"},
        {"name": "sst",      "offset": 0.0,    "scale": 0.01,   "unit": "°C"},
        {"name": "slp",      "offset": 1000.0, "scale": 0.01,   "unit": "hPa"},
        {"name": "hgt500",   "offset": 0.0,    "scale": 1.0,    "unit": "gpm"},
        {"name": "t500",     "offset": 0.0,    "scale": 0.01,   "unit": "°C"},
        {"name": "omega500", "offset": 0.0,    "scale": 0.0001, "unit": "Pa/s"},
        {"name": "cloud",    "offset": 0.0,    "scale": 0.01,   "unit": "%"},
        {"name": "precip",   "offset": 0.0,    "scale": 0.01,   "unit": "mm/day"},
        {"name": "u1000",    "offset": 0.0,    "scale": 0.01,   "unit": "m/s"},
        {"name": "v1000",    "offset": 0.0,    "scale": 0.01,   "unit": "m/s"},
        {"name": "u850",     "offset": 0.0,    "scale": 0.01,   "unit": "m/s"},
        {"name": "v850",     "offset": 0.0,    "scale": 0.01,   "unit": "m/s"},
        {"name": "u500",     "offset": 0.0,    "scale": 0.01,   "unit": "m/s"},
        {"name": "v500",     "offset": 0.0,    "scale": 0.01,   "unit": "m/s"},
        {"name": "u250",     "offset": 0.0,    "scale": 0.01,   "unit": "m/s"},
        {"name": "v250",     "offset": 0.0,    "scale": 0.01,   "unit": "m/s"},
    ]

    # Write monthly binary
    bin_path = os.path.join(DATA_DIR, "climate_monthly.bin")
    with open(bin_path, "wb") as f:
        for m in range(12):
            for fd in field_defs:
                f.write(pack_field_int16(monthly[fd["name"]][m], fd["offset"], fd["scale"]))
        # Static elevation field at the end
        f.write(pack_field_int16(monthly["elev"], 0.0, 1.0))

    # Write synoptic cases binary (fields excluding sst -> 15 fields per case)
    case_field_defs = [fd for fd in field_defs if fd["name"] != "sst"]
    cases_bin_path = os.path.join(DATA_DIR, "synoptic_cases.bin")
    with open(cases_bin_path, "wb") as f:
        for c in cases_spec:
            cf = case_fields[c["id"]]
            for fd in case_field_defs:
                f.write(pack_field_int16(cf[fd["name"]], fd["offset"], fd["scale"]))

    # Save cross sections
    cross_path = os.path.join(DATA_DIR, "cross_sections.json")
    with open(cross_path, "w", encoding="utf-8") as f:
        json.dump(cross, f, separators=(",", ":"))

    # Save metadata
    meta = {
        "source": "NOAA/NCEP-NCAR Reanalysis 1 (1991-2020 LTM & Daily) + NOAA OISST v2 (1991-2020) + CMAP Precip",
        "nLat": NLAT,
        "nLon": NLON,
        "latStart": 90.0,
        "latStep": -2.5,
        "lonStart": 0.0,
        "lonStep": 2.5,
        "missingInt16": -32768,
        "fields": field_defs,
        "elevField": {"name": "elev", "offset": 0.0, "scale": 1.0, "unit": "m"},
        "caseFields": case_field_defs,
        "cases": [
            {k: c[k] for k in ("id", "title", "date", "monthHint", "focus", "summary", "fronts")}
            for c in cases_spec
        ],
    }
    meta_path = os.path.join(DATA_DIR, "climate_meta.json")
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)

    # Build Earth textures and coastlines
    build_earth_textures_and_coastlines(monthly["elev"])

    # Sanity check printout (Taipei ~25N, 122.5E -> j=26, i=49)
    j_tp, i_tp = 26, 49
    idx_tp = j_tp * NLON + i_tp
    print("\n=== Scientific Sanity Check (Taipei ~25N, 122.5E) ===")
    for m, label in ((0, "Jan"), (6, "Jul")):
        print(
            f"  {label}: T2m={monthly['t2m'][m][idx_tp]:.1f}°C, "
            f"SST={monthly['sst'][m][idx_tp]:.1f}°C, "
            f"SLP={monthly['slp'][m][idx_tp]:.1f} hPa, "
            f"H500={monthly['hgt500'][m][idx_tp]:.0f} gpm, "
            f"u1000={monthly['u1000'][m][idx_tp]:.1f}, v1000={monthly['v1000'][m][idx_tp]:.1f} m/s, "
            f"u250={monthly['u250'][m][idx_tp]:.1f} m/s"
        )
    print(f"  2016-01-23 Cold Surge Taipei T2m={case_fields['cold_surge']['t2m'][idx_tp]:.1f}°C, "
          f"Siberian Max SLP={max(case_fields['cold_surge']['slp']):.1f} hPa")
    print(f"  2022-07-23 Pacific High Taipei H500={case_fields['pacific_high']['hgt500'][idx_tp]:.0f} gpm")
    print(f"\nDone in {time.time() - t0:.1f}s!")
    print(f"  climate_monthly.bin: {os.path.getsize(bin_path)/1024/1024:.2f} MB")
    print(f"  synoptic_cases.bin:  {os.path.getsize(cases_bin_path)/1024:.1f} KB")
    print(f"  cross_sections.json: {os.path.getsize(cross_path)/1024:.1f} KB")


if __name__ == "__main__":
    main()
