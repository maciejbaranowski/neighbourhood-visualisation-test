import * as THREE from 'three';
import type { BuildingData, LightingMode, PointXZ } from './types';
import { createRoofTextureSet, seededRand, type FacadeTextureSet } from './textures';
import { getCarArchetypes, pickCarKind } from './vehicles';

export interface BuiltHero {
  group: THREE.Group;
  hitMeshes: THREE.Mesh[];
  setLightingMode: (mode: LightingMode) => void;
  setHovered: (hovered: boolean) => void;
}

function pointInPoly(x: number, z: number, poly: PointXZ[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function nearestEdgePoint(
  x: number,
  z: number,
  poly: PointXZ[]
): { px: number; pz: number; nx: number; nz: number; tx: number; tz: number; dist: number } {
  let bestDist = Infinity;
  let best = { px: x, pz: z, nx: 0, nz: 1, tx: 1, tz: 0, dist: Infinity };

  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % poly.length];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-4) continue;
    const t = THREE.MathUtils.clamp(((x - x1) * dx + (z - z1) * dz) / lenSq, 0, 1);
    const px = x1 + t * dx;
    const pz = z1 + t * dz;
    const d = Math.hypot(x - px, z - pz);
    if (d < bestDist) {
      bestDist = d;
      const len = Math.sqrt(lenSq);
      const tx = dx / len;
      const tz = dz / len;
      let nx = tz;
      let nz = -tx;
      if (pointInPoly(px + nx * 0.6, pz + nz * 0.6, poly)) {
        nx = -nx;
        nz = -nz;
      }
      best = { px, pz, nx, nz, tx, tz, dist: d };
    }
  }
  return best;
}

function makeShapeFromPoly(poly: PointXZ[]): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(poly[0][0], -poly[0][1]);
  for (let i = 1; i < poly.length; i++) {
    shape.lineTo(poly[i][0], -poly[i][1]);
  }
  shape.closePath();
  return shape;
}

