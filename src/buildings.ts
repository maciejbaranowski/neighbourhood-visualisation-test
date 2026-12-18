import * as THREE from 'three';
import type { BuildingData, LightingMode, PointXZ, SceneBounds } from './types';
import {
  createFacadeTextureSet,
  createRoofTextureSet,
  seededRand,
  type FacadeTextureSet,
} from './textures';
import { buildMlynarska2Hero, type BuiltHero } from './hero';

export interface BuiltBuildings {
  group: THREE.Group;
  hitMeshes: THREE.Mesh[];
  setLightingMode: (mode: LightingMode) => void;
  setHovered: (buildingId: number | null) => void;
}

interface OrthoSampler {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  bounds: SceneBounds;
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

function prepareOrthoSampler(img: HTMLImageElement | null, bounds: SceneBounds): OrthoSampler | null {
  if (!img || !img.naturalWidth || !img.naturalHeight) return null;
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return {
    width: canvas.width,
    height: canvas.height,
    data: imgData.data,
    bounds,
  };
}

/**
 * Samples the real median roof color from GUGiK's orthophoto INSIDE the building polygon
 * (just like koluje.pl) — then applies crisp procedural PBR roof textures tinted to match!
 */
function sampleRoofColor(
  sampler: OrthoSampler,
  b: BuildingData
): { color: string; isTerracotta: boolean; isLight: boolean } {
  const { width, height, data, bounds } = sampler;
  const worldW = bounds.maxX - bounds.minX;
  const worldD = bounds.maxZ - bounds.minZ;

  // Slightly skip known redacted blur patch in north-center (use clean neutral palette there)
  if (b.center[0] > -310 && b.center[0] < -60 && b.center[1] < 25) {
    const fallbacks: Record<string, string> = {
      warehouse: '#767c84',
      industrial: '#767c84',
      garages: '#85888b',
      apartments: '#8e9296',
    };
    return { color: fallbacks[b.type] ?? '#82868b', isTerracotta: false, isLight: false };
  }

  const xs = b.polygon.map((p) => p[0]);
  const zs = b.polygon.map((p) => p[1]);
  // Shrink sampling slightly toward centroid to avoid aerial relief displacement / trees at roof edges
  const cx = b.center[0];
  const cz = b.center[1];
  const insetPoly: PointXZ[] = b.polygon.map(([px, pz]) => [
    cx + (px - cx) * 0.72,
    cz + (pz - cz) * 0.72,
  ]);

  const x0 = Math.max(bounds.minX, Math.min(...xs));
  const x1 = Math.min(bounds.maxX, Math.max(...xs));
  const z0 = Math.max(bounds.minZ, Math.min(...zs));
  const z1 = Math.min(bounds.maxZ, Math.max(...zs));

  const px0 = Math.max(1, Math.floor(((x0 - bounds.minX) / worldW) * width));
  const px1 = Math.min(width - 2, Math.ceil(((x1 - bounds.minX) / worldW) * width));
  const py0 = Math.max(1, Math.floor(((z0 - bounds.minZ) / worldD) * height));
  const py1 = Math.min(height - 2, Math.ceil(((z1 - bounds.minZ) / worldD) * height));

  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];

  const step = Math.max(1, Math.floor(Math.max(px1 - px0, py1 - py0) / 14));
  for (let py = py0; py <= py1; py += step) {
    const wz = bounds.minZ + (py / height) * worldD;
    for (let px = px0; px <= px1; px += step) {
      const wx = bounds.minX + (px / width) * worldW;
      if (!pointInPoly(wx, wz, insetPoly)) continue;
      const idx = (py * width + px) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const bl = data[idx + 2];
      // Filter out obvious green tree/grass bleed from relief displacement
      if (g > r + 14 && g > bl + 16) continue;
      rs.push(r);
      gs.push(g);
      bs.push(bl);
    }
  }

  if (rs.length === 0) {
    return { color: '#7e848b', isTerracotta: false, isLight: false };
  }

  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  const mid = Math.floor(rs.length / 2);
  let mr = Math.min(228, Math.max(66, rs[mid]));
  let mg = Math.min(226, Math.max(66, gs[mid]));
  let mb = Math.min(226, Math.max(68, bs[mid]));

