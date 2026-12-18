import * as THREE from 'three';
import type { LightingMode, PointXZ, SceneBounds, SceneData } from './types';
import { seededRand } from './textures';
import { createCityBusMesh, getCarArchetypes, pickCarKind } from './vehicles';

export interface LiveTraffic {
  group: THREE.Group;
  tramCount: number;
  carCount: number;
  personCount: number;
  update: (dt: number) => void;
  setLightingMode: (mode: LightingMode) => void;
  setPaused: (paused: boolean) => void;
}

interface PolylinePath {
  points: PointXZ[];
  cumLen: number[];
  totalLen: number;
}

function makePath(pts: PointXZ[]): PolylinePath | null {
  if (pts.length < 2) return null;
  const cumLen = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    cumLen.push(total);
  }
  if (total < 15) return null;
  return { points: pts, cumLen, totalLen: total };
}

function samplePath(
  path: PolylinePath,
  dist: number
): { x: number; z: number; angle: number; nx: number; nz: number } {
  const d = THREE.MathUtils.clamp(dist, 0, path.totalLen);
  const { points, cumLen } = path;
  let idx = 0;
  while (idx < cumLen.length - 2 && cumLen[idx + 1] < d) {
    idx++;
  }
  const segLen = Math.max(1e-4, cumLen[idx + 1] - cumLen[idx]);
  const t = (d - cumLen[idx]) / segLen;
  const [x1, z1] = points[idx];
  const [x2, z2] = points[idx + 1];
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.max(1e-4, Math.hypot(dx, dz));
  // Right-hand perpendicular in (x, z) when looking along (dx, dz): (-dz, dx)
  return {
    x: x1 + dx * t,
    z: z1 + dz * t,
    angle: Math.atan2(dz, dx),
    nx: -dz / len,
    nz: dx / len,
  };
}

/**
 * Clips a polyline into contiguous sub-polylines strictly inside the diorama bounds.
 */
function clipPolylineToBounds(pts: PointXZ[], b: SceneBounds, pad = 2): PointXZ[][] {
  const minX = b.minX + pad;
  const maxX = b.maxX - pad;
  const minZ = b.minZ + pad;
  const maxZ = b.maxZ - pad;

  const inside = (x: number, z: number) =>
    x >= minX && x <= maxX && z >= minZ && z <= maxZ;

  // Liang-Barsky clip of a single segment
  const clipSeg = (p1: PointXZ, p2: PointXZ): [PointXZ, PointXZ] | null => {
    const dx = p2[0] - p1[0];
    const dz = p2[1] - p1[1];
    let t0 = 0;
    let t1 = 1;
    const checks: [number, number][] = [
      [-dx, p1[0] - minX],
      [dx, maxX - p1[0]],
      [-dz, p1[1] - minZ],
      [dz, maxZ - p1[1]],
    ];
    for (const [p, q] of checks) {
      if (Math.abs(p) < 1e-9) {
        if (q < 0) return null;
      } else {
        const r = q / p;
        if (p < 0) {
          if (r > t1) return null;
          if (r > t0) t0 = r;
        } else {
          if (r < t0) return null;
          if (r < t1) t1 = r;
        }
      }
    }
    return [
      [p1[0] + t0 * dx, p1[1] + t0 * dz],
      [p1[0] + t1 * dx, p1[1] + t1 * dz],
    ];
  };

  const runs: PointXZ[][] = [];
  let cur: PointXZ[] = [];

  for (let i = 0; i < pts.length - 1; i++) {
    const clipped = clipSeg(pts[i], pts[i + 1]);
    if (!clipped) {
      if (cur.length >= 2) runs.push(cur);
      cur = [];
      continue;
    }
    const [a, c] = clipped;
    if (cur.length === 0) {
      cur.push(a, c);
    } else {
      const last = cur[cur.length - 1];
      if (Math.hypot(last[0] - a[0], last[1] - a[1]) < 0.5) {
        cur.push(c);
      } else {
        if (cur.length >= 2) runs.push(cur);
        cur = [a, c];
      }
    }
    if (!inside(pts[i + 1][0], pts[i + 1][1])) {
      if (cur.length >= 2) runs.push(cur);
      cur = [];
    }
  }
  if (cur.length >= 2) runs.push(cur);
  return runs;
}

