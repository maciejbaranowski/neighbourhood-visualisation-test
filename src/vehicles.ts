import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type VehicleKind = 'sedan' | 'hatchback' | 'suv' | 'van' | 'bus';

export interface VehicleArchetype {
  kind: VehicleKind;
  length: number;
  width: number;
  bodyGeo: THREE.BufferGeometry; // paintable (per-instance color)
  trimGeo: THREE.BufferGeometry; // dark glass, wheels, roof rails, bumpers
  headGeo: THREE.BufferGeometry; // headlights (+X front)
  tailGeo: THREE.BufferGeometry; // taillights (-X rear)
  palette: string[];
}

export const CAR_PALETTES: Record<VehicleKind, string[]> = {
  sedan: [
    '#e8ebef', '#cfd6df', '#98a3b0', '#4f5a67', '#232933',
    '#a83c38', '#335a85', '#526e62', '#8f7d64', '#4d4145',
  ],
  hatchback: [
    '#eceef0', '#c9d1da', '#3c6e9e', '#c0443e', '#d6a43e',
    '#5e7b5c', '#45515e', '#262d36', '#7b8794', '#a85a47',
  ],
  suv: [
    '#252c36', '#4c5664', '#e5e8ec', '#bcc4ce', '#566457',
    '#344c69', '#8a3e3a', '#7c6f5e', '#363a40',
  ],
  van: [
    '#f0f2f4', '#e5e7ea', '#d6dae0', '#3d638a', '#b84239', '#d8a63c',
  ],
  bus: ['#2662a6'],
};

function norm(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const clean = g.index ? g.toNonIndexed() : g.clone();
  clean.deleteAttribute('uv');
  if (!clean.attributes.normal) clean.computeVertexNormals();
  return clean;
}

/**
 * Extrudes a 2D side silhouette (x = length along +X front, y = height above ground)
 * centered along Z width, facing +X.
 */
function extrudeSideProfile(pts: [number, number][], width: number, bevel = 0.08): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  return norm(geo);
}

function makeWheels(axlesX: number[], halfTrackZ: number, radius: number, width: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const ax of axlesX) {
    for (const side of [-1, 1]) {
      const w = new THREE.CylinderGeometry(radius, radius, width, 10);
      w.rotateX(Math.PI / 2);
      w.translate(ax, radius, side * halfTrackZ);
      out.push(norm(w));
    }
  }
  return out;
}

function makeBox(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return norm(g);
}

function buildSedan(): VehicleArchetype {
  const length = 4.48;
  const width = 1.82;
  const body = mergeGeometries([
    extrudeSideProfile(
      [
        [-2.18, 0.34],
        [2.2, 0.34],
        [2.22, 0.68],
        [1.92, 0.86],
        [1.06, 0.96],
        [0.42, 1.42],
        [-0.98, 1.42],
        [-1.62, 1.02],
        [-2.16, 0.96],
        [-2.22, 0.62],
      ],
      width,
      0.08
    ),
  ])!;

  const trim = mergeGeometries([
    ...makeWheels([-1.32, 1.32], width * 0.48, 0.33, 0.24),
    // Tinted glass band (sloped windshield/rear)
    extrudeSideProfile(
      [
        [0.98, 0.97],
        [0.4, 1.36],
        [-0.94, 1.36],
        [-1.52, 1.02],
      ],
      width - 0.14,
      0.02
    ),
    // Bumpers & dark lower grille
    makeBox(0.16, 0.2, width * 0.82, 2.2, 0.44, 0),
    makeBox(0.14, 0.18, width * 0.82, -2.18, 0.44, 0),
    // Side mirrors
    makeBox(0.2, 0.12, 0.18, 0.72, 0.96, width * 0.54),
    makeBox(0.2, 0.12, 0.18, 0.72, 0.96, -width * 0.54),
  ])!;

  const head = mergeGeometries([
    makeBox(0.1, 0.14, 0.38, 2.22, 0.64, 0.58),
    makeBox(0.1, 0.14, 0.38, 2.22, 0.64, -0.58),
  ])!;
  const tail = mergeGeometries([
    makeBox(0.1, 0.14, 0.42, -2.2, 0.72, 0.56),
    makeBox(0.1, 0.14, 0.42, -2.2, 0.72, -0.56),
  ])!;

  return { kind: 'sedan', length, width, bodyGeo: body, trimGeo: trim, headGeo: head, tailGeo: tail, palette: CAR_PALETTES.sedan };
}

