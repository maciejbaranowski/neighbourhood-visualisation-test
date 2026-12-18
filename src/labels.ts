import * as THREE from 'three';
import type { LabelItem, LightingMode, SceneData } from './types';

export function buildLabelItems(data: SceneData): LabelItem[] {
  const items: LabelItem[] = [];

  for (const b of data.buildings) {
    if (b.isAnchor) {
      const floorLabel =
        b.parts && b.parts.length > 1
          ? `${Math.min(...b.parts.map((p) => p.levels))}–${Math.max(...b.parts.map((p) => p.levels))}F • ${b.height.toFixed(1)}m`
          : `${b.levels}F • ${b.height.toFixed(1)}m`;
      items.push({
        text: 'MŁYNARSKA 2',
        subtext: floorLabel,
        x: b.center[0],
        y: b.height + 6.5,
        z: b.center[1],
        kind: 'anchor',
        priority: 100,
      });
      // Zoom-aware stairwell entrance badges (shown only when zoomed close!)
      for (const e of b.entrances) {
        items.push({
          text: e.label,
          x: e.x,
          y: 4.5,
          z: e.z,
          kind: 'entrance',
          priority: 25,
        });
      }
    } else if (b.label) {
      items.push({
        text: b.label.toUpperCase(),
        x: b.center[0],
        y: b.height + 3.2,
        z: b.center[1],
        kind: 'building',
        priority: b.label === 'Lidl' ? 80 : 60,
      });
    }
  }

  for (const lm of data.landmarks ?? []) {
    items.push({
      text: lm.name.toUpperCase(),
      x: lm.x,
      y: 2.5,
      z: lm.z,
      kind: 'landmark',
      priority: 95,
    });
  }

  for (const s of data.streetLabels) {
    const major = ['Żmigrodzka', 'Obornicka', 'Bezpieczna', 'Młynarska'].includes(s.name);
    items.push({
      text: s.name,
      x: s.x,
      y: 0.8,
      z: s.z,
      kind: 'street',
      priority: major ? 75 : 35,
    });
  }

  items.sort((a, b) => b.priority - a.priority);
  return items;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w + 6 && a.x + a.w + 6 > b.x && a.y < b.y + b.h + 4 && a.y + a.h + 4 > b.y;
}