function cfgTex(canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Generates a tileable light cream/beige paved terrace texture for the 3F south & 5F NW roofs.
 */
function createTerracePavingTex(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ddd7c9';
  ctx.fillRect(0, 0, S, S);
  const rand = seededRand(707);
  const tile = 32;
  for (let y = 0; y < S; y += tile) {
    for (let x = 0; x < S; x += tile) {
      const shade = 212 + Math.round((rand() - 0.5) * 16);
      ctx.fillStyle = `rgb(${shade},${shade - 5},${shade - 13})`;
      ctx.fillRect(x + 1, y + 1, tile - 2, tile - 2);
      ctx.strokeStyle = 'rgba(90,85,78,0.22)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, tile - 1, tile - 1);
    }
  }
  return cfgTex(c, true);
}

/**
 * Generates PBR facade texture sets directly matching real Młynarska 2
 * (Nowe Miasto Różanka, etap VII – Młynarska, ATAL S.A. / Biuro Projektów Maćków).
 */
function createMlynarska2FacadeSet(
  variant: 'brick' | 'plaster' | 'plinth',
  seed: number
): FacadeTextureSet {
  const W = variant === 'plinth' ? 512 : 1024;
  const H = variant === 'plinth' ? 256 : 1024;
  const rand = seededRand(seed);

  const mk = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    return { c, ctx: c.getContext('2d')! };
  };

  const m = mk();
  const b = mk();
  const r = mk();
  const e = mk();

  e.ctx.fillStyle = '#000000';
  e.ctx.fillRect(0, 0, W, H);

  if (variant === 'plinth') {
    m.ctx.fillStyle = '#444a53';
    m.ctx.fillRect(0, 0, W, H);
    b.ctx.fillStyle = '#a0a0a0';
    b.ctx.fillRect(0, 0, W, H);
    r.ctx.fillStyle = '#d4d4d4';
    r.ctx.fillRect(0, 0, W, H);

    for (let x = 0; x < W; x += 64) {
      m.ctx.fillStyle = 'rgba(0,0,0,0.22)';
      m.ctx.fillRect(x, 0, 2, H);
      b.ctx.fillStyle = '#686868';
      b.ctx.fillRect(x, 0, 2, H);
    }

    const bays = 4;
    const bw = W / bays;
    for (let i = 0; i < bays; i++) {
      const gx = i * bw + 12;
      const gw = bw - 24;
      const gy = 54;
      const gh = H - 60;

      m.ctx.fillStyle = i === 1 ? '#2d7a47' : i === 2 ? '#b84239' : '#2e343c';
      m.ctx.fillRect(gx - 2, 22, gw + 4, 22);
      if (i === 1 || i === 2) {
        m.ctx.fillStyle = 'rgba(255,255,255,0.75)';
        m.ctx.fillRect(gx + 14, 30, gw * 0.45, 6);
      }

      m.ctx.fillStyle = '#1f242b';
      m.ctx.fillRect(gx - 4, gy - 4, gw + 8, gh + 4);
      const gg = m.ctx.createLinearGradient(gx, gy, gx + gw, gy + gh);
      gg.addColorStop(0, '#5a738a');
      gg.addColorStop(0.55, '#3b4e61');
      gg.addColorStop(1, '#263340');
      m.ctx.fillStyle = gg;
      m.ctx.fillRect(gx, gy, gw, gh);

      m.ctx.fillStyle = 'rgba(225,238,252,0.24)';
      m.ctx.beginPath();
      m.ctx.moveTo(gx, gy);
      m.ctx.lineTo(gx + gw * 0.58, gy);
      m.ctx.lineTo(gx + gw * 0.22, gy + gh);
      m.ctx.lineTo(gx, gy + gh);
      m.ctx.closePath();
      m.ctx.fill();

      m.ctx.fillStyle = '#20242a';
      m.ctx.fillRect(gx + gw * 0.5 - 2, gy, 4, gh);

      b.ctx.fillStyle = '#404040';
      b.ctx.fillRect(gx, gy, gw, gh);
      r.ctx.fillStyle = '#282828';
      r.ctx.fillRect(gx, gy, gw, gh);

      if (i === 0 || i === 1 || i === 3) {
        e.ctx.fillStyle = i === 1 ? '#ffe49e' : '#ffcf7a';
        e.ctx.fillRect(gx + 3, gy + 3, gw - 6, gh - 6);
      }
    }

    return {
      map: cfgTex(m.c, true),
      bumpMap: cfgTex(b.c, false),
      roughnessMap: cfgTex(r.c, false),
      emissiveMap: cfgTex(e.c, true),
    };
  }

  if (variant === 'brick') {
    m.ctx.fillStyle = '#c9beb2';
    m.ctx.fillRect(0, 0, W, H);
    b.ctx.fillStyle = '#707070';
    b.ctx.fillRect(0, 0, W, H);
    r.ctx.fillStyle = '#ececec';
    r.ctx.fillRect(0, 0, W, H);

    const brickH = 16;
    const brickW = 48;
    const mortar = 2;
    for (let row = 0; row < Math.ceil(H / brickH); row++) {
      const y = row * brickH;
      const offset = (row % 2) * (brickW * 0.5);
      for (let col = -1; col <= Math.ceil(W / brickW); col++) {
        const x = col * brickW + offset;
        const t = rand();
        const rr = Math.round(166 + (t - 0.5) * 34);
        const gg = Math.round(108 + (t - 0.5) * 24);
        const bb = Math.round(86 + (t - 0.5) * 20);
        m.ctx.fillStyle = `rgb(${rr},${gg},${bb})`;
        m.ctx.fillRect(x + mortar, y + mortar, brickW - mortar * 2, brickH - mortar * 2);

        const bv = Math.round(165 + (t - 0.5) * 36);
        b.ctx.fillStyle = `rgb(${bv},${bv},${bv})`;
        b.ctx.fillRect(x + mortar, y + mortar, brickW - mortar * 2, brickH - mortar * 2);
      }
    }
  } else {
    m.ctx.fillStyle = '#e4e2dc';
    m.ctx.fillRect(0, 0, W, H);
    b.ctx.fillStyle = '#a8a8a8';
    b.ctx.fillRect(0, 0, W, H);
    r.ctx.fillStyle = '#e8e8e8';
    r.ctx.fillRect(0, 0, W, H);

    for (let i = 0; i < 9000; i++) {
      const gx = rand() * W;
      const gy = rand() * H;
      m.ctx.fillStyle = rand() < 0.5 ? 'rgba(40,38,34,0.025)' : 'rgba(255,255,255,0.035)';
      m.ctx.fillRect(gx, gy, 3, 3);
    }
  }

  const cols = 5;
  const rows = 4;
  const cellW = W / cols;
  const cellH = H / rows;

  const drawVerticalPickets = (x: number, y: number, w: number, h: number) => {
    m.ctx.fillStyle = '#242930';
    m.ctx.fillRect(x, y, w, 5);
    m.ctx.fillRect(x, y + h - 4, w, 4);
    for (let px = x; px <= x + w; px += 10) {
      m.ctx.fillRect(px, y, 2.5, h);
    }
    b.ctx.fillStyle = '#d8d8d8';
    b.ctx.fillRect(x, y, w, 5);
  };

  for (let row = 0; row < rows; row++) {
    for (let c = 0; c < cols; c++) {
      const cellX = c * cellW;
      const cellY = row * cellH;
      const isLoggia = c === 1 || c === 3;
      const isWide = c === 0 || c === 2;

      if (isLoggia) {
        if (variant === 'brick') {
          const lx = cellX + cellW * 0.08;
          const ly = cellY + cellH * 0.09;
          const lw = cellW * 0.84;
          const lh = cellH * 0.84;

          m.ctx.fillStyle = '#e6e2da';
          m.ctx.fillRect(lx, ly, lw, lh);
          const sh = m.ctx.createLinearGradient(lx, ly, lx, ly + lh * 0.55);
          sh.addColorStop(0, 'rgba(20, 22, 26, 0.42)');
          sh.addColorStop(1, 'rgba(20, 22, 26, 0)');
          m.ctx.fillStyle = sh;
          m.ctx.fillRect(lx, ly, lw, lh * 0.55);
          b.ctx.fillStyle = '#2e2e2e';
          b.ctx.fillRect(lx, ly, lw, lh);

          const wx = lx + lw * 0.16;
          const wy = ly + lh * 0.1;
          const ww = lw * 0.68;
          const wh = lh * 0.86;
          m.ctx.fillStyle = '#232830';
          m.ctx.fillRect(wx - 3, wy - 3, ww + 6, wh + 3);
          const gg = m.ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
          gg.addColorStop(0, '#44586c');
          gg.addColorStop(1, '#202b36');
          m.ctx.fillStyle = gg;
          m.ctx.fillRect(wx, wy, ww, wh);
          m.ctx.fillStyle = '#232830';
          m.ctx.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
          r.ctx.fillStyle = '#2c2c2c';
          r.ctx.fillRect(wx, wy, ww, wh);

          if (rand() < 0.45) {
            const tone = rand();
            e.ctx.fillStyle = tone < 0.6 ? '#ffc766' : tone < 0.88 ? '#ffe5b2' : '#a0c8fa';
            e.ctx.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
          }
          drawVerticalPickets(lx, ly + lh * 0.54, lw, lh * 0.46);
        } else {
          const bx = cellX + cellW * 0.04;
          const by = cellY + cellH * 0.12;
          const bw = cellW * 0.92;
          const bh = cellH * 0.84;

          const wx = bx + bw * 0.18;
          const wy = by + 4;
          const ww = bw * 0.64;
          const wh = bh * 0.86;
          m.ctx.fillStyle = '#22262d';
          m.ctx.fillRect(wx - 3, wy - 3, ww + 6, wh + 3);
          const gg = m.ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
          gg.addColorStop(0, '#465b70');
          gg.addColorStop(1, '#202b36');
          m.ctx.fillStyle = gg;
          m.ctx.fillRect(wx, wy, ww, wh);
          m.ctx.fillStyle = '#22262d';
          m.ctx.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
          r.ctx.fillStyle = '#2e2e2e';
          r.ctx.fillRect(wx, wy, ww, wh);

          if (rand() < 0.42) {
            const tone = rand();
            e.ctx.fillStyle = tone < 0.6 ? '#ffc766' : tone < 0.88 ? '#ffe5b2' : '#a0c8fa';
            e.ctx.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
          }

          const slabY = by + bh * 0.78;
          m.ctx.fillStyle = 'rgba(20,22,26,0.28)';
          m.ctx.fillRect(bx, slabY + 20, bw, 10);
          m.ctx.fillStyle = '#2e333a';
          m.ctx.fillRect(bx, slabY, bw, 20);
          b.ctx.fillStyle = '#f2f2f2';
          b.ctx.fillRect(bx, slabY, bw, 20);
          drawVerticalPickets(bx + 2, by + bh * 0.44, bw - 4, bh * 0.34);
        }
      } else {
        const ww = isWide ? cellW * 0.56 : cellW * 0.34;
        const wh = cellH * 0.72;
        const wx = cellX + (cellW - ww) * 0.5;
        const wy = cellY + cellH * 0.14;

        m.ctx.fillStyle = 'rgba(20,22,26,0.34)';
        m.ctx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
        m.ctx.fillStyle = '#232830';
        m.ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
        b.ctx.fillStyle = '#383838';
        b.ctx.fillRect(wx, wy, ww, wh);
        r.ctx.fillStyle = '#2b2b2b';
        r.ctx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);

        const gg = m.ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
        gg.addColorStop(0, '#495f75');
        gg.addColorStop(1, '#1e2934');
        m.ctx.fillStyle = gg;
        m.ctx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);

        m.ctx.fillStyle = 'rgba(218, 234, 250, 0.2)';
        m.ctx.beginPath();
        m.ctx.moveTo(wx + 2, wy + 2);
        m.ctx.lineTo(wx + ww * 0.62, wy + 2);
        m.ctx.lineTo(wx + ww * 0.24, wy + wh - 2);
        m.ctx.lineTo(wx + 2, wy + wh - 2);
        m.ctx.closePath();
        m.ctx.fill();

        if (isWide) {
          m.ctx.fillStyle = '#232830';
          m.ctx.fillRect(wx + ww * 0.5 - 2, wy + 2, 4, wh - 4);
        }
        drawVerticalPickets(wx - 2, wy + wh * 0.58, ww + 4, wh * 0.42);

        if (rand() < 0.42) {
          const tone = rand();
          e.ctx.fillStyle = tone < 0.55 ? '#ffc766' : tone < 0.85 ? '#ffe5b2' : '#9fc7fa';
          e.ctx.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
          if (rand() < 0.42) {
            e.ctx.fillStyle = 'rgba(0,0,0,0.46)';
            e.ctx.fillRect(wx + 3, wy + 3, (ww - 6) * 0.34, wh - 6);
          }
        }
      }
    }
  }

  return {
    map: cfgTex(m.c, true),
    bumpMap: cfgTex(b.c, false),
    roughnessMap: cfgTex(r.c, false),
    emissiveMap: cfgTex(e.c, true),
  };
}