function buildHatchback(): VehicleArchetype {
  const length = 3.9;
  const width = 1.76;
  const body = mergeGeometries([
    extrudeSideProfile(
      [
        [-1.88, 0.32],
        [1.9, 0.32],
        [1.92, 0.68],
        [1.64, 0.86],
        [0.92, 0.96],
        [0.24, 1.46],
        [-1.34, 1.46],
        [-1.82, 0.98],
        [-1.9, 0.62],
      ],
      width,
      0.08
    ),
  ])!;

  const trim = mergeGeometries([
    ...makeWheels([-1.18, 1.18], width * 0.48, 0.31, 0.23),
    extrudeSideProfile(
      [
        [0.86, 0.97],
        [0.22, 1.39],
        [-1.3, 1.39],
        [-1.74, 0.99],
      ],
      width - 0.14,
      0.02
    ),
    makeBox(0.14, 0.2, width * 0.8, 1.9, 0.44, 0),
    makeBox(0.14, 0.18, width * 0.8, -1.88, 0.44, 0),
    makeBox(0.18, 0.11, 0.16, 0.62, 0.95, width * 0.54),
    makeBox(0.18, 0.11, 0.16, 0.62, 0.95, -width * 0.54),
  ])!;

  const head = mergeGeometries([
    makeBox(0.1, 0.15, 0.36, 1.92, 0.65, 0.55),
    makeBox(0.1, 0.15, 0.36, 1.92, 0.65, -0.55),
  ])!;
  const tail = mergeGeometries([
    makeBox(0.1, 0.2, 0.3, -1.89, 0.82, 0.62),
    makeBox(0.1, 0.2, 0.3, -1.89, 0.82, -0.62),
  ])!;

  return { kind: 'hatchback', length, width, bodyGeo: body, trimGeo: trim, headGeo: head, tailGeo: tail, palette: CAR_PALETTES.hatchback };
}

function buildSUV(): VehicleArchetype {
  const length = 4.65;
  const width = 1.94;
  const body = mergeGeometries([
    extrudeSideProfile(
      [
        [-2.24, 0.42],
        [2.26, 0.42],
        [2.3, 0.84],
        [2.05, 1.05],
        [1.06, 1.12],
        [0.42, 1.74],
        [-1.82, 1.74],
        [-2.2, 1.12],
        [-2.26, 0.72],
      ],
      width,
      0.09
    ),
  ])!;

  const trim = mergeGeometries([
    ...makeWheels([-1.38, 1.38], width * 0.49, 0.39, 0.28),
    extrudeSideProfile(
      [
        [1.0, 1.13],
        [0.4, 1.66],
        [-1.76, 1.66],
        [-2.14, 1.13],
      ],
      width - 0.16,
      0.02
    ),
    // Roof rails
    makeBox(1.95, 0.08, 0.08, -0.7, 1.84, 0.66),
    makeBox(1.95, 0.08, 0.08, -0.7, 1.84, -0.66),
    // Lower dark cladding & bumpers
    makeBox(length - 0.1, 0.16, width + 0.04, 0, 0.46, 0),
    makeBox(0.22, 0.13, 0.2, 0.76, 1.14, width * 0.54),
    makeBox(0.22, 0.13, 0.2, 0.76, 1.14, -width * 0.54),
  ])!;

  const head = mergeGeometries([
    makeBox(0.1, 0.16, 0.42, 2.3, 0.8, 0.62),
    makeBox(0.1, 0.16, 0.42, 2.3, 0.8, -0.62),
  ])!;
  const tail = mergeGeometries([
    makeBox(0.1, 0.18, 0.46, -2.25, 0.96, 0.62),
    makeBox(0.1, 0.18, 0.46, -2.25, 0.96, -0.62),
  ])!;

  return { kind: 'suv', length, width, bodyGeo: body, trimGeo: trim, headGeo: head, tailGeo: tail, palette: CAR_PALETTES.suv };
}

function buildVan(): VehicleArchetype {
  const length = 5.15;
  const width = 2.02;
  const body = mergeGeometries([
    extrudeSideProfile(
      [
        [-2.52, 0.4],
        [2.5, 0.4],
        [2.55, 0.88],
        [2.32, 1.14],
        [1.72, 1.24],
        [1.06, 2.26],
        [-2.42, 2.26],
        [-2.54, 2.12],
      ],
      width,
      0.08
    ),
  ])!;

  const trim = mergeGeometries([
    ...makeWheels([-1.62, 1.56], width * 0.49, 0.37, 0.26),
    // Front cab glass only (cargo panel van sides stay painted!)
    extrudeSideProfile(
      [
        [1.68, 1.26],
        [1.06, 2.14],
        [0.48, 2.14],
        [0.48, 1.26],
      ],
      width - 0.14,
      0.02
    ),
    // Dark lower skirt & bumper
    makeBox(length - 0.08, 0.2, width + 0.04, 0, 0.46, 0),
    makeBox(0.24, 0.22, 0.18, 1.38, 1.3, width * 0.56),
    makeBox(0.24, 0.22, 0.18, 1.38, 1.3, -width * 0.56),
  ])!;

  const head = mergeGeometries([
    makeBox(0.1, 0.18, 0.42, 2.54, 0.78, 0.68),
    makeBox(0.1, 0.18, 0.42, 2.54, 0.78, -0.68),
  ])!;
  const tail = mergeGeometries([
    makeBox(0.1, 0.4, 0.24, -2.53, 0.96, 0.78),
    makeBox(0.1, 0.4, 0.24, -2.53, 0.96, -0.78),
  ])!;

  return { kind: 'van', length, width, bodyGeo: body, trimGeo: trim, headGeo: head, tailGeo: tail, palette: CAR_PALETTES.van };
}

