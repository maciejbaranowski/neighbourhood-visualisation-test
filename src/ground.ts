import * as THREE from 'three';
import type { AreaData, PointXZ, RoadData, SceneData } from './types';

const CANVAS_W = 2400;

interface GroundPalette {
  base: string;
  residential: string;
  retail: string;
  industrial: string;
  allotments: string;
  grass: string;
  wood: string;
  fitness: string;
  parking: string;
  parkingLine: string;
  roadCasing: string;
  roadSecondary: string;
  roadResidential: string;
  roadService: string;
  roadMarking: string;
  cycleway: string;
  footway: string;
  grid: string;
}

const DAY_PALETTE: GroundPalette = {
  base: '#e5dfd0',
  residential: '#dfd9c9',
  retail: '#d9d6cf',
  industrial: '#d4d1cb',
  allotments: '#cbd4b8',
  grass: '#bcc9a4',
  wood: '#a8b990',
  fitness: '#d6be9c',
  parking: '#b8b6af',
  parkingLine: 'rgba(255, 255, 255, 0.42)',
  roadCasing: '#6e7378',
  roadSecondary: '#7e848a',
  roadResidential: '#92979c',
  roadService: '#a7aba9',
  roadMarking: 'rgba(244, 242, 232, 0.72)',
  cycleway: '#b77f6e',
  footway: '#d0cbc0',
  grid: 'rgba(60, 56, 48, 0.045)',
};

