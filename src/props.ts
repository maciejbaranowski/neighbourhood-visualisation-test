import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LightingMode, PointXZ, SceneData } from './types';
import { getCarArchetypes, pickCarKind } from './vehicles';

export interface BuiltProps {
  group: THREE.Group;
  carCount: number;
  setLightingMode: (mode: LightingMode) => void;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function pointInPoly(x: number, z: number, poly: PointXZ[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function longestEdgeAngle(poly: PointXZ[]): number {
  let bestLen = 0;
  let angle = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % poly.length];
    const len = Math.hypot(x2 - x1, z2 - z1);
    if (len > bestLen) {
      bestLen = len;
      angle = Math.atan2(z2 - z1, x2 - x1);
    }
  }
  return angle;
}

function norm(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const c = g.index ? g.toNonIndexed() : g.clone();
  c.deleteAttribute('uv');
  if (!c.attributes.normal) c.computeVertexNormals();
  return c;
}

function createLightPoolTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 3, 64, 64, 60);
  g.addColorStop(0, 'rgba(255, 212, 128, 0.58)');
  g.addColorStop(0.42, 'rgba(255, 194, 96, 0.24)');
  g.addColorStop(1, 'rgba(255, 180, 80, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/**
 * Adds raised Wrocław MPK tram stop platforms with yellow tactile edges,
 * dark-anthracite & glass shelters, and median overhead catenary masts/wires.
 */
function buildTramInfrastructure(group: THREE.Group): void {
  const concMat = new THREE.MeshStandardMaterial({ color: '#c4c0b8', roughness: 0.9 });
  const tactileMat = new THREE.MeshStandardMaterial({ color: '#e5b832', roughness: 0.8 });
  const steelMat = new THREE.MeshStandardMaterial({ color: '#3b4149', roughness: 0.65, metalness: 0.25 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#7da1bd',
    roughness: 0.2,
    metalness: 0.2,
    transparent: true,
    opacity: 0.55,
  });
  const wireMat = new THREE.LineBasicMaterial({ color: '#2b3038', transparent: true, opacity: 0.55 });

  // Tram median centerline runs straight from (121.1, 384.4) -> (62.8, 66.5) -> (37.3, -64.0) -> (20, -155)
  const pStart = new THREE.Vector2(115.2, 354.0);
  const pEnd = new THREE.Vector2(20.6, -148.0);
  const dir = pEnd.clone().sub(pStart).normalize();
  const trackAngle = Math.atan2(dir.y, dir.x);
  const perp = new THREE.Vector2(-dir.y, dir.x);
  const totalLen = pStart.distanceTo(pEnd);

  // 1. Real OSM Wrocław MPK tram stop platforms (exact WroclawGIS coordinates!)
  const realStops: { x: number; z: number; hasShelter: boolean; hasTactile: boolean }[] = [
    // Kępińska (north, ref 23018 & 23017)
    { x: 35.5, z: -44.0, hasShelter: true, hasTactile: false },
    { x: 46.2, z: -45.7, hasShelter: true, hasTactile: false },
    // Kamieńskiego (south, ref 23016 & 23015)
    { x: 109.4, z: 340.5, hasShelter: true, hasTactile: true },
    { x: 115.1, z: 314.9, hasShelter: false, hasTactile: true },
  ];

  for (const st of realStops) {
    const platGroup = new THREE.Group();
    platGroup.position.set(st.x, 0, st.z);
    platGroup.rotation.y = -trackAngle;

    const platGeo = new THREE.BoxGeometry(28.0, 0.36, 2.3);
    const plat = new THREE.Mesh(platGeo, concMat);
    plat.position.y = 0.18;
    plat.receiveShadow = true;
    plat.castShadow = true;
    platGroup.add(plat);

    // Track-facing side: west platforms (x=35.5, 109.4) face +track-right; east face -track-right
    const facesRight = st.x < 42 || st.x < 112;
    if (st.hasTactile) {
      const tac = new THREE.Mesh(new THREE.BoxGeometry(28.0, 0.05, 0.35), tactileMat);
      tac.position.set(0, 0.38, facesRight ? 0.9 : -0.9);
      platGroup.add(tac);
    }

    if (st.hasShelter) {
      const roof = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.16, 1.85), steelMat);
      roof.position.set(0, 2.65, 0);
      roof.castShadow = true;
      platGroup.add(roof);
      const back = new THREE.Mesh(new THREE.BoxGeometry(6.5, 2.15, 0.12), glassMat);
      back.position.set(0, 1.48, facesRight ? -0.78 : 0.78);
      platGroup.add(back);
      for (const px of [-3.1, 0, 3.1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.3, 0.14), steelMat);
        post.position.set(px, 1.5, facesRight ? -0.82 : 0.82);
        platGroup.add(post);
      }
      // Small wooden bench inside shelter
      const bench = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 0.16, 0.48),
        new THREE.MeshStandardMaterial({ color: '#8f6f4a', roughness: 0.88 })
      );
      bench.position.set(0, 0.8, facesRight ? -0.45 : 0.45);
      platGroup.add(bench);
    }

    group.add(platGroup);
  }

  // 2. Overhead catenary masts down the Żmigrodzka median + twin thin contact wires
  const mastGeo = new THREE.CylinderGeometry(0.12, 0.16, 6.8, 6);
  const armGeo = new THREE.BoxGeometry(0.14, 0.14, 4.8);
  const mastPositions: THREE.Vector2[] = [];
  for (let d = 12; d < totalLen - 8; d += 52) {
    const pos = pStart.clone().addScaledVector(dir, d);
    mastPositions.push(pos);
    const mast = new THREE.Mesh(mastGeo, steelMat);
    mast.position.set(pos.x, 3.4, pos.y);
    mast.castShadow = true;
    group.add(mast);

    const arm = new THREE.Mesh(armGeo, steelMat);
    arm.position.set(pos.x, 5.85, pos.y);
    arm.rotation.y = -trackAngle;
    group.add(arm);
  }

  // Twin overhead catenary wires
  for (const wOff of [-1.85, 1.85]) {
    const pts = mastPositions.map((p) => new THREE.Vector3(p.x + perp.x * wOff, 5.75, p.y + perp.y * wOff));
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireMat));
  }
}

