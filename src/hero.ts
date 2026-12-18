import * as THREE from 'three';
import type { BuildingData, LightingMode, PointXZ } from './types';
import { createRoofTextureSet, seededRand, type FacadeTextureSet } from './textures';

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
 * Generates a photorealistic-style 1024x1024 PBR facade texture set directly inspired by
 * the real Młynarska 2 (Nowe Miasto Różanka, ATAL / Biuro Projektów Maćków) reference photos:
 * - 'brick': warm terracotta-brown running-bond brick, light mortar, tall dark-framed French
 *   windows, recessed off-white loggias & dark vertical steel picket railings.
 * - 'plaster': off-white / light warm-grey smooth plaster, dark-anthracite balcony fascias,
 *   tall dark-framed French windows & vertical steel picket railings.
 * - 'plinth': dark charcoal/anthracite ground-floor base with commercial storefront glazing.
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
    // Readable dark-anthracite ground-floor commercial base (not crushed pure black!)
    m.ctx.fillStyle = '#444a53';
    m.ctx.fillRect(0, 0, W, H);
    b.ctx.fillStyle = '#a0a0a0';
    b.ctx.fillRect(0, 0, W, H);
    r.ctx.fillStyle = '#d4d4d4';
    r.ctx.fillRect(0, 0, W, H);

    // Subtle panel joints
    for (let x = 0; x < W; x += 64) {
      m.ctx.fillStyle = 'rgba(0,0,0,0.22)';
      m.ctx.fillRect(x, 0, 2, H);
      b.ctx.fillStyle = '#686868';
      b.ctx.fillRect(x, 0, 2, H);
    }

    // Storefront glass bays & subtle retail signage fascia bands
    const bays = 4;
    const bw = W / bays;
    for (let i = 0; i < bays; i++) {
      const gx = i * bw + 12;
      const gw = bw - 24;
      const gy = 54;
      const gh = H - 60;

      // Subtle retail fascia/signage bar above storefront glazing (matches real corner shop!)
      m.ctx.fillStyle = i === 1 ? '#2d7a47' : i === 2 ? '#b84239' : '#2e343c';
      m.ctx.fillRect(gx - 2, 22, gw + 4, 22);
      if (i === 1 || i === 2) {
        m.ctx.fillStyle = 'rgba(255,255,255,0.75)';
        m.ctx.fillRect(gx + 14, 30, gw * 0.45, 6);
      }

      // Dark frame
      m.ctx.fillStyle = '#1f242b';
      m.ctx.fillRect(gx - 4, gy - 4, gw + 8, gh + 4);
      // Brighter reflective glass pane so storefronts read clearly in daylight
      const gg = m.ctx.createLinearGradient(gx, gy, gx + gw, gy + gh);
      gg.addColorStop(0, '#5a738a');
      gg.addColorStop(0.55, '#3b4e61');
      gg.addColorStop(1, '#263340');
      m.ctx.fillStyle = gg;
      m.ctx.fillRect(gx, gy, gw, gh);
      // Glossy diagonal sky reflection
      m.ctx.fillStyle = 'rgba(225,238,252,0.24)';
      m.ctx.beginPath();
      m.ctx.moveTo(gx, gy);
      m.ctx.lineTo(gx + gw * 0.58, gy);
      m.ctx.lineTo(gx + gw * 0.22, gy + gh);
      m.ctx.lineTo(gx, gy + gh);
      m.ctx.closePath();
      m.ctx.fill();

      // Vertical mullion & door frame
      m.ctx.fillStyle = '#20242a';
      m.ctx.fillRect(gx + gw * 0.5 - 2, gy, 4, gh);

      b.ctx.fillStyle = '#404040';
      b.ctx.fillRect(gx, gy, gw, gh);
      r.ctx.fillStyle = '#282828';
      r.ctx.fillRect(gx, gy, gw, gh);

      // Warm lit shop interior spill at night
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
    // Light warm-grey mortar background
    m.ctx.fillStyle = '#c9beb2';
    m.ctx.fillRect(0, 0, W, H);
    b.ctx.fillStyle = '#707070';
    b.ctx.fillRect(0, 0, W, H);
    r.ctx.fillStyle = '#ececec';
    r.ctx.fillRect(0, 0, W, H);

    // Running-bond warm reddish-brown terracotta brickwork
    const brickH = 16;
    const brickW = 48;
    const mortar = 2;
    const rowsB = Math.ceil(H / brickH);
    const colsB = Math.ceil(W / brickW) + 1;
    for (let row = 0; row < rowsB; row++) {
      const y = row * brickH;
      const offset = (row % 2) * (brickW * 0.5);
      for (let col = -1; col < colsB; col++) {
        const x = col * brickW + offset;
        const t = rand();
        // Authentic warm Wrocław terracotta-red brick palette matching polska-org.pl 11085822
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
    // Smooth off-white / very light warm-grey plaster (west & NW wing)
    m.ctx.fillStyle = '#e4e2dc';
    m.ctx.fillRect(0, 0, W, H);
    b.ctx.fillStyle = '#a8a8a8';
    b.ctx.fillRect(0, 0, W, H);
    r.ctx.fillStyle = '#e8e8e8';
    r.ctx.fillRect(0, 0, W, H);

    // Fine plaster grain
    for (let i = 0; i < 9000; i++) {
      const gx = rand() * W;
      const gy = rand() * H;
      const dark = rand() < 0.5;
      m.ctx.fillStyle = dark ? 'rgba(40,38,34,0.025)' : 'rgba(255,255,255,0.035)';
      m.ctx.fillRect(gx, gy, 3, 3);
    }
  }

  // Strict vertical bay rhythm matching real Młynarska 2 (6 upper floors => repeat 4 rows nicely)
  const cols = 5;
  const rows = 4;
  const cellW = W / cols;
  const cellH = H / rows;

  const drawVerticalPickets = (x: number, y: number, w: number, h: number) => {
    m.ctx.fillStyle = '#242930';
    m.ctx.fillRect(x, y, w, 5); // top rail
    m.ctx.fillRect(x, y + h - 4, w, 4); // bottom rail
    const spacing = 10;
    for (let px = x; px <= x + w; px += spacing) {
      m.ctx.fillRect(px, y, 2.5, h);
    }
    b.ctx.fillStyle = '#d8d8d8';
    b.ctx.fillRect(x, y, w, 5);
  };

  for (let row = 0; row < rows; row++) {
    for (let c = 0; c < cols; c++) {
      const cellX = c * cellW;
      const cellY = row * cellH;
      const isLoggia =
        variant === 'brick'
          ? c === 1 || c === 3
          : c === 1 || c === 3;
      const isWide = c === 0 || c === 2;

      if (isLoggia) {
        if (variant === 'brick') {
          // Recessed loggia with bright off-white plastered interior walls!
          const lx = cellX + cellW * 0.08;
          const ly = cellY + cellH * 0.09;
          const lw = cellW * 0.84;
          const lh = cellH * 0.84;

          // Off-white interior reveal
          m.ctx.fillStyle = '#e6e2da';
          m.ctx.fillRect(lx, ly, lw, lh);
          // Deep shadow at top & left side of recess
          const sh = m.ctx.createLinearGradient(lx, ly, lx, ly + lh * 0.55);
          sh.addColorStop(0, 'rgba(20, 22, 26, 0.42)');
          sh.addColorStop(1, 'rgba(20, 22, 26, 0)');
          m.ctx.fillStyle = sh;
          m.ctx.fillRect(lx, ly, lw, lh * 0.55);
          b.ctx.fillStyle = '#2e2e2e';
          b.ctx.fillRect(lx, ly, lw, lh);

          // Tall French door inside loggia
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

          // Night glow inside recessed loggia door
          if (rand() < 0.45) {
            const tone = rand();
            e.ctx.fillStyle = tone < 0.6 ? '#ffc766' : tone < 0.88 ? '#ffe5b2' : '#a0c8fa';
            e.ctx.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
          }

          // Dark vertical steel picket railing flush across the front of the brick opening
          drawVerticalPickets(lx, ly + lh * 0.54, lw, lh * 0.46);
        } else {
          // Off-white plaster wing: protruding balcony with dark anthracite slab fascia & picket rail
          const bx = cellX + cellW * 0.04;
          const by = cellY + cellH * 0.12;
          const bw = cellW * 0.92;
          const bh = cellH * 0.84;

          // Tall double French door behind balcony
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

          // Dark anthracite balcony slab fascia + cast shadow below
          const slabY = by + bh * 0.78;
          m.ctx.fillStyle = 'rgba(20,22,26,0.28)';
          m.ctx.fillRect(bx, slabY + 20, bw, 10);
          m.ctx.fillStyle = '#2e333a';
          m.ctx.fillRect(bx, slabY, bw, 20);
          b.ctx.fillStyle = '#f2f2f2';
          b.ctx.fillRect(bx, slabY, bw, 20);

          // Dark vertical steel picket railing
          drawVerticalPickets(bx + 2, by + bh * 0.44, bw - 4, bh * 0.34);
        }
      } else {
        // Tall vertical French window with dark graphite frame & Juliet picket railing
        const ww = isWide ? cellW * 0.56 : cellW * 0.34;
        const wh = cellH * 0.72;
        const wx = cellX + (cellW - ww) * 0.5;
        const wy = cellY + cellH * 0.14;

        // Subtle recessed brick/plaster reveal
        m.ctx.fillStyle = 'rgba(20,22,26,0.34)';
        m.ctx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
        // Dark graphite frame
        m.ctx.fillStyle = '#232830';
        m.ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
        b.ctx.fillStyle = '#383838';
        b.ctx.fillRect(wx, wy, ww, wh);
        r.ctx.fillStyle = '#2b2b2b';
        r.ctx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);

        // Glass gradient + sky slash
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

        // Juliet dark steel railing across lower half of tall French window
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

/**
 * Generates the iconic red diamond rooftop sign seen on the sharp NE wedge corner
 * of Młynarska 2 in polska-org.pl photo 11085822.
 */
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
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), mat);
  return plane;
}

/**
 * Dedicated high-detail architectural hero builder for Młynarska 2
 * (Nowe Miasto Różanka, etap VII – Młynarska, ATAL S.A. / Biuro Projektów Maćków),
 * faithfully styled from real 2024 reference photos on polska-org.pl:
 * - East 7F wing & South 3F wing: warm reddish-terracotta brick + off-white recessed loggias
 * - West 7F wing & NW 5F bridge: off-white smooth plaster + dark-anthracite balconies
 * - Continuous 1-story dark charcoal ground-floor plinth with commercial storefronts
 * - Real 3D parapet coping walls + recessed slate-grey roof membrane
 * - Iconic NE wedge corner red diamond sign + rooftop penthouses/skylights/HVAC
 * - Glass entrance canopies, warm porch bulbs, and inner courtyard hedges/benches/trees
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

  const roofMat = new THREE.MeshStandardMaterial({
    color: '#5f646c',
    map: roofTex.map,
    bumpMap: roofTex.bumpMap,
    bumpScale: 0.12,
    roughnessMap: roofTex.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
  });

  const copingMat = new THREE.MeshStandardMaterial({
    color: '#2c3138',
    roughness: 0.68,
    metalness: 0.22,
  });
  const brickParapetMat = new THREE.MeshStandardMaterial({
    color: '#a86c56',
    roughness: 0.9,
    metalness: 0.02,
  });
  const plasterParapetMat = new THREE.MeshStandardMaterial({
    color: '#dfddd7',
    roughness: 0.88,
    metalness: 0.02,
  });
  const outlineMat = new THREE.LineBasicMaterial({
    color: 0x181b20,
    transparent: true,
    opacity: 0.85,
  });

  const poly = b.polygon;
  const hitMeshes: THREE.Mesh[] = [];

  const wingParts =
    b.parts && b.parts.length > 0
      ? b.parts
      : [{ name: 'Main', levels: b.levels, height: b.height, polygon: b.polygon }];

  const getRoofHeightAt = (x: number, z: number): number => {
    for (const part of wingParts) {
      if (pointInPoly(x, z, part.polygon)) {
        return Math.max(4.0, part.height - 0.35);
      }
    }
    return Math.max(4.0, b.height - 0.35);
  };

  for (const part of wingParts) {
    const isBrick = part.name.includes('East') || part.name.includes('South');
    const upperWallMat = isBrick ? brickWallMat : plasterWallMat;
    const parapetMat = isBrick ? brickParapetMat : plasterParapetMat;

    const totalBodyH = Math.max(4.0, part.height - 0.35);
    const upperH = Math.max(2.0, totalBodyH - plinthH);
    const pShape = makeShapeFromPoly(part.polygon);

    // 1. Dark anthracite ground-floor commercial plinth (0 -> 3.25 m)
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

    // 2. Upper residential volume (brick on East/South, off-white plaster on West/NW)
    const uGeo = new THREE.ExtrudeGeometry(pShape, { depth: upperH, bevelEnabled: false });
    uGeo.rotateX(-Math.PI / 2);
    const uuv = uGeo.attributes.uv;
    const sideG = uGeo.groups[1];
    if (sideG) {
      for (let i = sideG.start; i < sideG.start + sideG.count; i++) {
        uuv.setXY(i, uuv.getX(i) / 15.5, uuv.getY(i) / 11.8);
      }
      uuv.needsUpdate = true;
    }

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

    // 3. Real 3D parapet wall + dark anodized coping rim on outer edges
    const parapetThickness = 0.68;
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
      // Skip shared internal wing walls
      if (pointInPoly(mx - nx * 1.2, mz - nz * 1.2, poly)) continue;

      const wGeo = new THREE.BoxGeometry(segLen + 0.14, parapetH, parapetThickness);
      const pwMesh = new THREE.Mesh(wGeo, parapetMat);
      pwMesh.position.set(
        mx + nx * (parapetThickness * 0.45),
        totalBodyH + parapetH / 2,
        mz + nz * (parapetThickness * 0.45)
      );
      pwMesh.rotation.y = -angle;
      pwMesh.castShadow = true;
      pwMesh.receiveShadow = true;
      group.add(pwMesh);

      const capGeo = new THREE.BoxGeometry(segLen + 0.24, 0.16, parapetThickness + 0.2);
      const cap = new THREE.Mesh(capGeo, copingMat);
      cap.position.set(pwMesh.position.x, totalBodyH + parapetH + 0.08, pwMesh.position.z);
      cap.rotation.y = -angle;
      cap.castShadow = true;
      cap.receiveShadow = true;
      group.add(cap);
    }
  }

  // 4. Iconic sharp NE wedge corner red diamond ATAL sign (matches polska-org.pl 11085822!)
  const neCorner = poly[18] ?? [-4.59, -22.02];
  const neRoofY = getRoofHeightAt(neCorner[0], neCorner[1] + 2);
  const cornerSign = createCornerSign();
  cornerSign.position.set(neCorner[0] + 0.2, neRoofY + parapetH + 2.4, neCorner[1] + 0.4);
  cornerSign.rotation.y = Math.PI * 0.36;
  group.add(cornerSign);

  // 5. Protruding dark-anthracite balconies on the sharp NE wedge face (iconic detail from 11085822!)
  const bx1 = poly[17][0];
  const bz1 = poly[17][1];
  const bx2 = poly[18][0];
  const bz2 = poly[18][1];
  const fdx = bx2 - bx1;
  const fdz = bz2 - bz1;
  const flen = Math.hypot(fdx, fdz);
  if (flen > 5) {
    const fAng = Math.atan2(fdz, fdx);
    let fnx = fdz / flen;
    let fnz = -fdx / flen;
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

  // 6. Rooftop architecture anchored to real stairwell entrance nodes
  const pentMat = new THREE.MeshStandardMaterial({ color: '#e2e0da', roughness: 0.9 });
  const pentCapMat = new THREE.MeshStandardMaterial({ color: '#31363e', roughness: 0.72, metalness: 0.18 });
  const glassSkylightMat = new THREE.MeshStandardMaterial({
    color: '#6b92b5',
    roughness: 0.18,
    metalness: 0.35,
    emissive: new THREE.Color('#ffbe55'),
    emissiveIntensity: 0,
  });
  const hvacMat = new THREE.MeshStandardMaterial({ color: '#9ea5ae', roughness: 0.65, metalness: 0.25 });
  const ventMat = new THREE.MeshStandardMaterial({ color: '#3a3f46', roughness: 0.75 });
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

  const pentSpots: { x: number; z: number }[] = [];
  for (const e of b.entrances) {
    if (!pentSpots.some((p) => Math.hypot(p.x - e.x, p.z - e.z) < 16)) {
      pentSpots.push({ x: e.x, z: e.z });
    }
  }

  for (const spot of pentSpots) {
    const inward = nearestEdgePoint(spot.x, spot.z, poly);
    const px = spot.x - inward.nx * (inward.dist < 3.5 ? 4.0 - inward.dist : 0);
    const pz = spot.z - inward.nz * (inward.dist < 3.5 ? 4.0 - inward.dist : 0);
    if (!pointInPoly(px, pz, poly)) continue;
    const roofY = getRoofHeightAt(px, pz);

    const w = 3.8 + rand() * 1.4;
    const d = 3.1 + rand() * 1.0;
    const h = 2.0 + rand() * 0.6;
    const pGeo = new THREE.BoxGeometry(w, h, d);
    const pMesh = new THREE.Mesh(pGeo, pentMat);
    pMesh.position.set(px, roofY + h / 2, pz);
    pMesh.castShadow = true;
    pMesh.receiveShadow = true;
    group.add(pMesh);
    const pl = new THREE.LineSegments(
      new THREE.EdgesGeometry(pGeo, 20),
      new THREE.LineBasicMaterial({ color: 0x20242c, transparent: true, opacity: 0.65 })
    );
    pl.position.copy(pMesh.position);
    group.add(pl);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.45, 0.22, d + 0.45), pentCapMat);
    cap.position.set(px, roofY + h + 0.11, pz);
    cap.castShadow = true;
    group.add(cap);

    const skyGeo = new THREE.BoxGeometry(2.1, 0.36, 1.3);
    const sky = new THREE.Mesh(skyGeo, glassSkylightMat);
    sky.position.set(px + (w * 0.5 + 1.8) * (rand() < 0.5 ? 1 : -1), roofY + 0.18, pz);
    if (pointInPoly(sky.position.x, sky.position.z, poly) && Math.abs(getRoofHeightAt(sky.position.x, sky.position.z) - roofY) < 0.5) {
      group.add(sky);
      const sl = new THREE.LineSegments(
        new THREE.EdgesGeometry(skyGeo, 20),
        new THREE.LineBasicMaterial({ color: 0x1f262e, transparent: true, opacity: 0.6 })
      );
      sl.position.copy(sky.position);
      group.add(sl);
    }

    const ac = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.85, 1.0), hvacMat);
    ac.position.set(px, roofY + 0.42, pz + d * 0.5 + 1.5);
    if (pointInPoly(ac.position.x, ac.position.z, poly) && Math.abs(getRoofHeightAt(ac.position.x, ac.position.z) - roofY) < 0.5) {
      ac.castShadow = true;
      group.add(ac);
    }
    const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 1.4, 7), ventMat);
    vent.position.set(px + 1.1, roofY + h + 0.65, pz - 0.5);
    vent.castShadow = true;
    group.add(vent);
  }

  // 7. Glass entrance canopies + glowing porch bulbs + warm storefront sidewalk spill at night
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
  const spillTex = new THREE.CanvasTexture(spillCanvas);
  const spillMat = new THREE.MeshBasicMaterial({
    map: spillTex,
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

  // 8. Amber hero highlight border at ground level
  const ringPts = [...poly, poly[0]].map(([x, z]) => new THREE.Vector3(x, 0.18, z));
  group.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(ringPts),
      new THREE.LineBasicMaterial({ color: 0xf0b429, transparent: true, opacity: 0.95 })
    )
  );

  // 9. Inner courtyard micro-details (hedges, benches, bollards, trees)
  const xs = poly.map((p) => p[0]);
  const zs = poly.map((p) => p[1]);
  const hedgeMat = new THREE.MeshStandardMaterial({ color: '#617d4f', roughness: 0.94, flatShading: true });
  const benchMat = new THREE.MeshStandardMaterial({ color: '#8f6f4c', roughness: 0.85 });
  const bollardPoleMat = new THREE.MeshStandardMaterial({ color: '#393e46', roughness: 0.7 });

  const courtyardPts: PointXZ[] = [];
  for (let gx = Math.min(...xs) + 8; gx < Math.max(...xs) - 8; gx += 7.5) {
    for (let gz = Math.min(...zs) + 8; gz < Math.max(...zs) - 8; gz += 7.5) {
      if (!pointInPoly(gx, gz, poly)) {
        let enclosed = 0;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          for (let step = 4; step <= 32; step += 4) {
            if (pointInPoly(gx + dx * step, gz + dz * step, poly)) {
              enclosed++;
              break;
            }
          }
        }
        if (enclosed >= 3 && gx > -34 && gx < -4 && gz > 12 && gz < 52) courtyardPts.push([gx, gz]);
      }
    }
  }

  courtyardPts.slice(0, 10).forEach(([cx, cz], idx) => {
    if (idx % 3 === 0) {
      const hedge = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.95, 1.3), hedgeMat);
      hedge.position.set(cx, 0.48, cz);
      hedge.rotation.y = (idx % 2) * (Math.PI / 2);
      hedge.castShadow = true;
      hedge.receiveShadow = true;
      group.add(hedge);
    } else if (idx % 3 === 1) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.45, 0.65), benchMat);
      bench.position.set(cx, 0.28, cz);
      bench.rotation.y = 0.6;
      bench.castShadow = true;
      group.add(bench);
    } else {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 1.05, 6), bollardPoleMat);
      post.position.set(cx, 0.52, cz);
      group.add(post);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.2, 6), porchGlowMat);
      top.position.set(cx, 1.08, cz);
      group.add(top);
    }
  });

  const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b5542', roughness: 0.95 });
  const crownMat = new THREE.MeshStandardMaterial({ color: '#75935f', roughness: 0.9, flatShading: true });
  courtyardPts
    .filter((_, i) => i === 2 || i === 5 || i === 8)
    .forEach(([tx, tz]) => {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 2.6, 6), trunkMat);
      trunk.position.set(tx, 1.3, tz);
      trunk.castShadow = true;
      group.add(trunk);
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(2.1, 0), crownMat);
      crown.position.set(tx, 3.4, tz);
      crown.castShadow = true;
      crown.receiveShadow = true;
      group.add(crown);
    });

  let currentMode: LightingMode = 'day';
  let isHovered = false;

  const setLightingMode = (mode: LightingMode) => {
    currentMode = mode;
    const em = mode === 'night' ? 1.25 : mode === 'dusk' ? 0.55 : 0;
    brickWallMat.emissiveIntensity = em;
    plasterWallMat.emissiveIntensity = em;
    plinthMat.emissiveIntensity = mode === 'night' ? 1.35 : mode === 'dusk' ? 0.55 : 0;
    glassSkylightMat.emissiveIntensity = mode === 'night' ? 0.65 : mode === 'dusk' ? 0.25 : 0;
    porchGlowMat.emissiveIntensity = mode === 'night' ? 2.8 : mode === 'dusk' ? 1.2 : 0;
    spillMat.opacity = mode === 'night' ? 0.72 : mode === 'dusk' ? 0.35 : 0;
    if (!isHovered) {
      outlineMat.color.setHex(mode === 'night' ? 0x0b0e14 : 0x181b20);
      outlineMat.opacity = mode === 'night' ? 0.85 : 0.85;
    }
  };

  const setHovered = (hovered: boolean) => {
    isHovered = hovered;
    if (hovered) {
      roofMat.emissive.setHex(0xf0b429);
      roofMat.emissiveIntensity = 0.22;
      outlineMat.color.setHex(0xf0b429);
      outlineMat.opacity = 1.0;
    } else {
      roofMat.emissive.setHex(0x000000);
      roofMat.emissiveIntensity = 0;
      outlineMat.color.setHex(currentMode === 'night' ? 0x0b0e14 : 0x181b20);
      outlineMat.opacity = currentMode === 'night' ? 0.85 : 0.85;
    }
  };

  return { group, hitMeshes, setLightingMode, setHovered };
}
