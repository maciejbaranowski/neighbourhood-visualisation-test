"""Fetch OpenStreetMap data covering Młynarska 2, Wrocław through
the Obornicka / Bezpieczna junction.

Uses Overpass API (fast bbox query) with automatic fallback to the
official OpenStreetMap v0.6 map XML endpoint if Overpass is busy.
"""
import json
import math
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

CENTER_LAT = 51.1438121
CENTER_LON = 17.0305782
METERS_PER_DEG_LAT = 111320.0
METERS_PER_DEG_LON = 111320.0 * math.cos(math.radians(CENTER_LAT))

# Rectangular diorama bounds in local meters relative to Młynarska 2 (0, 0)
# Covers Młynarska 2 + Żmigrodzka corridor + Obornicka × Bezpieczna junction (-325, +248)
BOUNDS = {
    "minX": -435.0,
    "maxX": 165.0,
    "minZ": -155.0,
    "maxZ": 365.0,
}

# Fetch slightly wider than BOUNDS so roads & edge buildings clip cleanly
PAD = 45.0
MIN_LAT = CENTER_LAT - (BOUNDS["maxZ"] + PAD) / METERS_PER_DEG_LAT
MAX_LAT = CENTER_LAT - (BOUNDS["minZ"] - PAD) / METERS_PER_DEG_LAT
MIN_LON = CENTER_LON + (BOUNDS["minX"] - PAD) / METERS_PER_DEG_LON
MAX_LON = CENTER_LON + (BOUNDS["maxX"] + PAD) / METERS_PER_DEG_LON

OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

QUERY = f"""
[out:json][timeout:40];
(
  way["building"]({MIN_LAT:.6f},{MIN_LON:.6f},{MAX_LAT:.6f},{MAX_LON:.6f});
  relation["building"]({MIN_LAT:.6f},{MIN_LON:.6f},{MAX_LAT:.6f},{MAX_LON:.6f});
  way["building:part"]({MIN_LAT:.6f},{MIN_LON:.6f},{MAX_LAT:.6f},{MAX_LON:.6f});
  way["highway"]({MIN_LAT:.6f},{MIN_LON:.6f},{MAX_LAT:.6f},{MAX_LON:.6f});
  way["landuse"]({MIN_LAT:.6f},{MIN_LON:.6f},{MAX_LAT:.6f},{MAX_LON:.6f});
  way["leisure"]({MIN_LAT:.6f},{MIN_LON:.6f},{MAX_LAT:.6f},{MAX_LON:.6f});
  way["amenity"="parking"]({MIN_LAT:.6f},{MIN_LON:.6f},{MAX_LAT:.6f},{MAX_LON:.6f});
  way["natural"]({MIN_LAT:.6f},{MIN_LON:.6f},{MAX_LAT:.6f},{MAX_LON:.6f});
  way["railway"]({MIN_LAT:.6f},{MIN_LON:.6f},{MAX_LAT:.6f},{MAX_LON:.6f});
  node["natural"="tree"]({MIN_LAT:.6f},{MIN_LON:.6f},{MAX_LAT:.6f},{MAX_LON:.6f});
  node["addr:housenumber"]({MIN_LAT:.6f},{MIN_LON:.6f},{MAX_LAT:.6f},{MAX_LON:.6f});
);
out body geom;
"""


def fetch_overpass() -> dict:
    data = urllib.parse.urlencode({"data": QUERY}).encode("utf-8")
    for url in OVERPASS_ENDPOINTS:
        try:
            print(f"Querying {url} ...")
            req = urllib.request.Request(
                url,
                data=data,
                headers={"User-Agent": "wizualizacje-neighborhood-poc/0.2 (local dev)"},
            )
            with urllib.request.urlopen(req, timeout=35) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as e:
            print(f"  Overpass failed: {e}")
    raise RuntimeError("All Overpass endpoints failed")