/**
 * Stitches polyline segments sharing nearly identical endpoints into longer continuous routes.
 */
function stitchPolylines(segments: PointXZ[][], maxGap = 1.5): PointXZ[][] {
  const remaining = segments.map((s) => [...s]);
  const out: PointXZ[][] = [];

  while (remaining.length > 0) {
    const chain = remaining.pop()!;
    let extended = true;
    while (extended) {
      extended = false;
      const tail = chain[chain.length - 1];
      const head = chain[0];
      for (let i = 0; i < remaining.length; i++) {
        const seg = remaining[i];
        if (Math.hypot(tail[0] - seg[0][0], tail[1] - seg[0][1]) <= maxGap) {
          chain.push(...seg.slice(1));
          remaining.splice(i, 1);
          extended = true;
          break;
        }
        if (Math.hypot(head[0] - seg[seg.length - 1][0], head[1] - seg[seg.length - 1][1]) <= maxGap) {
          chain.unshift(...seg.slice(0, -1));
          remaining.splice(i, 1);
          extended = true;
          break;
        }
      }
    }
    out.push(chain);
  }
  return out;
}

/**
 * Builds a sleek 3-carriage Wrocław MPK-inspired articulated tram (cobalt blue + off-white).
 */
function createTramMesh(
  headlightMat: THREE.MeshStandardMaterial,
  taillightMat: THREE.MeshStandardMaterial
): THREE.Group {
  const g = new THREE.Group();
  const blueMat = new THREE.MeshStandardMaterial({ color: '#2b6cb0', roughness: 0.45, metalness: 0.15 });
  const creamMat = new THREE.MeshStandardMaterial({ color: '#eef1f5', roughness: 0.5, metalness: 0.08 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#2b323b', roughness: 0.5, metalness: 0.2 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#9aa2ab', roughness: 0.65, metalness: 0.15 });
  const outlineMat = new THREE.LineBasicMaterial({ color: 0x1b2028, transparent: true, opacity: 0.65 });

  // 3 articulated sections aligned along +X (total length ~28.5m)
  const sections = [
    { x: 9.6, len: 9.2 },
    { x: 0.0, len: 8.6 },
    { x: -9.6, len: 9.2 },
  ];

  for (const s of sections) {
    const bodyGeo = new THREE.BoxGeometry(s.len, 2.25, 2.35);
    const body = new THREE.Mesh(bodyGeo, creamMat);
    body.position.set(s.x, 1.55, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    const bodyLines = new THREE.LineSegments(new THREE.EdgesGeometry(bodyGeo, 25), outlineMat);
    bodyLines.position.copy(body.position);
    g.add(bodyLines);

    // Wrocław blue lower skirt band
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(s.len + 0.04, 0.78, 2.39), blueMat);
    skirt.position.set(s.x, 0.8, 0);
    g.add(skirt);

    // Dark tinted window ribbon
    const win = new THREE.Mesh(new THREE.BoxGeometry(s.len - 0.55, 0.88, 2.41), darkMat);
    win.position.set(s.x, 1.85, 0);
    g.add(win);

    // Roof AC pod
    const ac = new THREE.Mesh(new THREE.BoxGeometry(s.len * 0.48, 0.34, 1.65), roofMat);
    ac.position.set(s.x, 2.84, 0);
    g.add(ac);
  }

  // Flexible articulation bellows between cars
  for (const bx of [-4.8, 4.8]) {
    const bellows = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.1, 2.0), darkMat);
    bellows.position.set(bx, 1.5, 0);
    g.add(bellows);
  }

  // Pantograph on middle section
  const panto = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.12, 1.35), darkMat);
  panto.position.set(0, 3.62, 0);
  g.add(panto);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.72, 0.14), darkMat);
  arm.position.set(-0.35, 3.24, 0);
  arm.rotation.z = -0.35;
  g.add(arm);

  // Headlights (+X front) & taillights (-X rear)
  for (const lz of [-0.72, 0.72]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.34), headlightMat);
    hl.position.set(14.22, 0.95, lz);
    g.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.3), taillightMat);
    tl.position.set(-14.22, 0.95, lz);
    g.add(tl);
  }

  return g;
}

