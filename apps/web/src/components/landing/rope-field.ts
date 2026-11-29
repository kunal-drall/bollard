/**
 * Hero scene: eight mooring lines run in from the edges and made fast on a
 * double bollard, the logo mark seen from above.
 *
 * Plain Canvas 2D and a Verlet rope per line. No dependencies.
 * - At rest the lines sag (rest length > span); `setTension(1)` takes up the
 *   slack until they run straight.
 * - The pointer pushes rope points away and passes on some of its velocity.
 * - Seven lines end in an eye splice dropped over one of the two posts; the
 *   eighth is belayed round both posts in a figure-eight, as in the mark.
 * - `reduced` draws one settled frame and never animates.
 */
import { ROPE_PATH } from "@/components/brand/mark";

type Pt = { x: number; y: number };

/** Mark geometry (64 x 64 viewBox, see components/brand/mark.tsx). */
const MARK_POSTS: [Pt, Pt] = [{ x: 16.6, y: 32 }, { x: 47.4, y: 32 }];
const MARK_POST_R = 5.6;
const MARK_TAIL_END: Pt = { x: 63, y: 47 };
const MARK_TAIL_JOIN: Pt = { x: 52.8, y: 38.7 };
const MARK_POLY: Pt[] = (() => {
  const out: Pt[] = [];
  const re = /[ML]\s*(-?[\d.]+)\s+(-?[\d.]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(ROPE_PATH))) out.push({ x: Number(m[1]), y: Number(m[2]) });
  const a = out[0];
  const b = out[out.length - 1];
  if (out.length > 1 && Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6) out.pop();
  return out;
})();

/** Anchor positions as viewport fractions (outside 0..1 = off-canvas). post -1 = the figure-eight line. */
type Spec = { ax: number; ay: number; post: 0 | 1 | -1 };
type Tier = { cx: number; cy: number; span: (w: number) => number; rot: number; specs: Spec[] };

/**
 * Lines come in from the sides and the top corners, like mooring lines from ships either side
 * of the quay. Anchors stay clear of the hero copy (bottom left headline, bottom right column).
 */
const TIERS: Record<"narrow" | "medium" | "wide", Tier> = {
  narrow: {
    cx: 0.55, cy: 0.25, rot: -0.26, span: (w) => clamp(w * 0.3, 100, 150),
    specs: [
      { ax: -0.08, ay: 0.05, post: 0 },
      { ax: -0.08, ay: 0.25, post: 0 },
      { ax: 0.2, ay: -0.05, post: 0 },
      { ax: 0.84, ay: -0.05, post: 1 },
      { ax: 1.08, ay: 0.08, post: 1 },
      { ax: 1.08, ay: 0.22, post: 1 },
      { ax: 1.08, ay: 0.33, post: 1 },
      { ax: 1.08, ay: 0.42, post: -1 },
    ],
  },
  medium: {
    cx: 0.62, cy: 0.28, rot: -0.2, span: (w) => clamp(w * 0.16, 132, 180),
    specs: [
      { ax: -0.04, ay: 0.04, post: 0 },
      { ax: -0.04, ay: 0.22, post: 0 },
      { ax: 0.1, ay: -0.06, post: 0 },
      { ax: 0.74, ay: -0.06, post: 1 },
      { ax: 1.04, ay: 0.04, post: 1 },
      { ax: 1.04, ay: 0.17, post: 1 },
      { ax: 1.04, ay: 0.29, post: 1 },
      { ax: 1.04, ay: 0.4, post: -1 },
    ],
  },
  wide: {
    cx: 0.69, cy: 0.37, rot: -0.2, span: (w) => clamp(w * 0.125, 150, 236),
    specs: [
      { ax: -0.04, ay: 0.05, post: 0 },
      { ax: -0.04, ay: 0.27, post: 0 },
      { ax: 0.1, ay: -0.06, post: 0 },
      { ax: 0.64, ay: -0.06, post: 1 },
      { ax: 1.04, ay: 0.03, post: 1 },
      { ax: 1.04, ay: 0.2, post: 1 },
      { ax: 1.04, ay: 0.36, post: 1 },
      { ax: 1.04, ay: 0.5, post: -1 },
    ],
  },
};

const STEP_MS = 1000 / 60;
const ITER = 14;
const DAMP = 0.982;
const SLACK_REST = 1.065;
const SLACK_TAUT = 0.975;
const RUN_MS = 1150;
const DROP_MS = 420;
const LASH_MS = 950;

