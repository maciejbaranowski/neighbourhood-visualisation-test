import * as THREE from 'three';

export interface FacadeTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

export interface RoofTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function configureTexture(canvas: HTMLCanvasElement, isColor: boolean, repeat = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Generates crisp PBR architectural facade maps:
 * - map (diffuse albedo)
 * - bumpMap (recessed windows, sills, floor slabs, balcony ribs)
 * - roughnessMap (matte plaster ~0.92 vs. glossy glass ~0.18)
 * - emissiveMap (multi-temperature night window glow with curtains)
 */
export function createFacadeTextureSet(opts: {
  size?: number;
  baseColor: string;
  accentColor: string;
  windowColor: string;
  frameColor?: string;
  cols: number;
  rows: number;
  style: 'hero' | 'modern' | 'panel' | 'townhouse' | 'commercial' | 'garage';
  litRatio: number;
  seed: number;
}): FacadeTextureSet {
  const W = opts.size ?? 512;
  const H = opts.size ?? 512;
  const rand = seededRand(opts.seed);
  const frameCol = opts.frameColor ?? '#ebe8e0';

  const makeCanvas = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    return { c, ctx: c.getContext('2d')! };
  };

  const m = makeCanvas();
  const b = makeCanvas();
  const r = makeCanvas();
  const e = makeCanvas();

  // Base fill
  m.ctx.fillStyle = opts.baseColor;
  m.ctx.fillRect(0, 0, W, H);
  b.ctx.fillStyle = '#a8a8a8'; // neutral wall height
  b.ctx.fillRect(0, 0, W, H);
  r.ctx.fillStyle = '#e8e8e8'; // matte plaster (~0.91 roughness)
  r.ctx.fillRect(0, 0, W, H);
  e.ctx.fillStyle = '#000000';
  e.ctx.fillRect(0, 0, W, H);

  // Subtle architectural plaster grain & vertical rain variation
  const grainCount = Math.round((W * H) / 62);
  for (let i = 0; i < grainCount; i++) {
    const gx = rand() * W;
    const gy = rand() * H;
    const alpha = 0.015 + rand() * 0.025;
    const dark = rand() < 0.5;
    m.ctx.fillStyle = dark ? `rgba(30,28,24,${alpha})` : `rgba(255,252,245,${alpha})`;
    m.ctx.fillRect(gx, gy, 2 + rand() * 3, 2 + rand() * 2);
    b.ctx.fillStyle = dark ? 'rgba(130,130,130,0.22)' : 'rgba(190,190,190,0.22)';
    b.ctx.fillRect(gx, gy, 2, 2);
  }

  // Subtle vertical weathering bands
  const bands = Math.max(4, Math.round(W / 64));
  for (let i = 0; i < bands; i++) {
    const x = rand() * W;
    const bw = 18 + rand() * 44;
    const g = m.ctx.createLinearGradient(x, 0, x, H);
    g.addColorStop(0, 'rgba(30,28,24,0.035)');
    g.addColorStop(0.5, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(30,28,24,0.05)');
    m.ctx.fillStyle = g;
    m.ctx.fillRect(x, 0, bw, H);
  }

  const cellW = W / opts.cols;
  const cellH = H / opts.rows;
  const s = W / 512; // scale factor for 1024 hero textures

  // Vertical panel seams for panel / commercial / garage
  if (opts.style === 'panel' || opts.style === 'commercial' || opts.style === 'garage') {
    for (let c = 0; c < opts.cols; c++) {
      const cx = Math.round(c * cellW);
      m.ctx.fillStyle = opts.style === 'commercial' ? 'rgba(35,44,54,0.14)' : 'rgba(38,35,30,0.10)';
      m.ctx.fillRect(cx, 0, 2 * s, H);
      b.ctx.fillStyle = '#707070';
      b.ctx.fillRect(cx, 0, 2 * s, H);
    }
  }

  // Horizontal slab lines / hero accent bands / cornices
  for (let row = 0; row < opts.rows; row++) {
    const ry = Math.round(row * cellH);
    if (opts.style === 'hero') {
      // Crisp contemporary Wrocław horizontal spandrel bands
      m.ctx.fillStyle = opts.accentColor;
      m.ctx.globalAlpha = 0.28;
      m.ctx.fillRect(0, ry, W, 14 * s);
      m.ctx.globalAlpha = 1;
      m.ctx.fillStyle = 'rgba(42,38,30,0.18)';
      m.ctx.fillRect(0, ry, W, 3 * s);
      b.ctx.fillStyle = '#d0d0d0';
      b.ctx.fillRect(0, ry, W, 4 * s);
    } else if (opts.style === 'modern' && row % 2 === 1) {
      m.ctx.fillStyle = opts.accentColor;
      m.ctx.globalAlpha = 0.22;
      m.ctx.fillRect(0, ry, W, 12 * s);
      m.ctx.globalAlpha = 1;
      m.ctx.fillStyle = 'rgba(34,38,44,0.14)';
      m.ctx.fillRect(0, ry, W, 3 * s);
    } else if (opts.style === 'townhouse') {
      m.ctx.fillStyle = 'rgba(255,252,245,0.52)';
      m.ctx.fillRect(0, ry, W, 7 * s);
      m.ctx.fillStyle = 'rgba(40,35,30,0.22)';
      m.ctx.fillRect(0, ry + 7 * s, W, 2 * s);
      b.ctx.fillStyle = '#dedede';
      b.ctx.fillRect(0, ry, W, 7 * s);
    } else {
      m.ctx.fillStyle = 'rgba(32,36,42,0.12)';
      m.ctx.fillRect(0, ry, W, 3 * s);
      b.ctx.fillStyle = '#858585';
      b.ctx.fillRect(0, ry, W, 2 * s);
    }
  }

  if (opts.style === 'garage') {
    for (let c = 0; c < opts.cols; c++) {
      const dx = c * cellW + cellW * 0.1;
      const dy = H * 0.24;
      const dw = cellW * 0.8;
      const dh = H * 0.72;
      // Frame
      m.ctx.fillStyle = '#484e56';
      m.ctx.fillRect(dx - 4 * s, dy - 4 * s, dw + 8 * s, dh + 4 * s);
      m.ctx.fillStyle = opts.accentColor;
      m.ctx.fillRect(dx, dy, dw, dh);
      b.ctx.fillStyle = '#606060';
      b.ctx.fillRect(dx, dy, dw, dh);
      r.ctx.fillStyle = '#909090'; // painted steel door sheen
      r.ctx.fillRect(dx, dy, dw, dh);
      // Corrugation ribs
      for (let sy = dy + 12 * s; sy < dy + dh; sy += 14 * s) {
        m.ctx.fillStyle = 'rgba(18,22,26,0.22)';
        m.ctx.fillRect(dx, sy, dw, 3 * s);
        b.ctx.fillStyle = '#404040';
        b.ctx.fillRect(dx, sy, dw, 3 * s);
      }
      // Small door handle
      m.ctx.fillStyle = '#1f2328';
      m.ctx.fillRect(dx + dw * 0.44, dy + dh * 0.72, dw * 0.12, 4 * s);
    }
  } else {
    for (let row = 0; row < opts.rows; row++) {
      for (let c = 0; c < opts.cols; c++) {
        const isBalcony =
          (opts.style === 'hero' && (c === 1 || c === 3)) ||
          (opts.style === 'modern' && (c === 1 || c === 3)) ||
          (opts.style === 'panel' && c === 2);

        const padX =
          opts.style === 'commercial'
            ? cellW * 0.06
            : opts.style === 'hero'
            ? isBalcony
              ? cellW * 0.14
              : cellW * 0.2
            : cellW * 0.2;
        const padYTop = opts.style === 'townhouse' ? cellH * 0.19 : cellH * 0.22;
        const padYBot = isBalcony ? cellH * 0.08 : cellH * 0.25;
        const x = c * cellW + padX;
        const y = row * cellH + padYTop;
        const w = cellW - padX * 2;
        const h = cellH - padYTop - padYBot;

        // Recessed shadow reveal
        m.ctx.fillStyle = 'rgba(20, 24, 30, 0.42)';
        m.ctx.fillRect(x - 3 * s, y - 3 * s, w + 6 * s, h + 6 * s);
        m.ctx.fillStyle = frameCol;
        m.ctx.fillRect(x - 1.5 * s, y - 1.5 * s, w + 3 * s, h + 3 * s);

        // Bump: window recessed deep
        b.ctx.fillStyle = '#383838';
        b.ctx.fillRect(x, y, w, h);

        // Glossy glass roughness
        r.ctx.fillStyle = '#2d2d2d'; // ~0.18 roughness for glass
        r.ctx.fillRect(x + 2 * s, y + 2 * s, w - 4 * s, h - 4 * s);

        // Glass gradient
        const gGrad = m.ctx.createLinearGradient(x, y, x + w * 0.8, y + h);
        gGrad.addColorStop(0, opts.windowColor);
        gGrad.addColorStop(0.55, '#313f4e');
        gGrad.addColorStop(1, '#202b36');
        m.ctx.fillStyle = gGrad;
        m.ctx.fillRect(x + 2 * s, y + 2 * s, w - 4 * s, h - 4 * s);

        // Subtle interior curtain/blind variation for daytime depth
        if (rand() < 0.52) {
          m.ctx.fillStyle = rand() < 0.6 ? 'rgba(225,220,208,0.22)' : 'rgba(180,175,165,0.18)';
          const curW = w * (0.18 + rand() * 0.25);
          m.ctx.fillRect(rand() < 0.5 ? x + 2 * s : x + w - 2 * s - curW, y + 2 * s, curW, h - 4 * s);
        }

        // Crisp sky reflection slash
        m.ctx.fillStyle = 'rgba(218, 234, 250, 0.2)';
        m.ctx.beginPath();
        m.ctx.moveTo(x + 2 * s, y + 2 * s);
        m.ctx.lineTo(x + w * 0.58, y + 2 * s);
        m.ctx.lineTo(x + w * 0.24, y + h - 2 * s);
        m.ctx.lineTo(x + 2 * s, y + h - 2 * s);
        m.ctx.closePath();
        m.ctx.fill();

        // Mullions
        if (w > 24 * s) {
          m.ctx.fillStyle = frameCol;
          m.ctx.fillRect(x + w * 0.5 - 1.5 * s, y + 2 * s, 3 * s, h - 4 * s);
          if (opts.style === 'townhouse' || opts.style === 'hero') {
            m.ctx.fillRect(x + 2 * s, y + h * 0.36, w - 4 * s, 2.5 * s);
          }
        }

        // Projecting window sill
        m.ctx.fillStyle = 'rgba(26, 30, 36, 0.38)';
        m.ctx.fillRect(x - 3 * s, y + h + 1 * s, w + 6 * s, 4 * s);
        b.ctx.fillStyle = '#efefef';
        b.ctx.fillRect(x - 3 * s, y + h, w + 6 * s, 4 * s);

        // Balcony railing / frosted glass balustrade
        if (isBalcony) {
          const by = y + h * 0.55;
          const bh = h * 0.45 + 7 * s;
          const bx = x - 8 * s;
          const bw = w + 16 * s;

          // Cast shadow under balcony slab
          m.ctx.fillStyle = 'rgba(20, 22, 26, 0.32)';
          m.ctx.fillRect(bx, by + bh, bw, 5 * s);

          // Slab edge
          m.ctx.fillStyle = opts.style === 'hero' ? '#d8d0be' : '#cbc6bb';
          m.ctx.fillRect(bx, by + bh - 5 * s, bw, 6 * s);
          b.ctx.fillStyle = '#f8f8f8';
          b.ctx.fillRect(bx, by, bw, bh);

          if (opts.style === 'hero') {
            // Contemporary semi-transparent dark glass balcony balustrade with vertical posts
            m.ctx.fillStyle = 'rgba(54, 68, 82, 0.62)';
            m.ctx.fillRect(bx, by + 3 * s, bw, bh - 8 * s);
            r.ctx.fillStyle = '#484848';
            r.ctx.fillRect(bx, by + 3 * s, bw, bh - 8 * s);
            m.ctx.fillStyle = '#2c323b';
            for (let px = bx; px <= bx + bw; px += bw / 4) {
              m.ctx.fillRect(px - 1 * s, by, 2 * s, bh - 5 * s);
            }
            m.ctx.fillRect(bx - 1 * s, by, bw + 2 * s, 3.5 * s);
          } else {
            m.ctx.fillStyle = opts.style === 'modern' ? 'rgba(60, 74, 88, 0.68)' : opts.accentColor;
            m.ctx.fillRect(bx, by + 3 * s, bw, bh - 8 * s);
            m.ctx.fillStyle = '#2c323a';
            m.ctx.fillRect(bx - 1 * s, by, bw + 2 * s, 3 * s);
          }
        }

        // Multi-temperature Night emissive glow
        if (rand() < opts.litRatio) {
          const tone = rand();
          if (tone < 0.55) {
            e.ctx.fillStyle = '#ffc766';
          } else if (tone < 0.85) {
            e.ctx.fillStyle = '#ffe6b5';
          } else {
            e.ctx.fillStyle = '#9fc7fa';
          }
          e.ctx.fillRect(x + 3 * s, y + 3 * s, w - 6 * s, h - 6 * s);
          // Half-drawn curtain shadow
          if (rand() < 0.45) {
            e.ctx.fillStyle = 'rgba(0,0,0,0.48)';
            e.ctx.fillRect(x + 3 * s, y + 3 * s, (w - 6 * s) * 0.34, h - 6 * s);
          }
        }
      }
    }
  }

  return {
    map: configureTexture(m.c, true),
    bumpMap: configureTexture(b.c, false),
    roughnessMap: configureTexture(r.c, false),
    emissiveMap: configureTexture(e.c, true),
  };
}

/**
 * Generates crisp procedural PBR roof textures so roofs never show blurry/shifted aerial pixels.
 * Use neutral light-to-mid luminance so Three.js material.color cleanly tints each building
 * using its real orthophoto-sampled roof color!
 */
export function createRoofTextureSet(
  style: 'membrane' | 'terracotta' | 'metal',
  seed = 1
): RoofTextureSet {
  const S = 256;
  const rand = seededRand(seed);

  const makeCanvas = () => {
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    return { c, ctx: c.getContext('2d')! };
  };

  const m = makeCanvas();
  const b = makeCanvas();
  const r = makeCanvas();

  if (style === 'terracotta') {
    m.ctx.fillStyle = '#d8d4d0';
    m.ctx.fillRect(0, 0, S, S);
    b.ctx.fillStyle = '#909090';
    b.ctx.fillRect(0, 0, S, S);
    r.ctx.fillStyle = '#d8d8d8'; // matte clay tile (~0.85 roughness)
    r.ctx.fillRect(0, 0, S, S);

    const rows = 12;
    const cols = 10;
    const rh = S / rows;
    const cw = S / cols;
    for (let row = 0; row < rows; row++) {
      const y = row * rh;
      const offset = (row % 2) * (cw * 0.5);
      for (let col = -1; col <= cols; col++) {
        const x = col * cw + offset;
        const shade = 205 + Math.round((rand() - 0.5) * 34);
        m.ctx.fillStyle = `rgb(${shade},${shade - 3},${shade - 6})`;
        m.ctx.fillRect(x + 1, y + 1, cw - 2, rh - 2);
        // Overlapping tile lip shadow
        m.ctx.fillStyle = 'rgba(20,16,14,0.22)';
        m.ctx.fillRect(x, y + rh - 3, cw, 3);
        // Vertical seam
        m.ctx.fillStyle = 'rgba(20,16,14,0.14)';
        m.ctx.fillRect(x, y, 2, rh);

        b.ctx.fillStyle = '#dcdcdc';
        b.ctx.fillRect(x + 2, y + 2, cw - 4, rh - 5);
        b.ctx.fillStyle = '#404040';
        b.ctx.fillRect(x, y + rh - 3, cw, 3);
      }
    }
  } else if (style === 'metal') {
    m.ctx.fillStyle = '#d6d9dc';
    m.ctx.fillRect(0, 0, S, S);
    b.ctx.fillStyle = '#909090';
    b.ctx.fillRect(0, 0, S, S);
    r.ctx.fillStyle = '#a8a8a8'; // satin coated metal (~0.66 roughness)
    r.ctx.fillRect(0, 0, S, S);

    // Crisp standing-seam metal ribs
    for (let x = 0; x < S; x += 16) {
      m.ctx.fillStyle = 'rgba(255,255,255,0.22)';
      m.ctx.fillRect(x, 0, 5, S);
      m.ctx.fillStyle = 'rgba(24,28,34,0.2)';
      m.ctx.fillRect(x + 5, 0, 2, S);
      b.ctx.fillStyle = '#e0e0e0';
      b.ctx.fillRect(x + 4, 0, 3, S);
      b.ctx.fillStyle = '#555555';
      b.ctx.fillRect(x + 7, 0, 2, S);
    }
    // Cross panel seam
    m.ctx.fillStyle = 'rgba(28,32,38,0.14)';
    m.ctx.fillRect(0, S / 2, S, 2);
  } else {
    // Flat bitumen/gravel membrane with roll seams & subtle mottling
    m.ctx.fillStyle = '#d8d8d6';
    m.ctx.fillRect(0, 0, S, S);
    b.ctx.fillStyle = '#909090';
    b.ctx.fillRect(0, 0, S, S);
    r.ctx.fillStyle = '#efefef'; // rough matte gravel (~0.94 roughness)
    r.ctx.fillRect(0, 0, S, S);

    // Soft weathering blotches
    for (let i = 0; i < 40; i++) {
      const x = rand() * S;
      const y = rand() * S;
      const rad = 18 + rand() * 38;
      const g = m.ctx.createRadialGradient(x, y, 2, x, y, rad);
      const dark = rand() < 0.6;
      g.addColorStop(0, dark ? 'rgba(30,30,32,0.08)' : 'rgba(255,255,255,0.06)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      m.ctx.fillStyle = g;
      m.ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }

    // Fine gravel speckle
    for (let i = 0; i < 3600; i++) {
      const gx = rand() * S;
      const gy = rand() * S;
      const v = rand() < 0.5 ? 'rgba(30,30,32,0.12)' : 'rgba(255,255,255,0.12)';
      m.ctx.fillStyle = v;
      m.ctx.fillRect(gx, gy, 2, 2);
      b.ctx.fillStyle = rand() < 0.5 ? '#6e6e6e' : '#b8b8b8';
      b.ctx.fillRect(gx, gy, 2, 2);
    }

    // Bitumen roll seam lines
    for (let y = 0; y < S; y += 32) {
      m.ctx.fillStyle = 'rgba(28,30,34,0.16)';
      m.ctx.fillRect(0, y, S, 2);
      b.ctx.fillStyle = '#626262';
      b.ctx.fillRect(0, y, S, 2);
    }
  }

  return {
    map: configureTexture(m.c, true),
    bumpMap: configureTexture(b.c, false),
    roughnessMap: configureTexture(r.c, false),
  };
}