export class LabelOverlay {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private items: LabelItem[];
  private visible = true;
  private mode: LightingMode = 'day';
  private proj = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, items: LabelItem[]) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.items = items;
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (!visible) {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  setMode(mode: LightingMode): void {
    this.mode = mode;
  }

  resize(width: number, height: number, dpr: number): void {
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  render(camera: THREE.Camera, width: number, height: number): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, width, height);
    if (!this.visible) return;

    const placed: Box[] = [];
    const anchorDist = camera.position.distanceTo(new THREE.Vector3(0, 10, 0));

    for (const item of this.items) {
      // Only show tiny stairwell labels when zoomed right into Młynarska 2
      if (item.kind === 'entrance' && anchorDist > 260) continue;

      this.proj.set(item.x, item.y, item.z).project(camera);
      if (this.proj.z < -1 || this.proj.z > 1) continue;

      const sx = (this.proj.x * 0.5 + 0.5) * width;
      const sy = (-this.proj.y * 0.5 + 0.5) * height;
      if (sx < -60 || sx > width + 60 || sy < -30 || sy > height + 30) continue;

      if (item.kind === 'entrance') {
        ctx.font = '700 9.5px "JetBrains Mono", monospace';
        const tw = ctx.measureText(item.text).width;
        const bw = tw + 8;
        const bh = 15;
        const box: Box = { x: sx - bw / 2, y: sy - bh / 2, w: bw, h: bh };
        if (placed.some((b) => overlaps(box, b))) continue;
        placed.push(box);
        ctx.save();
        ctx.fillStyle = 'rgba(20, 24, 30, 0.88)';
        ctx.strokeStyle = '#f0b429';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(box.x, box.y, bw, bh, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f0b429';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(item.text, sx, sy + 0.5);
        ctx.restore();
        continue;
      }

      if (item.kind === 'street') {
        ctx.font = '600 12px "JetBrains Mono", monospace';
        const tw = ctx.measureText(item.text).width;
        const box: Box = { x: sx - tw / 2 - 4, y: sy - 9, w: tw + 8, h: 18 };
        if (placed.some((b) => overlaps(box, b))) continue;
        placed.push(box);

        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 4;
        ctx.strokeStyle = this.mode === 'day' ? 'rgba(235,230,218,0.95)' : 'rgba(14,18,26,0.92)';
        ctx.strokeText(item.text, sx, sy);
        ctx.fillStyle = this.mode === 'day' ? '#252b33' : '#d8e0eb';
        ctx.fillText(item.text, sx, sy);
        ctx.restore();
        continue;
      }

      // Building / Anchor / Landmark floating pill badge with thin leader line (koluje.pl style)
      const isAnchor = item.kind === 'anchor';
      const isLandmark = item.kind === 'landmark';
      const titleFont = isAnchor
        ? '700 13px "Barlow Condensed", sans-serif'
        : isLandmark
        ? '700 11.5px "Barlow Condensed", sans-serif'
        : '600 11px "Barlow Condensed", sans-serif';
      const subFont = '600 9.5px "JetBrains Mono", monospace';

      ctx.font = titleFont;
      const labelW = ctx.measureText(item.text).width;
      let subW = 0;
      if (item.subtext) {
        ctx.font = subFont;
        subW = ctx.measureText(item.subtext).width + 9;
      }
      const padX = isAnchor ? 9 : isLandmark ? 8 : 6;
      const pillW = Math.ceil(labelW + subW + padX * 2);
      const pillH = isAnchor ? 23 : isLandmark ? 20 : 18;
      const leaderLen = isAnchor ? 32 : isLandmark ? 26 : 14;

      const bx = Math.round(sx - pillW / 2);
      const by = Math.round(sy - leaderLen - pillH);
      const box: Box = { x: bx, y: by, w: pillW, h: pillH };
      if (!isAnchor && !isLandmark && placed.some((b) => overlaps(box, b))) continue;
      placed.push(box);

      ctx.save();
      // Leader line & anchor dot
      ctx.strokeStyle = isAnchor ? '#f0b429' : isLandmark ? '#58c4dd' : 'rgba(24, 28, 34, 0.75)';
      ctx.lineWidth = isAnchor ? 1.8 : isLandmark ? 1.5 : 1.0;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx, by + pillH);
      ctx.stroke();

      ctx.fillStyle = isAnchor ? '#f0b429' : isLandmark ? '#58c4dd' : '#1b2028';
      ctx.beginPath();
      ctx.arc(sx, sy, isAnchor ? 3.4 : isLandmark ? 3.2 : 2.1, 0, Math.PI * 2);
      ctx.fill();

      // Badge pill
      ctx.fillStyle = isAnchor ? '#f0b429' : isLandmark ? 'rgba(18, 34, 46, 0.94)' : 'rgba(24, 28, 34, 0.9)';
      ctx.strokeStyle = isAnchor ? '#181b20' : isLandmark ? '#58c4dd' : 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(bx, by, pillW, pillH, 3);
      ctx.fill();
      ctx.stroke();

      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.font = titleFont;
      ctx.fillStyle = isAnchor ? '#14171c' : isLandmark ? '#9ce8f8' : '#eef1f5';
      ctx.fillText(item.text, bx + padX, by + pillH / 2 + 0.5);

      if (item.subtext) {
        ctx.font = subFont;
        ctx.fillStyle = isAnchor ? 'rgba(20,23,28,0.88)' : '#aeb7c4';
        ctx.fillText(item.subtext, bx + padX + labelW + 8, by + pillH / 2 + 0.5);
      }
      ctx.restore();
    }
  }
}