  const isTerracotta = mr > mg + 22 && mr > mb + 26 && mr > 112;
  const isLight = (mr + mg + mb) / 3 > 165;

  // Harmonize extreme saturation slightly toward koluje.pl miniature palette
  if (isTerracotta) {
    mr = Math.min(205, Math.max(150, mr * 0.96 + 12));
    mg = Math.min(118, Math.max(78, mg * 0.9 + 6));
    mb = Math.min(92, Math.max(60, mb * 0.85 + 6));
  }

  const toHex = (v: number) => Math.round(v).toString(16).padStart(2, '0');
  return { color: `#${toHex(mr)}${toHex(mg)}${toHex(mb)}`, isTerracotta, isLight };
}

function makeShape(b: BuildingData): THREE.Shape {
  const shape = new THREE.Shape();
  const [x0, z0] = b.polygon[0];
  shape.moveTo(x0, -z0);
  for (let i = 1; i < b.polygon.length; i++) {
    shape.lineTo(b.polygon[i][0], -b.polygon[i][1]);
  }
  shape.closePath();
  return shape;
}

/**
 * Computes a clean oriented bounding rectangle for small rectangular buildings
 * to place procedural gable roofs on terracotta/villa houses.
 */
function buildGableRoof(
  b: BuildingData,
  eaveHeight: number,
  color: string,
  roofTex: ReturnType<typeof createRoofTextureSet>
): THREE.Group | null {
  if (b.polygon.length < 4 || b.polygon.length > 8 || b.area > 620 || b.area < 45) return null;

  // Find longest edge direction for ridge alignment
  let bestLen = 0;
  let angle = 0;
  for (let i = 0; i < b.polygon.length; i++) {
    const [x1, z1] = b.polygon[i];
    const [x2, z2] = b.polygon[(i + 1) % b.polygon.length];
    const len = Math.hypot(x2 - x1, z2 - z1);
    if (len > bestLen) {
      bestLen = len;
      angle = Math.atan2(z2 - z1, x2 - x1);
    }
  }

  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  const cx = b.center[0];
  const cz = b.center[1];

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const [x, z] of b.polygon) {
    const dx = x - cx;
    const dz = z - cz;
    const u = dx * cos - dz * sin;
    const v = dx * sin + dz * cos;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  const length = maxU - minU;
  const width = maxV - minV;
  // Skip irregular/L-shaped buildings whose polygon fills far less than the oriented box
  if (b.area < length * width * 0.72) return null;

  const ridgeH = Math.min(3.8, Math.max(1.8, width * 0.28));
  const overhang = 0.45;
  const halfW = width / 2 + overhang;
  const extLen = length + overhang * 2;

  const tri = new THREE.Shape();
  tri.moveTo(-halfW, 0);
  tri.lineTo(0, ridgeH);
  tri.lineTo(halfW, 0);
  tri.closePath();

  const geo = new THREE.ExtrudeGeometry(tri, { depth: extLen, bevelEnabled: false });
  // Center along extrusion Z axis, then align with longest building edge (X)
  geo.translate(0, 0, -extLen / 2);
  geo.rotateY(Math.PI / 2);

  // Tile roof texture cleanly in meters
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) / 4.2, uv.getY(i) / 4.2);
  }
  uv.needsUpdate = true;

  const mat = new THREE.MeshStandardMaterial({
    color,
    map: roofTex.map,
    bumpMap: roofTex.bumpMap,
    bumpScale: 0.14,
    roughnessMap: roofTex.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
  });

  const roofGroup = new THREE.Group();
  const midU = (minU + maxU) / 2;
  const midV = (minV + maxV) / 2;
  const rx = cx + midU * Math.cos(angle) - midV * Math.sin(angle);
  const rz = cz + midU * Math.sin(angle) + midV * Math.cos(angle);
  roofGroup.position.set(rx, eaveHeight, rz);
  roofGroup.rotation.y = -angle;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  roofGroup.add(mesh);

  const edges = new THREE.EdgesGeometry(geo, 22);
  const lines = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({ color: 0x242830, transparent: true, opacity: 0.58 })
  );
  roofGroup.add(lines);

  return roofGroup;
}

