/**
 * Draws the live field with WebGL2. Every wallet is one point, placed by the graphics chip from its
 * place in the crowd, its ring and how far the story has got. A payment between two real wallets is a
 * thread from the one to the other. Red means linked: the threads, and the wallets the check has passed
 * that paid each other. Below the case the dots stand where the page has its drawings (walk.ts). A soft
 * glow is laid over the picture, and it is dimmed where the page has words.
 */

import { clamp, mix, type Camera, type Moment, type Veil } from './camera';
import { BAND, CHANCE, WAVE, type Crowd, type Wallet } from './crowd';
import { BETWEEN, CIRCLES, ORDINARY, seeded, type WalletField } from './field';
import { PER_STAND, STOPS, legOf, waysFor, type Grounds } from './walk';

/** What one frame shows. */
export interface Frame {
  camera: Camera;
  veil: Veil;
  moment: Moment;
  /** The check runs over the crowd once, and the threads stand behind it. Where it is, and how much of them shows. */
  scan: { at: number; light: number };
  /** 0 to 1 while the field comes up. */
  arrival: number;
  /** How far the dots have walked down the page (walk.ts), and how far the page is scrolled. */
  walked: number;
  scrolled: number;
  /** 0 to 1: how much of the field shows. It comes back behind the form at the end. */
  shown: number;
}

/** What a slow phone may leave out. */
export interface Quality {
  /** Device pixels per CSS pixel, at most. */
  ratio: number;
  streaks: boolean;
  glow: boolean;
}

export interface Renderer {
  load(crowd: Crowd): void;
  /** Where the dots stand below the case. Without it they stay in the field. */
  settle(grounds: Grounds): void;
  /** The canvas in CSS pixels, and device pixels per CSS pixel. */
  resize(width: number, height: number, ratio: number): void;
  draw(frame: Frame, quality: Quality): void;
  free(): void;
}

/** Field units per second. */
export const SCAN_SPEED = 0.8;

const HEAD = '#version 300 es\nprecision highp float;\n';
const float = (v: number) => (Number.isInteger(v) ? `${v}.0` : String(v));

/** Shared by everything that stands in the field: the camera, and where a wallet is right now. */
const FIELD = `
uniform vec4 uCamera;  // middle x, y; scale; depth
uniform vec4 uTurn;    // cos and sin of yaw, cos and sin of tilt
uniform vec2 uSize;    // canvas, CSS pixels
uniform vec3 uStory;   // rings, rest, time
uniform vec3 uScan;    // where, how bright, how fast
uniform float uArrival;
uniform vec3 uFog;     // far, near, strength

vec3 project(vec3 p) {
  vec2 q = vec2(p.x * uTurn.x - p.y * uTurn.y, p.x * uTurn.y + p.y * uTurn.x);
  float up = q.y * uTurn.z - p.z * uTurn.w, near = q.y * uTurn.w + p.z * uTurn.z;
  float size = 1.0 / (1.0 - near * uCamera.w);
  return vec3(uCamera.xy + vec2(q.x, up) * uCamera.z * size, size);
}
vec4 onScreen(vec2 px) { return vec4(px.x / uSize.x * 2.0 - 1.0, 1.0 - px.y / uSize.y * 2.0, 0.0, 1.0); }
float clear(float size) { return mix(1.0, smoothstep(uFog.x, uFog.y, size), uFog.z); }
float ease(float t) { t = clamp(t, 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float noise(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float across(vec2 p) { return p.x * uTurn.y + p.y * uTurn.x; }

// gone.x: how far this wallet is into its ring. gone.y: how far the ring has gone. angle: where on it.
vec3 place(vec2 spot, vec4 ring, vec4 kind, out vec2 gone, out float angle) {
  float turnToGo = clamp((1.0 - spot.y) * 0.5, 0.0, 1.0) * ${float(WAVE)} + kind.z * ${float(CHANCE)};
  gone = vec2(ease((uStory.x * ${float(1 + BAND)} - turnToGo) / ${float(BAND)}), ease((uStory.y * ${float(1 + BAND)} - turnToGo) / ${float(BAND)}));
  float circles = 1.0 - step(0.5, kind.x);
  angle = ring.w + kind.w * uStory.z + (1.0 - gone.x) * (1.0 - gone.x) * sign(kind.w) * 1.9;
  // When the ring goes, its wallets fall back to their old places.
  vec2 at = mix(spot, ring.xy + ring.z * vec2(cos(angle), sin(angle)), gone.x * circles * (1.0 - ease(gone.y)));
  float height = circles * sin(gone.x * 3.14159) * 0.07 * (0.4 + kind.z);
  return vec3(at, height);
}
// Half of them cross the middle on the way to their rings: they go dark until they are nearly there.
float onTheWay(float gone) { return 1.0 - 0.72 * sin(gone * 3.14159); }
// How long ago the check passed here, in seconds, and what it has found since.
float since(vec2 spot) { return (across(spot) - uScan.x) / uScan.z; }
float wake(vec2 spot) { return smoothstep(0.0, 0.25, since(spot)) * uScan.y; }
float onLine(vec2 spot) { float d = across(spot) - uScan.x; return exp(-d * d * 800.0) * uScan.y; }
`;

