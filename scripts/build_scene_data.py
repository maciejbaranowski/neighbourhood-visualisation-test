"""Convert data-raw/osm_raw.json into a clean local-meter scene JSON for Three.js.

Rectangular diorama bounds covering:
- Anchor: Młynarska 2, Wrocław (local 0, 0)
- Corridor southwest along Młynarska / Żmigrodzka / Obornicka
- Obornicka × Bezpieczna junction (~ -325, +248)
"""
import json
import math
from pathlib import Path

CENTER_LAT = 51.1438121
CENTER_LON = 17.0305782
METERS_PER_DEG_LAT = 111320.0
METERS_PER_DEG_LON = 111320.0 * math.cos(math.radians(CENTER_LAT))

# Rectangular diorama bounds in local meters relative to Młynarska 2 (0, 0)
MIN_X = -435.0
MAX_X = 165.0
MIN_Z = -155.0
MAX_Z = 365.0

ROOT = Path(__file__).resolve().parent.parent
RAW_PATH = ROOT / "data-raw" / "osm_raw.json"
GUGIK_PATH = ROOT / "data-raw" / "gugik_buildings.json"
OUT_PATH = ROOT / "public" / "data" / "neighborhood.json"


def to_xz(lat: float, lon: float) -> list[float]:
    x = (lon - CENTER_LON) * METERS_PER_DEG_LON
    z = -(lat - CENTER_LAT) * METERS_PER_DEG_LAT
    return [round(x, 2), round(z, 2)]


def in_bounds(x: float, z: float, pad: float = 0.0) -> bool:
    return (MIN_X - pad) <= x <= (MAX_X + pad) and (MIN_Z - pad) <= z <= (MAX_Z + pad)


def poly_area(pts: list[list[float]]) -> float:
    a = 0.0
    n = len(pts)
    for i in range(n):
        x1, z1 = pts[i]
        x2, z2 = pts[(i + 1) % n]
        a += x1 * z2 - x2 * z1
    return 0.5 * a


def clean_ring(pts: list[list[float]]) -> list[list[float]]:
    if len(pts) < 3:
        return []
    out = []
    for p in pts:
        if not out or math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) > 0.15:
            out.append(p)
    if len(out) >= 2 and math.hypot(out[0][0] - out[-1][0], out[0][1] - out[-1][1]) <= 0.15:
        out.pop()
    return out if len(out) >= 3 else []


def parse_float(val):
    if val is None:
        return None
    s = str(val).strip().lower().replace("m", "").replace(",", ".").strip()
    try:
        return float(s)
    except ValueError:
        return None


def estimate_height(tags: dict) -> tuple[float, int]:
    h = parse_float(tags.get("height"))
    lv = parse_float(tags.get("building:levels"))
    btype = tags.get("building", "yes")

    if h is not None and h > 1.5:
        est_lv = max(1, round(lv if lv else h / 3.1))
        return round(h, 2), est_lv

    if lv is not None and lv > 0:
        floor_h = 3.1 if btype in ("apartments", "residential", "office", "school", "public", "hospital") else 3.4
        if btype in ("garages", "garage"):
            floor_h = 2.9
        return round(lv * floor_h + (0.6 if btype in ("apartments", "office") else 0.35), 2), max(1, round(lv))

    defaults = {
        "garages": (3.0, 1),
        "garage": (3.0, 1),
        "shed": (2.8, 1),
        "roof": (5.2, 1),
        "service": (3.6, 1),
        "supermarket": (6.8, 1),
        "retail": (5.4, 1),
        "commercial": (7.5, 2),
        "warehouse": (7.2, 1),
        "industrial": (7.5, 1),
        "office": (11.5, 3),
        "school": (12.0, 3),
        "kindergarten": (7.5, 2),
        "house": (7.8, 2),
        "detached": (7.8, 2),
        "residential": (10.5, 3),
        "apartments": (16.0, 5),
        "yes": (6.0, 1),
    }
    return defaults.get(btype, (6.0, 1))


def centroid(pts: list[list[float]]) -> list[float]:
    return [
        round(sum(p[0] for p in pts) / len(pts), 2),
        round(sum(p[1] for p in pts) / len(pts), 2),
    ]


