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
  [CIRCLES]: ['rgba(225, 213, 193, 0.88)', 'rgba(230, 85, 69, 0.95)', 'rgba(228, 75, 57, 0.13)'],
  [ORDINARY]: ['rgba(229, 219, 203, 0.8)', '#ffffff', '#ffffff'],
  [BETWEEN]: ['rgba(223, 211, 190, 0.7)', 'rgba(152, 144, 129, 0.55)', 'rgba(152, 144, 129, 0.55)'],
};

export const viewHeight = (width: number) => Math.round(width * (width < 560 ? 1.05 : 0.62));

/** One of the three pictures of the case, seen from above. */
export function drawView(canvas: HTMLCanvasElement, crowd: Crowd, view: View): void {
  const width = canvas.clientWidth;
  const height = viewHeight(width);
  canvas.style.height = `${height}px`;
  const ctx = sheet(canvas, width, height, '#0d0d0c');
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
    ctx.strokeStyle = 'rgba(220, 206, 183, 0.35)';
    dot(ctx, x, y, r * 2.1 + 3.5);
    ctx.stroke();
  };
  // The ordinary ones last, on top.
  crowd.wallets.filter((w) => w.group !== ORDINARY).forEach(put);
  crowd.wallets.filter((w) => w.group === ORDINARY).forEach(put);
}

/**
 * The first screen after the check: the same crowd from the same low place as the moving one, the linked wallets in
 * red and the payments between them. `clear` is where the words end.
 */
export function drawBackdrop(
  canvas: HTMLCanvasElement,
  crowd: Crowd,
  trades: Uint16Array,
  clear: { right: number } | { below: number },
): void {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const ctx = sheet(canvas, width, height, '#0e0e0d');
  if (!ctx) return;
  const beside = 'right' in clear;
  const scale = Math.min(width / (2 * crowd.halfWidth), height / 2) * (beside ? 2.1 : width < 560 ? 3 : 2.5);
  const midX = width * (beside ? 0.6 : 0.5);
  const midY = height * 0.56;
  const depth = 0.3 / Math.max(1, crowd.halfWidth * 0.82);
  const [cosTilt, sinTilt, cosYaw, sinYaw] = [Math.cos(1.03), Math.sin(1.03), Math.cos(0.44), Math.sin(0.44)];
  const project = (x: number, y: number, z = 0) => {
    const across = x * cosYaw - y * sinYaw;
    const towards = x * sinYaw + y * cosYaw;
    const size = 1 / Math.max(0.35, 1 - (towards * sinTilt + z * cosTilt) * depth);
    return { x: midX + across * scale * size, y: midY + (towards * cosTilt - z * sinTilt) * scale * size, near: clamp((size - 0.75) / 0.7) };
  };
  const shows = (x: number, y: number) => x > -4 && x < width + 4 && y > 0 && y < height + 4;
  const seenAt = (x: number, y: number) =>
    'right' in clear ? clamp((x - clear.right + 60) / 300, 0.15, 1) : clamp((y - clear.below - 6) / 80, 0.15, 1);
  for (const w of crowd.wallets) {
    const { x, y, near } = project(w.x, w.y);
    if (!shows(x, y)) continue;
    const alpha = seenAt(x, y) * (w.group === ORDINARY ? 0.5 + 0.5 * near : 0.35 + 0.5 * near);
    ctx.fillStyle = `rgba(${w.group === ORDINARY ? '255, 255, 255' : w.group === BETWEEN ? '168, 158, 140' : '168, 38, 44'}, ${alpha.toFixed(2)})`;
    dot(ctx, x, y, (0.72 + near * 1.3) * (w.group === ORDINARY ? 1.25 : 1));
    ctx.fill();
  }
  // Where two threads cross, the brighter one wins, as in the moving picture.
  ctx.globalCompositeOperation = 'lighten';
  ctx.lineCap = 'round';
  for (let i = 0; i < trades.length; i += 2) {
    const [from, to] = [crowd.wallets[trades[i]!]!, crowd.wallets[trades[i + 1]!]!];
    const [wayX, wayY] = [to.x - from.x, to.y - from.y];
    const far = Math.hypot(wayX, wayY);
    if (far < 0.004 || far > 0.5) continue;
    const [a, b] = [project(from.x, from.y), project(to.x, to.y)];
    if (!shows(a.x, a.y) && !shows(b.x, b.y)) continue;
    const bow = i % 4 ? 0.16 : -0.16;
    const top = project((from.x + to.x) / 2 - wayY * bow, (from.y + to.y) / 2 + wayX * bow, far * 0.7 + 0.016);
    const near = (a.near + b.near) / 2;
    ctx.strokeStyle = `rgba(205, 34, 46, ${(seenAt((a.x + b.x) / 2, (a.y + b.y) / 2) * (0.3 + 0.7 * near)).toFixed(2)})`;
    ctx.lineWidth = 1 + 0.4 * near;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(top.x, top.y, b.x, b.y);
    ctx.stroke();
  }
}