const AREA_DRAW_ORDER: Record<string, number> = {
  industrial: 1,
  military: 1,
  railway: 1,
  retail: 2,
  residential: 2,
  allotments: 3,
  grass: 4,
  wood: 5,
  fitness: 6,
  parking: 7,
};

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  pts: PointXZ[],
  toPx: (x: number, z: number) => [number, number]
): void {
  if (pts.length < 3) return;
  ctx.beginPath();
  const [x0, y0] = toPx(pts[0][0], pts[0][1]);
  ctx.moveTo(x0, y0);
  for (let i = 1; i < pts.length; i++) {
    const [x, y] = toPx(pts[i][0], pts[i][1]);
    ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawPolyline(
  ctx: CanvasRenderingContext2D,
  pts: PointXZ[],
  toPx: (x: number, z: number) => [number, number]
): void {
  if (pts.length < 2) return;
  ctx.beginPath();
  const [x0, y0] = toPx(pts[0][0], pts[0][1]);
  ctx.moveTo(x0, y0);
  for (let i = 1; i < pts.length; i++) {
    const [x, y] = toPx(pts[i][0], pts[i][1]);
    ctx.lineTo(x, y);
  }
}

export function createGroundMesh(
  data: SceneData,
  orthoImg: HTMLImageElement | null = null
): THREE.Group {
  const group = new THREE.Group();
  const b = data.meta.bounds;
  const worldW = b.maxX - b.minX;
  const worldD = b.maxZ - b.minZ;
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  const canvasH = Math.round((CANVAS_W * worldD) / worldW);
  const pxPerMeter = CANVAS_W / worldW;

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d')!;
  const p = DAY_PALETTE;

  const toPx = (x: number, z: number): [number, number] => [
    ((x - b.minX) / worldW) * CANVAS_W,
    ((z - b.minZ) / worldD) * canvasH,
  ];

  // 1. Base muted warm paper-sand surface with subtle architectural grain
  ctx.fillStyle = p.base;
  ctx.fillRect(0, 0, CANVAS_W, canvasH);

  // Delicate surface speckle (prevents flat untextured CGI look)
  let sSeed = 4219;
  const gRand = () => {
    sSeed = (sSeed * 1664525 + 1013904223) >>> 0;
    return sSeed / 4294967296;
  };
  for (let i = 0; i < 16000; i++) {
    const gx = gRand() * CANVAS_W;
    const gy = gRand() * canvasH;
    ctx.fillStyle = gRand() < 0.5 ? 'rgba(40,36,28,0.032)' : 'rgba(255,252,244,0.045)';
    ctx.fillRect(gx, gy, 2 + gRand() * 2, 2 + gRand() * 2);
  }

  // Subtle architectural grid (25m spacing)
  ctx.strokeStyle = p.grid;
  ctx.lineWidth = 1;
  const step = 25;
  for (let m = Math.ceil(b.minX / step) * step; m <= b.maxX; m += step) {
    const [px] = toPx(m, 0);
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, canvasH);
    ctx.stroke();
  }
  for (let m = Math.ceil(b.minZ / step) * step; m <= b.maxZ; m += step) {
    const [, py] = toPx(0, m);
    ctx.beginPath();
    ctx.moveTo(0, py);
    ctx.lineTo(CANVAS_W, py);
    ctx.stroke();
  }

  // 2. Real aerial greenery tint pass (from GUGiK ortho.jpg, skipping blurred north-center zone!)
  // Naturally turns Villa "Rosa" & Zaułek Rogoziński gardens and verges green instead of bare sand.
  if (orthoImg && orthoImg.naturalWidth > 0) {
    const oc = document.createElement('canvas');
    oc.width = 300;
    oc.height = Math.round((300 * worldD) / worldW);
    const octx = oc.getContext('2d')!;
    octx.drawImage(orthoImg, 0, 0, oc.width, oc.height);
    const od = octx.getImageData(0, 0, oc.width, oc.height).data;
    const cellW = CANVAS_W / oc.width;
    const cellH = canvasH / oc.height;

    ctx.save();
    for (let oy = 0; oy < oc.height; oy++) {
      const wz = b.minZ + ((oy + 0.5) / oc.height) * worldD;
      for (let ox = 0; ox < oc.width; ox++) {
        const wx = b.minX + ((ox + 0.5) / oc.width) * worldW;
        // Skip GUGiK redacted blur patch in north-center
        if (wx > -310 && wx < -60 && wz < 25) continue;
        const idx = (oy * oc.width + ox) * 4;
        const r = od[idx];
        const g = od[idx + 1];
        const bl = od[idx + 2];
        const lum = (r + g + bl) / 3;
        if (g > r + 5 && g > bl + 6 && lum > 35 && lum < 175) {
          const strength = Math.min(0.55, ((g - Math.max(r, bl)) / 42) * 0.55);
          ctx.fillStyle = lum < 95 ? `rgba(128, 152, 108, ${strength})` : `rgba(176, 194, 146, ${strength})`;
          const px = ox * cellW;
          const py = oy * cellH;
          ctx.beginPath();
          ctx.arc(px + cellW * 0.5, py + cellH * 0.5, Math.max(cellW, cellH) * 0.92, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  // 3. Landuse / grass / wood / parking polygons in draw order
  const sortedAreas: AreaData[] = [...data.areas].sort(
    (a, b) => (AREA_DRAW_ORDER[a.kind] ?? 1) - (AREA_DRAW_ORDER[b.kind] ?? 1)
  );

  for (const area of sortedAreas) {
    drawPolygon(ctx, area.polygon, toPx);
    switch (area.kind) {
      case 'grass':
        ctx.fillStyle = p.grass;
        ctx.fill();
        // Subtle mowed-lawn striping clipped to the grass polygon
        ctx.save();
        ctx.clip();
        ctx.fillStyle = 'rgba(255, 255, 240, 0.065)';
        for (let sx = -canvasH; sx < CANVAS_W + canvasH; sx += 22) {
          ctx.fillRect(sx, 0, 11, canvasH);
        }
        ctx.restore();
        ctx.strokeStyle = 'rgba(95, 116, 78, 0.34)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        break;
      case 'wood':
        ctx.fillStyle = p.wood;
        ctx.fill();
        ctx.strokeStyle = 'rgba(72, 94, 58, 0.36)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        break;
      case 'parking':
        ctx.fillStyle = p.parking;
        ctx.fill();
        ctx.strokeStyle = 'rgba(235, 232, 224, 0.72)';
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(65, 68, 72, 0.52)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        // Individual crisp perpendicular parking stall lines (|_|_|) aligned to longest edge
        if (area.polygon.length >= 3) {
          let bestLen = 0;
          let ang = 0;
          for (let i = 0; i < area.polygon.length; i++) {
            const [x1, z1] = area.polygon[i];
            const [x2, z2] = area.polygon[(i + 1) % area.polygon.length];
            const ln = Math.hypot(x2 - x1, z2 - z1);
            if (ln > bestLen) {
              bestLen = ln;
              ang = Math.atan2(z2 - z1, x2 - x1);
            }
          }
          const [pcx, pcz] = toPx(
            area.polygon.reduce((s, q) => s + q[0], 0) / area.polygon.length,
            area.polygon.reduce((s, q) => s + q[1], 0) / area.polygon.length
          );
          ctx.save();
          ctx.clip();
          ctx.translate(pcx, pcz);
          ctx.rotate(ang);
          ctx.strokeStyle = 'rgba(248, 246, 238, 0.55)';
          ctx.lineWidth = 1.4;
          const bayW = 2.7 * pxPerMeter;
          const rowH = 5.6 * pxPerMeter;
          for (let ry = -260; ry <= 260; ry += rowH * 2) {
            ctx.beginPath();
            ctx.moveTo(-400, ry);
            ctx.lineTo(400, ry);
            ctx.stroke();
            for (let rx = -400; rx <= 400; rx += bayW) {
              ctx.beginPath();
              ctx.moveTo(rx, ry - rowH * 0.85);
              ctx.lineTo(rx, ry + rowH * 0.85);
              ctx.stroke();
            }
          }
          ctx.restore();
        }
        break;
      case 'fitness':
        ctx.fillStyle = p.fitness;
        ctx.fill();
        ctx.strokeStyle = 'rgba(120, 95, 65, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        break;
      case 'allotments':
        ctx.fillStyle = p.allotments;
        ctx.fill();
        break;
      case 'retail':
        ctx.fillStyle = p.retail;
        ctx.fill();
        break;
      case 'residential':
        ctx.fillStyle = p.residential;
        ctx.fill();
        break;
      default:
        ctx.fillStyle = p.industrial;
        ctx.fill();
        break;
    }
  }

  // 3. Draw roads layered: footways/paths -> cycleways -> service -> residential -> secondary
  const drawRoadPass = (
    kinds: string[],
    stroke: string,
    widthScale = 1,
    dashed?: number[],
    alpha = 1
  ) => {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = stroke;
    ctx.globalAlpha = alpha;
    if (dashed) ctx.setLineDash(dashed);
    for (const r of data.roads) {
      if (!kinds.includes(r.kind)) continue;
      ctx.lineWidth = Math.max(1.2, r.width * pxPerMeter * widthScale);
      drawPolyline(ctx, r.points, toPx);
      ctx.stroke();
    }
    ctx.restore();
  };

  // Footways & paths (with subtle light border)
  drawRoadPass(['footway', 'path'], 'rgba(78, 76, 70, 0.25)', 1.25);
  drawRoadPass(['footway', 'path'], p.footway, 1.0);

  // Cycleways (muted terracotta bike lane like Polish cities)
  drawRoadPass(['cycleway'], 'rgba(70, 56, 52, 0.32)', 1.25);
  drawRoadPass(['cycleway'], p.cycleway, 0.95);

  // Service roads
  drawRoadPass(['service', 'construction'], p.roadCasing, 1.18, undefined, 0.55);
  drawRoadPass(['service', 'construction'], p.roadService, 1.0);

  // Crisp curb outer highlight + road casing for road-to-sidewalk separation
  drawRoadPass(['residential', 'unclassified', 'living_street'], '#ece8de', 1.32);
  drawRoadPass(['residential', 'unclassified', 'living_street'], p.roadCasing, 1.18);
  drawRoadPass(['residential', 'unclassified', 'living_street'], p.roadResidential, 1.0);

  // Tertiary & Secondary roads (Żmigrodzka, Obornicka, Bezpieczna)
  drawRoadPass(['tertiary_link', 'tertiary'], '#ece8de', 1.28);
  drawRoadPass(['tertiary_link', 'tertiary'], '#585d64', 1.16);
  drawRoadPass(['tertiary_link', 'tertiary'], '#858b91', 1.0);
  drawRoadPass(['secondary_link', 'secondary', 'primary_link', 'primary'], '#ece8de', 1.26);
  drawRoadPass(['secondary_link', 'secondary', 'primary_link', 'primary'], '#52575e', 1.16);
  drawRoadPass(['secondary_link', 'secondary', 'primary_link', 'primary'], p.roadSecondary, 1.0);

  // Crisp zebra crosswalks & stop bars at major intersections!
  const drawCrosswalk = (wx: number, wz: number, angleRad: number, roadWidthM: number) => {
    const [px, py] = toPx(wx, wz);
    const lenPx = roadWidthM * pxPerMeter * 0.94;
    const stripeLen = 3.2 * pxPerMeter;
    const stripeW = 0.52 * pxPerMeter;
    const gap = 0.52 * pxPerMeter;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(angleRad);
    ctx.fillStyle = 'rgba(246, 244, 236, 0.92)';
    for (let v = -lenPx / 2 + stripeW / 2; v < lenPx / 2 - stripeW / 2; v += stripeW + gap) {
      ctx.fillRect(-stripeLen / 2, v - stripeW / 2, stripeLen, stripeW);
    }
    // Crisp stop bar slightly before the zebra crossing
    ctx.fillStyle = 'rgba(244, 242, 232, 0.8)';
    ctx.fillRect(-stripeLen / 2 - 1.8 * pxPerMeter, -lenPx / 2, 0.45 * pxPerMeter, lenPx);
    ctx.restore();
  };

  // Obornicka × Bezpieczna junction
  drawCrosswalk(-320.0, 236.0, 1.16, 10.5);
  drawCrosswalk(-330.0, 260.0, 1.16, 10.5);
  drawCrosswalk(-338.0, 250.5, -0.66, 8.8);
  drawCrosswalk(-310.5, 242.5, -0.45, 8.2);

  // Obornicka × Ligocka
  drawCrosswalk(-331.0, 182.0, -0.58, 7.2);
  drawCrosswalk(-342.0, 193.0, 1.16, 10.5);

  // Żmigrodzka × Kępińska & Kępińska real tram stop crossing
  drawCrosswalk(49.5, -83.5, -0.32, 6.8);
  drawCrosswalk(28.0, -56.0, 1.38, 11.0);
  drawCrosswalk(55.5, -60.0, 1.38, 11.0);
  drawCrosswalk(40.8, -58.0, 1.38, 5.8);
  // Żmigrodzka × Kamieńskiego south tram stop crossing
  drawCrosswalk(112.0, 327.0, 1.38, 5.8);

  // Tram/rail tracks (crisp twin rails feel)
  if (data.railways && data.railways.length > 0) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const rw of data.railways) {
      drawPolyline(ctx, rw.points, toPx);
      ctx.strokeStyle = 'rgba(72, 74, 78, 0.55)';
      ctx.lineWidth = Math.max(2.6, 2.2 * pxPerMeter);
      ctx.stroke();
      ctx.strokeStyle = '#d4cfc2';
      ctx.lineWidth = Math.max(1.2, 0.9 * pxPerMeter);
      ctx.setLineDash([4, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  // Crisp dashed centerlines on main roads
  const drawMarkings = (kinds: string[], widthPx: number, dash: number[]) => {
    const filtered: RoadData[] = data.roads.filter((r) => kinds.includes(r.kind));
    ctx.save();
    ctx.strokeStyle = p.roadMarking;
    ctx.lineWidth = widthPx;
    ctx.lineCap = 'butt';
    ctx.setLineDash(dash);
    for (const r of filtered) {
      drawPolyline(ctx, r.points, toPx);
      ctx.stroke();
    }
    ctx.restore();
  };
  drawMarkings(['primary', 'secondary', 'tertiary'], 2.0, [16, 14]);
  drawMarkings(['residential'], 1.2, [10, 12]);

  // Subtle vignette at the diorama edges so the cutout slab feels framed
  const grad = ctx.createRadialGradient(
    CANVAS_W * 0.5,
    canvasH * 0.5,
    Math.min(CANVAS_W, canvasH) * 0.32,
    CANVAS_W * 0.5,
    canvasH * 0.5,
    Math.max(CANVAS_W, canvasH) * 0.72
  );
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(40,36,28,0.12)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CANVAS_W, canvasH);

  // Subtle crisp border inside the map
  ctx.strokeStyle = 'rgba(42, 46, 54, 0.38)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, CANVAS_W - 4, canvasH - 4);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  // Main ground plane centered at (cx, 0, cz)
  const groundGeo = new THREE.PlaneGeometry(worldW, worldD);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.96,
    metalness: 0,
  });
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.position.set(cx, 0, cz);
  groundMesh.receiveShadow = true;
  groundMesh.name = 'ground-surface';
  group.add(groundMesh);

  // Architectural diorama plinth / base slab underneath
  const slabThickness = 12;
  const slabGeo = new THREE.BoxGeometry(worldW, slabThickness, worldD);
  const slabMat = new THREE.MeshStandardMaterial({
    color: '#524e46',
    roughness: 0.95,
    metalness: 0,
  });
  const slab = new THREE.Mesh(slabGeo, slabMat);
  slab.position.set(cx, -slabThickness / 2 - 0.04, cz);
  slab.receiveShadow = true;
  group.add(slab);

  // Thin crisp rim outline around the base slab
  const rimEdges = new THREE.EdgesGeometry(slabGeo, 15);
  const rimLines = new THREE.LineSegments(
    rimEdges,
    new THREE.LineBasicMaterial({ color: '#20242c', transparent: true, opacity: 0.65 })
  );
  rimLines.position.copy(slab.position);
  group.add(rimLines);

  return group;
}
