/**
 * The home page's hero picture: a lone watchtower on a misty forested ridge,
 * ringed by a thin gold survey line, fading down into the paper so the
 * headline sits in the fog. Original art, drawn as layered SVG silhouettes.
 *
 * Everything is computed once at module load from a fixed seed, so the server
 * render and every visit draw the same scene, with no client JavaScript.
 * Colours come from the `--scene-*` and `--gold` tokens in styles/press.css,
 * so night paper gets a night scene.
 *
 * Motion (CSS on the home page): the fog layers drift at different speeds,
 * the lantern's beam sweeps slowly, the dashed ring travels around the tower
 * and the ring and lantern glow breathe. All of it stops under Reduce Motion.
 *
 * A filmed loop can replace the drawing: put the files in
 * apps/web/public/hero/ and set HERO_VIDEO below. The drawn scene stays under
 * the video as its fallback (and is all a Reduce Motion viewer sees).
 */

/**
 * A short muted loop to play over the drawn scene, or null for the drawing
 * alone. Keep it 6 to 10 s and small (under about 2 MB for the mp4), since
 * phones download it on every first visit. Example:
 * `{ mp4: '/hero/watchtower.mp4', webm: '/hero/watchtower.webm' }`
 */
export const HERO_VIDEO: { mp4: string; webm?: string } | null = null;

const W = 1600;
const H = 900;
const CX = 800; // the tower's x; the picture is cropped around it on phones
const RING_Y = 432;

/** A small seeded PRNG (mulberry32): the same trees on every render. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rnd = seeded(20261221);
const f = (n: number) => n.toFixed(1);

/** One ridge of spruce silhouettes along `base(x)`, filled down to the bottom edge. */
function treeline(
  base: (x: number) => number,
  hmin: number,
  hmax: number,
  wmul: number,
  scale?: (x: number) => number,
): string {
  let x = -40;
  let d = `M-40 ${f(base(-40))}`;
  while (x < W + 40) {
    const w = (10 + rnd() * 14) * wmul;
    let h = hmin + rnd() * (hmax - hmin);
    if (scale) h *= scale(x);
    const b = base(x);
    d +=
      ` L${f(x - w / 2)} ${f(b)} L${f(x - w * 0.12)} ${f(b - h * 0.7)} L${f(x)} ${f(b - h)}` +
      ` L${f(x + w * 0.12)} ${f(b - h * 0.7)} L${f(x + w / 2)} ${f(b)}`;
    x += w * (0.42 + rnd() * 0.5);
  }
  return `${d} L${W + 40} ${H} L-40 ${H} Z`;
}