const POINTS_VERTEX = `${HEAD}${FIELD}
layout(location = 0) in vec2 aSpot; layout(location = 1) in vec4 aRing; layout(location = 2) in vec4 aKind;
// Its way on the page, from and to: middle and offset from it, then red, light, size and turn.
layout(location = 3) in vec4 aAt0; layout(location = 4) in vec4 aHow0; layout(location = 5) in vec4 aAt1; layout(location = 6) in vec4 aHow1;
uniform vec3 uDot;       // size, device pixels, light of the rings
uniform float uCrowd;    // light of the crowd
uniform float uShown;    // how much of the field shows
uniform float uThreads;  // 1 where the payments are drawn as threads, 0 where the dots have to say it
uniform vec4 uWalk;      // scrolled; how far on this way; 1 on the first one; how much of the field is left
out vec4 vLight; out float vSize;
vec2 stand(vec4 at, float turn) {
  float a = turn * uStory.z, c = cos(a), s = sin(a);
  return at.xy + vec2(at.z * c - at.w * s, at.z * s + at.w * c) - vec2(0.0, uWalk.x);
}
void main() {
  vec2 gone; float angle;
  vec3 at = place(aSpot, aRing, aKind, gone, angle);
  vec3 s = project(at);
  float circles = 1.0 - step(0.5, aKind.x), ordinary = step(0.5, aKind.x) * (1.0 - step(1.5, aKind.x)), between = step(1.5, aKind.x);
  float twinkle = 0.72 + 0.28 * sin(uStory.z * (1.2 + aKind.z * 2.6) + aKind.z * 61.0);
  float busy = 0.5 + 0.5 * aKind.y, own = aKind.z * aKind.z;
  vec3 bone = mix(vec3(0.820, 0.752, 0.635), vec3(0.935, 0.911, 0.869), own), red = mix(vec3(0.660, 0.075, 0.095), vec3(0.840, 0.150, 0.170), own);
  float lit = wake(aSpot) * circles, line = onLine(aSpot);
  float late = (gone.x - 0.9) / 0.09, closing = exp(-late * late) * step(0.001, gone.x) * (1.0 - gone.y);
  // One ring after the other lights up: the money runs round it once, and the ring glows when it is back.
  float turn = fract(uStory.z / 9.0 + noise(aRing.xy)) / 0.22, along = fract(angle * sign(aKind.w) / 6.28318);
  float money = (turn < 1.0 ? step(along, turn) * exp((along - turn) * 2.2)
    : exp((1.0 - turn) * 1.6) * mix(exp((along - 1.0) * 2.2), 1.0, clamp(turn - 1.0, 0.0, 1.0)) * 0.8) * gone.x * (1.0 - gone.y) * circles;
  float early = smoothstep(0.0, 0.5, uStory.x);
  float job = pow(max(0.0, sin(uStory.z * (0.5 + aKind.y * 1.3) + aKind.z * 311.0)), 40.0) * (1.0 - gone.x) * (1.0 - between * uStory.x);

  vec3 color = mix(mix(bone, red, max(gone.x, lit * 0.95)), vec3(0.450, 0.410, 0.360), gone.y) * circles + vec3(0.961, 0.946, 0.921) * ordinary + mix(bone, vec3(0.598, 0.565, 0.508), uStory.x) * between;
  float light = circles * mix(0.78 * busy * twinkle, 0.46 * (0.6 + 0.4 * busy), gone.x) * mix(1.0, 0.42, gone.y)
    + ordinary * mix(0.78 * twinkle, 1.3, max(early * 0.85, gone.y))
    + between * mix(0.78 * twinkle, 0.34, max(uStory.x * 0.6, uStory.y));
  light += circles * (closing * 0.5 + money * 1.1 + lit * mix(0.2, -0.12, uThreads) * (1.0 - gone.x)) + line * 0.8 + job * 1.1;
  color = mix(color, vec3(0.960, 0.880, 0.780), circles * max(closing * 0.3, pow(money, 6.0) * 0.55));
  color = mix(color, vec3(0.916, 0.885, 0.830), line * 0.6);
  color = mix(color, vec3(0.948, 0.929, 0.895), job * 0.7 * (1.0 - lit));

  float size = uDot.x * mix(1.0, s.z, 0.95) * (circles * mix(1.0, 0.74, gone.y) * (1.0 + closing * 0.5)
    + ordinary * mix(1.0, 1.7, max(early * 0.62, gone.y)) + between * mix(1.0, 0.9, uStory.y));
  float halo = ordinary * max(gone.y * 0.8, early * 0.4);
  light *= clear(s.z) * smoothstep(0.0, 1.0, uArrival * 2.2 - (1.0 - (across(aSpot) * 0.5 + 0.5)) * 1.2);
  light *= mix(uCrowd, uDot.z, circles * gone.x * (1.0 - gone.y)) * uWalk.w * onTheWay(gone.x * circles);
  if (uWalk.y > 0.0 && aHow1.z > 0.0) {
    // Each sets out in its own time, comes up out of the dark, and takes its own way.
    float on = ease(uWalk.y * 1.6 - aKind.z * 0.6), moving = sin(on * 3.14159);
    vec2 a = stand(aAt0, aHow0.w), b = stand(aAt1, aHow1.w), way = b - a;
    s.xy = mix(a, b, on) + vec2(-way.y, way.x) * moving * (aKind.z - 0.5) * min(0.12, 24.0 / max(length(way), 1.0)) * (1.0 - uWalk.z);
    color = mix(bone, red, aHow1.x);
    light = mix(aHow1.y * on, 0.3, moving * 0.8);
    size = aHow1.z;
    halo = 0.0;
  }
  // A dot smaller than a pixel or two is drawn larger and dimmer, so it doesn't flicker.
  float px = size * uDot.y * (2.3 + halo * 3.2), drawn = max(px, 2.6);
  light *= (px * px) / (drawn * drawn);
  gl_PointSize = drawn; vSize = drawn;
  vLight = vec4(color * light * uShown, halo);
  gl_Position = onScreen(s.xy);
}`;

