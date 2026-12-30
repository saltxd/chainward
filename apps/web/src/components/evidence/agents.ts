/**
 * Where everything goes in the drawings of several sellers with one owner: a crowd of buyers, the
 * agents they paid, and the wallet behind the agents. Every dot is a buyer, every line to the owner
 * is one payment, and every band of the money flow is as wide as its dollars.
 */

export interface AgentFrame {
  width: number;
  height: number;
  /** Along the drawing: the middle of the crowd, the agents, the owner. */
  crowd: number;
  agents: number;
  owner: number;
  /** Across it: the middle, the crowd's radius, and from one agent to the next. */
  middle: number;
  radius: number;
  step: number;
  /** Down the page instead of across it. */
  tall?: boolean;
}

export const AGENTS_WIDE: AgentFrame = { width: 800, height: 610, crowd: 164, agents: 462, owner: 772, middle: 305, radius: 157, step: 152 };
export const AGENTS_TALL: AgentFrame = { width: 350, height: 600, crowd: 128, agents: 372, owner: 582, middle: 175, radius: 122, step: 84, tall: true };

export interface AgentDrawing {
  agents: [number, number][];
  owner: [number, number];
  /** Buyers that paid every agent, and the rest. Dots are zero-length strokes with round ends. */
  all: string;
  some: string;
  /** One band from the crowd to each agent. */
  bands: string;
  /** One line for each payment to the owner. */
  sweeps: string;
}

const r = (n: number) => Math.round(n * 10) / 10;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** Dots packed evenly in a disc, the way a sunflower does it. The same every time. */
export function disc(dots: number, radius: number): [number, number][] {
  return Array.from({ length: dots }, (_, i) => {
    const out = radius * Math.sqrt((i + 0.5) / dots);
    return [out * Math.cos(i * GOLDEN), out * Math.sin(i * GOLDEN)];
  });
}

export function drawAgents(crowd: { wallets: number; paidAll: number }, sweeps: number[], f: AgentFrame): AgentDrawing {
  const at = (along: number, across: number): string => (f.tall ? `${r(across)} ${r(along)}` : `${r(along)} ${r(across)}`);
  const d = { all: '', some: '', bands: '', sweeps: '' };
  // The few that skipped an agent are the outer edge.
  disc(crowd.wallets, f.radius).forEach(([a, b], i) => {
    d[i < crowd.paidAll ? 'all' : 'some'] += `M${at(f.crowd + a, f.middle + b)}h.01`;
  });
  const agents = sweeps.map((payments, i): [number, number] => {
    const across = f.middle + (i - (sweeps.length - 1) / 2) * f.step;
    // The band leaves the crowd as a slice of it and narrows to the agent.
    const slice = (2 * f.radius * 0.92) / sweeps.length;
    const [from, to] = [f.middle - f.radius * 0.92 + i * slice, f.middle - f.radius * 0.92 + (i + 1) * slice];
    const edge = (y: number) => f.crowd + Math.sqrt(f.radius ** 2 - (y - f.middle) ** 2) + 5;
    const mid = (y: number) => (edge(y) + f.agents) / 2;
    d.bands +=
      `M${at(edge(from), from)}C${at(mid(from), from)} ${at(mid(from), across - 3)} ${at(f.agents, across - 3)}` +
      `L${at(f.agents, across + 3)}C${at(mid(to), across + 3)} ${at(mid(to), to)} ${at(edge(to), to)}Z`;
    const gap = f.owner - f.agents;
    for (let k = 0; k < payments; k++) {
      const lift = payments > 1 ? (k / (payments - 1) - 0.5) * f.step * 0.86 : 0;
      d.sweeps += `M${at(f.agents, across)}C${at(f.agents + gap * 0.36, across + lift)} ${at(f.owner - gap * 0.34, f.middle + (across - f.middle) * 0.42 + lift * 0.5)} ${at(f.owner, f.middle)}`;
    }
    return f.tall ? [across, f.agents] : [f.agents, across];
  });
  return { ...d, agents, owner: f.tall ? [f.middle, f.owner] : [f.owner, f.middle] };
}

export interface FlowFrame {
  /** Along the flow, and across it. */
  length: number;
  breadth: number;
  /** How thick the bars are, and the space between the ends and between the agents. */
  bar: number;
  endGap: number;
  tall?: boolean;
}

export const FLOW_WIDE: FlowFrame = { length: 760, breadth: 400, bar: 9, endGap: 72 };
export const FLOW_TALL: FlowFrame = { length: 430, breadth: 350, bar: 8, endGap: 40, tall: true };

export interface Bar {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Its middle across the flow, as a share of the breadth. */
  at: number;
}

export interface FlowDrawing {
  from: Bar[];
  agents: Bar[];
  to: Bar[];
  /** Bands into the agents by source, and out of them by end. */
  into: string[];
  out: string[];
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** The money to scale: the same dollars are the same width everywhere in the drawing. */
export function drawFlow(agents: { from: number[]; to: number[] }[], f: FlowFrame): FlowDrawing {
  const ends = agents[0]!.from.length;
  const total = sum(agents.map((a) => Math.max(sum(a.from), sum(a.to))));
  const scale = (f.breadth - f.endGap * (ends - 1)) / total;
  const at = (along: number, across: number): string => (f.tall ? `${r(across)} ${r(along)}` : `${r(along)} ${r(across)}`);

  const column = (sizes: number[], along: number, gap: number) => {
    let across = 0;
    return sizes.map((usd) => {
      const start = across;
      const size = usd * scale;
      across += size + gap;
      const [x, y, width, height] = f.tall ? [start, along, size, f.bar] : [along, start, f.bar, size];
      return { start, bar: { x: r(x), y: r(y), width: r(width), height: r(height), at: (start + size / 2) / f.breadth } };
    });
  };
  const middle = (f.length - f.bar) / 2;
  const column0 = column(Array.from({ length: ends }, (_, i) => sum(agents.map((a) => a.from[i]!))), 0, f.endGap);
  const column1 = column(agents.map((a) => Math.max(sum(a.from), sum(a.to))), middle, (f.endGap * (ends - 1)) / (agents.length - 1));
  const column2 = column(Array.from({ length: agents[0]!.to.length }, (_, i) => sum(agents.map((a) => a.to[i]!))), f.length - f.bar, f.endGap);

  const band = (a: number, x0: number, b: number, x1: number, size: number) => {
    const half = (x0 + x1) / 2;
    return `M${at(x0, a)}C${at(half, a)} ${at(half, b)} ${at(x1, b)}L${at(x1, b + size)}C${at(half, b + size)} ${at(half, a + size)} ${at(x0, a + size)}Z`;
  };
  const used0 = column0.map((c) => c.start);
  const used2 = column2.map((c) => c.start);
  const into = column0.map(() => '');
  const out = column2.map(() => '');
  agents.forEach((agent, k) => {
    let [left, right] = [column1[k]!.start, column1[k]!.start];
    agent.from.forEach((usd, i) => {
      const size = usd * scale;
      into[i] += band(used0[i]!, f.bar, left, middle, size);
      used0[i]! += size;
      left += size;
    });
    agent.to.forEach((usd, i) => {
      const size = usd * scale;
      out[i] += band(right, middle + f.bar, used2[i]!, f.length - f.bar, size);
      used2[i]! += size;
      right += size;
    });
  });
  return { from: column0.map((c) => c.bar), agents: column1.map((c) => c.bar), to: column2.map((c) => c.bar), into, out };
}