export function createLiveTraffic(data: SceneData): LiveTraffic {
  const group = new THREE.Group();
  group.name = 'live-traffic';
  const rand = seededRand(8842);
  const bounds = data.meta.bounds;

  let paused = false;

  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#fff6d8',
    emissive: new THREE.Color('#ffe499'),
    emissiveIntensity: 0.25,
    roughness: 0.2,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: '#cc3535',
    emissive: new THREE.Color('#ff2e2e'),
    emissiveIntensity: 0.35,
    roughness: 0.3,
  });

  // --- 1. Live Trams along real OSM Żmigrodzka median tracks ---
  // Clip trams & buses cleanly at the exact diorama plinth border (zero overhang!)
  const clipPlanes = [
    new THREE.Plane(new THREE.Vector3(1, 0, 0), -bounds.minX),
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), bounds.maxX),
    new THREE.Plane(new THREE.Vector3(0, 0, 1), -bounds.minZ),
    new THREE.Plane(new THREE.Vector3(0, 0, -1), bounds.maxZ),
  ];
  const applyClipping = (root: THREE.Object3D) => {
    root.traverse((obj) => {
      const m = (obj as THREE.Mesh).material;
      if (m && !Array.isArray(m)) {
        m.clippingPlanes = clipPlanes;
      }
    });
  };

  // Soft additive headlight beam texture for Night/Dusk moving vehicles
  const beamCanvas = document.createElement('canvas');
  beamCanvas.width = 64;
  beamCanvas.height = 64;
  const bctx = beamCanvas.getContext('2d')!;
  const bg = bctx.createLinearGradient(0, 32, 64, 32);
  bg.addColorStop(0, 'rgba(255, 240, 190, 0.72)');
  bg.addColorStop(0.6, 'rgba(255, 232, 168, 0.22)');
  bg.addColorStop(1, 'rgba(255, 224, 150, 0)');
  bctx.fillStyle = bg;
  bctx.beginPath();
  bctx.moveTo(0, 22);
  bctx.lineTo(64, 4);
  bctx.lineTo(64, 60);
  bctx.lineTo(0, 42);
  bctx.closePath();
  bctx.fill();
  const beamTex = new THREE.CanvasTexture(beamCanvas);
  const beamMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0,
    clippingPlanes: clipPlanes,
  });
  const carBeamGeo = new THREE.PlaneGeometry(11.5, 4.4);
  carBeamGeo.rotateX(-Math.PI / 2);
  carBeamGeo.translate(7.6, 0.12, 0);

  // Crisp crimson rear taillight glow decal for moving vehicles at Night/Dusk
  const tailCanvas = document.createElement('canvas');
  tailCanvas.width = 64;
  tailCanvas.height = 64;
  const tctx = tailCanvas.getContext('2d')!;
  const tg = tctx.createRadialGradient(32, 32, 2, 32, 32, 28);
  tg.addColorStop(0, 'rgba(255, 58, 48, 0.72)');
  tg.addColorStop(0.55, 'rgba(255, 36, 28, 0.25)');
  tg.addColorStop(1, 'rgba(255, 24, 24, 0)');
  tctx.fillStyle = tg;
  tctx.fillRect(0, 0, 64, 64);
  const tailGlowMat = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(tailCanvas),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0,
    clippingPlanes: clipPlanes,
  });
  const tailGlowGeo = new THREE.PlaneGeometry(4.8, 3.2);
  tailGlowGeo.rotateX(-Math.PI / 2);
  tailGlowGeo.translate(-3.4, 0.12, 0);

  const tramWinMat = new THREE.MeshStandardMaterial({
    color: '#2b323b',
    emissive: new THREE.Color('#ffd98c'),
    emissiveIntensity: 0,
    roughness: 0.45,
    metalness: 0.2,
    clippingPlanes: clipPlanes,
  });

  interface TramAgent {
    mesh: THREE.Group;
    path: PolylinePath;
    dist: number;
    speed: number;
  }
  const tramAgents: TramAgent[] = [];
  const stitchedRail = stitchPolylines(
    data.railways.map((r) => r.points),
    2.5
  );
  const tramPaths: PolylinePath[] = [];
  for (const seg of stitchedRail) {
    for (const clipped of clipPolylineToBounds(seg, bounds, -14)) {
      const p = makePath(clipped);
      if (p && p.totalLen > 240) tramPaths.push(p);
    }
  }
  // Place 2 trams per main track (spaced evenly)
  for (const path of tramPaths.slice(0, 2)) {
    for (let i = 0; i < 2; i++) {
      const mesh = createTramMesh(headlightMat, taillightMat);
      // Warm interior tram window glow + forward headlight cone
      mesh.traverse((o) => {
        const mm = o as THREE.Mesh;
        if (mm.isMesh && mm.geometry && (mm.geometry as THREE.BoxGeometry).parameters?.height === 0.88) {
          mm.material = tramWinMat;
        }
      });
      const tramBeam = new THREE.Mesh(carBeamGeo, beamMat);
      tramBeam.scale.set(1.5, 1, 1.35);
      tramBeam.position.set(12.2, 0.04, 0);
      mesh.add(tramBeam);
      const tramTailGlow = new THREE.Mesh(tailGlowGeo, tailGlowMat);
      tramTailGlow.position.set(-12.6, 0.04, 0);
      mesh.add(tramTailGlow);
      applyClipping(mesh);
      group.add(mesh);
      tramAgents.push({
        mesh,
        path,
        dist: (i * path.totalLen) / 2 + rand() * 40,
        speed: 10.5 + rand() * 2.0,
      });
    }
  }

  // --- 2. Moving Cars & Wrocław City Buses on real OSM roads ---
  type CarKind = 'sedan' | 'hatchback' | 'suv' | 'van';
  interface CarAgent {
    kind: CarKind;
    instIdx: number;
    path: PolylinePath;
    dist: number;
    speed: number;
    dir: 1 | -1;
    laneOffset: number;
    oneWay: boolean;
  }
  interface BusAgent {
    mesh: THREE.Group;
    path: PolylinePath;
    dist: number;
    speed: number;
    dir: 1 | -1;
    laneOffset: number;
    oneWay: boolean;
  }
  const carAgents: CarAgent[] = [];
  const busAgents: BusAgent[] = [];
  const countByKind: Record<CarKind, number> = { sedan: 0, hatchback: 0, suv: 0, van: 0 };

  const mainRoads = data.roads.filter((r) =>
    ['primary', 'secondary', 'tertiary', 'residential'].includes(r.kind)
  );
  const byKey = new Map<string, PointXZ[][]>();
  for (const r of mainRoads) {
    const key = `${r.kind}:${r.name}`;
    const list = byKey.get(key) ?? [];
    list.push(r.points);
    byKey.set(key, list);
  }

  for (const [key, segs] of byKey.entries()) {
    const isSecondary = key.startsWith('secondary') || key.startsWith('primary');
    const isTertiary = key.startsWith('tertiary');
    const isZmigrodzka = key.includes('Żmigrodzka');
    const isObornicka = key.includes('Obornicka');
    const stitched = stitchPolylines(segs, 4.0);

    for (const chain of stitched) {
      for (const clipped of clipPolylineToBounds(chain, bounds, 4)) {
        const path = makePath(clipped);
        if (!path || path.totalLen < 85) continue;

        // Add up to 3 MPK Wrocław city buses on major boulevards (Żmigrodzka & Obornicka)
        if ((isZmigrodzka || isObornicka) && path.totalLen > 240 && busAgents.length < 3) {
          const busMesh = createCityBusMesh(headlightMat, taillightMat);
          busMesh.traverse((o) => {
            const mm = o as THREE.Mesh;
            if (mm.isMesh && mm.geometry && (mm.geometry as THREE.BoxGeometry).parameters?.height === 1.05) {
              mm.material = tramWinMat;
            }
          });
          const busBeam = new THREE.Mesh(carBeamGeo, beamMat);
          busBeam.scale.set(1.3, 1, 1.25);
          busBeam.position.set(3.2, 0.04, 0);
          busMesh.add(busBeam);
          applyClipping(busMesh);
          group.add(busMesh);
          busAgents.push({
            mesh: busMesh,
            path,
            dist: rand() * path.totalLen * 0.7 + 30,
            speed: isZmigrodzka ? 9.6 : 7.8,
            dir: isZmigrodzka ? 1 : busAgents.length % 2 === 0 ? 1 : -1,
            // Drive strictly in the RIGHT lane (never straddling the dashed centerline!)
            laneOffset: isZmigrodzka ? 2.65 : 1.9,
            oneWay: isZmigrodzka,
          });
        }

        const targetCount = isZmigrodzka
          ? Math.min(5, Math.max(2, Math.floor(path.totalLen / 115)))
          : isSecondary || isTertiary
          ? Math.min(4, Math.max(2, Math.floor(path.totalLen / 125)))
          : Math.max(1, Math.floor(path.totalLen / 170));

        for (let i = 0; i < targetCount; i++) {
          const dir: 1 | -1 = isZmigrodzka ? 1 : i % 2 === 0 ? 1 : -1;
          // Żmigrodzka dual carriageways are 2–4 lanes one-way with dashed centerline at 0:
          // place cars cleanly in RIGHT (+2.65m) or LEFT (-2.65m) lane!
          const laneOffset = isZmigrodzka ? (i % 2 === 0 ? 2.65 : -2.65) : 1.75;
          const kind = pickCarKind(rand);
          carAgents.push({
            kind,
            instIdx: countByKind[kind]++,
            path,
            dist: ((i + rand() * 0.45) / targetCount) * path.totalLen,
            speed: (isZmigrodzka ? 13.0 : isSecondary || isTertiary ? 9.8 : 6.8) + rand() * 2.4,
            dir,
            laneOffset,
            oneWay: isZmigrodzka,
          });
          if (carAgents.length >= 42) break;
        }
        if (carAgents.length >= 42) break;
      }
      if (carAgents.length >= 42) break;
    }
    if (carAgents.length >= 42) break;
  }

  const archetypes = getCarArchetypes();
  const carBodyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4, metalness: 0.24 });
  const carTrimMat = new THREE.MeshStandardMaterial({ color: '#242a32', roughness: 0.45, metalness: 0.16 });
  const tmpColor = new THREE.Color();

  interface CarMeshSet {
    bodies: THREE.InstancedMesh;
    trims: THREE.InstancedMesh;
    heads: THREE.InstancedMesh;
    tails: THREE.InstancedMesh;
    beams: THREE.InstancedMesh;
    tailGlows: THREE.InstancedMesh;
  }
  const carMeshSets = {} as Record<CarKind, CarMeshSet>;
  for (const kind of ['sedan', 'hatchback', 'suv', 'van'] as const) {
    const cnt = Math.max(1, countByKind[kind]);
    const arch = archetypes[kind];
    const bodies = new THREE.InstancedMesh(arch.bodyGeo, carBodyMat, cnt);
    const trims = new THREE.InstancedMesh(arch.trimGeo, carTrimMat, cnt);
    const heads = new THREE.InstancedMesh(arch.headGeo, headlightMat, cnt);
    const tails = new THREE.InstancedMesh(arch.tailGeo, taillightMat, cnt);
    const beams = new THREE.InstancedMesh(carBeamGeo, beamMat, cnt);
    const tailGlows = new THREE.InstancedMesh(tailGlowGeo, tailGlowMat, cnt);
    bodies.castShadow = true;
    bodies.receiveShadow = true;
    trims.castShadow = true;

    for (let i = 0; i < countByKind[kind]; i++) {
      tmpColor.set(arch.palette[Math.floor(rand() * arch.palette.length)]);
      bodies.setColorAt(i, tmpColor);
    }
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;

    if (countByKind[kind] > 0) {
      group.add(bodies, trims, heads, tails, beams, tailGlows);
    }
    carMeshSets[kind] = { bodies, trims, heads, tails, beams, tailGlows };
  }

  // --- 3. Walking Pedestrians along real OSM footways ---
  interface PersonAgent {
    path: PolylinePath;
    dist: number;
    speed: number;
    dir: 1 | -1;
    phase: number;
    sideOffset: number;
  }
  const personAgents: PersonAgent[] = [];
  const footways = data.roads
    .filter((r) => r.kind === 'footway' || r.kind === 'path')
    .map((r) => ({ pts: r.points }));
  const footPaths: PolylinePath[] = [];
  for (const fw of footways) {
    for (const clipped of clipPolylineToBounds(fw.pts, bounds, 5)) {
      const p = makePath(clipped);
      if (p && p.totalLen >= 55) footPaths.push(p);
    }
  }
  // Prefer longer sidewalks for natural continuous strolling
  footPaths.sort((a, b) => b.totalLen - a.totalLen);
  for (const fp of footPaths.slice(0, 26)) {
    const cnt = fp.totalLen > 240 ? 3 : fp.totalLen > 120 ? 2 : 1;
    for (let i = 0; i < cnt; i++) {
      personAgents.push({
        path: fp,
        dist: rand() * fp.totalLen,
        speed: 1.25 + rand() * 0.65, // ~4.5–6.8 km/h brisk walking
        dir: rand() < 0.5 ? 1 : -1,
        phase: rand() * Math.PI * 2,
        sideOffset: (rand() - 0.5) * 0.85,
      });
      if (personAgents.length >= 58) break;
    }
    if (personAgents.length >= 58) break;
  }

  const pBodyGeo = new THREE.CylinderGeometry(0.24, 0.3, 1.18, 6);
  const pHeadGeo = new THREE.SphereGeometry(0.24, 6, 5);
  const pBodyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9 });
  const pHeadMat = new THREE.MeshStandardMaterial({ color: '#e2c4a8', roughness: 0.85 });

  const personBodies = new THREE.InstancedMesh(pBodyGeo, pBodyMat, Math.max(1, personAgents.length));
  const personHeads = new THREE.InstancedMesh(pHeadGeo, pHeadMat, Math.max(1, personAgents.length));
  personBodies.castShadow = true;

  const coatPalette = [
    '#34495e',
    '#7c3f3f',
    '#4f6b4e',
    '#b88b44',
    '#5e646e',
    '#8c6e54',
    '#d9d4c8',
    '#2f5d7c',
  ];
  personAgents.forEach((_, i) => {
    tmpColor.set(coatPalette[Math.floor(rand() * coatPalette.length)]);
    personBodies.setColorAt(i, tmpColor);
  });
  if (personBodies.instanceColor) personBodies.instanceColor.needsUpdate = true;

  if (personAgents.length > 0) {
    group.add(personBodies, personHeads);
  }

  // Reusable math object for zero GC overhead per frame
  const dummy = new THREE.Object3D();
  let elapsed = 0;

  const placeAll = (dt: number) => {
    if (!paused) elapsed += dt;

    // Update trams
    for (const tr of tramAgents) {
      if (!paused) {
        tr.dist += tr.speed * dt;
        if (tr.dist > tr.path.totalLen + 18) tr.dist = -18;
      }
      const s = samplePath(tr.path, tr.dist);
      tr.mesh.position.set(s.x, 0.04, s.z);
      tr.mesh.rotation.y = -s.angle;
      // Hide smoothly while entering/exiting slab edges
      const visible =
        s.x >= bounds.minX - 6 &&
        s.x <= bounds.maxX + 6 &&
        s.z >= bounds.minZ - 6 &&
        s.z <= bounds.maxZ + 6;
      tr.mesh.visible = visible;
    }

    // Update city buses
    for (const bus of busAgents) {
      if (!paused) {
        bus.dist += bus.speed * bus.dir * dt;
        if (bus.oneWay) {
          if (bus.dist > bus.path.totalLen) bus.dist = 0;
          if (bus.dist < 0) bus.dist = bus.path.totalLen;
        } else {
          if (bus.dist > bus.path.totalLen) {
            bus.dist = bus.path.totalLen;
            bus.dir = -1;
          } else if (bus.dist < 0) {
            bus.dist = 0;
            bus.dir = 1;
          }
        }
      }
      const s = samplePath(bus.path, bus.dist);
      const heading = bus.dir === 1 ? s.angle : s.angle + Math.PI;
      const offsetSign = bus.dir === 1 ? 1 : -1;
      bus.mesh.position.set(
        s.x + s.nx * bus.laneOffset * offsetSign,
        0,
        s.z + s.nz * bus.laneOffset * offsetSign
      );
      bus.mesh.rotation.y = -heading;
    }

    // Update sculpted cars (sedan, hatchback, SUV, van)
    for (const car of carAgents) {
      if (!paused) {
        car.dist += car.speed * car.dir * dt;
        if (car.oneWay) {
          if (car.dist > car.path.totalLen) car.dist = 0;
          if (car.dist < 0) car.dist = car.path.totalLen;
        } else {
          if (car.dist > car.path.totalLen) {
            car.dist = car.path.totalLen;
            car.dir = -1;
          } else if (car.dist < 0) {
            car.dist = 0;
            car.dir = 1;
          }
        }
      }

      const s = samplePath(car.path, car.dist);
      const heading = car.dir === 1 ? s.angle : s.angle + Math.PI;
      const offsetSign = car.dir === 1 ? 1 : -1;
      const cx = s.x + s.nx * car.laneOffset * offsetSign;
      const cz = s.z + s.nz * car.laneOffset * offsetSign;

      dummy.position.set(cx, 0, cz);
      dummy.rotation.set(0, -heading, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const set = carMeshSets[car.kind];
      set.bodies.setMatrixAt(car.instIdx, dummy.matrix);
      set.trims.setMatrixAt(car.instIdx, dummy.matrix);
      set.heads.setMatrixAt(car.instIdx, dummy.matrix);
      set.tails.setMatrixAt(car.instIdx, dummy.matrix);
      set.beams.setMatrixAt(car.instIdx, dummy.matrix);
      set.tailGlows.setMatrixAt(car.instIdx, dummy.matrix);
    }
    for (const kind of ['sedan', 'hatchback', 'suv', 'van'] as const) {
      if (countByKind[kind] > 0) {
        const set = carMeshSets[kind];
        set.bodies.instanceMatrix.needsUpdate = true;
        set.trims.instanceMatrix.needsUpdate = true;
        set.heads.instanceMatrix.needsUpdate = true;
        set.tails.instanceMatrix.needsUpdate = true;
        set.beams.instanceMatrix.needsUpdate = true;
        set.tailGlows.instanceMatrix.needsUpdate = true;
      }
    }

    // Update pedestrians (subtle bobbing walk cycle!)
    for (let i = 0; i < personAgents.length; i++) {
      const p = personAgents[i];
      if (!paused) {
        p.dist += p.speed * p.dir * dt;
        if (p.dist > p.path.totalLen) {
          p.dist = p.path.totalLen;
          p.dir = -1;
        } else if (p.dist < 0) {
          p.dist = 0;
          p.dir = 1;
        }
      }
      const s = samplePath(p.path, p.dist);
      const bob = paused ? 0 : Math.abs(Math.sin(elapsed * (5.2 + p.speed * 1.4) + p.phase)) * 0.12;
      const px = s.x + s.nx * p.sideOffset;
      const pz = s.z + s.nz * p.sideOffset;

      dummy.position.set(px, 0.65 + bob, pz);
      dummy.rotation.set(0, -s.angle, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      personBodies.setMatrixAt(i, dummy.matrix);

      dummy.position.set(px, 1.46 + bob, pz);
      dummy.updateMatrix();
      personHeads.setMatrixAt(i, dummy.matrix);
    }
    if (personAgents.length > 0) {
      personBodies.instanceMatrix.needsUpdate = true;
      personHeads.instanceMatrix.needsUpdate = true;
    }
  };

  // Position everyone cleanly on frame 0
  placeAll(0);

  const setLightingMode = (mode: LightingMode) => {
    headlightMat.emissiveIntensity = mode === 'night' ? 4.8 : mode === 'dusk' ? 2.4 : 0.25;
    taillightMat.emissiveIntensity = mode === 'night' ? 4.2 : mode === 'dusk' ? 2.0 : 0.4;
    beamMat.opacity = mode === 'night' ? 0.72 : mode === 'dusk' ? 0.34 : 0;
    tailGlowMat.opacity = mode === 'night' ? 0.75 : mode === 'dusk' ? 0.38 : 0;
    tramWinMat.emissiveIntensity = mode === 'night' ? 1.05 : mode === 'dusk' ? 0.45 : 0;
  };

  return {
    group,
    tramCount: tramAgents.length,
    carCount: carAgents.length + busAgents.length,
    personCount: personAgents.length,
    update: placeAll,
    setLightingMode,
    setPaused: (v: boolean) => {
      paused = v;
    },
  };
}