function createCornerSign(): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  ctx.save();
  ctx.translate(128, 128);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#c83430';
  ctx.fillRect(-84, -84, 168, 168);
  ctx.strokeStyle = '#f2ede6';
  ctx.lineWidth = 8;
  ctx.strokeRect(-78, -78, 156, 156);
  ctx.restore();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 58px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ATAL', 128, 130);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(
    new THREE.PlaneGeometry(4.4, 4.4),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide })
  );
}

/**
 * Helper to place a point at fraction t along polygon edge a->b, offset outward by distOut meters.
 */
function edgePoint(
  p1: PointXZ,
  p2: PointXZ,
  t: number,
  distOut: number,
  poly: PointXZ[]
): { x: number; z: number; angle: number; nx: number; nz: number } {
  const dx = p2[0] - p1[0];
  const dz = p2[1] - p1[1];
  const len = Math.max(1e-4, Math.hypot(dx, dz));
  const mx = p1[0] + dx * t;
  const mz = p1[1] + dz * t;
  let nx = dz / len;
  let nz = -dx / len;
  if (pointInPoly(mx + nx * 1.2, mz + nz * 1.2, poly)) {
    nx = -nx;
    nz = -nz;
  }
  return { x: mx + nx * distOut, z: mz + nz * distOut, angle: Math.atan2(dz, dx), nx, nz };
}

/**
 * Dedicated satellite-and-photo-matched architectural hero builder for Młynarska 2
 * (Nowe Miasto Różanka, etap VII – Młynarska).
 *
 * Iteration 3 (from 0.15 m/px GUGiK HighResolution orthophoto + 5 polska-org.pl angles):
 * 1. Sleek 7F rooftop spines (galvanized silver HVAC ducts, vents, blue-grey domed skylights)
 *    replacing chunky generic elevator penthouses.
 * 2. Light cream paved rooftop terrace decks on 3F South & 5F NW bridge with dark steel
 *    pergolas, terrace railings, and skylight bays.
 * 3. East Młynarska landscaped frontage: 4 warm mulch/ornamental shrub beds, 4 concrete
 *    entrance paths, benches, bins, bike racks & curbside parallel parked cars.
 * 4. South 3F private green lawn patios with neat divider fences + West green grass verge.
 * 5. Real triangular inner courtyard with diagonal concrete walkways, lawn beds, round
 *    ornamental shrub planters, benches, trees & warm night bollards.
 */
