/**
 * Draws the wallets with WebGL2: the ring of men breaks into 19,900 points, the
 * points that pay each other are pulled into a ring, and the few that don't stay
 * behind. Drawn additively on a transparent canvas over the picture.
 */

import { layoutField, STRIDE, type WalletField } from './field';

/** What the scroll position decides. Every value runs from 0 to 1. */
export interface SceneState {
  /** The points are visible. */
  show: number;
  /** 0 on the ring of men, 1 scattered over the whole stage. */
  burst: number;
  /** 0 scattered, 1 pulled into the ring. */
  bind: number;
  /** The ring fades so the ordinary wallets stand out. */
  rest: number;
}

export interface Circle {
  x: number;
  y: number;
  r: number;
}

export interface Frame {
  time: number;
  state: SceneState;
  /** In CSS pixels, relative to the canvas. */
  ring: Circle;
  aside: Circle;
  pointer: { x: number; y: number; on: number };
}

const SPIN = '0.05';

const COMMON = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uDpr, uTime, uShow, uBurst, uBind, uRest;
uniform vec3 uRing, uAside, uPointer;
// Small rings and small screens hold as many points in less room: each one gets dimmer.
float tight() { return clamp(uRing.z / uDpr / 340.0, 0.35, 1.0); }
float packed() { return clamp(sqrt(uRes.x * uRes.y) / uDpr / 1100.0, 0.5, 1.0); }
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
vec4 toClip(vec2 px) { vec2 c = px / uRes * 2.0 - 1.0; return vec4(c.x, -c.y, 0.0, 1.0); }
// Points step aside for the pointer, like beads on a pulled thread.
vec2 shy(vec2 px, float reach) {
  vec2 d = px - uPointer.xy; float l = length(d) + 0.001;
  return px + d / l * uPointer.z * reach * exp(-l * l / (reach * reach * 5.0));
}
`;

const POINTS_VS = `${COMMON}
layout(location=0) in vec4 aPos; layout(location=1) in vec2 aKind;
out vec3 vColor;
void main() {
  float id = float(gl_VertexID), h = hash(id), h2 = hash(id + 71.7);
  float group = aKind.x, jobs = aKind.y / 15.0;
  bool circles = group < 0.5, ordinary = group > 0.5 && group < 1.5;

  float turn = aPos.z + uTime * ${SPIN};
  vec2 dir = vec2(cos(turn), sin(turn));
  vec2 ring = uRing.xy + dir * uRing.z * (1.0 + aPos.w * (circles ? 0.15 : 0.1));
  vec2 drift = vec2(sin(uTime * 0.21 + h * 40.0), cos(uTime * 0.17 + h2 * 40.0)) * 9.0 * uDpr;
  vec2 crowd = aPos.xy * uRes + drift;
  vec2 home = circles ? ring : uAside.xy + dir * uAside.z * (ordinary ? aPos.w : 1.25 + aPos.w * 0.55);

  float b = smoothstep(0.0, 1.0, clamp(uBurst * 1.6 - h * 0.6, 0.0, 1.0));
  float m = smoothstep(0.0, 1.0, clamp(uBind * 1.7 - h2 * 0.7, 0.0, 1.0));
  vec2 px = mix(ring, crowd, b);
  vec2 pull = home - px;
  px = mix(px, home, m) + vec2(-pull.y, pull.x) * 0.22 * sin(m * 3.14159);
  px = shy(px, 46.0 * uDpr);

  vec3 bone = vec3(0.93, 0.88, 0.80), red = vec3(0.98, 0.17, 0.17);
  vec3 tint = circles ? mix(bone, red, m) : bone;
  float twinkle = 0.75 + 0.25 * sin(uTime * (0.7 + h * 1.4) + h2 * 50.0);
  float loose = (0.22 + 0.5 * h * h) * packed();
  float held = circles ? mix(0.32 + 0.38 * h, 0.13 + 0.12 * h, uRest) * tight() : ordinary ? mix(0.30, 1.0, uRest) : 0.10;
  float alpha = mix(loose, held, m) * twinkle * uShow;

  float size = mix(1.0 + 1.7 * h2 * h2 + 0.6 * jobs, circles ? 0.9 + 0.9 * jobs : ordinary ? 1.1 + 0.5 * uRest : 0.9, m);
  vColor = tint * alpha;
  gl_PointSize = clamp(size * 5.0, 3.0, 40.0) * uDpr;
  gl_Position = alpha < 0.004 ? vec4(2.0) : toClip(px);
}`;

const POINTS_FS = `#version 300 es
precision highp float;
in vec3 vColor; out vec4 o;
void main() {
  vec2 q = (gl_PointCoord - 0.5) * 5.0;
  float d = dot(q, q);
  vec3 c = vColor * (exp(-d * 2.6) + 0.2 * exp(-d * 0.7)) * smoothstep(6.2, 3.0, d);
  o = vec4(c, max(c.r, max(c.g, c.b)));
}`;

const LINE_STEPS = 40;
// Money runs around the ring, not across it: the strands twist into one thread.
const LINES_VS = `${COMMON}
layout(location=0) in vec4 aFrom; layout(location=1) in vec4 aTo;
out vec3 vColor;
void main() {
  float t = float(gl_VertexID) / ${(LINE_STEPS - 1).toFixed(1)}, h = hash(float(gl_InstanceID) + 3.1);
  float across = mod(aTo.z - aFrom.z + 3.14159265, 6.2831853) - 3.14159265;
  float a = aFrom.z + across * t + uTime * ${SPIN};
  float sway = sin(t * 3.14159) * (h - 0.5) * 0.16;
  float r = uRing.z * (1.0 + mix(aFrom.w, aTo.w, t) * 0.15 + sway);
  vec2 px = shy(uRing.xy + vec2(cos(a), sin(a)) * r, 46.0 * uDpr);
  float head = fract(uTime * (0.07 + 0.09 * h) + h * 7.0);
  float pulse = exp(-abs(t - head) * 26.0);
  float on = smoothstep(0.72, 1.0, uBind) * uShow * mix(1.0, 0.35, uRest);
  float alpha = on * (0.024 + 0.42 * pulse) * tight();
  vColor = mix(vec3(0.90, 0.12, 0.14), vec3(1.0, 0.62, 0.50), pulse) * alpha;
  // Hidden as a whole strand: hiding single vertices would stretch the rest across the stage.
  gl_Position = on < 0.004 ? vec4(2.0) : toClip(px);
}`;

const LINES_FS = `#version 300 es
precision highp float;
in vec3 vColor; out vec4 o;
void main() { o = vec4(vColor, max(vColor.r, max(vColor.g, vColor.b))); }`;

function program(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const p = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const why = gl.getAttachedShaders(p)?.map((s) => gl.getShaderInfoLog(s)).join('\n');
    throw new Error(`ring shader: ${gl.getProgramInfoLog(p)}\n${why}`);
  }
  const at = new Map<string, WebGLUniformLocation | null>();
  const u = (name: string) => {
    if (!at.has(name)) at.set(name, gl.getUniformLocation(p, name));
    return at.get(name)!;
  };
  return { p, u, vao: gl.createVertexArray() };
}

export interface Scene {
  resize(width: number, height: number, dpr: number): void;
  draw(frame: Frame): void;
  dispose(): void;
}

/** Returns null when the browser can't do WebGL2; the picture then stands alone. */
export function createScene(canvas: HTMLCanvasElement, field: WalletField): Scene | null {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' });
  if (!gl) return null;

  const layout = layoutField(field);
  const lines = field.trades.length / 2;
  const ends = new Float32Array(lines * STRIDE * 2);
  field.trades.forEach((wallet, i) => {
    ends.set(layout.subarray(wallet * STRIDE, wallet * STRIDE + STRIDE), i * STRIDE);
  });
  const kinds = new Uint8Array(field.count * 2);
  for (let i = 0; i < field.count; i++) {
    kinds[i * 2] = field.groups[i]!;
    kinds[i * 2 + 1] = field.sizes[i]!;
  }

  const buffer = (data: Float32Array | Uint8Array) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  };
  const points = program(gl, POINTS_VS, POINTS_FS);
  gl.bindVertexArray(points.vao);
  buffer(layout);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  buffer(kinds);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.UNSIGNED_BYTE, false, 0, 0);

  const trades = program(gl, LINES_VS, LINES_FS);
  gl.bindVertexArray(trades.vao);
  buffer(ends);
  for (const i of [0, 1]) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 4, gl.FLOAT, false, STRIDE * 8, i * STRIDE * 4);
    gl.vertexAttribDivisor(i, 1);
  }
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);

  let dpr = 1;
  return {
    resize(width, height, ratio) {
      dpr = ratio;
      const w = Math.max(1, Math.round(width * ratio));
      const h = Math.max(1, Math.round(height * ratio));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    },
    draw({ time, state, ring, aside, pointer }) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (state.show < 0.004) return;
      const select = (s: typeof points) => {
        gl.useProgram(s.p);
        gl.bindVertexArray(s.vao);
        gl.uniform2f(s.u('uRes'), canvas.width, canvas.height);
        gl.uniform1f(s.u('uDpr'), dpr);
        gl.uniform1f(s.u('uTime'), time);
        gl.uniform1f(s.u('uShow'), state.show);
        gl.uniform1f(s.u('uBurst'), state.burst);
        gl.uniform1f(s.u('uBind'), state.bind);
        gl.uniform1f(s.u('uRest'), state.rest);
        gl.uniform3f(s.u('uRing'), ring.x * dpr, ring.y * dpr, ring.r * dpr);
        gl.uniform3f(s.u('uAside'), aside.x * dpr, aside.y * dpr, aside.r * dpr);
        gl.uniform3f(s.u('uPointer'), pointer.x * dpr, pointer.y * dpr, pointer.on);
      };
      if (state.bind > 0.72) {
        select(trades);
        gl.drawArraysInstanced(gl.LINE_STRIP, 0, LINE_STEPS, lines);
      }
      select(points);
      gl.drawArrays(gl.POINTS, 0, field.count);
    },
    dispose() {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