def fetch_osm_api_xml() -> dict:
    """Fallback: download official OSM v0.6 XML map dump and normalize to Overpass-like JSON."""
    url = f"https://api.openstreetmap.org/api/0.6/map?bbox={MIN_LON:.6f},{MIN_LAT:.6f},{MAX_LON:.6f},{MAX_LAT:.6f}"
    print(f"Fallback: downloading OSM API v0.6 XML from {url} ...")
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "wizualizacje-neighborhood-poc/0.2 (local dev)"},
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        xml_bytes = resp.read()

    root = ET.fromstring(xml_bytes)
    nodes: dict[str, tuple[float, float]] = {}
    elements = []

    for n in root.findall("node"):
        nid = n.attrib["id"]
        lat = float(n.attrib["lat"])
        lon = float(n.attrib["lon"])
        nodes[nid] = (lat, lon)
        tags = {t.attrib["k"]: t.attrib["v"] for t in n.findall("tag")}
        if tags.get("natural") == "tree" or "addr:housenumber" in tags:
            elements.append({
                "type": "node",
                "id": int(nid),
                "lat": lat,
                "lon": lon,
                "tags": tags,
            })

    keep_keys = ("building", "building:part", "highway", "landuse", "leisure", "natural", "railway")
    way_by_id: dict[str, dict] = {}
    for w in root.findall("way"):
        wid = w.attrib["id"]
        tags = {t.attrib["k"]: t.attrib["v"] for t in w.findall("tag")}
        nds = [nd.attrib["ref"] for nd in w.findall("nd")]
        geom = [{"lat": nodes[ref][0], "lon": nodes[ref][1]} for ref in nds if ref in nodes]
        way_by_id[wid] = {"geom": geom, "tags": tags}
        if any(k in tags for k in keep_keys) or tags.get("amenity") == "parking":
            elements.append({
                "type": "way",
                "id": int(wid),
                "tags": tags,
                "geometry": geom,
            })

    for rel in root.findall("relation"):
        tags = {t.attrib["k"]: t.attrib["v"] for t in rel.findall("tag")}
        if "building" in tags or "landuse" in tags:
            members = []
            for m in rel.findall("member"):
                if m.attrib.get("type") == "way" and m.attrib.get("ref") in way_by_id:
                    members.append({
                        "type": "way",
                        "ref": int(m.attrib["ref"]),
                        "role": m.attrib.get("role", ""),
                        "geometry": way_by_id[m.attrib["ref"]]["geom"],
                    })
            if members:
                elements.append({
                    "type": "relation",
                    "id": int(rel.attrib["id"]),
                    "tags": tags,
                    "members": members,
                })

    print(f"Parsed {len(elements)} relevant elements from OSM API v0.6 ({len(xml_bytes)/1024:.0f} KB XML)")
    return {"elements": elements}


def main():
    try:
        raw = fetch_overpass()
    except Exception:
        raw = fetch_osm_api_xml()

    out_dir = Path(__file__).resolve().parent.parent / "data-raw"
    out_dir.mkdir(exist_ok=True)
    raw_path = out_dir / "osm_raw.json"
    raw_path.write_text(json.dumps(raw, ensure_ascii=False), encoding="utf-8")

    els = raw.get("elements", [])
    buildings = [e for e in els if "building" in e.get("tags", {})]
    highways = [e for e in els if "highway" in e.get("tags", {})]
    railways = [e for e in els if "railway" in e.get("tags", {})]
    trees = [e for e in els if e.get("type") == "node" and e.get("tags", {}).get("natural") == "tree"]

    print(f"\nSaved {raw_path} ({raw_path.stat().st_size / 1024:.0f} KB)")
    print(f"  Total elements: {len(els)}")
    print(f"  Buildings: {len(buildings)}")
    print(f"  Highways: {len(highways)}")
    print(f"  Railways: {len(railways)}")
    print(f"  Tree nodes: {len(trees)}")


if __name__ == "__main__":
    main()
