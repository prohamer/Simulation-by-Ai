"""
Generate optimized 2048x1024 NASA Blue Marble satellite, terrain+bathymetry normal map,
and land/ocean/elevation/bathymetry mask textures for realistic 3D Earth rendering.
"""
import os
from PIL import Image, ImageEnhance, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")


def main():
    bm_path = os.path.join(DATA, "raw_blue_marble.jpg")
    tp_path = os.path.join(DATA, "raw_topology.png")
    nm_path = os.path.join(DATA, "raw_normal.jpg")
    sp_path = os.path.join(DATA, "raw_specular.jpg")

    W, H = 2048, 1024
    print("Building optimized 2048x1024 satellite & relief textures...")

    bm = Image.open(bm_path).convert("RGB").resize((W, H), Image.Resampling.LANCZOS)
    tp = Image.open(tp_path).convert("L").resize((W, H), Image.Resampling.BILINEAR)
    nm = Image.open(nm_path).convert("RGB").resize((W, H), Image.Resampling.BILINEAR)
    sp = Image.open(sp_path).convert("L").resize((W, H), Image.Resampling.BILINEAR)

    # Save vibrant satellite texture
    bm_enh = ImageEnhance.Contrast(bm).enhance(1.08)
    bm_enh = ImageEnhance.Color(bm_enh).enhance(1.12)
    sat_out = os.path.join(DATA, "earth_satellite.jpg")
    bm_enh.save(sat_out, quality=86, optimize=True)

    # Extract bathymetry height channel (0 = deepest trench, 255 = shallow shelf) from Blue Marble ocean pixels
    bm_px = bm.load()
    sp_px = sp.load()
    bathy = Image.new("L", (W, H), 0)
    b_px = bathy.load()

    for y in range(H):
        for x in range(W):
            is_ocean = sp_px[x, y] > 96
            if is_ocean:
                r, g, b = bm_px[x, y]
                # NASA Blue Marble encodes deeper ocean darker (e.g. trench ~10, abyssal ~40, ridge ~85, shelf ~160+)
                lum = 0.25 * r + 0.45 * g + 0.90 * b
                # Normalize cleanly into [0, 255]
                val = int(max(0, min(255, (lum - 14.0) * 1.95)))
                b_px[x, y] = val
            else:
                b_px[x, y] = 255

    # Light smooth on bathymetry to remove JPEG block noise before shader normal derivatives
    bathy_smooth = bathy.filter(ImageFilter.GaussianBlur(radius=1.0))

    # Pack relief mask: R = oceanMask, G = landElevation, B = seafloorBathymetry
    relief = Image.merge("RGB", (sp, tp, bathy_smooth))
    relief_out = os.path.join(DATA, "earth_relief_mask.png")
    relief.save(relief_out, optimize=True)

    # Enhance normal map with bathymetry gradient over ocean pixels
    bs_px = bathy_smooth.load()
    nm_out_img = nm.copy()
    nm_px = nm_out_img.load()
    for y in range(1, H - 1):
        for x in range(W):
            if sp_px[x, y] > 140:
                xm = (x - 1) % W
                xp = (x + 1) % W
                dx = (bs_px[xp, y] - bs_px[xm, y]) * 1.35
                dy = (bs_px[x, y + 1] - bs_px[x, y - 1]) * 1.35
                nx = max(0, min(255, int(128 - dx)))
                ny = max(0, min(255, int(128 - dy)))
                nm_px[x, y] = (nx, ny, 250)

    norm_out = os.path.join(DATA, "earth_normal.jpg")
    nm_out_img.save(norm_out, quality=85, optimize=True)

    # Clean up temporary raw files
    for p in (bm_path, tp_path, nm_path, sp_path):
        if os.path.exists(p):
            os.remove(p)

    for p in (sat_out, relief_out, norm_out):
        print(f"  [OK] {os.path.basename(p)}: {os.path.getsize(p)//1024} KB")


if __name__ == "__main__":
    main()
