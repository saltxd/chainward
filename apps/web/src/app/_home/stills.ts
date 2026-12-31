/**
 * The live field as still pictures: for someone who asked for less motion, for a browser without
 * WebGL2, and for a window too small to pin anything in. The same wallets in the same places.
 */

import { clamp } from './camera';
import type { Crowd, Wallet } from './crowd';
import { BETWEEN, CIRCLES, ORDINARY } from './field';

const TAU = Math.PI * 2;

/** 0 the crowd, 1 the rings, 2 what is left. */
export type View = 0 | 1 | 2;

/** A sharp canvas of this size (CSS pixels), filled with one colour. */
function sheet(canvas: HTMLCanvasElement, width: number, height: number, ground: string): CanvasRenderingContext2D | null {
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, width, height);
  return ctx;
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
}

const COLOURS: Record<number, [string, string, string]> = {
  [CIRCLES]: ['rgba(176, 204, 255, 0.88)', 'rgba(255, 92, 150, 0.95)', 'rgba(255, 77, 141, 0.13)'],
  [ORDINARY]: ['rgba(190, 212, 255, 0.8)', '#fff', '#fff'],
  [BETWEEN]: ['rgba(170, 198, 255, 0.7)', 'rgba(120, 128, 170, 0.55)', 'rgba(120, 128, 170, 0.55)'],
};

export const viewHeight = (width: number) => Math.round(width * (width < 560 ? 1.05 : 0.62));

/** One of the three pictures of the case, seen from above. */
export function drawView(canvas: HTMLCanvasElement, crowd: Crowd, view: View): void {
  const width = canvas.clientWidth;
  const height = viewHeight(width);
  canvas.style.height = `${height}px`;
  const ctx = sheet(canvas, width, height, '#0b0b12');
  if (!ctx) return;
  const scale = Math.min(width / (2 * crowd.halfWidth), height / 2) * 0.94;
  const r = Math.max(0.55, crowd.gap * scale * 0.42);
  const put = (w: Wallet) => {
    const onRing = view > 0 && w.group === CIRCLES;
    const x = width / 2 + (onRing ? w.ringX + w.ringR * Math.cos(w.angle) : w.x) * scale;
    const y = height / 2 + (onRing ? w.ringY + w.ringR * Math.sin(w.angle) : w.y) * scale;
    ctx.fillStyle = COLOURS[w.group]![view];
    if (w.group !== ORDINARY) {
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      return;
    }
    const size = r * [1, 1.5, 2.1][view]! + (view ? 0.5 : 0);
    dot(ctx, x, y, size);
    ctx.fill();
    if (view < 2) return;
    ctx.strokeStyle = 'rgba(160, 200, 255, 0.35)';
    dot(ctx, x, y, r * 2.1 + 3.5);
    ctx.stroke();
  };
  // The ordinary ones last, on top.
  crowd.wallets.filter((w) => w.group !== ORDINARY).forEach(put);
  crowd.wallets.filter((w) => w.group === ORDINARY).forEach(put);
}

/** The crowd behind the first screen, seen from the same low place as the moving one. `clear` is where the words end. */
export function drawBackdrop(canvas: HTMLCanvasElement, crowd: Crowd, clear: { right: number } | { below: number }): void {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const ctx = sheet(canvas, width, height, '#0c0c14');
  if (!ctx) return;
  const beside = 'right' in clear;
  const scale = Math.min(width / (2 * crowd.halfWidth), height / 2) * (beside ? 2.1 : width < 560 ? 3 : 2.5);
  const midX = width * (beside ? 0.6 : 0.5);
  const midY = height * 0.56;
  const depth = 0.3 / Math.max(1, crowd.halfWidth * 0.82);
  const [cosTilt, sinTilt, cosYaw, sinYaw] = [Math.cos(1.03), Math.sin(1.03), Math.cos(0.44), Math.sin(0.44)];
  for (const w of crowd.wallets) {
    const across = w.x * cosYaw - w.y * sinYaw;
    const towards = w.x * sinYaw + w.y * cosYaw;
    const size = 1 / Math.max(0.35, 1 - towards * sinTilt * depth);
    const x = midX + across * scale * size;
    const y = midY + towards * cosTilt * scale * size;
    if (x < -4 || x > width + 4 || y < 0 || y > height + 4) continue;
    const seen = 'right' in clear ? clamp((x - clear.right + 60) / 300, 0.22, 1) : clamp((y - clear.below - 6) / 110, 0.2, 1);
    const near = clamp((size - 0.75) / 0.7);
    const alpha = seen * (w.group === ORDINARY ? 0.5 + 0.5 * near : 0.34 + 0.6 * near);
    const colour = w.group === ORDINARY ? '255, 255, 255' : w.group === BETWEEN ? '160, 170, 215' : '160, 198, 255';
    ctx.fillStyle = `rgba(${colour}, ${alpha.toFixed(2)})`;
    dot(ctx, x, y, (0.72 + near * 1.3) * (w.group === ORDINARY ? 1.25 : 1));
    ctx.fill();
  }
}
