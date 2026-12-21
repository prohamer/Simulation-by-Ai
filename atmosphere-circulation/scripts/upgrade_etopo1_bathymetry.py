"""
Fetch genuine lossless NOAA ETOPO1 1-arc-minute global relief/bathymetry (strided to ~2160x1080)
via NOAA CoastWatch ERDDAP binary DODS, and generate ultra-sharp 2048x1024:
  - data/earth_relief_mask.png (R=oceanMask, G=landElev, B=seafloorBathymetry)
  - data/earth_normal.jpg      (true Sobel normal map for BOTH mountains & seafloor trenches/ridges)
"""
import math
import os
import struct
import time
import requests
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")


def fetch_etopo1():
    # Stride by 10 -> 1081 lats (-90..+90) x 2161 lons (-180..+180)
    url = "https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.dods?altitude[(-90.0):10:(90.0)][(-180.0):10:(180.0)]"
    print("Downloading lossless NOAA ETOPO1 global bathymetry & elevation (1081x2161)...")
    t0 = time.time()
    r = requests.get(url, timeout=90)
    r.raise_for_status()
    raw = r.content
    print(f"  Downloaded {len(raw)/1024/1024:.2f} MB in {time.time()-t0:.1f}s")

    marker = raw.find(b"Data:\n")
    if marker < 0:
        raise RuntimeError("Invalid DODS binary response")
    body = raw[marker + 6:]
    n0, n1 = struct.unpack_from(">II", body, 0)
    if n0 != n1:
        raise RuntimeError(f"XDR array count mismatch: {n0} vs {n1}")
    nlat, nlon = 1081, 2161
    if n0 != nlat * nlon:
        raise RuntimeError(f"Unexpected grid count {n0}, expected {nlat * nlon}")

    vals = struct.unpack_from(f">{n0}i", body, 8)
    print(f"  Range: min={min(vals)} m, max={max(vals)} m")
    return vals, nlat, nlon


def main():
    vals, nlat, nlon = fetch_etopo1()
    print("Computing lossless relief mask & razor-sharp Sobel normal map (land + seafloor)...")

    # Build at native 2160x1080 (drop duplicate +180 col and +90 pole row) then resize to 2048x1024
    W0, H0 = 2160, 1080
    mask_img = Image.new("L", (W0, H0))
    land_img = Image.new("L", (W0, H0))
    bathy_img = Image.new("L", (W0, H0))
    norm_img = Image.new("RGB", (W0, H0))

    m_px = mask_img.load()
    l_px = land_img.load()
    b_px = bathy_img.load()
    n_px = norm_img.load()

    # Pre-index rows top-down (y=0 is +90N -> src row nlat-1)
    # Use a flat python list flipped top-down for fast Sobel neighbor lookups
    grid = [0] * (W0 * H0)
    for y in range(H0):
        src_r = (nlat - 1 - y) * nlon
        dst_r = y * W0
        for x in range(W0):
            grid[dst_r + x] = vals[src_r + x]

    for y in range(H0):
        lat_rad = math.radians(90.0 - (y + 0.5) / H0 * 180.0)
        cos_lat = max(0.22, math.cos(lat_rad))
        ym = max(0, y - 1)
        yp = min(H0 - 1, y + 1)
        row = y * W0
        row_m = ym * W0
        row_p = yp * W0

        for x in range(W0):
            z = grid[row + x]
            is_ocean = z < 0

            # R: Ocean mask
            m_px[x, y] = 255 if is_ocean else 0

            # G: Land elevation (0..6500m nonlinear boost so 1-4km ranges read vividly)
            if z > 0:
                lv = min(1.0, z / 6800.0)
                l_px[x, y] = int(round((lv ** 0.72) * 255.0))
                b_px[x, y] = 255
            else:
                l_px[x, y] = 0
                # B: Seafloor bathymetry (-7800m -> 0, 0m -> 255, nonlinear for shelf + ridge + trench clarity)
                depth = min(8200.0, max(0.0, -z))
                # Map depth smoothly so shelves (0-500m), ridges (2000-3500m), abyss (4500-5500m), trenches (6500-10800m) all separate cleanly!
                norm_h = 1.0 - (depth / 8200.0) ** 0.78
                b_px[x, y] = int(max(0, min(255, round(norm_h * 255.0))))

            # True 3x3 Sobel normal directly from lossless ETOPO1 meters!
            xm = (x - 1) % W0
            xp = (x + 1) % W0
            tl = grid[row_m + xm]; tc = grid[row_m + x]; tr = grid[row_m + xp]
            ml = grid[row + xm];                         mr = grid[row + xp]
            bl = grid[row_p + xm]; bc = grid[row_p + x]; br = grid[row_p + xp]

            dzdx = ((tr + 2 * mr + br) - (tl + 2 * ml + bl)) / (8.0 * cos_lat)
            dzdy = ((bl + 2 * bc + br) - (tl + 2 * tc + tr)) / 8.0

            # Amplify slope sensitivity nicely for both mountain ranges & ocean ridges/trenches
            scale = 1.0 / (520.0 if is_ocean else 460.0)
            nx = -dzdx * scale
            ny = -dzdy * scale
            nz = 1.0
            inv_len = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
            nx *= inv_len
            ny *= inv_len
            nz *= inv_len

            n_px[x, y] = (
                int(max(0, min(255, round((nx * 0.5 + 0.5) * 255.0)))),
                int(max(0, min(255, round((ny * 0.5 + 0.5) * 255.0)))),
                int(max(0, min(255, round((nz * 0.5 + 0.5) * 255.0)))),
            )

    W, H = 2048, 1024
    relief = Image.merge("RGB", (mask_img, land_img, bathy_img)).resize((W, H), Image.Resampling.LANCZOS)
    relief_out = os.path.join(DATA, "earth_relief_mask.png")
    relief.save(relief_out, optimize=True)

    norm_out_img = norm_img.resize((W, H), Image.Resampling.LANCZOS)
    norm_out = os.path.join(DATA, "earth_normal.jpg")
    norm_out_img.save(norm_out, quality=92, optimize=True)

    print(f"  [OK] {relief_out} ({os.path.getsize(relief_out)//1024} KB)")
    print(f"  [OK] {norm_out} ({os.path.getsize(norm_out)//1024} KB)")

    # Sanity check real bathymetry points!
    def chk(name, lat, lon):
        x = int((lon + 180) / 360 * W0) % W0
        y = int((90 - lat) / 180 * H0)
        print(f"  Check {name:20s}: elev={grid[y*W0+x]:+6d} m | bathyByte={b_px[x,y]:3d} | norm={n_px[x,y]}")

    chk("Mariana Trench", 11.3, 142.2)
    chk("Mid-Atlantic Ridge", 0.0, -25.0)
    chk("Taiwan Strait", 24.0, 119.5)
    chk("Taiwan East Cliff", 23.5, 122.2)
    chk("Himalayas", 28.0, 87.0)


if __name__ == "__main__":
    main()