let cachedArchetypes: Record<'sedan' | 'hatchback' | 'suv' | 'van', VehicleArchetype> | null = null;

export function getCarArchetypes(): Record<'sedan' | 'hatchback' | 'suv' | 'van', VehicleArchetype> {
  if (!cachedArchetypes) {
    cachedArchetypes = {
      sedan: buildSedan(),
      hatchback: buildHatchback(),
      suv: buildSUV(),
      van: buildVan(),
    };
  }
  return cachedArchetypes;
}

/**
 * Builds a Wrocław MPK-inspired 12m city bus (cobalt blue lower skirt + off-white upper body,
 * dark glass window band, roof AC pods, 4 wheels, destination LED glow, headlights & taillights).
 */
export function createCityBusMesh(
  headlightMat: THREE.MeshStandardMaterial,
  taillightMat: THREE.MeshStandardMaterial
): THREE.Group {
  const g = new THREE.Group();
  const blueMat = new THREE.MeshStandardMaterial({ color: '#2662a6', roughness: 0.46, metalness: 0.16 });
  const creamMat = new THREE.MeshStandardMaterial({ color: '#edf0f4', roughness: 0.48, metalness: 0.08 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#252c34', roughness: 0.42, metalness: 0.2 });
  const roofPodMat = new THREE.MeshStandardMaterial({ color: '#adb4bd', roughness: 0.65 });
  const ledMat = new THREE.MeshStandardMaterial({
    color: '#ffb732',
    emissive: new THREE.Color('#ffae22'),
    emissiveIntensity: 1.1,
    roughness: 0.3,
  });

  const bodyGeo = new THREE.BoxGeometry(11.6, 2.55, 2.5);
  const body = new THREE.Mesh(bodyGeo, creamMat);
  body.position.set(0, 1.75, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  const lines = new THREE.LineSegments(
    new THREE.EdgesGeometry(bodyGeo, 25),
    new THREE.LineBasicMaterial({ color: 0x1b2028, transparent: true, opacity: 0.58 })
  );
  lines.position.copy(body.position);
  g.add(lines);

  // Lower blue MPK Wrocław livery skirt
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(11.64, 0.92, 2.54), blueMat);
  skirt.position.set(0, 0.9, 0);
  g.add(skirt);

  // Panoramic tinted window band
  const win = new THREE.Mesh(new THREE.BoxGeometry(11.0, 1.05, 2.55), darkMat);
  win.position.set(0.15, 2.1, 0);
  g.add(win);

  // Front windshield
  const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.45, 2.28), darkMat);
  frontGlass.position.set(5.82, 1.88, 0);
  g.add(frontGlass);

  // Amber front route LED destination display
  const dest = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, 1.25), ledMat);
  dest.position.set(5.84, 2.74, 0);
  g.add(dest);

  // Roof AC units
  for (const rx of [-2.4, 1.8]) {
    const ac = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.34, 1.6), roofPodMat);
    ac.position.set(rx, 3.18, 0);
    g.add(ac);
  }

  // Wheels
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#1d2228', roughness: 0.85 });
  const wheelGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.32, 10);
  wheelGeo.rotateX(Math.PI / 2);
  for (const wx of [-3.4, 3.4]) {
    for (const wz of [-1.22, 1.22]) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, 0.48, wz);
      g.add(w);
    }
  }

  // Headlights (+X) & taillights (-X)
  for (const lz of [-0.88, 0.88]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, 0.38), headlightMat);
    hl.position.set(5.84, 0.86, lz);
    g.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.34, 0.28), taillightMat);
    tl.position.set(-5.84, 1.0, lz);
    g.add(tl);
  }

  return g;
}

/**
 * Helper to pick a weighted realistic European urban vehicle mix.
 */
export function pickCarKind(rand: () => number): 'sedan' | 'hatchback' | 'suv' | 'van' {
  const r = rand();
  if (r < 0.32) return 'hatchback';
  if (r < 0.62) return 'sedan';
  if (r < 0.86) return 'suv';
  return 'van';
}