const POINTS_FRAGMENT = `${HEAD}
in vec4 vLight; in float vSize; out vec4 o;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0, core = mix(0.44, 0.19, vLight.a), rim = max(0.0, 1.0 - d);
  float a = 1.0 - smoothstep(core - 1.4 / vSize, core + 1.4 / vSize, d) + rim * rim * mix(0.30, 0.5, vLight.a);
  o = vec4(vLight.rgb * a, 0.0);
}`;

/** A payment between two real wallets, from buyer to seller. */
const STREAKS_VERTEX = `${HEAD}${FIELD}
layout(location = 0) in vec2 aAlong;
layout(location = 1) in vec2 aSpot0; layout(location = 2) in vec4 aRing0; layout(location = 3) in vec4 aKind0;
layout(location = 4) in vec2 aSpot1; layout(location = 5) in vec4 aRing1; layout(location = 6) in vec4 aKind1;
layout(location = 7) in vec2 aWhen;
uniform vec2 uStreak;    // width, light
uniform float uShown;
out vec4 vLight; out float vAcross; flat out float vHalf;
vec3 bend(vec3 a, vec3 b, vec3 c, float t) { float m = 1.0 - t; return a * m * m + b * 2.0 * t * m + c * t * t; }
void main() {
  // A spark runs from time to time. Where the check has passed, and while the rings form, the whole thread stands.
  float head = fract(uStory.z * aWhen.y + aWhen.x) * mix(3.6, 6.0, uStory.x) - 0.3;
  float pulled = smoothstep(0.02, 0.1, uStory.x), held = max(min(wake(aSpot0), wake(aSpot1)), pulled);
  vLight = vec4(0.0); vAcross = 0.0; vHalf = 0.0;
  if (held < 0.01 && (head < -0.08 || head > 1.62)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 gone0, gone1; float angle0, angle1;
  vec3 from = place(aSpot0, aRing0, aKind0, gone0, angle0), to = place(aSpot1, aRing1, aKind1, gone1, angle1);
  vec2 way = to.xy - from.xy; float far = length(way), t = aAlong.x;
  vec3 top = (from + to) * 0.5 + vec3(vec2(-way.y, way.x) * (aWhen.x > 0.5 ? 0.16 : -0.16), far * 0.7 * mix(1.0, 0.12, max(gone0.x, gone1.x)) + 0.016);
  vec3 s = project(bend(from, top, to, t));
  vec2 along = project(bend(from, top, to, t + 0.03)).xy - project(bend(from, top, to, t - 0.03)).xy;
  along /= max(length(along), 1e-4);
  float spark = smoothstep(head - 0.5, head, t) * (1.0 - smoothstep(head, head + 0.06, t)) * (1.0 - smoothstep(0.035, 0.1, far));
  // It grows from the buyer to the seller within a second of the check. Very long ones would climb over the words, and
  // very short ones are only specks: both stay out.
  float grown = max(min(since(aSpot0), since(aSpot1)) * 1.1, pulled * 9.0);
  float thread = held * (1.0 - smoothstep(grown - 0.2, grown, t)) * (1.0 - smoothstep(0.30, 0.62, far)) * smoothstep(0.004, 0.02, far);
  float light = max(spark * 0.9, thread) * onTheWay(max(gone0.x, gone1.x));
  vec3 color = mix(vec3(0.900, 0.850, 0.760), vec3(0.750, 0.110, 0.145), clamp(thread * 3.0, 0.0, 1.0));
  float arrived = smoothstep(0.0, 1.0, uArrival * 2.2 - 1.0 - (1.0 - (across(aSpot0) * 0.5 + 0.5)) * 0.6);
  vHalf = uStreak.x * mix(1.0, s.z, 0.9) * 0.5;
  vAcross = aAlong.y * (vHalf + 1.0);
  vLight = vec4(color * light * (1.0 - max(gone0.y, gone1.y)) * clear(s.z) * arrived * uStreak.y * uShown, 0.0);
  gl_Position = onScreen(s.xy + vec2(-along.y, along.x) * vAcross);
}`;