type Rope = {
  spec: Spec;
  n: number;
  x: Float32Array;
  y: Float32Array;
  ox: Float32Array;
  oy: Float32Array;
  /** Anchor (pinned, off-canvas) and final end point (splice or figure-eight tail). */
  ax: number;
  ay: number;
  ex: number;
  ey: number;
  /** Where the eye starts its drop (a little further out, "above" the post). */
  dx0: number;
  dy0: number;
  seg: number;
  phase: number;
  freq: number;
  startAt: number;
  arrivedAt: number;
  eye: { cx: number; cy: number; r: number; j: number } | null;
};

type Colors = { rope: string; ink: string; slab: string; seam: string; steel: string; concrete: string; tick: string; dark: boolean };

export type RopeFieldOptions = {
  reduced: boolean;
  /** Called with the smoothed tension (0 slack .. 1 taut) whenever it changes. */
  onTension?: (t: number) => void;
};

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function luminance(color: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return 1;
  const n = parseInt(m[1], 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export class RopeField {
  private fg: HTMLCanvasElement;
  private bg: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private bgx: CanvasRenderingContext2D;
  private opts: RopeFieldOptions;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private ropes: Rope[] = [];
  private colors: Colors = {
    rope: "#1f3bff", ink: "#0d0e0f", slab: "#f7f7f4", seam: "#d3d3cc", steel: "#5e6368", concrete: "#ededE8",
    tick: "rgba(5,10,60,0.3)", dark: false,
  };

  // Layout
  private k = 1;
  private cx = 0;
  private cy = 0;
  private rot = -0.2;
  private posts: [Pt, Pt] = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
  private postR = 1;
  private ropeW = 6;
  private gravity = 0.35;
  private surge = 5;
  private lash: { xs: Float32Array; ys: Float32Array; cum: Float32Array; total: number } | null = null;
  private plate: Pt[] = [];
  private bolts: Pt[] = [];

  // State
  private raf = 0;
  private running = false;
  private last = 0;
  private acc = 0;
  private clock = 0;
  private introAt = -1;
  private introDone = false;
  private lashAt = -1;
  private laidOut = false;
  private tension = 0;
  private tensionTarget = 0;
  private reportedTension = -1;
  private ptr = { x: 0, y: 0, vx: 0, vy: 0, active: false, t: 0 };

  constructor(fg: HTMLCanvasElement, bg: HTMLCanvasElement, opts: RopeFieldOptions) {
    this.fg = fg;
    this.bg = bg;
    this.opts = opts;
    const ctx = fg.getContext("2d");
    const bgx = bg.getContext("2d");
    if (!ctx || !bgx) throw new Error("Canvas 2D is not available");
    this.ctx = ctx;
    this.bgx = bgx;
    if (opts.reduced) this.introDone = true;
    this.readColors();
  }

  // ---------------------------------------------------------------- public

  resize(w: number, h: number) {
    if (w < 2 || h < 2) return;
    const sameSize = Math.abs(w - this.w) < 1 && Math.abs(h - this.h) < 1;
    if (sameSize && this.laidOut) return;
    this.w = w;
    this.h = h;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const c of [this.fg, this.bg]) {
      c.width = Math.round(w * this.dpr);
      c.height = Math.round(h * this.dpr);
    }
    // A relayout after the first one skips the run-in and starts settled.
    if (this.laidOut) {
      this.finishIntro();
    }
    this.layout();
    this.laidOut = true;
    this.drawBackground();
    if (this.introDone) this.settle(this.opts.reduced ? 360 : 160);
    this.draw();
  }

  start() {
    if (this.opts.reduced) {
      this.draw();
      return;
    }
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    if (this.introAt < 0) this.introAt = this.clock + 180;
    this.raf = requestAnimationFrame(this.frame);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  destroy() {
    this.stop();
  }

  setTension(t: number) {
    this.tensionTarget = clamp(t, 0, 1);
  }

  pointer(x: number, y: number, t: number) {
    if (this.opts.reduced) return;
    const p = this.ptr;
    if (p.active) {
      const dt = Math.max(8, t - p.t);
      const k = 16 / dt;
      p.vx = clamp((x - p.x) * k, -60, 60);
      p.vy = clamp((y - p.y) * k, -60, 60);
    }
    p.x = x;
    p.y = y;
    p.t = t;
    p.active = x > -40 && y > -40 && x < this.w + 40 && y < this.h + 40;
  }

  pointerLeave() {
    this.ptr.active = false;
    this.ptr.vx = 0;
    this.ptr.vy = 0;
  }

  refreshColors() {
    this.readColors();
    this.drawBackground();
    this.draw();
  }

  // ---------------------------------------------------------------- layout

  private readColors() {
    if (typeof window === "undefined") return;
    const cs = getComputedStyle(document.documentElement);
    const get = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
    const concrete = get("--concrete", "#ededE8");
    const dark = luminance(concrete) < 0.2;
    this.colors = {
      rope: get("--rope", "#1f3bff"),
      ink: get("--ink", "#0d0e0f"),
      slab: get("--slab", "#f7f7f4"),
      seam: get("--seam", "#d3d3cc"),
      steel: get("--steel", "#5e6368"),
      concrete,
      tick: dark ? "rgba(0,0,0,0.42)" : "rgba(4,8,52,0.3)",
      dark,
    };
  }

  private toPx(m: Pt): Pt {
    const dx = (m.x - 32) * this.k;
    const dy = (m.y - 32) * this.k;
    const c = Math.cos(this.rot);
    const s = Math.sin(this.rot);
    return { x: this.cx + dx * c - dy * s, y: this.cy + dx * s + dy * c };
  }

  private layout() {
    const { w, h } = this;
    const tier = TIERS[w < 768 ? "narrow" : w < 1200 ? "medium" : "wide"];
    const narrow = w < 768;
    this.cx = w * tier.cx;
    this.cy = h * tier.cy;
    this.k = tier.span(w) / (MARK_POSTS[1].x - MARK_POSTS[0].x);
    this.rot = tier.rot;
    this.posts = [this.toPx(MARK_POSTS[0]), this.toPx(MARK_POSTS[1])];
    this.postR = MARK_POST_R * this.k;
    this.ropeW = clamp(this.k * 1.95, 5.5, 12);
    this.gravity = 0.32 * clamp(h / 900, 0.7, 1.3);
    this.surge = this.opts.reduced ? 0 : narrow ? 3 : 5;

    // Base plate the posts are cast on, with four bolts.
    this.plate = [
      { x: 3, y: 18 }, { x: 61, y: 18 }, { x: 61, y: 46 }, { x: 3, y: 46 },
    ].map((p) => this.toPx(p));
    this.bolts = [
      { x: 7, y: 22 }, { x: 57, y: 22 }, { x: 57, y: 42 }, { x: 7, y: 42 },
    ].map((p) => this.toPx(p));

    // Figure-eight: tail end -> join -> round the loop (backwards from the join) -> back to the join.
    const pts: Pt[] = [MARK_TAIL_END, MARK_TAIL_JOIN];
    let j = 0;
    let best = Infinity;
    MARK_POLY.forEach((p, i) => {
      const d = (p.x - MARK_TAIL_JOIN.x) ** 2 + (p.y - MARK_TAIL_JOIN.y) ** 2;
      if (d < best) {
        best = d;
        j = i;
      }
    });
    const N = MARK_POLY.length;
    for (let i = 0; i <= N; i++) pts.push(MARK_POLY[(j - i + N) % N]);
    const px = pts.map((p) => this.toPx(p));
    const xs = new Float32Array(px.length);
    const ys = new Float32Array(px.length);
    const cum = new Float32Array(px.length);
    px.forEach((p, i) => {
      xs[i] = p.x;
      ys[i] = p.y;
      if (i > 0) cum[i] = cum[i - 1] + Math.hypot(p.x - px[i - 1].x, p.y - px[i - 1].y);
    });
    this.lash = { xs, ys, cum, total: cum[cum.length - 1] };

    const specs = tier.specs;
    const perPost = [0, 0];
    const rand = mulberry32(7);
    // Stagger: lines on the left post first, then the right, the figure-eight last.
    const order = specs
      .map((s, i) => ({ s, i }))
      .sort((a, b) => (a.s.post === -1 ? 9 : a.s.post) - (b.s.post === -1 ? 9 : b.s.post) || a.i - b.i);
    const startIndex = new Map(order.map((o, rank) => [o.i, rank]));

    const prev = this.ropes;
    this.ropes = specs.map((spec, i) => {
      const ax = spec.ax * w;
      const ay = spec.ay * h;
      let ex: number;
      let ey: number;
      let dx0: number;
      let dy0: number;
      let eye: Rope["eye"] = null;
      if (spec.post === -1) {
        const t = this.toPx(MARK_TAIL_END);
        ex = t.x;
        ey = t.y;
        dx0 = ex;
        dy0 = ey;
      } else {
        const p = this.posts[spec.post];
        const jj = perPost[spec.post]++;
        const r = this.postR + this.ropeW * (0.66 + 0.16 * jj);
        const ux = ax - p.x;
        const uy = ay - p.y;
        const ul = Math.hypot(ux, uy) || 1;
        const d = r * 1.95;
        ex = p.x + (ux / ul) * d;
        ey = p.y + (uy / ul) * d;
        dx0 = p.x + (ux / ul) * d * 1.32;
        dy0 = p.y + (uy / ul) * d * 1.32;
        eye = { cx: p.x, cy: p.y, r, j: jj };
      }
      const span = Math.hypot(ex - ax, ey - ay);
      const n = clamp(Math.round(span / 26), 16, 44);
      const old = prev[i];
      return {
        spec,
        n,
        x: new Float32Array(n),
        y: new Float32Array(n),
        ox: new Float32Array(n),
        oy: new Float32Array(n),
        ax,
        ay,
        ex,
        ey,
        dx0,
        dy0,
        seg: span / (n - 1),
        phase: old?.phase ?? rand() * Math.PI * 2,
        freq: old?.freq ?? 0.6 + rand() * 0.5,
        startAt: (startIndex.get(i) ?? i) * 115,
        arrivedAt: this.introDone ? 0 : -1,
        eye,
      };
    });

    for (const r of this.ropes) {
      if (this.introDone) this.lineUp(r);
      else this.coil(r);
    }
  }

  /** Every point on the anchor (before its run-in). */
  private coil(r: Rope) {
    for (let i = 0; i < r.n; i++) {
      r.x[i] = r.ox[i] = r.ax + i * 0.01;
      r.y[i] = r.oy[i] = r.ay + i * 0.01;
    }
  }

  /** Points on the straight line from anchor to end (before settling). */
  private lineUp(r: Rope) {
    for (let i = 0; i < r.n; i++) {
      const t = i / (r.n - 1);
      r.x[i] = r.ox[i] = r.ax + (r.ex - r.ax) * t;
      r.y[i] = r.oy[i] = r.ay + (r.ey - r.ay) * t;
    }
  }

  private finishIntro() {
    this.introDone = true;
    this.lashAt = 0;
    for (const r of this.ropes) r.arrivedAt = 0;
  }

  private settle(steps: number) {
    this.tension = this.tensionTarget;
    for (let i = 0; i < steps; i++) this.step();
  }

  // ---------------------------------------------------------------- simulation

  private frame = (now: number) => {
    if (!this.running) return;
    const dt = Math.min(64, now - this.last);
    this.last = now;
    this.acc += dt;
    let steps = 0;
    while (this.acc >= STEP_MS && steps < 4) {
      this.clock += STEP_MS;
      this.step();
      this.acc -= STEP_MS;
      steps++;
    }
    if (steps === 4) this.acc = 0;
    this.draw();
    if (this.opts.onTension && Math.abs(this.tension - this.reportedTension) > 0.002) {
      this.reportedTension = this.tension;
      this.opts.onTension(this.tension);
    }
    this.raf = requestAnimationFrame(this.frame);
  };

  private step() {
    const now = this.clock;
    this.tension += (this.tensionTarget - this.tension) * 0.07;
    const slack = SLACK_REST + (SLACK_TAUT - SLACK_REST) * easeInOut(this.tension);
    const g = this.gravity;
    const p = this.ptr;
    const R = this.w < 768 ? 64 : 96;
    const R2 = R * R;

    for (const r of this.ropes) {
      const surgeT = now * 0.001 * r.freq + r.phase;
      const ax = r.ax + Math.sin(surgeT) * this.surge;
      const ay = r.ay + Math.cos(surgeT * 0.73) * this.surge * 0.6;
      let ex = r.ex;
      let ey = r.ey;
      let scale = 1;

      if (!this.introDone && r.arrivedAt < 0) {
        const t0 = this.introAt + r.startAt;
        const k = clamp((now - t0) / RUN_MS, 0, 1);
        if (k <= 0) continue;
        const e = easeInOut(k);
        const lx = r.dx0 - r.ax;
        const ly = r.dy0 - r.ay;
        const len = Math.hypot(lx, ly) || 1;
        // Thrown lines arc a little before they land.
        let nx = -ly / len;
        let ny = lx / len;
        if (ny > 0) {
          nx = -nx;
          ny = -ny;
        }
        const lift = Math.sin(Math.PI * e) * len * 0.1;
        ex = r.ax + lx * e + nx * lift;
        ey = r.ay + ly * e + ny * lift;
        scale = Math.max(0.002, e * (Math.hypot(r.dx0 - r.ax, r.dy0 - r.ay) / Math.hypot(r.ex - r.ax, r.ey - r.ay)));
        if (k >= 1) r.arrivedAt = now;
      } else if (!this.introDone && r.eye && now - r.arrivedAt < DROP_MS) {
        const e = easeOut(clamp((now - r.arrivedAt) / DROP_MS, 0, 1));
        ex = r.dx0 + (r.ex - r.dx0) * e;
        ey = r.dy0 + (r.ey - r.dy0) * e;
      }

      // Integrate interior points.
      const last = r.n - 1;
      for (let i = 1; i < last; i++) {
        const vx = (r.x[i] - r.ox[i]) * DAMP;
        const vy = (r.y[i] - r.oy[i]) * DAMP;
        r.ox[i] = r.x[i];
        r.oy[i] = r.y[i];
        r.x[i] += vx;
        r.y[i] += vy + g;
      }

      // The pointer pushes points out of its way.
      if (p.active) {
        for (let i = 1; i < last; i++) {
          const dx = r.x[i] - p.x;
          const dy = r.y[i] - p.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < R2 && d2 > 0.01) {
            const d = Math.sqrt(d2);
            const f = 1 - d / R;
            r.x[i] += (dx / d) * f * 2.4 + p.vx * f * 0.3;
            r.y[i] += (dy / d) * f * 2.4 + p.vy * f * 0.3;
          }
        }
      }

      r.x[0] = ax;
      r.y[0] = ay;
      r.x[last] = ex;
      r.y[last] = ey;
      const rest = r.seg * slack * scale;

      for (let it = 0; it < ITER; it++) {
        for (let i = 0; i < last; i++) {
          const dx = r.x[i + 1] - r.x[i];
          const dy = r.y[i + 1] - r.y[i];
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < 1e-6) continue;
          const diff = (d - rest) / d;
          if (i === 0) {
            r.x[1] -= dx * diff;
            r.y[1] -= dy * diff;
          } else if (i + 1 === last) {
            r.x[i] += dx * diff;
            r.y[i] += dy * diff;
          } else {
            const hdiff = diff * 0.5;
            r.x[i] += dx * hdiff;
            r.y[i] += dy * hdiff;
            r.x[i + 1] -= dx * hdiff;
            r.y[i + 1] -= dy * hdiff;
          }
        }
      }
    }

    p.vx *= 0.82;
    p.vy *= 0.82;

    if (!this.introDone) {
      const lashRope = this.ropes.find((r) => r.spec.post === -1);
      if (this.lashAt < 0 && lashRope && lashRope.arrivedAt >= 0) this.lashAt = lashRope.arrivedAt;
      const eyesDone = this.ropes.every((r) => r.arrivedAt >= 0 && (!r.eye || now - r.arrivedAt >= DROP_MS));
      if (eyesDone && this.lashAt >= 0 && now - this.lashAt >= LASH_MS) this.introDone = true;
    }
  }

  // ---------------------------------------------------------------- drawing

  private drawBackground() {
    const c = this.bgx;
    const { w, h, dpr } = this;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    // Aggregate in poured concrete: a fixed-seed speckle, very faint.
    const rand = mulberry32(1931);
    const count = Math.min(5200, Math.round((w * h) / 520));
    const { steel, slab, ink, seam, dark } = this.colors;
    for (let i = 0; i < count; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const r = 0.35 + rand() * rand() * 1.5;
      const pick = rand();
      c.globalAlpha = pick < 0.55 ? 0.05 + rand() * 0.1 : pick < 0.85 ? (dark ? 0.06 : 0.5) : 0.04;
      c.fillStyle = pick < 0.55 ? steel : pick < 0.85 ? slab : ink;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    // Expansion joints between poured slabs: a cut line with a lit edge beside it.
    const narrow = w < 768;
    const verticals = narrow ? [0.27] : [0.38, 0.86];
    // Kept above the hero copy where possible, so the joint doesn't cut through a paragraph.
    const horizontals = narrow ? [0.5] : w < 1200 ? [0.45] : [0.56];
    c.lineWidth = 1;
    for (const f of verticals) {
      const x = Math.round(w * f) + 0.5;
      c.strokeStyle = seam;
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x, h);
      c.stroke();
      c.strokeStyle = slab;
      c.globalAlpha = dark ? 0.25 : 0.9;
      c.beginPath();
      c.moveTo(x + 1, 0);
      c.lineTo(x + 1, h);
      c.stroke();
      c.globalAlpha = 1;
    }
    for (const f of horizontals) {
      const y = Math.round(h * f) + 0.5;
      c.strokeStyle = seam;
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(w, y);
      c.stroke();
      c.strokeStyle = slab;
      c.globalAlpha = dark ? 0.25 : 0.9;
      c.beginPath();
      c.moveTo(0, y + 1);
      c.lineTo(w, y + 1);
      c.stroke();
      c.globalAlpha = 1;
    }
  }

  private strokeRope(xs: ArrayLike<number>, ys: ArrayLike<number>, n: number, smooth: boolean) {
    if (n < 2) return;
    const c = this.ctx;
    const w = this.ropeW;
    c.lineCap = "round";
    c.lineJoin = "round";
    c.beginPath();
    c.moveTo(xs[0], ys[0]);
    if (smooth && n > 2) {
      for (let i = 1; i < n - 1; i++) {
        c.quadraticCurveTo(xs[i], ys[i], (xs[i] + xs[i + 1]) / 2, (ys[i] + ys[i + 1]) / 2);
      }
      c.lineTo(xs[n - 1], ys[n - 1]);
    } else {
      for (let i = 1; i < n; i++) c.lineTo(xs[i], ys[i]);
    }
    // A casing in the ground colour first, so a line that crosses another reads as over/under.
    c.strokeStyle = this.colors.concrete;
    c.lineWidth = w + Math.max(2.5, w * 0.36);
    c.stroke();
    c.strokeStyle = this.colors.rope;
    c.lineWidth = w;
    c.stroke();

    // The lay: short diagonal strand shadows at a fixed pitch along the rope.
    const pitch = w * 0.92;
    const a = w * 0.42;
    const b = w * 0.32;
    let carry = pitch * 0.5;
    c.lineCap = "butt";
    c.lineWidth = Math.max(1, w * 0.17);
    c.strokeStyle = this.colors.tick;
    c.beginPath();
    for (let i = 0; i < n - 1; i++) {
      const x0 = xs[i];
      const y0 = ys[i];
      const dx = xs[i + 1] - x0;
      const dy = ys[i + 1] - y0;
      const L = Math.sqrt(dx * dx + dy * dy);
      if (L < 1e-6) continue;
      const tx = dx / L;
      const ty = dy / L;
      const nx = -ty;
      const ny = tx;
      let s = carry;
      while (s < L) {
        const px = x0 + tx * s;
        const py = y0 + ty * s;
        c.moveTo(px + nx * a - tx * b, py + ny * a - ty * b);
        c.lineTo(px - nx * a + tx * b, py - ny * a + ty * b);
        s += pitch;
      }
      carry = s - L;
    }
    c.stroke();
  }

  private eyePoints(cx: number, cy: number, r: number, sx: number, sy: number) {
    const dx = sx - cx;
    const dy = sy - cy;
    const d = Math.hypot(dx, dy);
    const th = Math.atan2(dy, dx);
    const al = Math.acos(clamp(r / Math.max(d, 1e-3), -0.999, 0.999));
    const steps = 30;
    const xs = new Float32Array(steps + 3);
    const ys = new Float32Array(steps + 3);
    xs[0] = sx;
    ys[0] = sy;
    for (let i = 0; i <= steps; i++) {
      const a = th + al + ((Math.PI * 2 - 2 * al) * i) / steps;
      xs[i + 1] = cx + Math.cos(a) * r;
      ys[i + 1] = cy + Math.sin(a) * r;
    }
    xs[steps + 2] = sx;
    ys[steps + 2] = sy;
    return { xs, ys };
  }

  private drawEye(r: Rope) {
    if (!r.eye || r.arrivedAt < 0) return;
    const c = this.ctx;
    const now = this.clock;
    const t = this.introDone ? 1 : clamp((now - r.arrivedAt) / DROP_MS, 0, 1);
    const e = easeOut(t);
    // Dropped from above: larger and fainter, settling to size over the post.
    const scale = 1.32 - 0.32 * e;
    const { cx, cy } = r.eye;
    const last = r.n - 1;
    const sx = r.x[last];
    const sy = r.y[last];
    const { xs, ys } = this.eyePoints(cx, cy, r.eye.r * scale, sx, sy);
    c.globalAlpha = clamp(t * 2.5, 0, 1);
    this.strokeRope(xs, ys, xs.length, false);
    // Seizing where the eye is spliced back into the line.
    const vx = sx - cx;
    const vy = sy - cy;
    const vl = Math.hypot(vx, vy) || 1;
    const ux = vx / vl;
    const uy = vy / vl;
    c.strokeStyle = this.colors.dark ? this.colors.concrete : this.colors.ink;
    c.lineCap = "butt";
    c.lineWidth = this.ropeW * 0.55;
    c.beginPath();
    c.moveTo(sx - uy * this.ropeW * 0.62, sy + ux * this.ropeW * 0.62);
    c.lineTo(sx + uy * this.ropeW * 0.62, sy - ux * this.ropeW * 0.62);
    c.stroke();
    c.globalAlpha = 1;
  }

  private drawLash() {
    const L = this.lash;
    if (!L || this.lashAt < 0) return;
    const t = this.introDone ? 1 : clamp((this.clock - this.lashAt) / LASH_MS, 0, 1);
    if (t <= 0) return;
    if (t >= 1) {
      this.strokeRope(L.xs, L.ys, L.xs.length, false);
      return;
    }
    const upto = easeInOut(t) * L.total;
    let n = 1;
    while (n < L.cum.length && L.cum[n] <= upto) n++;
    const xs = Array.from(L.xs.subarray(0, n));
    const ys = Array.from(L.ys.subarray(0, n));
    if (n < L.cum.length) {
      const segLen = L.cum[n] - L.cum[n - 1] || 1;
      const f = (upto - L.cum[n - 1]) / segLen;
      xs.push(L.xs[n - 1] + (L.xs[n] - L.xs[n - 1]) * f);
      ys.push(L.ys[n - 1] + (L.ys[n] - L.ys[n - 1]) * f);
    }
    this.strokeRope(xs, ys, xs.length, false);
  }

  private drawPlate() {
    const c = this.ctx;
    const pl = this.plate;
    if (pl.length < 4) return;
    c.fillStyle = this.colors.slab;
    c.strokeStyle = this.colors.seam;
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(pl[0].x, pl[0].y);
    for (let i = 1; i < pl.length; i++) c.lineTo(pl[i].x, pl[i].y);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = this.colors.seam;
    const br = Math.max(1.5, this.k * 1.25);
    for (const b of this.bolts) {
      c.beginPath();
      c.arc(b.x, b.y, br, 0, Math.PI * 2);
      c.fill();
    }
  }

  private drawPosts() {
    const c = this.ctx;
    for (const p of this.posts) {
      c.fillStyle = this.colors.ink;
      c.beginPath();
      c.arc(p.x, p.y, this.postR, 0, Math.PI * 2);
      c.fill();
      // The cap's cast rim.
      c.strokeStyle = this.colors.dark ? "rgba(0,0,0,0.35)" : "rgba(255,255,255,0.09)";
      c.lineWidth = Math.max(1, this.k * 0.5);
      c.beginPath();
      c.arc(p.x, p.y, this.postR * 0.64, 0, Math.PI * 2);
      c.stroke();
    }
  }

  private draw() {
    if (!this.laidOut) return;
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.w, this.h);
    this.drawPlate();
    for (const r of this.ropes) {
      const started = this.introDone || r.arrivedAt >= 0 || this.clock >= this.introAt + r.startAt;
      if (!started || this.introAt < 0 && !this.introDone) continue;
      this.strokeRope(r.x, r.y, r.n, true);
    }
    const eyes = this.ropes.filter((r) => r.eye).sort((a, b) => (a.eye!.j - b.eye!.j));
    for (const r of eyes) this.drawEye(r);
    this.drawLash();
    this.drawPosts();
  }
}