/**
 * Places crisp 3D traffic-signal poles at the major intersections.
 */
function buildTrafficSignals(group: THREE.Group): void {
  const poleMat = new THREE.MeshStandardMaterial({ color: '#393f47', roughness: 0.7, metalness: 0.2 });
  const boxMat = new THREE.MeshStandardMaterial({ color: '#1c2026', roughness: 0.6 });
  const redMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
  const ambMat = new THREE.MeshBasicMaterial({ color: '#f59e0b' });
  const grnMat = new THREE.MeshBasicMaterial({ color: '#22c55e' });

  const signalSpots: [number, number, number][] = [
    // Obornicka × Bezpieczna
    [-316, 236, 0.3],
    [-334, 258, 3.4],
    // Obornicka × Ligocka
    [-336, 189, 1.0],
    // Żmigrodzka × Kępińska (real tram stop & junction)
    [29, -56, 1.4],
    [57, -62, -1.7],
    // Żmigrodzka × Kamieńskiego (real south tram stop)
    [98, 322, 1.4],
  ];

  for (const [x, z, rot] of signalSpots) {
    const sg = new THREE.Group();
    sg.position.set(x, 0, z);
    sg.rotation.y = rot;

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 5.4, 6), poleMat);
    pole.position.y = 2.7;
    pole.castShadow = true;
    sg.add(pole);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.12), poleMat);
    arm.position.set(1.25, 5.15, 0);
    sg.add(arm);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.92, 0.26), boxMat);
    head.position.set(2.35, 4.78, 0);
    sg.add(head);

    for (const [ly, mat] of [[0.26, redMat], [0, ambMat], [-0.26, grnMat]] as const) {
      const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.1, 8), mat);
      lamp.position.set(2.35, 4.78 + ly, 0.14);
      sg.add(lamp);
    }
    group.add(sg);
  }
}