const LINE_FRAGMENT = `${HEAD}
in vec4 vLight; in float vAcross; flat in float vHalf; uniform float uSoft; out vec4 o;
void main() { o = vec4(vLight.rgb * (1.0 - smoothstep(vHalf - uSoft, vHalf + uSoft, abs(vAcross))), 0.0); }`;

const SCREEN_VERTEX = `${HEAD}
layout(location = 0) in vec2 aCorner; out vec2 vAt;
void main() { vAt = aCorner * 0.5 + 0.5; gl_Position = vec4(aCorner, 0.0, 1.0); }`;

const BLUR_FRAGMENT = `${HEAD}
in vec2 vAt; uniform sampler2D uPicture; uniform vec2 uStep; out vec4 o;
void main() {
  vec3 c = texture(uPicture, vAt).rgb * 0.2270270;
  c += (texture(uPicture, vAt + uStep * 1.3846).rgb + texture(uPicture, vAt - uStep * 1.3846).rgb) * 0.3162162;
  c += (texture(uPicture, vAt + uStep * 3.2308).rgb + texture(uPicture, vAt - uStep * 3.2308).rgb) * 0.0702703;
  o = vec4(c, 1.0);
}`;

const FINISH_FRAGMENT = `${HEAD}
in vec2 vAt; uniform sampler2D uPicture, uNear, uWide; uniform vec2 uSize; out vec4 o;
uniform float uDim, uWarm, uGlow, uSeed;
uniform vec2 uTop, uBottom, uLeft, uWords, uMiddle;
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 px = vec2(vAt.x, 1.0 - vAt.y) * uSize;
  float seen = mix(uDim, 1.0, smoothstep(uTop.x, uTop.y, px.y)) * mix(uDim, 1.0, 1.0 - smoothstep(uBottom.x, uBottom.y, px.y))
    * mix(uDim, 1.0, smoothstep(uLeft.x, uLeft.y, px.x))
    * mix(uDim, 1.0, 1.0 - smoothstep(uWords.x - 40.0, uWords.x, px.y) * (1.0 - smoothstep(uWords.y, uWords.y + 44.0, px.y)));
  vec2 off = (px - uMiddle) / max(uSize.x, uSize.y);
  float away = dot(off, off);
  // The page's own black (#0a0a0a), or the picture has an edge where it ends.
  vec3 ground = mix(vec3(0.0392), vec3(0.067, 0.065, 0.062), exp(-away * 5.0)) + vec3(0.037, 0.009, 0.011) * uWarm * exp(-away * 7.0);
  vec3 glow = texture(uNear, vAt).rgb * 0.5 + texture(uWide, vAt).rgb * 0.8;
  vec3 c = ground + texture(uPicture, vAt).rgb * seen + glow * uGlow * mix(seen, 1.0, 0.25 * step(0.001, uDim));
  c = c / (1.0 + max(vec3(0.0), c - 0.82) * 0.7);
  o = vec4(c + (grain(px + uSeed) - 0.5) / 255.0, 1.0);
}`;

