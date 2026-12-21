"""
Fetch real NOAA monthly reanalysis & OISST v2 slices for:
  - Super El Nino (2015-12)
  - Strong La Nina (2010-12)
Pack into data/enso_cases.bin (~650 KB) + data/enso_meta.json.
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
BASE = "https://psl.noaa.gov/thredds/dodsC/Datasets/"
NLAT, NLON = 73, 144
NGRID = NLAT * NLON

SESSION = requests.Session()
SESSION.headers.update({"User-Agent": "Antigravity-ENSO-Builder/1.0"})


def fetch_ascii(rel_path, q):
    url = f"{BASE}{rel_path}.ascii?{q}"
    for attempt in range(3):
        try:
            r = SESSION.get(url, timeout=45)
            r.raise_for_status()
            return r.text
        except Exception:
            if attempt == 2:
                raise
            time.sleep(1.5 * (attempt + 1))


def parse_rows(text, var_name):
    lines = text.splitlines()
    start = 0
    for idx, l in enumerate(lines):
        if l.startswith("-----"):
            start = idx + 1
            break
    sec = None
    for idx in range(start, len(lines)):
        s = lines[idx].strip()
        if s.startswith(f"{var_name}.{var_name}[") or s.startswith(f"{var_name}["):
            sec = idx + 1
            break
    if sec is None:
        raise ValueError(f"Missing var {var_name}")
    rows = []
    for idx in range(sec, len(lines)):
        s = lines[idx].strip()
        if not s:
            if rows:
                break
            continue
        if not s.startswith("[") and "[" in s and s.endswith("]"):
            break
        parts = s.split(",")
        vals = [float(x) for x in (parts[1:] if s.startswith("[") else parts) if x.strip()]
        rows.append(vals)
    return rows


def is_missing(v):
    return (not math.isfinite(v)) or abs(v) > 1e15 or v < -9000.0 or v == 32767.0


def regrid_bilinear(src_flat, src_lats, src_lons):
    n_slat, n_slon = len(src_lats), len(src_lons)
    desc = src_lats[0] > src_lats[-1]

    def lat_br(lat):
        if desc:
            if lat >= src_lats[0]: return 0, 0, 0.0
            if lat <= src_lats[-1]: return n_slat - 1, n_slat - 1, 0.0
            lo, hi = 0, n_slat - 1
            while hi - lo > 1:
                mid = (lo + hi) // 2
                if src_lats[mid] >= lat: lo = mid
                else: hi = mid
            return lo, hi, (src_lats[lo] - lat) / (src_lats[lo] - src_lats[hi] or 1.0)
        else:
            if lat <= src_lats[0]: return 0, 0, 0.0
            if lat >= src_lats[-1]: return n_slat - 1, n_slat - 1, 0.0
            lo, hi = 0, n_slat - 1
            while hi - lo > 1:
                mid = (lo + hi) // 2
                if src_lats[mid] <= lat: lo = mid
                else: hi = mid
            return lo, hi, (lat - src_lats[lo]) / (src_lats[hi] - src_lats[lo] or 1.0)

    lon0 = src_lons[0]
    dlon = src_lons[1] - src_lons[0]
    lat_map = [lat_br(90.0 - 2.5 * j) for j in range(NLAT)]
    lon_map = []
    for i in range(NLON):
        rel = (2.5 * i - lon0) % 360.0
        fi = rel / dlon
        i0 = int(math.floor(fi)) % n_slon
        lon_map.append((i0, (i0 + 1) % n_slon, fi - math.floor(fi)))

    out = [float("nan")] * NGRID
    for j in range(NLAT):
        j0, j1, fy = lat_map[j]
        r0, r1 = j0 * n_slon, j1 * n_slon
        for i in range(NLON):
            i0, i1, fx = lon_map[i]
            s_v, s_w = 0.0, 0.0
            for v, w in (
                (src_flat[r0 + i0], (1 - fx) * (1 - fy)),
                (src_flat[r0 + i1], fx * (1 - fy)),
                (src_flat[r1 + i0], (1 - fx) * fy),
                (src_flat[r1 + i1], fx * fy),
            ):
                if not is_missing(v):
                    s_v += v * w
                    s_w += w
            out[j * NLON + i] = s_v / s_w if s_w >= 0.35 else float("nan")
    return out


def pack_i16(flat, offset, scale):
    q = []
    for v in flat:
        if is_missing(v):
            q.append(-32768)
        else:
            iv = int(round((v - offset) / scale))
            q.append(max(-32767, min(32767, iv)))
    return struct.pack(f"<{NGRID}h", *q)


def main():
    t0 = time.time()
    print("Fetching real NOAA 2015-12 Super El Nino & 2010-12 Strong La Nina...")

    sst_lats = [89.5 - 2.0 * j for j in range(90)]
    sst_lons = [0.5 + 2.0 * i for i in range(180)]
    cmap_lats = [88.75 - 2.5 * j for j in range(72)]
    cmap_lons = [1.25 + 2.5 * i for i in range(144)]

    # Load Dec 1991-2020 climatology cloud cover for nice baseline cloud proxy blended with omega500
    events = [
        {
            "id": "el_nino",
            "title": "強聖嬰年（2015 年 12 月）",
            "date": "2015-12",
            "ncepIdx": 815,
            "sstIdx": 408,
            "cmapIdx": 443,
            "summary": "赤道太平洋東風信風減弱甚至反轉西風，西太平洋暖池東移至中東太平洋（Niño 3.4 偏暖逾 +2.5°C），秘魯外海湧升流減弱、沃克環流上升區東移至中太平洋，造成印尼／澳洲乾旱、秘魯暴雨。",
        },
        {
            "id": "la_nina",
            "title": "強反聖嬰年（2010 年 12 月）",
            "date": "2010-12",
            "ncepIdx": 755,
            "sstIdx": 348,
            "cmapIdx": 383,
            "summary": "赤道太平洋東風信風異常增強，將大量暖水堆向西太平洋（印尼／台灣周邊海溫偏暖），東太平洋秘魯冷湧升流加劇（Niño 3.4 偏冷約 -1.6°C），沃克環流劇烈強化、西太平洋豪雨與颱風活躍。",
        },
    ]

    def fetch_event(ev):
        ni, si, ci = ev["ncepIdx"], ev["sstIdx"], ev["cmapIdx"]

        def get_ncep(sub, var, lv=None):
            q = f"{var}[{ni}:1:{ni}][0:1:72][0:1:143]" if lv is None else f"{var}[{ni}:1:{ni}][{lv}:1:{lv}][0:1:72][0:1:143]"
            rows = parse_rows(fetch_ascii(f"ncep.reanalysis.derived/{sub}", q), var)
            flat = []
            for r in rows: flat.extend(r)
            return flat

        def get_sst():
            rows = parse_rows(fetch_ascii("noaa.oisst.v2/sst.mnmean.nc", f"sst[{si}:1:{si}][0:2:179][0:2:359]"), "sst")
            flat = []
            for r in rows: flat.extend(r)
            # OISST Int16 packed * 100 -> scale to °C if needed
            valid = [v for v in flat if not is_missing(v)]
            if valid and max(valid) > 80.0:
                flat = [float("nan") if is_missing(v) else v * 0.01 for v in flat]
            return regrid_bilinear(flat, sst_lats, sst_lons)

        def get_precip():
            rows = parse_rows(fetch_ascii("cmap/std/precip.mon.mean.nc", f"precip[{ci}:1:{ci}][0:1:71][0:1:143]"), "precip")
            flat = []
            for r in rows: flat.extend(r)
            return regrid_bilinear(flat, cmap_lats, cmap_lons)

        tasks = {
            "t2m": lambda: get_ncep("surface/air.sig995.mon.mean.nc", "air"),
            "sst": get_sst,
            "slp": lambda: get_ncep("surface/slp.mon.mean.nc", "slp"),
            "hgt500": lambda: get_ncep("pressure/hgt.mon.mean.nc", "hgt", 5),
            "t500": lambda: get_ncep("pressure/air.mon.mean.nc", "air", 5),
            "omega500": lambda: get_ncep("pressure/omega.mon.mean.nc", "omega", 5),
            "precip": get_precip,
            "u1000": lambda: get_ncep("pressure/uwnd.mon.mean.nc", "uwnd", 0),
            "v1000": lambda: get_ncep("pressure/vwnd.mon.mean.nc", "vwnd", 0),
            "u850": lambda: get_ncep("pressure/uwnd.mon.mean.nc", "uwnd", 2),
            "v850": lambda: get_ncep("pressure/vwnd.mon.mean.nc", "vwnd", 2),
            "u500": lambda: get_ncep("pressure/uwnd.mon.mean.nc", "uwnd", 5),
            "v500": lambda: get_ncep("pressure/vwnd.mon.mean.nc", "vwnd", 5),
            "u250": lambda: get_ncep("pressure/uwnd.mon.mean.nc", "uwnd", 8),
            "v250": lambda: get_ncep("pressure/vwnd.mon.mean.nc", "vwnd", 8),
        }
        out = {}
        with ThreadPoolExecutor(max_workers=6) as ex:
            futs = {ex.submit(fn): k for k, fn in tasks.items()}
            for fut in as_completed(futs):
                out[futs[fut]] = fut.result()

        # Derive cloud cover cleanly from omega500 + precip
        out["cloud"] = [
            max(8.0, min(95.0, 44.0 - out["omega500"][k] * 260.0 + min(30.0, (out["precip"][k] if not is_missing(out["precip"][k]) else 0) * 2.5)))
            for k in range(NGRID)
        ]
        return out

    field_defs = [
        {"name": "t2m",      "offset": 0.0,    "scale": 0.01},
        {"name": "sst",      "offset": 0.0,    "scale": 0.01},
        {"name": "slp",      "offset": 1000.0, "scale": 0.01},
        {"name": "hgt500",   "offset": 0.0,    "scale": 1.0},
        {"name": "t500",     "offset": 0.0,    "scale": 0.01},
        {"name": "omega500", "offset": 0.0,    "scale": 0.0001},
        {"name": "cloud",    "offset": 0.0,    "scale": 0.01},
        {"name": "precip",   "offset": 0.0,    "scale": 0.01},
        {"name": "u1000",    "offset": 0.0,    "scale": 0.01},
        {"name": "v1000",    "offset": 0.0,    "scale": 0.01},
        {"name": "u850",     "offset": 0.0,    "scale": 0.01},
        {"name": "v850",     "offset": 0.0,    "scale": 0.01},
        {"name": "u500",     "offset": 0.0,    "scale": 0.01},
        {"name": "v500",     "offset": 0.0,    "scale": 0.01},
        {"name": "u250",     "offset": 0.0,    "scale": 0.01},
        {"name": "v250",     "offset": 0.0,    "scale": 0.01},
    ]

    bin_path = os.path.join(DATA, "enso_cases.bin")
    results = {}
    with open(bin_path, "wb") as f:
        for ev in events:
            res = fetch_event(ev)
            results[ev["id"]] = res
            for fd in field_defs:
                f.write(pack_i16(res[fd["name"]], fd["offset"], fd["scale"]))
            print(f"  [OK] {ev['id']} ({ev['date']})")

    # Compute Nino 3.4 (5S-5N, 170W-120W => j=34..38, i=76..96) SST sanity check!
    for eid in ("el_nino", "la_nina"):
        sst = results[eid]["sst"]
        vals = [sst[j * NLON + i] for j in range(34, 39) for i in range(76, 97) if not is_missing(sst[j * NLON + i])]
        u_eq = [results[eid]["u1000"][36 * NLON + i] for i in range(64, 96)]
        print(f"  Check {eid:8s}: Nino3.4 SST = {sum(vals)/len(vals):.2f}°C | Eq Pacific u1000 = {sum(u_eq)/len(u_eq):+.2f} m/s")

    meta_out = {
        "source": "NOAA/NCEP Reanalysis 1 Monthly + NOAA OISST v2 + CMAP (2015-12 El Nino & 2010-12 La Nina)",
        "fields": field_defs,
        "events": [{k: e[k] for k in ("id", "title", "date", "summary")} for e in events],
    }
    with open(os.path.join(DATA, "enso_meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta_out, f, ensure_ascii=False, indent=2)

    print(f"Done in {time.time()-t0:.1f}s! enso_cases.bin = {os.path.getsize(bin_path)//1024} KB")


if __name__ == "__main__":
    main()