def point_in_poly(x: float, z: float, poly: list[list[float]]) -> bool:
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, zi = poly[i]
        xj, zj = poly[j]
        if ((zi > z) != (zj > z)) and (x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def sample_polyline(pts: list[list[float]], step: float) -> list[list[float]]:
    out = []
    if len(pts) < 2:
        return out
    acc = 0.0
    out.append(pts[0])
    for i in range(len(pts) - 1):
        x1, z1 = pts[i]
        x2, z2 = pts[i + 1]
        seg = math.hypot(x2 - x1, z2 - z1)
        if seg < 1e-3:
            continue
        pos = step - acc
        while pos <= seg:
            t = pos / seg
            out.append([round(x1 + (x2 - x1) * t, 2), round(z1 + (z2 - z1) * t, 2)])
            pos += step
        acc = seg - (pos - step)
    return out


def main():
    raw = json.loads(RAW_PATH.read_text(encoding="utf-8"))
    elements = raw.get("elements", [])

    # 1. Address nodes
    addr_nodes = []
    for e in elements:
        if e.get("type") == "node" and "addr:housenumber" in e.get("tags", {}):
            t = e["tags"]
            p = to_xz(e["lat"], e["lon"])
            if in_bounds(p[0], p[1]):
                addr_nodes.append({
                    "x": p[0],
                    "z": p[1],
                    "street": t.get("addr:street", ""),
                    "number": t.get("addr:housenumber", ""),
                })

    # 2. Buildings (keep all whose centroid is inside diorama bounds)
    buildings = []
    seen_ids = set()
    for e in elements:
        t = e.get("tags", {})
        if "building" not in t or e["id"] in seen_ids:
            continue
        raw_geom = e.get("geometry")
        if not raw_geom and e.get("members"):
            # Relation building: pick outer member ring
            for m in e["members"]:
                if m.get("role") == "outer" and m.get("geometry"):
                    raw_geom = m["geometry"]
                    break
        if not raw_geom:
            continue

        ring = clean_ring([to_xz(p["lat"], p["lon"]) for p in raw_geom])
        if not ring:
            continue
        c = centroid(ring)
        if not in_bounds(c[0], c[1], pad=-2.0):
            continue
        # Skip buildings that overhang far off the diorama plinth border
        xs = [p[0] for p in ring]
        zs = [p[1] for p in ring]
        overhang = max(MIN_X - min(xs), max(xs) - MAX_X, MIN_Z - min(zs), max(zs) - MAX_Z)
        if overhang > 2.8 and e["id"] != 1135148047:
            continue

        seen_ids.add(e["id"])
        height, levels = estimate_height(t)
        is_anchor = e["id"] == 1135148047
        label = ""
        if is_anchor:
            label = "Młynarska 2"
        elif t.get("name"):
            label = t["name"]
        elif t.get("addr:street") and t.get("addr:housenumber"):
            label = f"{t['addr:street']} {t['addr:housenumber']}"

        entrances = []
        if is_anchor:
            for a in addr_nodes:
                if a["street"] == "Młynarska" and a["number"].startswith("2") and point_in_poly(a["x"], a["z"], ring):
                    entrances.append({"label": a["number"], "x": a["x"], "z": a["z"]})

        if poly_area(ring) < 0:
            ring.reverse()

        buildings.append({
            "id": e["id"],
            "type": t.get("building", "yes"),
            "name": t.get("name", ""),
            "label": label,
            "address": f"{t.get('addr:street', '')} {t.get('addr:housenumber', '')}".strip(),
            "isAnchor": is_anchor,
            "height": height,
            "heightSource": "OSM",
            "groundElev": None,
            "levels": levels,
            "roofShape": t.get("roof:shape", "flat"),
            "roofColour": t.get("roof:colour", ""),
            "buildingColour": t.get("building:colour", ""),
            "area": round(abs(poly_area(ring)), 1),
            "center": c,
            "polygon": ring,
            "entrances": entrances,
        })

    # 2b. Upgrade building heights & roof elevation with official 2024 GUGiK LiDAR (ALS_II)
    gugik_matched = 0
    if GUGIK_PATH.exists():
        gugik = json.loads(GUGIK_PATH.read_text(encoding="utf-8")).get("buildings", [])
        for b in buildings:
            cx, cz = b["center"]
            best = None
            best_score = 1e9
            for g in gugik:
                gx, gz = g["center"]
                d = math.hypot(cx - gx, cz - gz)
                if d > 45.0:
                    continue
                # Check if either centroid lies inside the other polygon, or very close
                in_b = point_in_poly(gx, gz, b["polygon"])
                in_g = point_in_poly(cx, cz, g["polygon"])
                if in_b or in_g or d < 12.0:
                    score = d - (100.0 if (in_b and in_g) else 50.0 if (in_b or in_g) else 0.0)
                    if score < best_score:
                        best_score = score
                        best = g
            if best is not None and best["height"] > 1.8:
                b["height"] = round(best["height"], 2)
                b["heightSource"] = "GUGiK ALS_II (2024)"
                b["groundElev"] = best["groundElev"]
                # Keep estimated floors roughly consistent with measured height
                floor_h = 3.1 if b["type"] in ("apartments", "residential", "office", "house") else 3.4
                b["levels"] = max(1, round((best["height"] - 0.5) / floor_h))
                gugik_matched += 1
        print(f"Matched {gugik_matched}/{len(buildings)} buildings to GUGiK 2024 LiDAR heights")

    # 2c. Attach real LiDAR-measured stepped wings (3F / 5F / 7F) to Młynarska 2
    parts_path = ROOT / "data-raw" / "mlynarska2_parts.json"
    if parts_path.exists():
        m2_parts = json.loads(parts_path.read_text(encoding="utf-8"))
        for b in buildings:
            if b["isAnchor"]:
                b["parts"] = m2_parts
                b["height"] = max(p["height"] for p in m2_parts)
                b["levels"] = max(p["levels"] for p in m2_parts)
                b["heightSource"] = "GUGiK NMPT LiDAR (stepped 3–7F)"
                break

    buildings.sort(key=lambda b: (0 if b["isAnchor"] else 1, -b["area"]))

    # 3. Roads & highways
    road_widths = {
        "primary": 12.0,
        "primary_link": 8.0,
        "secondary": 11.0,
        "secondary_link": 7.5,
        "tertiary": 9.0,
        "tertiary_link": 6.5,
        "residential": 6.5,
        "unclassified": 6.0,
        "living_street": 5.0,
        "service": 3.8,
        "cycleway": 2.4,
        "footway": 1.8,
        "path": 1.6,
        "track": 2.6,
        "construction": 5.0,
    }
    roads = []
    street_label_points: dict[str, list[list[float]]] = {}
    for e in elements:
        t = e.get("tags", {})
        hw = t.get("highway")
        if not hw or not e.get("geometry"):
            continue
        pts = [to_xz(p["lat"], p["lon"]) for p in e["geometry"]]
        if len(pts) < 2:
            continue
        if not any(in_bounds(p[0], p[1], pad=35.0) for p in pts):
            continue
        name = t.get("name", "")
        roads.append({
            "id": e["id"],
            "kind": hw,
            "name": name,
            "width": road_widths.get(hw, 3.0),
            "surface": t.get("surface", ""),
            "points": pts,
        })
        if name:
            for p in pts:
                if in_bounds(p[0], p[1], pad=-16.0):
                    street_label_points.setdefault(name, []).append(p)

    # 4. Railways (tram tracks!)
    railways = []
    for e in elements:
        t = e.get("tags", {})
        rw = t.get("railway")
        if rw not in ("tram", "rail", "light_rail") or not e.get("geometry"):
            continue
        pts = [to_xz(p["lat"], p["lon"]) for p in e["geometry"]]
        if len(pts) >= 2 and any(in_bounds(p[0], p[1], pad=30.0) for p in pts):
            railways.append({"id": e["id"], "kind": rw, "points": pts})

    # Street labels: keep clean middle point per street name
    street_labels = []
    for name, pts in street_label_points.items():
        pts_sorted = sorted(pts, key=lambda p: (p[0], p[1]))
        mid = pts_sorted[len(pts_sorted) // 2]
        street_labels.append({"name": name, "x": round(mid[0], 2), "z": round(mid[1], 2)})

    # 5. Ground polygons + trees
    areas = []
    trees = []
    for e in elements:
        t = e.get("tags", {})
        if e.get("type") == "node" and t.get("natural") == "tree":
            p = to_xz(e["lat"], e["lon"])
            if in_bounds(p[0], p[1], pad=-4.0):
                trees.append({"x": p[0], "z": p[1], "source": "node"})
            continue

        if e.get("type") != "way" or not e.get("geometry"):
            continue

        if t.get("natural") == "tree_row":
            pts = [to_xz(p["lat"], p["lon"]) for p in e["geometry"]]
            if any(in_bounds(p[0], p[1]) for p in pts):
                for tp in sample_polyline(pts, 8.0):
                    if in_bounds(tp[0], tp[1], pad=-4.0):
                        trees.append({"x": tp[0], "z": tp[1], "source": "row"})
            continue

        kind = None
        if t.get("amenity") == "parking":
            kind = "parking"
        elif t.get("landuse") == "grass" or t.get("natural") == "grassland":
            kind = "grass"
        elif t.get("natural") == "wood":
            kind = "wood"
        elif t.get("leisure") in ("park", "garden"):
            kind = "grass"
        elif t.get("leisure") in ("fitness_station", "playground", "pitch"):
            kind = "fitness"
        elif t.get("landuse") == "residential":
            kind = "residential"
        elif t.get("landuse") in ("commercial", "retail"):
            kind = "retail"
        elif t.get("landuse") in ("industrial", "military", "railway"):
            kind = t.get("landuse")
        elif t.get("landuse") == "allotments":
            kind = "allotments"

        if not kind:
            continue

        ring = clean_ring([to_xz(p["lat"], p["lon"]) for p in e["geometry"]])
        if not ring:
            continue
        if not any(in_bounds(p[0], p[1], pad=40.0) for p in ring):
            continue
        if poly_area(ring) < 0:
            ring.reverse()
        areas.append({
            "id": e["id"],
            "kind": kind,
            "area": round(abs(poly_area(ring)), 1),
            "polygon": ring,
        })

    # Populate wood polygons with deterministic low-poly trees
    for a in areas:
        if a["kind"] == "wood":
            xs = [p[0] for p in a["polygon"]]
            zs = [p[1] for p in a["polygon"]]
            x0, x1 = max(min(xs), MIN_X + 6), min(max(xs), MAX_X - 6)
            z0, z1 = max(min(zs), MIN_Z + 6), min(max(zs), MAX_Z - 6)
            step = 13.0
            row_idx = 0
            z = z0 + 4.0
            while z < z1 - 3.0:
                x = x0 + 4.0 + (step * 0.5 if row_idx % 2 else 0.0)
                while x < x1 - 3.0:
                    jx = math.sin(x * 0.37 + z * 0.21) * 2.5
                    jz = math.cos(x * 0.29 - z * 0.43) * 2.5
                    tx, tz = round(x + jx, 2), round(z + jz, 2)
                    if point_in_poly(tx, tz, a["polygon"]):
                        trees.append({"x": tx, "z": tz, "source": "wood"})
                    x += step
                z += step * 0.9
                row_idx += 1

    # Filter out trees inside buildings & deduplicate close trees
    building_polys = [b["polygon"] for b in buildings]
    filtered_trees = []
    for tr in trees:
        x, z = tr["x"], tr["z"]
        if any(point_in_poly(x, z, bp) for bp in building_polys):
            continue
        if any(math.hypot(x - o["x"], z - o["z"]) < 5.0 for o in filtered_trees):
            continue
        filtered_trees.append(tr)

    # Also detect Obornicka × Bezpieczna junction landmark coordinate
    junction = {"name": "Obornicka × Bezpieczna", "x": -324.7, "z": 247.5}

    scene = {
        "meta": {
            "title": "Młynarska 2 → Obornicka / Bezpieczna",
            "subtitle": "Karłowice-Różanka, Wrocław • OpenStreetMap PoC",
            "center": {"lat": CENTER_LAT, "lon": CENTER_LON},
            "bounds": {"minX": MIN_X, "maxX": MAX_X, "minZ": MIN_Z, "maxZ": MAX_Z},
            "halfSize": max(abs(MIN_X), abs(MAX_X), abs(MIN_Z), abs(MAX_Z)),
            "attribution": "© OpenStreetMap contributors (ODbL)",
        },
        "buildings": buildings,
        "roads": roads,
        "railways": railways,
        "areas": areas,
        "trees": filtered_trees,
        "streetLabels": street_labels,
        "landmarks": [junction],
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(scene, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    print(f"Wrote {OUT_PATH} ({OUT_PATH.stat().st_size / 1024:.1f} KB)")
    print(f"  Bounds: X=[{MIN_X}, {MAX_X}] ({MAX_X-MIN_X:.0f}m) × Z=[{MIN_Z}, {MAX_Z}] ({MAX_Z-MIN_Z:.0f}m)")
    print(f"  Buildings: {len(buildings)}")
    print(f"  Roads: {len(roads)} | Railways: {len(railways)}")
    print(f"  Areas: {len(areas)} | Trees: {len(filtered_trees)}")
    print(f"  Street labels ({len(street_labels)}): {sorted(s['name'] for s in street_labels)}")
    named_b = [b["label"] for b in buildings if b["label"] and not b["isAnchor"]]
    print(f"  Labeled buildings ({len(named_b)}): {named_b[:20]}")


if __name__ == "__main__":
    main()