/** Numbers per wallet and per payment in their buffers. */
const PER_WALLET = 10;
const PER_TRADE = 2 * PER_WALLET + 2;
const STREAK_STEPS = 14;

interface Program {
  use(): void;
  /** One to four numbers. A name the program doesn't have is ignored. */
  set(name: string, ...values: number[]): void;
  /** Which picture a sampler reads. */
  read(name: string, unit: number, from: Picture): void;
  free(): void;
}

interface Picture {
  texture: WebGLTexture;
  target: WebGLFramebuffer;
  width: number;
  height: number;
}

function build(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program {
  const handle = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(handle, shader);
    gl.deleteShader(shader); // goes when the program does
  }
  gl.linkProgram(handle);
  if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) throw new Error(`live field: ${gl.getProgramInfoLog(handle) ?? 'no link'}`);
  const at = new Map<string, WebGLUniformLocation | null>();
  for (let i = 0; i < gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(handle, i)!;
    at.set(name, gl.getUniformLocation(handle, name));
  }
  const send = [gl.uniform1fv, gl.uniform2fv, gl.uniform3fv, gl.uniform4fv];
  return {
    use: () => gl.useProgram(handle),
    set: (name, ...values) => send[values.length - 1]!.call(gl, at.get(name) ?? null, values),
    read(name, unit, from) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, from.texture);
      gl.uniform1i(at.get(name) ?? null, unit);
    },
    free: () => gl.deleteProgram(handle),
  };
}

const numbers = (w: Wallet) => [w.x, w.y, w.ringX, w.ringY, w.ringR, w.angle, w.group, w.busy, w.chance, w.turn];