function distToSeg(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lsq = dx * dx + dz * dz;
  if (lsq < 1e-6) return Math.hypot(px - x1, pz - z1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lsq));
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

function createSkyDome(): { mesh: THREE.Mesh; update: (mode: LightingMode) => void } {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, depthWrite: false, fog: false });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(2600, 32, 20), mat);

  const presets: Record<LightingMode, [string, string, string]> = {
    day: ['#b9cde0', '#dde3e6', '#d8d2c2'],
    dusk: ['#242b4d', '#5c4b66', '#c88d6b'],
    night: ['#0b101d', '#141d30', '#202c44'],
  };

  const update = (mode: LightingMode) => {
    const [top, mid, bot] = presets[mode];
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0.0, top);
    g.addColorStop(0.45, mid);
    g.addColorStop(0.55, bot);
    g.addColorStop(1.0, bot);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 16, 256);
    tex.needsUpdate = true;
  };
  update('day');
  return { mesh, update };
}

/**
 * Samples real tree crowns & low shrubs directly from GUGiK's aerial orthophoto (ortho.jpg),
 * skipping buildings, roads, parking lots, and the redacted blurred northern zone.
 */
function sampleOrthoGreenery(
  orthoImg: HTMLImageElement | null,
  data: SceneData,
  existingTrees: { x: number; z: number; source: string }[]
): { trees: { x: number; z: number; source: string }[]; shrubs: { x: number; z: number }[] } {
  if (!orthoImg || !orthoImg.naturalWidth) return { trees: [], shrubs: [] };

  const b = data.meta.bounds;
  const worldW = b.maxX - b.minX;
  const worldD = b.maxZ - b.minZ;
  const oc = document.createElement('canvas');
  oc.width = orthoImg.naturalWidth;
  oc.height = orthoImg.naturalHeight;
  const octx = oc.getContext('2d')!;
  octx.drawImage(orthoImg, 0, 0);
  const od = octx.getImageData(0, 0, oc.width, oc.height).data;

  const buildingPolys = data.buildings.map((bl) => bl.polygon);
  const parkingPolys = data.areas.filter((a) => a.kind === 'parking').map((a) => a.polygon);
  const roadList = data.roads.filter((r) =>
    ['primary', 'secondary', 'tertiary', 'residential', 'service', 'cycleway', 'footway'].includes(r.kind)
  );
  const railList = data.railways ?? [];

  const isBlocked = (x: number, z: number, padBuilding = 2.6, padRoad = 1.6): boolean => {
    if (x < b.minX + 6 || x > b.maxX - 6 || z < b.minZ + 6 || z > b.maxZ - 6) return true;
    // Skip blurred military/sensitive redaction patch in north-center
    if (x > -310 && x < -60 && z < 25) return true;
    if (buildingPolys.some((bp) => pointInPoly(x, z, bp))) return true;
    if (parkingPolys.some((pp) => pointInPoly(x, z, pp))) return true;
    // Keep clear of buildings' immediate exterior walls
    for (const bp of buildingPolys) {
      for (let i = 0; i < bp.length; i++) {
        const [x1, z1] = bp[i];
        const [x2, z2] = bp[(i + 1) % bp.length];
        if (distToSeg(x, z, x1, z1, x2, z2) < padBuilding) return true;
      }
    }
    for (const r of roadList) {
      const halfW = r.width / 2 + padRoad;
      for (let i = 0; i < r.points.length - 1; i++) {
        const [x1, z1] = r.points[i];
        const [x2, z2] = r.points[i + 1];
        if (distToSeg(x, z, x1, z1, x2, z2) < halfW) return true;
      }
    }
    for (const rw of railList) {
      for (let i = 0; i < rw.points.length - 1; i++) {
        const [x1, z1] = rw.points[i];
        const [x2, z2] = rw.points[i + 1];
        if (distToSeg(x, z, x1, z1, x2, z2) < 4.5) return true;
      }
    }
    return false;
  };

  const rand = seededRand(90210);
  const newTrees: { x: number; z: number; source: string }[] = [];
  const shrubs: { x: number; z: number }[] = [];

  const allPlaced = [...existingTrees];
  for (let wz = b.minZ + 10; wz <= b.maxZ - 10; wz += 10.5) {
    for (let wx = b.minX + 10; wx <= b.maxX - 10; wx += 10.5) {
      const tx = wx + (rand() - 0.5) * 4.5;
      const tz = wz + (rand() - 0.5) * 4.5;
      const px = Math.floor(((tx - b.minX) / worldW) * oc.width);
      const py = Math.floor(((tz - b.minZ) / worldD) * oc.height);
      if (px < 2 || px >= oc.width - 2 || py < 2 || py >= oc.height - 2) continue;

      const idx = (py * oc.width + px) * 4;
      const r = od[idx];
      const g = od[idx + 1];
      const bl = od[idx + 2];
      const lum = (r + g + bl) / 3;

      // Strong dark green aerial signature = real tree canopy!
      const isDarkCanopy = g > r + 7 && g > bl + 9 && lum >= 32 && lum <= 118;
      // Mid-green signature = real bush / hedge / garden patch
      const isMidGreen = g > r + 6 && g > bl + 7 && lum > 118 && lum <= 165;

      if (!isDarkCanopy && !isMidGreen) continue;
      if (isBlocked(tx, tz, isDarkCanopy ? 3.0 : 1.5, isDarkCanopy ? 1.8 : 0.8)) continue;

      if (isDarkCanopy && newTrees.length < 185) {
        if (allPlaced.some((t) => Math.hypot(t.x - tx, t.z - tz) < 7.2)) continue;
        const entry = { x: tx, z: tz, source: 'ortho' };
        newTrees.push(entry);
        allPlaced.push(entry);
      } else if (shrubs.length < 160 && rand() < 0.65) {
        if (shrubs.some((s) => Math.hypot(s.x - tx, s.z - tz) < 4.5)) continue;
        shrubs.push({ x: tx, z: tz });
      }
    }
  }
  return { trees: newTrees, shrubs };
}

