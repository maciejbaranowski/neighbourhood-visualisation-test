# Neighborhood 3D Visualization Plan — Młynarska 2, Wrocław

Inspired by [koluje.pl](https://koluje.pl/) (custom **Three.js** WebGL architectural miniature with flat/matte shading, crisp dark ink outlines, vector-illustrated ground canvas, soft directional sun shadows, instanced procedural props, and a crisp 2D `<canvas>` label overlay).

## Target Area (Proof of Concept — Confirmed: 1A, 2A, 3A)
- **Anchor building:** Młynarska 2, 51-116 Wrocław, Poland (`51.1438121, 17.0305782`, Karłowice-Różanka)
- **Data source (1A):** OpenStreetMap (via Overpass API, pre-processed into `public/data/neighborhood.json`); GUGiK LoD2 roofs remain an optional future upgrade.
- **Scope (2A):** 22 closest buildings (~132 m radius around Młynarska 2 — anchor block, garages, neighboring 6-story & 3.5-story blocks, Lidl, Villa "Rosa", Shell canopy, Żmigrodzka 93b office) + surrounding street layout.
- **Visual style (3A):** `koluje.pl`-inspired architectural miniature — warm muted colors, crisp dark edge outlines, vector-illustrated ground canvas, procedural window grids, instanced trees + parked cars + streetlights, floating address/street labels, and Day / Dusk / Night toggle.
- **Goal (v1):** Clean interactive 3D visualization of the neighborhood (ready to layer custom data later).
- **Constraint:** Zero external 3D asset packs or paid APIs — rely on open map/GIS data and procedural Three.js geometry.

## Architecture
- **Stack:** Vite + TypeScript + `three` (`@types/three`) + `earcut` (or pre-baked geometry).
- **Two stacked canvases** (same pattern as `koluje.pl`):
  - `<canvas id="gl">` — WebGL 3D scene (`Three.js`).
  - `<canvas id="labels">` — crisp 2D overlay for street names / address pill badges with thin leader lines.
- **Coordinate system:** Local flat metric plane `(x, z)` in meters centered on Młynarska 2 (`y` = up), eliminating floating-point jitter.

## Steps
1. **Locate & fetch open map data**
   - Fetch exact address coordinates for Młynarska 2, Wrocław via Nominatim / OSM.
   - Pull surrounding GeoJSON data via Overpass API (`building`, `building:part`, `highway`, `landuse`, `leisure`, `amenity=parking`, `natural=tree`).
   - *(Optional upgrade)* Pull **GUGiK** LoD2 / LoD1 CityGML for Wrocław (TERYT `0264`) and NMT terrain if desired for real roof shapes / elevation.
2. **Pre-process map data into `public/data/neighborhood.json`**
   - Convert WGS84 `(lat, lon)` to local meters centered on Młynarska 2.
   - Select the closest ~10–15 buildings around Młynarska 2 plus all intersecting roads, paths, green areas, and trees in the bounding box.
   - Derive building heights from `height`, else `building:levels * 3.0m`, else sensible defaults by building type.
   - Preserve `roof:shape` / `roof:height` / `addr:housenumber` / `name` / `building` tags.
3. **Scaffold Vite + TypeScript + Three.js project**
   - Minimal dependencies, clean modular structure (`src/scene.ts`, `src/ground.ts`, `src/buildings.ts`, `src/props.ts`, `src/labels.ts`, `src/main.ts`).
4. **Build illustrated ground canvas (`CanvasTexture`)**
   - Render base surface, parks/lawns, courtyards, parking areas, sidewalks, roads, and subtle lane/crosswalk markings onto a high-res offscreen `<canvas>` mapped to the scene bounds.
   - Gives the crisp miniature-model aesthetic of `koluje.pl` without blurry satellite imagery.
5. **Build buildings with architectural miniature styling**
   - Extrude footprints (plus simple procedural roof shapes where tagged, e.g., gabled/hipped/flat).
   - Highlight **Młynarska 2** subtly (e.g., distinct accent tint or badge).
   - Apply matte architectural materials (`roughness ~0.9`, `metalness 0`) with a restrained palette.
   - Add crisp dark ink outlines via `THREE.EdgesGeometry(geo, 20)` + `THREE.LineSegments`.
   - Optional procedural window grid canvas texture for facade depth & Night mode glow.
6. **Add lighting, shadows, procedural props & labels**
   - `HemisphereLight` + `DirectionalLight` with tight-frustum `PCFSoftShadowMap` shadows.
   - Day / Dusk / Night lighting toggle.
   - Low-poly `InstancedMesh` props: trees (real OSM positions where available), simple parked cars along roads/parking lots, subtle streetlights.
   - `OrbitControls` with damping, constrained polar angle, low-FOV camera (`~30°`) for miniature diorama compression, plus quick buttons (Reset view, Top-down 2D, Day/Night).
   - Crisp 2D `<canvas id="labels">` overlay with address badges (`Młynarska 2`, neighbor numbers, street names) and leader lines.
7. **Verify visually in the browser**
   - Build & run dev server, inspect the rendered scene in the browser, verify geometry alignment, shadows, outlines, labels, and camera controls.

## Future Extension Points (not in v1)
- Swap/augment OSM footprints with GUGiK **LoD2** CityGML roofs (`.glb`).
- Add subtle terrain displacement from GUGiK **NMT** heightmap.
- Layer live or custom data (route animations, heatmaps on ground canvas, click/raycast inspection, sun/shadow time-of-day slider).