const MODERN_PALETTES = [
  { base: '#ece7dc', accent: '#c9beaa', win: '#47596b' },
  { base: '#e5e0d4', accent: '#b7b0a0', win: '#4a5c6e' },
  { base: '#e8e4dc', accent: '#9ea8b2', win: '#455768' },
];

const PANEL_PALETTES = [
  { base: '#dcd3c2', accent: '#b8aa92', win: '#4f5e6d' },
  { base: '#d9cbbb', accent: '#b59981', win: '#4d5d6b' },
  { base: '#d4d8cf', accent: '#9fa89a', win: '#4f5d68' },
  { base: '#ded5c8', accent: '#c4a68b', win: '#52606e' },
  { base: '#cfcbc2', accent: '#9a9790', win: '#4b5968' },
];

const TOWNHOUSE_PALETTES = [
  { base: '#e5cfb4', accent: '#b88c6c', win: '#4a5866' },
  { base: '#e2d7c3', accent: '#9f8e79', win: '#4a5866' },
  { base: '#dabaa6', accent: '#9e705c', win: '#475461' },
];

export function createBuildings(
  buildings: BuildingData[],
  bounds: SceneBounds,
  orthoImg: HTMLImageElement | null
): BuiltBuildings {
  const group = new THREE.Group();
  group.name = 'buildings';

  const sampler = prepareOrthoSampler(orthoImg, bounds);
  const hitMeshes: THREE.Mesh[] = [];
  const wallMats: THREE.MeshStandardMaterial[] = [];
  const outlineMats: { id: number; mat: THREE.LineBasicMaterial; baseColor: number; baseOpacity: number }[] = [];
  const roofMatById = new Map<number, THREE.MeshStandardMaterial>();
  let hero: BuiltHero | null = null;
  let heroId: number | null = null;

  // Shared crisp PBR procedural roof textures
  const roofMembraneTex = createRoofTextureSet('membrane', 31);
  const roofTerracottaTex = createRoofTextureSet('terracotta', 47);
  const roofMetalTex = createRoofTextureSet('metal', 61);

  // Shared crisp PBR facade texture variants
  const texModern = MODERN_PALETTES.map((p, i) =>
    createFacadeTextureSet({
      baseColor: p.base,
      accentColor: p.accent,
      windowColor: p.win,
      cols: 5,
      rows: 4,
      style: 'modern',
      litRatio: 0.36,
      seed: 100 + i * 17,
    })
  );
  const texPanel = PANEL_PALETTES.map((p, i) =>
    createFacadeTextureSet({
      baseColor: p.base,
      accentColor: p.accent,
      windowColor: p.win,
      cols: 5,
      rows: 4,
      style: 'panel',
      litRatio: 0.33,
      seed: 200 + i * 29,
    })
  );
  const texTownhouse = TOWNHOUSE_PALETTES.map((p, i) =>
    createFacadeTextureSet({
      baseColor: p.base,
      accentColor: p.accent,
      windowColor: p.win,
      cols: 4,
      rows: 3,
      style: 'townhouse',
      litRatio: 0.38,
      seed: 300 + i * 31,
    })
  );
  const texCommercial = createFacadeTextureSet({
    baseColor: '#d4dae0',
    accentColor: '#8d99a6',
    windowColor: '#3f5366',
    cols: 3,
    rows: 2,
    style: 'commercial',
    litRatio: 0.25,
    seed: 411,
  });
  const texGarage = createFacadeTextureSet({
    baseColor: '#c7c2b7',
    accentColor: '#8e9296',
    windowColor: '#555a60',
    cols: 4,
    rows: 1,
    style: 'garage',
    litRatio: 0,
    seed: 517,
  });

  let currentMode: LightingMode = 'day';
  let hoveredId: number | null = null;

  const getEmissiveForMode = (mode: LightingMode): number => {
    if (mode === 'night') return 1.2;
    if (mode === 'dusk') return 0.52;
    return 0;
  };

  for (const b of buildings) {
    // Delegate Młynarska 2 exclusively to our high-detail hero architectural builder!
    if (b.isAnchor) {
      hero = buildMlynarska2Hero(b);
      heroId = b.id;
      group.add(hero.group);
      hitMeshes.push(...hero.hitMeshes);
      continue;
    }

    const shape = makeShape(b);
    const roofSample = sampler
      ? sampleRoofColor(sampler, b)
      : { color: '#868b90', isTerracotta: false, isLight: false };

    // Special case: elevated canopy roof (e.g. Shell gas station canopy)
    if (b.type === 'roof') {
      const canopyThick = 0.75;
      const canopyHeight = Math.max(3.8, b.height - 0.5);
      const geo = new THREE.ExtrudeGeometry(shape, { depth: canopyThick, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshStandardMaterial({
        color: roofSample.color,
        map: roofMetalTex.map,
        roughnessMap: roofMetalTex.roughnessMap,
        roughness: 1.0,
        metalness: 0.12,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = canopyHeight;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.building = b;
      group.add(mesh);
      hitMeshes.push(mesh);

      const edges = new THREE.EdgesGeometry(geo, 22);
      const lineMat = new THREE.LineBasicMaterial({ color: 0x22262d, transparent: true, opacity: 0.7 });
      const lines = new THREE.LineSegments(edges, lineMat);
      lines.position.copy(mesh.position);
      group.add(lines);
      outlineMats.push({ id: b.id, mat: lineMat, baseColor: 0x22262d, baseOpacity: 0.7 });

      const colGeo = new THREE.CylinderGeometry(0.22, 0.25, canopyHeight, 8);
      const colMat = new THREE.MeshStandardMaterial({ color: '#585e66', roughness: 0.65 });
      const step = Math.max(1, Math.floor(b.polygon.length / 4));
      for (let i = 0; i < b.polygon.length; i += step) {
        const [px, pz] = b.polygon[i];
        const col = new THREE.Mesh(colGeo, colMat);
        col.position.set(px + (b.center[0] - px) * 0.16, canopyHeight / 2, pz + (b.center[1] - pz) * 0.16);
        col.castShadow = true;
        group.add(col);
      }
      continue;
    }

    // Decide if building gets a crisp procedural gable roof (small rectangular terracotta/villa houses)
    const wantsGable =
      (roofSample.isTerracotta || b.type === 'house' || b.type === 'detached') &&
      b.height >= 4.2 &&
      b.height <= 14.5 &&
      b.area >= 45 &&
      b.area <= 620 &&
      b.polygon.length <= 8;

    const eaveH = wantsGable ? Math.max(3.6, b.height - 2.1) : b.height;

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: eaveH,
      bevelEnabled: false,
    });
    geo.rotateX(-Math.PI / 2);

    // Pick crisp PBR facade texture set
    let pair: FacadeTextureSet | null = null;
    let tileW = 16.0;
    let tileH = 12.4;

    if (b.type === 'garages' || b.type === 'garage') {
      pair = texGarage;
      tileW = 12.0;
      tileH = Math.max(3.0, eaveH);
    } else if (['office', 'supermarket', 'commercial', 'retail'].includes(b.type)) {
      pair = texCommercial;
      tileW = 15.0;
      tileH = 8.4;
    } else if (roofSample.isTerracotta || ['house', 'detached', 'residential'].includes(b.type)) {
      pair = texTownhouse[Math.abs(b.id) % texTownhouse.length];
      tileW = 14.0;
      tileH = 10.5;
    } else if (b.type === 'apartments') {
      pair =
        b.height >= 19 && b.area > 900
          ? texPanel[Math.abs(b.id) % texPanel.length]
          : texModern[Math.abs(b.id) % texModern.length];
      tileW = 15.5;
      tileH = 12.2;
    }

    // Scale side UVs (meters -> realistic window bay size) and top-cap UVs (meters -> roof tile size)
    const roofTexSet = roofSample.isTerracotta
      ? roofTerracottaTex
      : ['warehouse', 'industrial', 'supermarket', 'garages', 'garage'].includes(b.type)
      ? roofMetalTex
      : roofMembraneTex;

    const sideGroup = geo.groups[1];
    const topGroup = geo.groups[0];
    const uvAttr = geo.attributes.uv;
    if (sideGroup) {
      for (let i = sideGroup.start; i < sideGroup.start + sideGroup.count; i++) {
        uvAttr.setXY(i, uvAttr.getX(i) / tileW, uvAttr.getY(i) / tileH);
      }
    }
    if (topGroup) {
      const rTile = roofSample.isTerracotta ? 6.0 : 12.0;
      for (let i = topGroup.start; i < topGroup.start + topGroup.count; i++) {
        uvAttr.setXY(i, uvAttr.getX(i) / rTile, uvAttr.getY(i) / rTile);
      }
    }
    uvAttr.needsUpdate = true;

    let wallMat: THREE.MeshStandardMaterial;
    if (pair) {
      wallMat = new THREE.MeshStandardMaterial({
        map: pair.map,
        bumpMap: pair.bumpMap,
        bumpScale: 0.1,
        roughnessMap: pair.roughnessMap,
        roughness: 1.0,
        metalness: 0.03,
        emissive: new THREE.Color('#ffbe55'),
        emissiveMap: pair.emissiveMap,
        emissiveIntensity: 0,
      });
      if (b.type !== 'garages' && b.type !== 'garage') {
        wallMats.push(wallMat);
      }
    } else {
      const shade = 0.9 + ((Math.abs(b.id) % 5) - 2) * 0.03;
      const base = new THREE.Color('#d2ccc0').multiplyScalar(shade);
      wallMat = new THREE.MeshStandardMaterial({
        color: base,
        roughness: 0.92,
        metalness: 0,
      });
    }

    // Crisp procedural PBR roof tinted with the building's REAL sampled GUGiK orthophoto color!
    const roofMat = new THREE.MeshStandardMaterial({
      color: roofSample.color,
      map: roofTexSet.map,
      bumpMap: roofTexSet.bumpMap,
      bumpScale: 0.12,
      roughnessMap: roofTexSet.roughnessMap,
      roughness: 1.0,
      metalness: roofTexSet === roofMetalTex ? 0.14 : 0.02,
    });

    const mesh = new THREE.Mesh(geo, [roofMat, wallMat]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.building = b;
    group.add(mesh);
    hitMeshes.push(mesh);
    roofMatById.set(b.id, roofMat);

    // Optional real pitched gable roof on rectangular terracotta/villa houses
    let placedGable = false;
    if (wantsGable) {
      const gable = buildGableRoof(b, eaveH - 0.05, roofSample.color, roofTerracottaTex);
      if (gable) {
        group.add(gable);
        placedGable = true;
      }
    }

    // Subtle generic rooftop detail on flat buildings (chimneys, vents, HVAC, warehouse skylights!)
    if (!placedGable && b.height >= 5.2 && b.area > 180) {
      const rand = seededRand(b.id);
      const isWarehouse = ['warehouse', 'industrial', 'supermarket'].includes(b.type);
      const hvacMat = new THREE.MeshStandardMaterial({ color: '#7e8389', roughness: 0.85, metalness: 0.14 });
      const chimneyMat = new THREE.MeshStandardMaterial({ color: '#9c958b', roughness: 0.92 });
      const skyMat = new THREE.MeshStandardMaterial({ color: '#6b8da8', roughness: 0.25, metalness: 0.35 });
      const boxOutline = new THREE.LineBasicMaterial({ color: 0x22262d, transparent: true, opacity: 0.45 });

      const count = b.area > 1800 ? 5 : b.area > 900 ? 3 : b.height >= 12 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const bx = b.center[0] + (rand() - 0.5) * Math.min(28, Math.sqrt(b.area) * 0.52);
        const bz = b.center[1] + (rand() - 0.5) * Math.min(28, Math.sqrt(b.area) * 0.52);
        if (!pointInPoly(bx, bz, b.polygon)) continue;

        if (isWarehouse && i % 2 === 0) {
          // Long translucent skylight strip on industrial/supermarket roofs
          const sg = new THREE.BoxGeometry(8.5 + rand() * 5, 0.55, 2.2);
          const sm = new THREE.Mesh(sg, skyMat);
          sm.position.set(bx, eaveH + 0.28, bz);
          sm.rotation.y = rand() < 0.5 ? 0 : 0.18;
          sm.receiveShadow = true;
          group.add(sm);
        } else if (b.height >= 11 && i % 2 === 1) {
          // Small apartment brick/concrete chimney stack
          const cg = new THREE.BoxGeometry(1.1 + rand() * 0.8, 1.8 + rand() * 0.9, 1.0 + rand() * 0.6);
          const cm = new THREE.Mesh(cg, chimneyMat);
          cm.position.set(bx, eaveH + cg.parameters.height / 2, bz);
          cm.castShadow = true;
          cm.receiveShadow = true;
          group.add(cm);
          const cl = new THREE.LineSegments(new THREE.EdgesGeometry(cg, 20), boxOutline);
          cl.position.copy(cm.position);
          group.add(cl);
        } else {
          // Rooftop HVAC / vent box
          const w = 2.2 + rand() * 2.4;
          const d = 1.8 + rand() * 1.8;
          const h = 0.85 + rand() * 0.7;
          const boxGeo = new THREE.BoxGeometry(w, h, d);
          const box = new THREE.Mesh(boxGeo, hvacMat);
          box.position.set(bx, eaveH + h / 2, bz);
          box.castShadow = true;
          box.receiveShadow = true;
          group.add(box);
          const bl = new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo, 20), boxOutline);
          bl.position.copy(box.position);
          group.add(bl);
        }
      }
    }

    // Crisp architectural dark ink outlines (koluje.pl signature look!)
    const edges = new THREE.EdgesGeometry(geo, 22);
    const baseOutlineColor = 0x242932;
    const baseOpacity = 0.52;
    const lineMat = new THREE.LineBasicMaterial({
      color: baseOutlineColor,
      transparent: true,
      opacity: baseOpacity,
    });
    const lines = new THREE.LineSegments(edges, lineMat);
    group.add(lines);
    outlineMats.push({ id: b.id, mat: lineMat, baseColor: baseOutlineColor, baseOpacity });
  }

  const setLightingMode = (mode: LightingMode) => {
    currentMode = mode;
    const em = getEmissiveForMode(mode);
    for (const m of wallMats) {
      m.emissiveIntensity = em;
    }
    for (const o of outlineMats) {
      if (o.id === hoveredId) continue;
      if (mode === 'night') {
        o.mat.color.setHex(0x0b0e14);
        o.mat.opacity = 0.8;
      } else {
        o.mat.color.setHex(o.baseColor);
        o.mat.opacity = o.baseOpacity;
      }
    }
    hero?.setLightingMode(mode);
  };

  const setHovered = (buildingId: number | null) => {
    if (hoveredId === buildingId) return;
    if (hoveredId !== null) {
      if (hoveredId === heroId) {
        hero?.setHovered(false);
      } else {
        const prevRoof = roofMatById.get(hoveredId);
        if (prevRoof) {
          prevRoof.emissive.setHex(0x000000);
          prevRoof.emissiveIntensity = 0;
        }
        const prevOut = outlineMats.find((o) => o.id === hoveredId);
        if (prevOut) {
          prevOut.mat.color.setHex(currentMode === 'night' ? 0x0b0e14 : prevOut.baseColor);
          prevOut.mat.opacity = currentMode === 'night' ? 0.8 : prevOut.baseOpacity;
        }
      }
    }
    hoveredId = buildingId;
    if (hoveredId !== null) {
      if (hoveredId === heroId) {
        hero?.setHovered(true);
      } else {
        const nextRoof = roofMatById.get(hoveredId);
        if (nextRoof) {
          nextRoof.emissive.setHex(0xf0b429);
          nextRoof.emissiveIntensity = 0.25;
        }
        const nextOut = outlineMats.find((o) => o.id === hoveredId);
        if (nextOut) {
          nextOut.mat.color.setHex(0xf0b429);
          nextOut.mat.opacity = 1.0;
        }
      }
    }
  };

  return { group, hitMeshes, setLightingMode, setHovered };
}