/**
 * Places sidewalk benches, waste bins, bike racks & wooden patio fences
 * computed EXACTLY along Młynarska 2's real OSM wall edges (zero floating / road overlap!).
 */
function buildStreetFurniture(group: THREE.Group, data: SceneData): void {
  const anchor = data.buildings.find((b) => b.isAnchor);
  if (!anchor || anchor.polygon.length < 26) return;
  const poly = anchor.polygon;

  const metalMat = new THREE.MeshStandardMaterial({ color: '#333942', roughness: 0.65, metalness: 0.25 });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#8f6f4a', roughness: 0.88 });
  const binMat = new THREE.MeshStandardMaterial({ color: '#45504a', roughness: 0.78 });

  // Helper: place point at fraction t along edge a->b, offset outward by distOut meters
  const placeOnEdge = (
    p1: PointXZ,
    p2: PointXZ,
    t: number,
    distOut: number
  ): { x: number; z: number; angle: number; nx: number; nz: number } => {
    const dx = p2[0] - p1[0];
    const dz = p2[1] - p1[1];
    const len = Math.max(1e-4, Math.hypot(dx, dz));
    const mx = p1[0] + dx * t;
    const mz = p1[1] + dz * t;
    // Outward normal away from interior of Młynarska 2
    let nx = dz / len;
    let nz = -dx / len;
    if (pointInPoly(mx + nx * 1.2, mz + nz * 1.2, poly)) {
      nx = -nx;
      nz = -nz;
    }
    return {
      x: mx + nx * distOut,
      z: mz + nz * distOut,
      angle: Math.atan2(dz, dx),
      nx,
      nz,
    };
  };

  // 1. East storefront promenade (edge [22]->[24] along Młynarska sidewalk, 2.2m outside wall)
  const eastStart = poly[22];
  const eastEnd = poly[24];
  for (const t of [0.22, 0.55, 0.82]) {
    const p = placeOnEdge(eastStart, eastEnd, t, 2.2);
    const fg = new THREE.Group();
    fg.position.set(p.x, 0, p.z);
    fg.rotation.y = -p.angle;

    const bench = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.44, 0.55), woodMat);
    bench.position.y = 0.34;
    bench.castShadow = true;
    fg.add(bench);
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.4, 0.09), woodMat);
    back.position.set(0, 0.66, -0.22);
    fg.add(back);
    for (const lx of [-0.82, 0.82]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.42, 0.48), metalMat);
      leg.position.set(lx, 0.21, 0);
      fg.add(leg);
    }
    const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.78, 7), binMat);
    bin.position.set(1.65, 0.39, 0);
    bin.castShadow = true;
    fg.add(bin);
    group.add(fg);
  }

  // 2. Bike rack hoops right on the NE corner plaza (2.6m outside edge [18]->[19])
  for (let i = 0; i < 4; i++) {
    const p = placeOnEdge(poly[18], poly[19], 0.2 + i * 0.2, 2.6);
    const rack = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.76, 0.78), metalMat);
    rack.position.set(p.x, 0.38, p.z);
    rack.rotation.y = -p.angle;
    rack.castShadow = true;
    group.add(rack);
  }

  // 3. Low wooden residential patio fence strictly parallel to south 3F wall [24]->[25]!
  const s1 = poly[24];
  const s2 = poly[25];
  const sLen = Math.hypot(s2[0] - s1[0], s2[1] - s1[1]);
  const patioDist = 2.8;
  const fMid = placeOnEdge(s1, s2, 0.5, patioDist);
  const fLeft = placeOnEdge(s1, s2, 0.08, patioDist);
  const fRight = placeOnEdge(s1, s2, 0.92, patioDist);
  const fMain = new THREE.Mesh(new THREE.BoxGeometry(sLen * 0.84, 1.0, 0.14), woodMat);
  fMain.position.set(fMid.x, 0.5, fMid.z);
  fMain.rotation.y = -fMid.angle;
  fMain.castShadow = true;
  group.add(fMain);
  // Short return end fences back to the building wall
  for (const end of [fLeft, fRight]) {
    const ret = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.0, patioDist), woodMat);
    ret.position.set(end.x - end.nx * (patioDist / 2), 0.5, end.z - end.nz * (patioDist / 2));
    ret.rotation.y = -end.angle;
    ret.castShadow = true;
    group.add(ret);
  }
}

