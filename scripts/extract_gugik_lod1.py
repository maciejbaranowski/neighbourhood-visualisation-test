"""Extract official 2024 GUGiK LoD1 buildings (LiDAR heights + BDOT10k footprints)
for our Młynarska 2 → Obornicka × Bezpieczna bounds using pure Python stdlib.

Transforms accurately between WGS84 (EPSG:4326) and Polish PUWG 1992 (EPSG:2180).
Streams CityGML via xml.etree.ElementTree.iterparse for low memory usage.
"""
import json
import math
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

CENTER_LAT = 51.1438121
CENTER_LON = 17.0305782
M_LAT = 111320.0
M_LON = 111320.0 * math.cos(math.radians(CENTER_LAT))

MIN_X, MAX_X = -435.0, 165.0
MIN_Z, MAX_Z = -155.0, 365.0

ROOT = Path(__file__).resolve().parent.parent
ZIP_PATH = ROOT / "data-raw" / "gugik_0264_lod1_2024.zip"
OUT_PATH = ROOT / "data-raw" / "gugik_buildings.json"

# WGS84 ellipsoid & PUWG 1992 (EPSG:2180) parameters
A = 6378137.0
F = 1.0 / 298.257223563
E2 = 2 * F - F * F
EP2 = E2 / (1 - E2)
K0 = 0.9993
LON0 = math.radians(19.0)
FE = 500000.0
FN = -5300000.0


def latlon_to_2180(lat_deg: float, lon_deg: float) -> tuple[float, float]:
    """Return (northing, easting) in EPSG:2180."""
    lat = math.radians(lat_deg)
    lon = math.radians(lon_deg)
    sin_l = math.sin(lat)
    cos_l = math.cos(lat)
    tan_l = math.tan(lat)

    N = A / math.sqrt(1 - E2 * sin_l * sin_l)
    T = tan_l * tan_l
    C = EP2 * cos_l * cos_l
    A_ = cos_l * (lon - LON0)

    M = A * (
        (1 - E2 / 4 - 3 * E2**2 / 64 - 5 * E2**3 / 256) * lat
        - (3 * E2 / 8 + 3 * E2**2 / 32 + 45 * E2**3 / 1024) * math.sin(2 * lat)
        + (15 * E2**2 / 256 + 45 * E2**3 / 1024) * math.sin(4 * lat)
        - (35 * E2**3 / 3072) * math.sin(6 * lat)
    )

    easting = FE + K0 * N * (
        A_
        + (1 - T + C) * A_**3 / 6
        + (5 - 18 * T + T**2 + 72 * C - 58 * EP2) * A_**5 / 120
    )
    northing = FN + K0 * (
        M
        + N * tan_l * (
            A_**2 / 2
            + (5 - T + 9 * C + 4 * C**2) * A_**4 / 24
            + (61 - 58 * T + T**2 + 600 * C - 330 * EP2) * A_**6 / 720
        )
    )
    return northing, easting


def p2180_to_latlon(northing: float, easting: float) -> tuple[float, float]:
    """Inverse EPSG:2180 (northing, easting) -> WGS84 (lat_deg, lon_deg)."""
    e1 = (1 - math.sqrt(1 - E2)) / (1 + math.sqrt(1 - E2))
    M = (northing - FN) / K0
    mu = M / (A * (1 - E2 / 4 - 3 * E2**2 / 64 - 5 * E2**3 / 256))

    phi1 = (
        mu
        + (3 * e1 / 2 - 27 * e1**3 / 32) * math.sin(2 * mu)
        + (21 * e1**2 / 16 - 55 * e1**4 / 32) * math.sin(4 * mu)
        + (151 * e1**3 / 96) * math.sin(6 * mu)
        + (1097 * e1**4 / 512) * math.sin(8 * mu)
    )

    sin_p = math.sin(phi1)
    cos_p = math.cos(phi1)
    tan_p = math.tan(phi1)
    N1 = A / math.sqrt(1 - E2 * sin_p * sin_p)
    T1 = tan_p * tan_p
    C1 = EP2 * cos_p * cos_p
    R1 = A * (1 - E2) / ((1 - E2 * sin_p * sin_p) ** 1.5)
    D = (easting - FE) / (N1 * K0)

    lat = phi1 - (N1 * tan_p / R1) * (
        D**2 / 2
        - (5 + 3 * T1 + 10 * C1 - 4 * C1**2 - 9 * EP2) * D**4 / 24
        + (61 + 90 * T1 + 298 * C1 + 45 * T1**2 - 252 * EP2 - 3 * C1**2) * D**6 / 720
    )
    lon = LON0 + (
        D
        - (1 + 2 * T1 + C1) * D**3 / 6
        + (5 - 2 * C1 + 28 * T1 - 3 * C1**2 + 8 * EP2 + 24 * T1**2) * D**5 / 120
    ) / cos_p
    return math.degrees(lat), math.degrees(lon)