interface Fog {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

/** A band of soft fog: wide ellipses filled with a gradient that fades to nothing. */
function fogBand(cy: number, n: number, rx: number): Fog[] {
  return Array.from({ length: n }, (_, i) => {
    const r = rx * (0.8 + rnd() * 0.5);
    return {
      cx: -100 + i * ((W + 200) / (n - 1)) + rnd() * 80,
      cy: cy + rnd() * 30 - 15,
      rx: r,
      ry: r * 0.16,
    };
  });
}

/** Half of the survey ring: the far (top) half goes behind the tower, the near half in front. */
const ringArc = (rx: number, ry: number, far: boolean) =>
  `M${CX - rx} ${RING_Y} A${rx} ${ry} 0 0 ${far ? 1 : 0} ${CX + rx} ${RING_Y}`;

// Drawn back to front; the order of the rnd() calls fixes the scene.
const RIDGE_FAR = treeline((x) => 455 + 22 * Math.sin(x / 260), 14, 34, 0.8);
const FOG_FAR = fogBand(470, 7, 320);
const RIDGE_MID = treeline((x) => 525 + 30 * Math.sin(x / 330 + 1), 26, 58, 1);
const FOG_MID = fogBand(525, 6, 360);
const FOG_LOW = fogBand(552, 6, 340);
// The foreground trees shorten toward the middle, so the tower stays clear.
const RIDGE_NEAR = treeline(
  (x) => 668 + 26 * Math.sin(x / 210 + 2),
  70,
  150,
  1.25,
  (x) => 0.22 + 0.78 * Math.min(1, Math.abs(x - CX) / 430),
);
const FOG_NEAR = fogBand(690, 6, 360);

const LIT = '#f2c36a';

// The lantern's beam: a narrow wedge from the lantern room, swung by CSS
// about the lantern (transform-origin 800px 222px in the viewBox).
const BEAM = `M${CX} 222 L${CX + 760} 150 L${CX + 760} 250 Z`;

function FogLayer({ fogs, opacity, speed }: { fogs: Fog[]; opacity: number; speed: 1 | 2 | 3 | 4 }) {
  return (
    <g className={`hero-fog hero-fog--${speed}`}>
      {fogs.map((e, i) => (
        <ellipse
          key={i}
          cx={f(e.cx)}
          cy={f(e.cy)}
          rx={f(e.rx)}
          ry={f(e.ry)}
          fill="url(#hero-fog-g)"
          opacity={opacity}
        />
      ))}
    </g>
  );
}

/** The hero picture: the drawn scene, with the filmed loop over it once there is one. */
export function HeroScene() {
  return (
    <>
      <HeroDrawing />
      {HERO_VIDEO && (
        <video
          className="hero-video"
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
          aria-hidden="true"
          tabIndex={-1}
        >
          {HERO_VIDEO.webm && <source src={HERO_VIDEO.webm} type="video/webm" />}
          <source src={HERO_VIDEO.mp4} type="video/mp4" />
        </video>
      )}
    </>
  );
}

function HeroDrawing() {
  return (
    <svg
      className="hero-scene"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="hero-sky-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--scene-sky-top)' }} />
          <stop offset="1" style={{ stopColor: 'var(--scene-sky-low)' }} />
        </linearGradient>
        <radialGradient id="hero-fog-g">
          <stop offset="0" style={{ stopColor: 'var(--scene-fog)', stopOpacity: 0.95 }} />
          <stop offset="0.6" style={{ stopColor: 'var(--scene-fog)', stopOpacity: 0.45 }} />
          <stop offset="1" style={{ stopColor: 'var(--scene-fog)', stopOpacity: 0 }} />
        </radialGradient>
        <radialGradient id="hero-glow-g">
          <stop offset="0" stopColor={LIT} stopOpacity="0.55" />
          <stop offset="1" stopColor={LIT} stopOpacity="0" />
        </radialGradient>
        <linearGradient id="hero-beam-g" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={LIT} stopOpacity="0.5" />
          <stop offset="1" stopColor={LIT} stopOpacity="0" />
        </linearGradient>
        <linearGradient id="hero-fade-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--paper)', stopOpacity: 0 }} />
          <stop offset="0.55" style={{ stopColor: 'var(--paper)', stopOpacity: 0.85 }} />
          <stop offset="1" style={{ stopColor: 'var(--paper)', stopOpacity: 1 }} />
        </linearGradient>
      </defs>

      <rect width={W} height={H} fill="url(#hero-sky-g)" />
      <ellipse cx={CX} cy="260" rx="520" ry="220" fill="url(#hero-fog-g)" opacity="0.55" />
      <path d={RIDGE_FAR} style={{ fill: 'var(--scene-ridge-far)' }} />
      <FogLayer fogs={FOG_FAR} opacity={0.8} speed={1} />
      <path d={RIDGE_MID} style={{ fill: 'var(--scene-ridge-mid)' }} />
      <FogLayer fogs={FOG_MID} opacity={0.75} speed={2} />

      {/* The rise the tower stands on, and the far half of its ring. */}
      <path
        d="M500 560 Q620 470 720 438 Q800 420 880 438 Q980 470 1100 560 Z"
        style={{ fill: 'var(--scene-ridge-near)' }}
      />
      <path className="hero-ring" d={ringArc(170, 32, true)} fill="none" style={{ stroke: 'var(--gold)' }} strokeWidth="1.6" />
      <path
        className="hero-ring-dash"
        d={ringArc(196, 38, true)}
        fill="none"
        style={{ stroke: 'var(--gold)' }}
        strokeWidth="1.2"
        strokeDasharray="2 9"
        opacity="0.75"
      />

      {/* The lantern's beam, then the watchtower: a tapered shaft, a gallery deck, a lit lantern room. */}
      <path className="hero-beam" d={BEAM} fill="url(#hero-beam-g)" />
      <circle className="hero-glow" cx={CX} cy="216" r="70" fill="url(#hero-glow-g)" />
      <g style={{ fill: 'var(--scene-tower)' }}>
        <path d="M785 432 L815 432 L810 250 L790 250 Z" />
        <rect x="778" y="238" width="44" height="12" />
        <rect x="787" y="208" width="26" height="30" />
        <path d="M782 208 L818 208 L800 188 Z" />
        <rect x="799" y="168" width="2" height="22" />
      </g>
      <rect x="791" y="213" width="18" height="20" fill={LIT} opacity="0.9" />
      <rect x="798" y="292" width="4" height="9" fill={LIT} opacity="0.7" />
      <rect x="798" y="352" width="4" height="9" fill={LIT} opacity="0.5" />

      {/* The near half of the ring, in front of the tower. */}
      <path className="hero-ring" d={ringArc(170, 32, false)} fill="none" style={{ stroke: 'var(--gold)' }} strokeWidth="1.8" />
      <path
        className="hero-ring-dash hero-ring-dash--near"
        d={ringArc(196, 38, false)}
        fill="none"
        style={{ stroke: 'var(--gold)' }}
        strokeWidth="1.2"
        strokeDasharray="2 9"
        opacity="0.75"
      />

      <FogLayer fogs={FOG_LOW} opacity={0.55} speed={3} />
      <path d={RIDGE_NEAR} style={{ fill: 'var(--scene-ridge-front)' }} />
      <FogLayer fogs={FOG_NEAR} opacity={0.5} speed={4} />
      {/* Dissolve into the paper, where the headline starts. */}
      <rect y="560" width={W} height="340" fill="url(#hero-fade-g)" />
    </svg>
  );
}