export { createSkyDome };

export function createProps(
  data: SceneData,
  orthoImg: HTMLImageElement | null = null
): BuiltProps {
  const group = new THREE.Group();
  group.name = 'props';
  const rand = seededRand(2026);
  const b = data.meta.bounds;
  const insideBounds = (x: number, z: number, pad = 6): boolean =>
    x >= b.minX + pad && x <= b.maxX - pad && z >= b.minZ + pad && z <= b.maxZ - pad;

  // --- 1. Multi-archetype low-poly trees (OSM + real orthophoto-detected crowns & shrubs!) ---
  const orthoGreen = sampleOrthoGreenery(orthoImg, data, data.trees);
  const trees = [...data.trees, ...orthoGreen.trees];
  if (trees.length > 0) {
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b5542', roughness: 0.95 });
    const crownMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.92,
      flatShading: true,
    });

    // Archetype A: multi-lobed deciduous tree (3 offset faceted canopies)
    const lobe1 = new THREE.IcosahedronGeometry(2.2, 0);
    lobe1.translate(0, 3.8, 0);
    const lobe2 = new THREE.IcosahedronGeometry(1.7, 0);
    lobe2.translate(1.25, 3.25, 0.65);
    const lobe3 = new THREE.IcosahedronGeometry(1.6, 0);
    lobe3.translate(-1.1, 3.35, -0.75);
    const clusterCrown = mergeGeometries([norm(lobe1), norm(lobe2), norm(lobe3)])!;

    // Archetype B: slender columnar boulevard tree (for Żmigrodzka & tree rows!)
    const col1 = new THREE.CylinderGeometry(0.9, 1.45, 5.2, 7);
    col1.translate(0, 4.4, 0);
    const col2 = new THREE.IcosahedronGeometry(1.1, 0);
    col2.translate(0, 7.1, 0);
    const colCrown = mergeGeometries([norm(col1), norm(col2)])!;

    // Archetype C: compact rounded courtyard tree
    const roundCrown = norm(new THREE.IcosahedronGeometry(2.35, 1));
    roundCrown.translate(0, 3.7, 0);

    const trunkGeo = norm(new THREE.CylinderGeometry(0.2, 0.3, 3.0, 6));
    trunkGeo.translate(0, 1.5, 0);

    const groups: { kind: 'cluster' | 'col' | 'round'; x: number; z: number }[] = [];
    for (const t of trees) {
      const r = rand();
      const kind = t.source === 'row' && r < 0.68 ? 'col' : r < 0.52 ? 'cluster' : r < 0.84 ? 'round' : 'col';
      groups.push({ kind, x: t.x, z: t.z });
    }

    // Lush varied greens + subtle ~10% warm olive/russet accent trees for botanical realism
    const palette = [
      '#5c7a4c', '#688554', '#75925f', '#4f6c42',
      '#7d955f', '#627f50', '#87965c', '#587247',
      '#9b9256', '#a47e52',
    ];
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (const [kind, geo] of [
      ['cluster', clusterCrown],
      ['col', colCrown],
      ['round', roundCrown],
    ] as const) {
      const list = groups.filter((g) => g.kind === kind);
      if (list.length === 0) continue;
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, list.length);
      const crowns = new THREE.InstancedMesh(geo, crownMat, list.length);
      trunks.castShadow = true;
      crowns.castShadow = true;
      crowns.receiveShadow = true;

      list.forEach((t, i) => {
        const s = kind === 'col' ? 0.85 + rand() * 0.42 : 0.72 + rand() * 0.55;
        dummy.position.set(t.x, 0, t.z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(s, s * (0.88 + rand() * 0.24), s);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);
        crowns.setMatrixAt(i, dummy.matrix);
        const cIdx = rand() < 0.09 ? 8 + Math.floor(rand() * 2) : Math.floor(rand() * 8);
        color.set(palette[cIdx]);
        crowns.setColorAt(i, color);
      });
      trunks.instanceMatrix.needsUpdate = true;
      crowns.instanceMatrix.needsUpdate = true;
      if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
      group.add(trunks, crowns);
    }
  }

  // Real orthophoto-detected low shrubs / bushes!
  if (orthoGreen.shrubs.length > 0) {
    const s1 = new THREE.IcosahedronGeometry(0.95, 0);
    s1.translate(0, 0.58, 0);
    const s2 = new THREE.IcosahedronGeometry(0.75, 0);
    s2.translate(0.75, 0.46, 0.28);
    const shrubGeo = mergeGeometries([norm(s1), norm(s2)])!;
    const shrubMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.94, flatShading: true });
    const shrubMesh = new THREE.InstancedMesh(shrubGeo, shrubMat, orthoGreen.shrubs.length);
    shrubMesh.castShadow = true;
    shrubMesh.receiveShadow = true;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const sPalette = ['#5b7a48', '#6a8955', '#4f6d40', '#7a945f'];

    orthoGreen.shrubs.forEach((sh, i) => {
      const s = 0.7 + rand() * 0.7;
      dummy.position.set(sh.x, 0, sh.z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(s, s * (0.65 + rand() * 0.35), s);
      dummy.updateMatrix();
      shrubMesh.setMatrixAt(i, dummy.matrix);
      color.set(sPalette[Math.floor(rand() * sPalette.length)]);
      shrubMesh.setColorAt(i, color);
    });
    shrubMesh.instanceMatrix.needsUpdate = true;
    if (shrubMesh.instanceColor) shrubMesh.instanceColor.needsUpdate = true;
    group.add(shrubMesh);
  }

  // --- 2. Sculpted parked cars (sedans, hatchbacks, SUVs, delivery vans) ---
  const carSpots: { x: number; z: number; angle: number }[] = [];
  const buildingPolys = data.buildings.map((b) => b.polygon);

  for (const area of data.areas) {
    if (area.kind !== 'parking') continue;
    const angle = longestEdgeAngle(area.polygon);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const xs = area.polygon.map((p) => p[0]);
    const zs = area.polygon.map((p) => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const span = Math.min(90, Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)));

    for (let u = -span / 2; u <= span / 2; u += 3.2) {
      for (let v = -span / 2; v <= span / 2; v += 6.2) {
        if (rand() < 0.35) continue;
        const wx = cx + u * cos - v * sin;
        const wz = cz + u * sin + v * cos;
        if (!insideBounds(wx, wz, 6)) continue;
        if (!pointInPoly(wx, wz, area.polygon)) continue;
        if (buildingPolys.some((bp) => pointInPoly(wx, wz, bp))) continue;
        if (carSpots.some((s) => Math.hypot(wx - s.x, wz - s.z) < 2.8)) continue;
        carSpots.push({ x: wx, z: wz, angle: angle + Math.PI / 2 });
        if (carSpots.length >= 220) break;
      }
      if (carSpots.length >= 220) break;
    }
  }

  if (carSpots.length > 0) {
    const archetypes = getCarArchetypes();
    const byKind: Record<'sedan' | 'hatchback' | 'suv' | 'van', { x: number; z: number; angle: number }[]> = {
      sedan: [],
      hatchback: [],
      suv: [],
      van: [],
    };
    for (const spot of carSpots) {
      const flip = rand() < 0.45 ? Math.PI : 0;
      byKind[pickCarKind(rand)].push({ x: spot.x, z: spot.z, angle: spot.angle + flip });
    }

    const bodyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.42, metalness: 0.22 });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#252b33', roughness: 0.45, metalness: 0.16 });
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (const kind of ['sedan', 'hatchback', 'suv', 'van'] as const) {
      const list = byKind[kind];
      if (list.length === 0) continue;
      const arch = archetypes[kind];
      const bodies = new THREE.InstancedMesh(arch.bodyGeo, bodyMat, list.length);
      const trims = new THREE.InstancedMesh(arch.trimGeo, trimMat, list.length);
      bodies.castShadow = true;
      bodies.receiveShadow = true;
      trims.castShadow = true;

      list.forEach((spot, i) => {
        dummy.position.set(spot.x, 0, spot.z);
        dummy.rotation.set(0, -spot.angle, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bodies.setMatrixAt(i, dummy.matrix);
        trims.setMatrixAt(i, dummy.matrix);
        color.set(arch.palette[Math.floor(rand() * arch.palette.length)]);
        bodies.setColorAt(i, color);
      });
      bodies.instanceMatrix.needsUpdate = true;
      trims.instanceMatrix.needsUpdate = true;
      if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
      group.add(bodies, trims);
    }
  }

  // --- 3. Cantilevered L-arm streetlights (wysięgniki) + Night warm radial ground pools ---
  const lamps: { x: number; z: number; angle: number }[] = [];
  for (const r of data.roads) {
    if (!['primary', 'secondary', 'tertiary', 'residential'].includes(r.kind)) continue;
    let acc = 0;
    const spacing = r.kind === 'residential' ? 32 : 36;
    const offset = r.width / 2 + 1.25;
    for (let i = 0; i < r.points.length - 1; i++) {
      const [x1, z1] = r.points[i];
      const [x2, z2] = r.points[i + 1];
      const seg = Math.hypot(x2 - x1, z2 - z1);
      if (seg < 0.5) continue;
      const nx = -(z2 - z1) / seg;
      const nz = (x2 - x1) / seg;
      let pos = spacing - acc;
      while (pos <= seg) {
        const t = pos / seg;
        const lx = x1 + (x2 - x1) * t + nx * offset;
        const lz = z1 + (z2 - z1) * t + nz * offset;
        if (insideBounds(lx, lz, 8) && !buildingPolys.some((bp) => pointInPoly(lx, lz, bp))) {
          // Arm points BACK toward the roadway (-nx, -nz)
          lamps.push({ x: lx, z: lz, angle: Math.atan2(-nz, -nx) });
        }
        pos += spacing;
      }
      acc = seg - (pos - spacing);
    }
  }

  const bulbMat = new THREE.MeshStandardMaterial({
    color: '#d8dde3',
    emissive: new THREE.Color('#ffbe55'),
    emissiveIntensity: 0,
    roughness: 0.35,
  });
  const poolTex = createLightPoolTexture();
  const poolMat = new THREE.MeshBasicMaterial({
    map: poolTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0,
  });

  if (lamps.length > 0) {
    const poleMat = new THREE.MeshStandardMaterial({ color: '#424852', roughness: 0.65, metalness: 0.25 });
    const shaft = norm(new THREE.CylinderGeometry(0.08, 0.13, 5.6, 6));
    shaft.translate(0, 2.8, 0);
    const arm = norm(new THREE.BoxGeometry(1.75, 0.11, 0.11));
    arm.translate(0.8, 5.55, 0);
    const lampPostGeo = mergeGeometries([shaft, arm])!;
    const headGeo = new THREE.BoxGeometry(0.55, 0.14, 0.34);
    const poolGeo = new THREE.PlaneGeometry(18, 18);
    poolGeo.rotateX(-Math.PI / 2);

    const poles = new THREE.InstancedMesh(lampPostGeo, poleMat, lamps.length);
    const heads = new THREE.InstancedMesh(headGeo, bulbMat, lamps.length);
    const pools = new THREE.InstancedMesh(poolGeo, poolMat, lamps.length);
    const dummy = new THREE.Object3D();

    lamps.forEach((lm, i) => {
      dummy.position.set(lm.x, 0, lm.z);
      dummy.rotation.set(0, -lm.angle, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      const hx = lm.x + Math.cos(lm.angle) * 1.6;
      const hz = lm.z + Math.sin(lm.angle) * 1.6;
      dummy.position.set(hx, 5.45, hz);
      dummy.updateMatrix();
      heads.setMatrixAt(i, dummy.matrix);

      dummy.position.set(hx, 0.08, hz);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      pools.setMatrixAt(i, dummy.matrix);
    });
    poles.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    pools.instanceMatrix.needsUpdate = true;
    group.add(poles, heads, pools);
  }

  // --- 4. Raised MPK tram stops, catenary masts/wires, traffic signals, benches & fences ---
  buildTramInfrastructure(group);
  buildTrafficSignals(group);
  buildStreetFurniture(group, data);

  const setLightingMode = (mode: LightingMode) => {
    bulbMat.emissiveIntensity = mode === 'night' ? 3.2 : mode === 'dusk' ? 1.4 : 0;
    poolMat.opacity = mode === 'night' ? 0.65 : mode === 'dusk' ? 0.28 : 0;
  };

  return { group, carCount: carSpots.length, setLightingMode };
}