def local_to_2180(x: float, z: float) -> tuple[float, float]:
    lat = CENTER_LAT - z / M_LAT
    lon = CENTER_LON + x / M_LON
    return latlon_to_2180(lat, lon)


def p2180_to_local(n: float, e: float) -> tuple[float, float]:
    lat, lon = p2180_to_latlon(n, e)
    return round((lon - CENTER_LON) * M_LON, 2), round(-(lat - CENTER_LAT) * M_LAT, 2)


def local_tag(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def parse_pos_list(text: str) -> list[tuple[float, float, float]]:
    vals = [float(v) for v in text.split()]
    out = []
    for i in range(0, len(vals) - 2, 3):
        out.append((vals[i], vals[i + 1], vals[i + 2]))
    return out


def main():
    # Compute 2180 filter box with margin
    corners = [
        local_to_2180(MIN_X - 30, MIN_Z - 30),
        local_to_2180(MAX_X + 30, MIN_Z - 30),
        local_to_2180(MIN_X - 30, MAX_Z + 30),
        local_to_2180(MAX_X + 30, MAX_Z + 30),
    ]
    n_min = min(c[0] for c in corners)
    n_max = max(c[0] for c in corners)
    e_min = min(c[1] for c in corners)
    e_max = max(c[1] for c in corners)
    print(f"Filter EPSG:2180: N=[{n_min:.1f}, {n_max:.1f}], E=[{e_min:.1f}, {e_max:.1f}]")

    # Sanity check axis order using first building
    with zipfile.ZipFile(ZIP_PATH) as zf:
        gml_names = [n for n in zf.namelist() if n.lower().endswith((".gml", ".xml"))]
        print(f"Scanning {len(gml_names)} map-sheet GML files ...")
        extracted = []
        total_b = 0
        matched_sheets = []

        for target in gml_names:
            # Quick envelope check on first 4 KB of the sheet
            with zf.open(target) as fp:
                head = fp.read(4096).decode("utf-8", errors="ignore")
            lower_m = None
            upper_m = None
            import re
            lm = re.search(r"<gml:lowerCorner>\s*([\d.\-]+)\s+([\d.\-]+)", head)
            um = re.search(r"<gml:upperCorner>\s*([\d.\-]+)\s+([\d.\-]+)", head)
            if lm and um:
                lo_e, lo_n = float(lm.group(1)), float(lm.group(2))
                hi_e, hi_n = float(um.group(1)), float(um.group(2))
                if hi_e < e_min or lo_e > e_max or hi_n < n_min or lo_n > n_max:
                    continue
                matched_sheets.append(target)
                lower_m = (lo_e, lo_n)
                upper_m = (hi_e, hi_n)
            else:
                # If no header envelope, still scan
                matched_sheets.append(target)

            ne_order = False  # GUGiK LoD1 2024 uses (E, N, Z) EPSG:2180

            with zf.open(target) as fp:
                for event, elem in ET.iterparse(fp, events=("end",)):
                    if local_tag(elem.tag) != "Building":
                        continue
                    total_b += 1

                    # Quick bounding check using first posList
                    pos_el = None
                    for sub in elem.iter():
                        if local_tag(sub.tag) == "posList" and sub.text:
                            pos_el = sub
                            break
                    if pos_el is None:
                        elem.clear()
                        continue

                    pts0 = parse_pos_list(pos_el.text)
                    if not pts0:
                        elem.clear()
                        continue

                    def split_ne(p):
                        return (p[0], p[1], p[2]) if ne_order else (p[1], p[0], p[2])

                    pn0, pe0, _ = split_ne(pts0[0])
                    if not (n_min <= pn0 <= n_max and e_min <= pe0 <= e_max):
                        elem.clear()
                        continue

                    # Parse all polygons to find lowest ring (footprint) and exact minZ/maxZ
                    all_z = []
                    rings = []
                    measured_h = None
                    storeys = None
                    func = ""
                    bclass = ""
                    roof_type = ""
                    gml_id = elem.attrib.get("{http://www.opengis.net/gml}id", f"gugik_{total_b}")
                    attrs = {}

                    for sub in elem.iter():
                        lt = local_tag(sub.tag)
                        if lt == "posList" and sub.text:
                            pts = [split_ne(p) for p in parse_pos_list(sub.text)]
                            if len(pts) >= 4:
                                zs = [p[2] for p in pts]
                                all_z.extend(zs)
                                if max(zs) - min(zs) < 0.5:
                                    rings.append((sum(zs) / len(zs), pts))
                        elif lt == "measuredHeight" and sub.text:
                            try:
                                measured_h = float(sub.text)
                            except ValueError:
                                pass
                        elif lt == "storeysAboveGround" and sub.text:
                            try:
                                storeys = int(float(sub.text))
                            except ValueError:
                                pass
                        elif lt == "function" and sub.text:
                            func = sub.text.strip()
                        elif lt == "class" and sub.text:
                            bclass = sub.text.strip()
                        elif lt == "roofType" and sub.text:
                            roof_type = sub.text.strip()
                        elif lt in ("stringAttribute", "intAttribute", "doubleAttribute"):
                            aname = sub.attrib.get("name", "")
                            val_el = next((c for c in sub if local_tag(c.tag) == "value"), None)
                            if aname and val_el is not None and val_el.text:
                                attrs[aname] = val_el.text.strip()

                    if not rings or not all_z:
                        elem.clear()
                        continue

                    min_z = min(all_z)
                    max_z = max(all_z)
                    ground_rings = [r for r in rings if r[0] <= min_z + 1.0]
                    if not ground_rings:
                        ground_rings = sorted(rings, key=lambda r: r[0])[:1]

                    def ring_area_2d(pts):
                        s = 0.0
                        for i in range(len(pts) - 1):
                            s += pts[i][1] * pts[i + 1][0] - pts[i + 1][1] * pts[i][0]
                        return abs(0.5 * s)

                    best_ring = max(ground_rings, key=lambda r: ring_area_2d(r[1]))[1]
                    poly_xz = [list(p2180_to_local(p[0], p[1])) for p in best_ring]
                    if len(poly_xz) > 3 and math.hypot(poly_xz[0][0] - poly_xz[-1][0], poly_xz[0][1] - poly_xz[-1][1]) < 0.1:
                        poly_xz.pop()
                    if len(poly_xz) < 3:
                        elem.clear()
                        continue

                    cx = sum(p[0] for p in poly_xz) / len(poly_xz)
                    cz = sum(p[1] for p in poly_xz) / len(poly_xz)
                    if not (MIN_X - 2 <= cx <= MAX_X + 2 and MIN_Z - 2 <= cz <= MAX_Z + 2):
                        elem.clear()
                        continue

                    h = measured_h if (measured_h and measured_h > 1.0) else (max_z - min_z)
                    extracted.append({
                        "id": gml_id,
                        "height": round(h, 2),
                        "groundElev": round(min_z, 2),
                        "roofElev": round(max_z, 2),
                        "storeys": storeys,
                        "function": func,
                        "class": bclass,
                        "roofType": roof_type,
                        "attrs": attrs,
                        "center": [round(cx, 2), round(cz, 2)],
                        "polygon": poly_xz,
                    })
                    elem.clear()
        print(f"Matched sheets: {matched_sheets}")

    OUT_PATH.write_text(json.dumps({"count": len(extracted), "buildings": extracted}, ensure_ascii=False), encoding="utf-8")
    print(f"Scanned {total_b} GUGiK buildings, extracted {len(extracted)} in neighborhood -> {OUT_PATH}")
    if extracted:
        print("Sample building:", json.dumps(extracted[0], ensure_ascii=False)[:320])
        heights = sorted(b["height"] for b in extracted)
        print(f"Height range: min={heights[0]}m, median={heights[len(heights)//2]}m, max={heights[-1]}m")


if __name__ == "__main__":
    main()