/** Null where the browser has no WebGL2, or can't run this. */
export function createRenderer(canvas: HTMLCanvasElement, field: WalletField): Renderer | null {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  let programs: Record<'points' | 'streaks' | 'blur' | 'finish', Program>;
  try {
    programs = {
      points: build(gl, POINTS_VERTEX, POINTS_FRAGMENT),
      streaks: build(gl, STREAKS_VERTEX, LINE_FRAGMENT),
      blur: build(gl, SCREEN_VERTEX, BLUR_FRAGMENT),
      finish: build(gl, SCREEN_VERTEX, FINISH_FRAGMENT),
    };
  } catch {
    return null; // the still pictures tell the same story
  }
  const { points, streaks, blur, finish } = programs;

  const buffer = (data?: number[]) => {
    const made = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, made);
    if (data) gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    return made;
  };
  const strip = buffer(Array.from({ length: STREAK_STEPS + 1 }, (_, i) => [i / STREAK_STEPS, -1, i / STREAK_STEPS, 1]).flat());
  const corners = buffer([-1, -1, 1, -1, -1, 1, 1, 1]);
  const wallets = buffer();
  const trades = buffer();

  /** Which numbers of a buffer go where: `shape` once per corner, then `each` once per wallet or payment. */
  const arrange = (shape: WebGLBuffer | null, ...eachs: { from: WebGLBuffer; parts: number[]; stride: number; skip?: number }[]) => {
    const made = gl.createVertexArray();
    gl.bindVertexArray(made);
    let slot = 0;
    if (shape) {
      gl.bindBuffer(gl.ARRAY_BUFFER, shape);
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot++, 2, gl.FLOAT, false, 0, 0);
    }
    for (const each of eachs) {
      gl.bindBuffer(gl.ARRAY_BUFFER, each.from);
      let offset = each.skip ?? 0;
      for (const size of each.parts) {
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribPointer(slot, size, gl.FLOAT, false, each.stride * 4, offset * 4);
        if (shape) gl.vertexAttribDivisor(slot, 1);
        slot++;
        offset += size;
      }
    }
    return made;
  };
  const ofWallet = [2, 4, 4];
  const screen = arrange(corners);
  const payments = arrange(strip, { from: trades, parts: [...ofWallet, ...ofWallet, 2], stride: PER_TRADE });
  // The ways of the dots on the page (walk.ts).
  const ways = Array.from({ length: STOPS }, () => ({ from: buffer(), to: buffer() }));
  const crowds = ways.map(({ from, to }) =>
    arrange(
      null,
      { from: wallets, parts: ofWallet, stride: PER_WALLET },
      { from, parts: [4, 4], stride: PER_STAND },
      { from: to, parts: [4, 4], stride: PER_STAND },
    ),
  );

  const picture = (): Picture => ({ texture: gl.createTexture(), target: gl.createFramebuffer(), width: 0, height: 0 });
  const full = picture();
  const near = [picture(), picture()] as const;
  const wide = [picture(), picture()] as const;
  const pictures = [full, ...near, ...wide];
  const allocate = (p: Picture, width: number, height: number) => {
    p.width = Math.max(2, Math.floor(width));
    p.height = Math.max(2, Math.floor(height));
    gl.bindTexture(gl.TEXTURE_2D, p.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, p.width, p.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, p.target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, p.texture, 0);
  };
  let width = 0;
  let height = 0;
  let ratio = 1;
  let inOrder: Wallet[] = [];

  const smear = (from: Picture, to: Picture, x: number, y: number) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.target);
    gl.viewport(0, 0, to.width, to.height);
    blur.read('uPicture', 0, from);
    blur.set('uStep', x / to.width, y / to.height);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  /** Turns a program on and tells it where the camera is and how far the story has got. */
  const film = (program: Program, { camera, moment, scan, arrival }: Frame) => {
    program.use();
    program.set('uCamera', camera.x, camera.y, camera.scale, camera.depth);
    program.set('uTurn', Math.cos(camera.yaw), Math.sin(camera.yaw), Math.cos(camera.tilt), Math.sin(camera.tilt));
    program.set('uSize', width, height);
    program.set('uStory', moment.rings, moment.rest, moment.time);
    program.set('uScan', scan.at, scan.light, SCAN_SPEED);
    program.set('uArrival', arrival);
    program.set('uFog', ...camera.fog);
    program.set('uSoft', 0.62 / ratio);
  };

  return {
    load(laidOut) {
      inOrder = [CIRCLES, BETWEEN, ORDINARY].flatMap((group) => laidOut.wallets.filter((w) => w.group === group));
      const all = new Float32Array(inOrder.length * PER_WALLET);
      inOrder.forEach((wallet, i) => all.set(numbers(wallet), i * PER_WALLET));
      gl.bindBuffer(gl.ARRAY_BUFFER, wallets);
      gl.bufferData(gl.ARRAY_BUFFER, all, gl.STATIC_DRAW);
      const random = seeded(5);
      const pairs = new Float32Array((field.trades.length / 2) * PER_TRADE);
      for (let i = 0; i < field.trades.length; i += 2) {
        const [from, to] = [i, i + 1].map((end) => numbers(laidOut.wallets[field.trades[end]!]!)) as [number[], number[]];
        pairs.set([...from, ...to, random(), 0.11 + random() * 0.13], (i / 2) * PER_TRADE);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, trades);
      gl.bufferData(gl.ARRAY_BUFFER, pairs, gl.STATIC_DRAW);
    },

    settle(grounds) {
      waysFor(inOrder, grounds).forEach((way, i) => {
        for (const end of ['from', 'to'] as const) {
          gl.bindBuffer(gl.ARRAY_BUFFER, ways[i]![end]);
          gl.bufferData(gl.ARRAY_BUFFER, way[end], gl.STATIC_DRAW);
        }
      });
    },

    resize(cssWidth, cssHeight, deviceRatio) {
      width = cssWidth;
      height = cssHeight;
      ratio = deviceRatio;
      const w = Math.round(width * ratio);
      const h = Math.round(height * ratio);
      if (canvas.width === w && canvas.height === h && full.width === w) return;
      canvas.width = w;
      canvas.height = h;
      allocate(full, w, h);
      for (const p of near) allocate(p, w / 4, h / 4);
      for (const p of wide) allocate(p, w / 10, h / 10);
    },

    draw(frame, quality) {
      const { camera, veil, moment, walked } = frame;
      const { leg, along } = legOf(walked);
      /** 0 in the field, 1 on the page. The field goes dark before the first drawing stands. */
      const out = leg === 0 ? along : 1;
      const left = clamp(1 - out * 1.7);
      gl.bindFramebuffer(gl.FRAMEBUFFER, full.target);
      gl.viewport(0, 0, full.width, full.height);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      // Light adds up in the crowd. Where threads and rings cross, the brighter one wins: red on red stays red.
      const crossing = moment.rings > 0.3 && moment.rest < 0.7 && out === 0 ? gl.MAX : gl.FUNC_ADD;
      gl.blendEquation(crossing);
      film(points, frame);
      points.set('uShown', frame.shown);
      points.set('uCrowd', camera.crowdLight);
      points.set('uDot', camera.dot, ratio, camera.ringLight);
      points.set('uThreads', quality.streaks ? 1 : 0);
      points.set('uWalk', frame.scrolled, along, leg === 0 ? 1 : 0, left);
      gl.bindVertexArray(crowds[leg]!);
      gl.drawArrays(gl.POINTS, 0, field.count);
      if (quality.streaks && camera.streak.light * left > 0.01) {
        gl.blendEquation(gl.MAX);
        film(streaks, frame);
        streaks.set('uShown', frame.shown);
        streaks.set('uStreak', camera.streak.width, camera.streak.light * left);
        gl.bindVertexArray(payments);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (STREAK_STEPS + 1) * 2, field.trades.length / 2);
      }
      gl.blendEquation(gl.FUNC_ADD);
      gl.disable(gl.BLEND);

      gl.bindVertexArray(screen);
      if (quality.glow) {
        blur.use();
        smear(full, near[0], 1.2, 0);
        smear(near[0], near[1], 0, 1.2);
        smear(near[1], near[0], 1, 0);
        smear(near[0], near[1], 0, 1);
        smear(near[1], wide[0], 1.4, 0);
        smear(wide[0], wide[1], 0, 1.4);
        smear(wide[1], wide[0], 1.8, 0);
        smear(wide[0], wide[1], 0, 1.8);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      finish.use();
      finish.read('uPicture', 0, full);
      finish.read('uNear', 1, near[1]);
      finish.read('uWide', 2, wide[1]);
      finish.set('uSize', width, height);
      finish.set('uTop', ...veil.fromTop);
      finish.set('uBottom', ...veil.toBottom);
      finish.set('uLeft', ...veil.fromLeft);
      finish.set('uWords', ...veil.words);
      finish.set('uMiddle', camera.x, camera.y);
      finish.set('uDim', mix(veil.dim, 1, out));
      finish.set('uWarm', moment.rings * (1 - moment.rest) * (1 - out));
      finish.set('uGlow', quality.glow ? mix(camera.glow, 0.7, out) * 0.6 : 0);
      finish.set('uSeed', (moment.time * 60) % 97);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },

    free() {
      for (const p of pictures) {
        gl.deleteTexture(p.texture);
        gl.deleteFramebuffer(p.target);
      }
      for (const b of [strip, corners, wallets, trades, ...ways.flatMap((way) => [way.from, way.to])]) gl.deleteBuffer(b);
      for (const v of [screen, ...crowds, payments]) gl.deleteVertexArray(v);
      for (const p of Object.values(programs)) p.free();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