export function buildMlynarska2Hero(b: BuildingData): BuiltHero {
  const group = new THREE.Group();
  group.name = 'hero-mlynarska-2';
  const rand = seededRand(1135148);

  const plinthH = 3.25;
  const parapetH = 0.85;

  const brickTex = createMlynarska2FacadeSet('brick', 11);
  const plasterTex = createMlynarska2FacadeSet('plaster', 29);
  const plinthTex = createMlynarska2FacadeSet('plinth', 43);
  const roofTex = createRoofTextureSet('membrane', 77);
  const terraceTex = createTerracePavingTex();

  const brickWallMat = new THREE.MeshStandardMaterial({
    map: brickTex.map,
    bumpMap: brickTex.bumpMap,
    bumpScale: 0.14,
    roughnessMap: brickTex.roughnessMap,
    roughness: 1.0,
    metalness: 0.03,
    emissive: new THREE.Color('#ffbe55'),
    emissiveMap: brickTex.emissiveMap,
    emissiveIntensity: 0,
  });
  const plasterWallMat = new THREE.MeshStandardMaterial({
    map: plasterTex.map,
    bumpMap: plasterTex.bumpMap,
    bumpScale: 0.1,
    roughnessMap: plasterTex.roughnessMap,
    roughness: 1.0,
    metalness: 0.03,
    emissive: new THREE.Color('#ffbe55'),
    emissiveMap: plasterTex.emissiveMap,
    emissiveIntensity: 0,
  });
  const plinthMat = new THREE.MeshStandardMaterial({
    map: plinthTex.map,
    bumpMap: plinthTex.bumpMap,
    bumpScale: 0.1,
    roughnessMap: plinthTex.roughnessMap,
    roughness: 1.0,
    metalness: 0.08,
    emissive: new THREE.Color('#ffcf75'),
    emissiveMap: plinthTex.emissiveMap,
    emissiveIntensity: 0,
  });
  const darkRoofMat = new THREE.MeshStandardMaterial({
    color: '#555a62',
    map: roofTex.map,
    bumpMap: roofTex.bumpMap,
    bumpScale: 0.12,
    roughnessMap: roofTex.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
  });
  const terraceRoofMat = new THREE.MeshStandardMaterial({
    color: '#e5dfd1',
    map: terraceTex,
    roughness: 0.92,
    metalness: 0.01,
  });
  const copingMat = new THREE.MeshStandardMaterial({
    color: '#2c3138',
    roughness: 0.68,
    metalness: 0.22,
  });
  const brickParapetMat = new THREE.MeshStandardMaterial({ color: '#a86c56', roughness: 0.9 });
  const plasterParapetMat = new THREE.MeshStandardMaterial({ color: '#dfddd7', roughness: 0.88 });
  const ductMat = new THREE.MeshStandardMaterial({ color: '#b4bcc4', roughness: 0.5, metalness: 0.42 });
  const hvacMat = new THREE.MeshStandardMaterial({ color: '#8d959e', roughness: 0.62, metalness: 0.28 });
  const skylightMat = new THREE.MeshStandardMaterial({
    color: '#6b94b8',
    roughness: 0.18,
    metalness: 0.35,
    emissive: new THREE.Color('#ffbe55'),
    emissiveIntensity: 0,
  });
  const outlineMat = new THREE.LineBasicMaterial({ color: 0x181b20, transparent: true, opacity: 0.84 });

  const poly = b.polygon;
  const hitMeshes: THREE.Mesh[] = [];
  const wingParts =
    b.parts && b.parts.length > 0
      ? b.parts
      : [{ name: 'Main', levels: b.levels, height: b.height, polygon: b.polygon }];

  const getRoofHeightAt = (x: number, z: number): number => {
    for (const part of wingParts) {
      if (pointInPoly(x, z, part.polygon)) return Math.max(4.0, part.height - 0.35);
    }
    return Math.max(4.0, b.height - 0.35);
  };

  for (const part of wingParts) {
    const isBrick = part.name.includes('East') || part.name.includes('South');
    const isTerraceRoof = part.name.includes('South') || part.name.includes('NW');
    const upperWallMat = isBrick ? brickWallMat : plasterWallMat;
    const parapetMat = isBrick ? brickParapetMat : plasterParapetMat;
    const roofMat = isTerraceRoof ? terraceRoofMat : darkRoofMat;

    const totalBodyH = Math.max(4.0, part.height - 0.35);
    const upperH = Math.max(2.0, totalBodyH - plinthH);
    const pShape = makeShapeFromPoly(part.polygon);

    // Ground-floor dark anthracite commercial plinth (0 -> 3.25 m)
    const gGeo = new THREE.ExtrudeGeometry(pShape, { depth: plinthH, bevelEnabled: false });
    gGeo.rotateX(-Math.PI / 2);
    const guv = gGeo.attributes.uv;
    for (let i = 0; i < guv.count; i++) {
      guv.setXY(i, guv.getX(i) / 14.0, guv.getY(i) / plinthH);
    }
    guv.needsUpdate = true;

    const gMesh = new THREE.Mesh(gGeo, [copingMat, plinthMat]);
    gMesh.castShadow = true;
    gMesh.receiveShadow = true;
    gMesh.userData.building = b;
    group.add(gMesh);
    hitMeshes.push(gMesh);
    group.add(new THREE.LineSegments(new THREE.EdgesGeometry(gGeo, 22), outlineMat));

    // Upper residential volume (brick or off-white plaster; paved terrace roof on 3F & 5F!)
    const uGeo = new THREE.ExtrudeGeometry(pShape, { depth: upperH, bevelEnabled: false });
    uGeo.rotateX(-Math.PI / 2);
    const uuv = uGeo.attributes.uv;
    const topG = uGeo.groups[0];
    const sideG = uGeo.groups[1];
    if (topG && isTerraceRoof) {
      for (let i = topG.start; i < topG.start + topG.count; i++) {
        uuv.setXY(i, uuv.getX(i) / 8.0, uuv.getY(i) / 8.0);
      }
    }
    if (sideG) {
      for (let i = sideG.start; i < sideG.start + sideG.count; i++) {
        uuv.setXY(i, uuv.getX(i) / 15.5, uuv.getY(i) / 11.8);
      }
    }
    uuv.needsUpdate = true;

    const uMesh = new THREE.Mesh(uGeo, [roofMat, upperWallMat]);
    uMesh.position.y = plinthH;
    uMesh.castShadow = true;
    uMesh.receiveShadow = true;
    uMesh.userData.building = b;
    group.add(uMesh);
    hitMeshes.push(uMesh);

    const uLines = new THREE.LineSegments(new THREE.EdgesGeometry(uGeo, 22), outlineMat);
    uLines.position.y = plinthH;
    group.add(uLines);

    // 3D parapet walls + dark metal coping (plus sleek steel terrace railings on 3F/5F!)
    const parapetThickness = 0.62;
    const pPoly = part.polygon;
    for (let i = 0; i < pPoly.length; i++) {
      const [x1, z1] = pPoly[i];
      const [x2, z2] = pPoly[(i + 1) % pPoly.length];
      const segLen = Math.hypot(x2 - x1, z2 - z1);
      if (segLen < 0.8) continue;

      const mx = (x1 + x2) / 2;
      const mz = (z1 + z2) / 2;
      const angle = Math.atan2(z2 - z1, x2 - x1);
      let nx = -(z2 - z1) / segLen;
      let nz = (x2 - x1) / segLen;
      if (!pointInPoly(mx + nx * 0.6, mz + nz * 0.6, pPoly)) {
        nx = -nx;
        nz = -nz;
      }
      if (pointInPoly(mx - nx * 1.2, mz - nz * 1.2, poly)) continue;

      const ph = isTerraceRoof ? 0.55 : parapetH;
      const wGeo = new THREE.BoxGeometry(segLen + 0.14, ph, parapetThickness);
      const pwMesh = new THREE.Mesh(wGeo, parapetMat);
      pwMesh.position.set(
        mx + nx * (parapetThickness * 0.45),
        totalBodyH + ph / 2,
        mz + nz * (parapetThickness * 0.45)
      );
      pwMesh.rotation.y = -angle;
      pwMesh.castShadow = true;
      pwMesh.receiveShadow = true;
      group.add(pwMesh);

      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(segLen + 0.24, 0.14, parapetThickness + 0.18),
        copingMat
      );
      cap.position.set(pwMesh.position.x, totalBodyH + ph + 0.07, pwMesh.position.z);
      cap.rotation.y = -angle;
      cap.castShadow = true;
      group.add(cap);

      // Extra steel terrace guardrail rising above low parapet on 3F & 5F terrace roofs
      if (isTerraceRoof) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(segLen + 0.1, 0.08, 0.1), copingMat);
        rail.position.set(pwMesh.position.x, totalBodyH + ph + 0.62, pwMesh.position.z);
        rail.rotation.y = -angle;
        group.add(rail);
      }
    }
  }

  // --- Improvement 1: Real sleek 7F rooftop spines (galvanized ducts, vents & blue domed skylights) ---
  // East 7F wing spine runs along centerline from (-6, -12) -> (3, 46)
  const addRoofSpine = (x1: number, z1: number, x2: number, z2: number, roofY: number, steps: number) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const angle = Math.atan2(dz, dx);

    // Long slim galvanized main duct trunk
    const trunk = new THREE.Mesh(new THREE.BoxGeometry(len * 0.86, 0.55, 0.9), ductMat);
    trunk.position.set((x1 + x2) / 2, roofY + 0.28, (z1 + z2) / 2);
    trunk.rotation.y = -angle;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    group.add(trunk);

    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const sx = x1 + dx * t;
      const sz = z1 + dz * t;
      if (!pointInPoly(sx, sz, poly)) continue;

      if (i % 3 === 0) {
        // Blue-grey domed skylight strip
        const sky = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.48, 1.35), skylightMat);
        sky.position.set(sx + (rand() - 0.5) * 1.4, roofY + 0.24, sz + (rand() - 0.5) * 1.4);
        sky.rotation.y = -angle;
        group.add(sky);
      } else if (i % 3 === 1) {
        // Compact silver HVAC chiller unit
        const ac = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.95, 1.7), hvacMat);
        ac.position.set(sx, roofY + 0.48, sz);
        ac.rotation.y = -angle;
        ac.castShadow = true;
        ac.receiveShadow = true;
        group.add(ac);
      } else {
        // Twin vertical exhaust stacks
        for (const off of [-0.65, 0.65]) {
          const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 1.35, 8), ductMat);
          vent.position.set(sx - Math.sin(angle) * off, roofY + 0.68, sz + Math.cos(angle) * off);
          vent.castShadow = true;
          group.add(vent);
        }
      }
    }
  };
  addRoofSpine(-5.5, -10.0, 2.2, 42.0, getRoofHeightAt(-1, 20), 9);
  addRoofSpine(-46.0, 32.0, -24.0, 52.0, getRoofHeightAt(-35, 42), 5);
  addRoofSpine(-48.0, 28.0, -27.0, 8.0, getRoofHeightAt(-38, 18), 5);

  // --- Improvement 2: Real 3F South Wing & 5F NW Bridge rooftop terrace pergolas & penthouses ---
  const addTerracePergola = (cx: number, cz: number, rot: number, w: number, d: number, roofY: number) => {
    const pg = new THREE.Group();
    pg.position.set(cx, roofY, cz);
    pg.rotation.y = rot;

    // Off-white recessed bulkhead room under one side
    const bulk = new THREE.Mesh(new THREE.BoxGeometry(w * 0.42, 2.35, d * 0.72), plasterParapetMat);
    bulk.position.set(-w * 0.24, 1.18, 0);
    bulk.castShadow = true;
    bulk.receiveShadow = true;
    pg.add(bulk);
    const bulkLines = new THREE.LineSegments(
      new THREE.EdgesGeometry(bulk.geometry, 20),
      new THREE.LineBasicMaterial({ color: 0x20242c, transparent: true, opacity: 0.55 })
    );
    bulkLines.position.copy(bulk.position);
    pg.add(bulkLines);

    // Dark steel pergola frame + skylight louvers over adjacent terrace
    const beamH = 2.45;
    for (const bx of [-0.02, w * 0.46]) {
      for (const bz of [-d * 0.36, d * 0.36]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, beamH, 0.16), copingMat);
        post.position.set(bx, beamH / 2, bz);
        pg.add(post);
      }
    }
    const slats = 6;
    for (let i = 0; i < slats; i++) {
      const sz = -d * 0.34 + (i / (slats - 1)) * (d * 0.68);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(w * 0.52, 0.12, 0.14), copingMat);
      beam.position.set(w * 0.22, beamH, sz);
      beam.castShadow = true;
      pg.add(beam);
    }
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.46, 0.08, d * 0.66),
      skylightMat
    );
    glass.position.set(w * 0.22, beamH + 0.08, 0);
    pg.add(glass);

    group.add(pg);
  };
  // 3F South Wing (2 twin pergola/skylight decks seen directly in ortho_mlynarska2_closeup.jpg!)
  addTerracePergola(-10.5, 69.5, 0.78, 10.5, 6.2, getRoofHeightAt(-10.5, 69.5));
  addTerracePergola(-1.5, 61.2, 0.78, 9.2, 5.8, getRoofHeightAt(-1.5, 61.2));
  // 5F NW Bridge terrace pergola deck
  addTerracePergola(-21.0, 2.5, 0.78, 8.2, 5.2, getRoofHeightAt(-21.0, 2.5));

  // Iconic NE wedge corner red diamond ATAL sign
  const neCorner = poly[18] ?? [-4.59, -22.02];
  const neRoofY = getRoofHeightAt(neCorner[0], neCorner[1] + 2);
  const cornerSign = createCornerSign();
  cornerSign.position.set(neCorner[0] + 0.2, neRoofY + parapetH + 2.4, neCorner[1] + 0.4);
  cornerSign.rotation.y = Math.PI * 0.36;
  group.add(cornerSign);

  // Stacked protruding dark-anthracite balconies on sharp NE wedge tip
  const bx1 = poly[17][0];
  const bz1 = poly[17][1];
  const bx2 = poly[18][0];
  const bz2 = poly[18][1];
  const flen = Math.hypot(bx2 - bx1, bz2 - bz1);
  if (flen > 5) {
    const fAng = Math.atan2(bz2 - bz1, bx2 - bx1);
    let fnx = (bz2 - bz1) / flen;
    let fnz = -(bx2 - bx1) / flen;
    const midX = (bx1 + bx2) / 2;
    const midZ = (bz1 + bz2) / 2;
    if (pointInPoly(midX + fnx * 1.2, midZ + fnz * 1.2, poly)) {
      fnx = -fnx;
      fnz = -fnz;
    }
    const balSlabGeo = new THREE.BoxGeometry(Math.min(9.5, flen * 0.65), 0.28, 1.8);
    const balRailGeo = new THREE.BoxGeometry(Math.min(9.5, flen * 0.65), 0.95, 0.14);
    for (let fl = 1; fl <= 6; fl++) {
      const fy = plinthH + (fl - 1) * 2.9 + 0.2;
      if (fy > neRoofY - 1.2) break;
      const slab = new THREE.Mesh(balSlabGeo, copingMat);
      slab.position.set(midX + fnx * 0.9, fy, midZ + fnz * 0.9);
      slab.rotation.y = -fAng;
      slab.castShadow = true;
      group.add(slab);
      const rail = new THREE.Mesh(balRailGeo, copingMat);
      rail.position.set(midX + fnx * 1.72, fy + 0.58, midZ + fnz * 1.72);
      rail.rotation.y = -fAng;
      group.add(rail);
    }
  }

  // --- Improvement 3: East Młynarska landscaped planting beds, walkways, benches, bike racks & curb-parked cars ---
  const lawnMat = new THREE.MeshStandardMaterial({ color: '#7b9b5f', roughness: 0.96 });
  const mulchMat = new THREE.MeshStandardMaterial({ color: '#7d6652', roughness: 0.98 });
  const pathMat = new THREE.MeshStandardMaterial({ color: '#d0cbc0', roughness: 0.94 });
  const shrubMat = new THREE.MeshStandardMaterial({ color: '#5b7a48', roughness: 0.92, flatShading: true });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#8f6f4a', roughness: 0.88 });
  const binMat = new THREE.MeshStandardMaterial({ color: '#45504a', roughness: 0.78 });

  // 4 rectangular mulch/ornamental shrub beds directly outside East wing [18]->[24]
  const eastStart = poly[19];
  const eastEnd = poly[24];
  for (let i = 0; i < 4; i++) {
    const t = 0.14 + i * 0.23;
    const p = edgePoint(eastStart, eastEnd, t, 5.2, poly);
    const bed = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.14, 4.2), mulchMat);
    bed.position.set(p.x, 0.07, p.z);
    bed.rotation.y = -p.angle;
    bed.receiveShadow = true;
    group.add(bed);

    // Ornamental shrubs inside each bed
    for (const sx of [-3.2, -0.8, 1.5, 3.6]) {
      const sh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.62 + rand() * 0.35, 0), shrubMat);
      sh.position.set(
        p.x + Math.cos(p.angle) * sx + (rand() - 0.5) * 0.5,
        0.52,
        p.z + Math.sin(p.angle) * sx + (rand() - 0.5) * 0.5
      );
      sh.scale.y = 0.65;
      sh.castShadow = true;
      group.add(sh);
    }

    // Crisp perpendicular concrete entrance path between beds
    if (i < 3) {
      const pp = edgePoint(eastStart, eastEnd, t + 0.115, 4.2, poly);
      const walk = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.1, 7.6), pathMat);
      walk.position.set(pp.x, 0.05, pp.z);
      walk.rotation.y = -pp.angle;
      walk.receiveShadow = true;
      group.add(walk);
    }
  }

  // Benches & waste bins flush along the East storefront promenade (2.1m outside wall)
  for (const t of [0.22, 0.55, 0.82]) {
    const p = edgePoint(poly[22], poly[24], t, 2.1, poly);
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
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.42, 0.48), copingMat);
      leg.position.set(lx, 0.21, 0);
      fg.add(leg);
    }
    const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.78, 7), binMat);
    bin.position.set(1.65, 0.39, 0);
    bin.castShadow = true;
    fg.add(bin);
    group.add(fg);
  }

  // 4 dark steel bike rack hoops right outside NE corner plaza
  for (let i = 0; i < 4; i++) {
    const p = edgePoint(poly[18], poly[19], 0.2 + i * 0.2, 2.6, poly);
    const rack = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.76, 0.78), copingMat);
    rack.position.set(p.x, 0.38, p.z);
    rack.rotation.y = -p.angle;
    rack.castShadow = true;
    group.add(rack);
  }

  // Subtle curbside parallel parked cars right along Młynarska east frontage (matching ortho!)
  const carArch = getCarArchetypes();
  const cBodyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.42, metalness: 0.22 });
  const cTrimMat = new THREE.MeshStandardMaterial({ color: '#252b33', roughness: 0.45, metalness: 0.16 });
  for (let i = 0; i < 5; i++) {
    const cp = edgePoint(eastStart, eastEnd, 0.14 + i * 0.175, 11.4, poly);
    const arch = carArch[pickCarKind(rand)];
    const cm = new THREE.Mesh(
      arch.bodyGeo,
      cBodyMat.clone()
    );
    (cm.material as THREE.MeshStandardMaterial).color.set(
      arch.palette[Math.floor(rand() * arch.palette.length)]
    );
    cm.position.set(cp.x, 0, cp.z);
    cm.rotation.y = -cp.angle + (rand() < 0.3 ? Math.PI : 0);
    cm.castShadow = true;
    group.add(cm);
    const tr = new THREE.Mesh(arch.trimGeo, cTrimMat);
    tr.position.copy(cm.position);
    tr.rotation.copy(cm.rotation);
    tr.castShadow = true;
    group.add(tr);
  }

  // --- Improvement 4: South 3F private green lawn patios & West plaster grass verge ---
  // Leave the SW corner near [25]->[26] open for the real underground garage ramp (OSM service 1466011710)!
  const s1 = poly[24];
  const s2 = poly[25];
  const sLen = Math.hypot(s2[0] - s1[0], s2[1] - s1[1]);
  const patioDist = 4.6;
  const patioMid = edgePoint(s1, s2, 0.39, patioDist / 2, poly);
  const patioLawn = new THREE.Mesh(new THREE.BoxGeometry(sLen * 0.66, 0.12, patioDist), lawnMat);
  patioLawn.position.set(patioMid.x, 0.06, patioMid.z);
  patioLawn.rotation.y = -patioMid.angle;
  patioLawn.receiveShadow = true;
  group.add(patioLawn);

  // Outer low wooden fence + individual patio divider fences along south 3F apartments
  const fMid = edgePoint(s1, s2, 0.39, patioDist, poly);
  const fMain = new THREE.Mesh(new THREE.BoxGeometry(sLen * 0.66, 1.0, 0.14), woodMat);
  fMain.position.set(fMid.x, 0.5, fMid.z);
  fMain.rotation.y = -fMid.angle;
  fMain.castShadow = true;
  group.add(fMain);
  for (const frac of [0.06, 0.28, 0.5, 0.72]) {
    const end = edgePoint(s1, s2, frac, patioDist, poly);
    const ret = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.0, patioDist), woodMat);
    ret.position.set(end.x - end.nx * (patioDist / 2), 0.5, end.z - end.nz * (patioDist / 2));
    ret.rotation.y = -end.angle;
    ret.castShadow = true;
    group.add(ret);
  }

  // --- Underground Garage Entrance on SW face [25]->[26] (aligned to OSM driveway 1466011710!) ---
  const gEdge = edgePoint(poly[25], poly[26], 0.42, 0.12, poly);
  const garageGroup = new THREE.Group();
  garageGroup.position.set(gEdge.x, 0, gEdge.z);
  // Local +Z points straight outward along the driveway toward Młynarska street
  garageGroup.rotation.y = Math.atan2(gEdge.nx, gEdge.nz);

  const garDoorMat = new THREE.MeshStandardMaterial({ color: '#2b3038', roughness: 0.58, metalness: 0.35 });
  const garFrameMat = new THREE.MeshStandardMaterial({ color: '#1a1e24', roughness: 0.7 });
  const garWallMat = new THREE.MeshStandardMaterial({ color: '#8e8c86', roughness: 0.92 });
  const warnMat = new THREE.MeshStandardMaterial({ color: '#e5b22a', roughness: 0.65 });
  const garGreenMat = new THREE.MeshStandardMaterial({
    color: '#22c55e',
    emissive: new THREE.Color('#22c55e'),
    emissiveIntensity: 0.9,
  });

  // Recessed roller garage door + dark surround frame
  const dFrame = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.75, 0.34), garFrameMat);
  dFrame.position.set(0, 1.38, 0.08);
  garageGroup.add(dFrame);
  const dPanel = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.45, 0.22), garDoorMat);
  dPanel.position.set(0, 1.24, 0.2);
  garageGroup.add(dPanel);
  // Horizontal roller-shutter ribs on garage door
  for (let ry = 0.45; ry < 2.4; ry += 0.38) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(4.56, 0.05, 0.06), garFrameMat);
    rib.position.set(0, ry, 0.32);
    garageGroup.add(rib);
  }
  // Yellow/black height-clearance warning header bar
  const warnBar = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.18, 0.2), warnMat);
  warnBar.position.set(0, 2.66, 0.28);
  garageGroup.add(warnBar);
  // Small garage entry green signal light
  const gLight = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.46, 0.18), garFrameMat);
  gLight.position.set(2.95, 2.3, 0.28);
  garageGroup.add(gLight);
  const gBulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 5), garGreenMat);
  gBulb.position.set(2.95, 2.3, 0.39);
  garageGroup.add(gBulb);

  // Flanking concrete ramp retaining walls + dark safety guardrails + sloped apron
  const rampLen = 7.4;
  for (const sx of [-2.75, 2.75]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.05, rampLen), garWallMat);
    wall.position.set(sx, 0.52, rampLen / 2 + 0.15);
    wall.castShadow = true;
    wall.receiveShadow = true;
    garageGroup.add(wall);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, rampLen), copingMat);
    rail.position.set(sx, 1.25, rampLen / 2 + 0.15);
    garageGroup.add(rail);
  }
  const rampApron = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.08, rampLen + 1.2), pathMat);
  rampApron.position.set(0, 0.04, rampLen / 2 + 0.4);
  rampApron.receiveShadow = true;
  garageGroup.add(rampApron);

  group.add(garageGroup);

  // Clean green grass verge framing West 7F plaster wing ([2]->[9])
  const wMid = edgePoint(poly[2], poly[9], 0.5, 4.2, poly);
  const wLen = Math.hypot(poly[9][0] - poly[2][0], poly[9][1] - poly[2][1]);
  const westLawn = new THREE.Mesh(new THREE.BoxGeometry(wLen * 0.92, 0.1, 4.8), lawnMat);
  westLawn.position.set(wMid.x, 0.05, wMid.z);
  westLawn.rotation.y = -wMid.angle;
  westLawn.receiveShadow = true;
  group.add(westLawn);

  // Glass entrance canopies + glowing porch bulbs + night storefront spill
  const canopyGlassMat = new THREE.MeshStandardMaterial({
    color: '#4c5f70',
    roughness: 0.22,
    metalness: 0.3,
    transparent: true,
    opacity: 0.85,
  });
  const porchGlowMat = new THREE.MeshStandardMaterial({
    color: '#f2e8cf',
    emissive: new THREE.Color('#ffca66'),
    emissiveIntensity: 0,
    roughness: 0.3,
  });
  const spillCanvas = document.createElement('canvas');
  spillCanvas.width = 64;
  spillCanvas.height = 64;
  const sctx = spillCanvas.getContext('2d')!;
  const sg = sctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  sg.addColorStop(0, 'rgba(255, 206, 112, 0.55)');
  sg.addColorStop(0.55, 'rgba(255, 190, 92, 0.2)');
  sg.addColorStop(1, 'rgba(255, 180, 80, 0)');
  sctx.fillStyle = sg;
  sctx.fillRect(0, 0, 64, 64);
  const spillMat = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(spillCanvas),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0,
  });
  const spillGeo = new THREE.PlaneGeometry(7.5, 7.5);
  spillGeo.rotateX(-Math.PI / 2);

  for (const e of b.entrances) {
    const edge = nearestEdgePoint(e.x, e.z, poly);
    if (edge.dist > 14) continue;
    const angle = Math.atan2(edge.tz, edge.tx);

    const canGeo = new THREE.BoxGeometry(3.2, 0.14, 1.6);
    const canopy = new THREE.Mesh(canGeo, canopyGlassMat);
    canopy.position.set(edge.px + edge.nx * 0.85, 3.15, edge.pz + edge.nz * 0.85);
    canopy.rotation.y = -angle;
    canopy.castShadow = true;
    group.add(canopy);

    const rim = new THREE.LineSegments(
      new THREE.EdgesGeometry(canGeo, 15),
      new THREE.LineBasicMaterial({ color: 0x1c2026, transparent: true, opacity: 0.7 })
    );
    rim.position.copy(canopy.position);
    rim.rotation.copy(canopy.rotation);
    group.add(rim);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 5), porchGlowMat);
    bulb.position.set(edge.px + edge.nx * 0.55, 2.94, edge.pz + edge.nz * 0.55);
    group.add(bulb);

    const spill = new THREE.Mesh(spillGeo, spillMat);
    spill.position.set(edge.px + edge.nx * 2.2, 0.08, edge.pz + edge.nz * 2.2);
    group.add(spill);
  }

  // --- Improvement 5: Real triangular inner courtyard plaza (walkways, lawn beds, shrubs, benches, trees) ---
  // Paved courtyard walkways matching ortho_mlynarska2_closeup.jpg
  const cw1 = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.1, 34.0), pathMat);
  cw1.position.set(-16.0, 0.05, 38.0);
  cw1.rotation.y = 0.62;
  cw1.receiveShadow = true;
  group.add(cw1);
  const cw2 = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.1, 22.0), pathMat);
  cw2.position.set(-11.5, 0.05, 33.5);
  cw2.rotation.y = -0.35;
  cw2.receiveShadow = true;
  group.add(cw2);

  // Two green courtyard lawn triangles & ornamental shrub clusters
  const lawn1 = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.12, 13.0), lawnMat);
  lawn1.position.set(-19.5, 0.06, 30.0);
  lawn1.rotation.y = 0.6;
  lawn1.receiveShadow = true;
  group.add(lawn1);
  const roundBed = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.6, 0.18, 12), mulchMat);
  roundBed.position.set(-14.5, 0.09, 25.0);
  roundBed.receiveShadow = true;
  group.add(roundBed);

  const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b5542', roughness: 0.95 });
  const crownMat = new THREE.MeshStandardMaterial({ color: '#6b8c52', roughness: 0.9, flatShading: true });
  for (const [tx, tz] of [[-21.0, 32.0], [-14.2, 24.8], [-11.8, 40.5]]) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.25, 2.5, 6), trunkMat);
    trunk.position.set(tx, 1.25, tz);
    trunk.castShadow = true;
    group.add(trunk);
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.95, 0), crownMat);
    crown.position.set(tx, 3.3, tz);
    crown.castShadow = true;
    crown.receiveShadow = true;
    group.add(crown);
  }
  for (const [bx, bz] of [[-17.2, 35.8], [-12.8, 30.5]]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.0, 6), copingMat);
    post.position.set(bx, 0.5, bz);
    group.add(post);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.2, 6), porchGlowMat);
    top.position.set(bx, 1.05, bz);
    group.add(top);
  }

  // Amber hero outline at ground level
  const ringPts = [...poly, poly[0]].map(([x, z]) => new THREE.Vector3(x, 0.18, z));
  group.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(ringPts),
      new THREE.LineBasicMaterial({ color: 0xf0b429, transparent: true, opacity: 0.95 })
    )
  );

  let currentMode: LightingMode = 'day';
  let isHovered = false;

  const setLightingMode = (mode: LightingMode) => {
    currentMode = mode;
    const em = mode === 'night' ? 1.25 : mode === 'dusk' ? 0.55 : 0;
    brickWallMat.emissiveIntensity = em;
    plasterWallMat.emissiveIntensity = em;
    plinthMat.emissiveIntensity = mode === 'night' ? 1.35 : mode === 'dusk' ? 0.55 : 0;
    skylightMat.emissiveIntensity = mode === 'night' ? 0.65 : mode === 'dusk' ? 0.25 : 0;
    porchGlowMat.emissiveIntensity = mode === 'night' ? 2.8 : mode === 'dusk' ? 1.2 : 0;
    garGreenMat.emissiveIntensity = mode === 'night' ? 2.4 : mode === 'dusk' ? 1.5 : 0.9;
    spillMat.opacity = mode === 'night' ? 0.72 : mode === 'dusk' ? 0.35 : 0;
    if (!isHovered) {
      outlineMat.color.setHex(mode === 'night' ? 0x0b0e14 : 0x181b20);
      outlineMat.opacity = mode === 'night' ? 0.85 : 0.84;
    }
  };

  const setHovered = (hovered: boolean) => {
    isHovered = hovered;
    if (hovered) {
      darkRoofMat.emissive.setHex(0xf0b429);
      darkRoofMat.emissiveIntensity = 0.2;
      terraceRoofMat.emissive.setHex(0xf0b429);
      terraceRoofMat.emissiveIntensity = 0.2;
      outlineMat.color.setHex(0xf0b429);
      outlineMat.opacity = 1.0;
    } else {
      darkRoofMat.emissive.setHex(0x000000);
      darkRoofMat.emissiveIntensity = 0;
      terraceRoofMat.emissive.setHex(0x000000);
      terraceRoofMat.emissiveIntensity = 0;
      outlineMat.color.setHex(currentMode === 'night' ? 0x0b0e14 : 0x181b20);
      outlineMat.opacity = currentMode === 'night' ? 0.85 : 0.84;
    }
  };

  return { group, hitMeshes, setLightingMode, setHovered };
}
