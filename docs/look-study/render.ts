/**
 * Plan v2, step E1: draws the look study's pictures in a browser page (see generate.mjs).
 * "Today" is the app's own painter. The mock-ups are drawn from the same slice, beam by beam,
 * roughly the way a scanner builds an image; written for looks, not speed. "Live" is the look the app
 * now draws (plan step R3, src/look). Changes nothing in src/.
 */
import { buildHeartModel } from '../../src/anatomy';
import { planeFromPose } from '../../src/core';
import { sliceParts, type Slice } from '../../src/slice/geometry';
import { createRenderer } from '../../src/look/renderer';
import { echoDrawList, echoLayout, paintEcho, prepareItems, shadeOf, type EchoLayout, type Shade } from '../../src/slice';
import { viewPreset } from '../../src/views';

interface Look {
  /** Strong echoes where the beam meets a surface square on; walls running along the beam fade. */
  readonly angle: boolean;
  /** Shadow behind bone and lung, echoes fading with depth, haze near the probe, machine noise. */
  readonly losses: boolean;
}
const LOOKS: Readonly<Record<'a' | 'b' | 'c', Look>> = {
  a: { angle: false, losses: false },
  b: { angle: true, losses: false },
  c: { angle: true, losses: true },
};

const BEAMS = 512;
const DR = 0.1; // mm per sample along the beam
/** Echo strength of each kind of tissue, dB. */
const LEVEL: Readonly<Record<Shade, number>> = { blood: -40, tissue: 0, bright: 9, air: -8 };
/** Displayed range, dB, and where ordinary tissue sits in it (0 to 1). */
const RANGE = 52;
const TISSUE_AT = 0.56;

const db = (x: number): number => 10 ** (x / 20);
const clamp = (x: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, x));
const smooth = (lo: number, hi: number, x: number): number => {
  const t = clamp((x - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
};

function gaussian(seed: number): () => number {
  let a = seed >>> 0;
  const rnd = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
}

function kernel(sigma: number): Float32Array {
  const n = Math.max(1, Math.ceil(2.5 * sigma));
  const k = new Float32Array(2 * n + 1);
  let sum = 0;
  for (let i = -n; i <= n; i++) sum += k[i + n] = Math.exp(-(i * i) / (2 * sigma * sigma));
  return k.map((v) => v / sum);
}

type Edge = { x0: number; y0: number; x1: number; y1: number; nx: number; ny: number };

/** A region's outline as edges, each with the outline's direction averaged over a few mm. */
function outline(rings: { lateral: number; depth: number }[][]): Edge[] {
  const out: Edge[] = [];
  for (const ring of rings) {
    const n = ring.length;
    const dir = ring.map((p, i) => ({ x: ring[(i + 1) % n]!.lateral - p.lateral, y: ring[(i + 1) % n]!.depth - p.depth }));
    ring.forEach((p, i) => {
      let x = dir[i]!.x;
      let y = dir[i]!.y;
      for (const s of [-1, 1]) {
        let run = 0;
        for (let j = 1; j < n / 2 && run < 2.5; j++) {
          const d = dir[(i + s * j + n * j) % n]!;
          run += Math.hypot(d.x, d.y);
          x += d.x;
          y += d.y;
        }
      }
      const l = Math.hypot(x, y) || 1;
      out.push({ x0: p.lateral, y0: p.depth, x1: p.lateral + dir[i]!.x, y1: p.depth + dir[i]!.y, nx: -y / l, ny: x / l });
    });
  }
  return out;
}

/** The mock-up as a grey picture in beam coordinates (BEAMS rows of `nr` samples). */
function simulate(slice: Slice, half: number, depthMm: number, look: Look, seed: number): { grey: Float32Array; nr: number } {
  const nr = Math.ceil(depthMm / DR);
  const N = BEAMS * nr;
  const regions = slice.regions.map((r) => ({
    id: r.partId,
    shade: shadeOf({ id: r.partId, kind: r.kind }),
    edges: outline(r.polygons.flatMap((p) => [p.outer, ...p.holes])),
  }));
  const label = new Int16Array(N).fill(-1);
  const mirror = new Float32Array(N); // echoes from surfaces
  const gauss = gaussian(seed);

  for (let b = 0; b < BEAMS; b++) {
    const a = -half + (2 * half * (b + 0.5)) / BEAMS;
    const dx = Math.sin(a);
    const dy = Math.cos(a);
    const hits: { r: number; cos: number; region: number }[] = [];
    regions.forEach(({ edges }, ri) => {
      const rs: number[] = [];
      let behind = 0;
      for (const e of edges) {
        const s0 = e.x0 * dy - e.y0 * dx;
        const s1 = e.x1 * dy - e.y1 * dx;
        if (s0 >= 0 === s1 >= 0) continue;
        const t = s0 / (s0 - s1);
        const r = (e.x0 + t * (e.x1 - e.x0)) * dx + (e.y0 + t * (e.y1 - e.y0)) * dy;
        if (r <= 0) {
          behind++;
          continue;
        }
        rs.push(r);
        hits.push({ r, cos: Math.abs(e.nx * dx + e.ny * dy), region: ri });
      }
      if (behind % 2) rs.push(0);
      rs.sort((p, q) => p - q);
      for (let i = 0; i + 1 < rs.length; i += 2) label.fill(ri, b * nr + Math.min(nr, Math.round(rs[i]! / DR)), b * nr + Math.min(nr, Math.round(rs[i + 1]! / DR)));
    });
    if (!look.angle) continue;
    for (const h of hits) {
      const i = Math.round(h.r / DR);
      if (i < 3 || i >= nr - 3) continue;
      const before = label[b * nr + i - 2]!;
      const after = label[b * nr + i + 2]!;
      if (before === after || (before !== h.region && after !== h.region)) continue;
      const s0 = regions[before]?.shade;
      const s1 = regions[after]?.shade;
      if (!s0 || !s1 || s0 === s1) continue;
      const strength = s1 === 'air' ? 24 : s0 === 'bright' || s1 === 'bright' ? 19 : 14;
      mirror[b * nr + i] = Math.max(mirror[b * nr + i]!, db(strength) * h.cos ** 5);
    }
  }

  // slow patchiness of tissue, so walls are not evenly grey
  const PB = 64;
  const PR = 90;
  const coarse = Float32Array.from({ length: PB * PR }, () => gauss());
  const patch = (b: number, i: number): number => {
    const u = (b / BEAMS) * (PB - 1.01);
    const v = (i / nr) * (PR - 1.01);
    const x = Math.floor(u);
    const y = Math.floor(v);
    const at = (p: number, q: number): number => coarse[(x + p) * PR + y + q]!;
    const fu = smooth(0, 1, u - x);
    const fv = smooth(0, 1, v - y);
    return (at(0, 0) * (1 - fu) + at(1, 0) * fu) * (1 - fv) + (at(0, 1) * (1 - fu) + at(1, 1) * fu) * fv;
  };

  // how square-on the nearest wall surface is, on a coarse grid (0 = along the beam)
  const SB = 4;
  const SR = 10;
  const gb = Math.ceil(BEAMS / SB);
  const gr = Math.ceil(nr / SR);
  const square = new Float32Array(gb * gr).fill(1);
  if (look.angle) {
    for (let p = 0; p < gb; p++) {
      const a = -half + (2 * half * (p * SB + SB / 2)) / BEAMS;
      const dx = Math.sin(a);
      const dy = Math.cos(a);
      for (let q = 0; q < gr; q++) {
        const ri = label[Math.min(BEAMS - 1, p * SB) * nr + Math.min(nr - 1, q * SR)]!;
        const reg = regions[ri];
        if (!reg || reg.id === 'chest' || reg.shade === 'blood' || reg.shade === 'air') continue;
        const x = q * SR * DR * dx;
        const y = q * SR * DR * dy;
        let sum = 0;
        let w = 0;
        for (const e of reg.edges) {
          const d2 = (e.x0 - x) ** 2 + (e.y0 - y) ** 2;
          if (d2 > 900) continue;
          const k = Math.hypot(e.x1 - e.x0, e.y1 - e.y0) / (d2 + 2) ** 2;
          sum += k * Math.abs(e.nx * dx + e.ny * dy);
          w += k;
        }
        if (w) square[p * gr + q] = sum / w;
      }
    }
  }

  // echo strength per sample, with losses along the beam
  const amp = new Float32Array(N);
  const lossDb = new Float32Array(N);
  for (let b = 0; b < BEAMS; b++) {
    let shadow = 0;
    let lung = 0;
    for (let i = 0; i < nr; i++) {
      const j = b * nr + i;
      const reg = regions[label[j]!];
      const shade = reg?.shade ?? 'tissue';
      const r = i * DR;
      let level = LEVEL[shade];
      const chest = reg?.id === 'chest';
      if (shade !== 'blood') level += (chest && look.angle ? 4 : 2.2) * patch(b, i);
      if (chest) level -= look.losses ? 6 : 3;
      if (look.angle && reg && reg.id !== 'chest' && (shade === 'tissue' || shade === 'bright')) {
        const thin = /^(ia-septum|la-wall|ra-wall|rv-wall|pericardium)/.test(reg.id) || shade === 'bright';
        level -= (thin ? 21 : 10) * (1 - smooth(0.1, 0.75, square[Math.min(gb - 1, b / SB | 0) * gr + Math.min(gr - 1, i / SR | 0)]!));
      }
      if (look.losses) {
        if (shade === 'air') {
          // the lung surface repeats itself behind it as fading bands
          lung += DR;
          level += 7 * Math.cos((2 * Math.PI * lung) / 9) ** 8 - 3;
          shadow = Math.min(34, shadow + 0.55 * DR);
        } else if (reg?.id === 'sternum') shadow = Math.min(34, shadow + 5 * DR);
        else if (shadow > 0) shadow = Math.min(34, shadow + 1.5 * DR);
        lossDb[j] = shadow + 0.13 * Math.max(0, r - 60);
      }
      amp[j] = db(level);
    }
  }

  // speckle: random echoes blurred along the beam, then across beams (wider away from the focus)
  const ax = kernel(look.losses ? 4.5 : 3.8);
  const an = (ax.length - 1) / 2;
  const re = new Float32Array(N);
  const im = new Float32Array(N);
  const mir = new Float32Array(N);
  const gainA = 1 / Math.sqrt(ax.reduce((s, v) => s + v * v, 0));
  const rowR = new Float32Array(nr);
  const rowI = new Float32Array(nr);
  for (let b = 0; b < BEAMS; b++) {
    for (let i = 0; i < nr; i++) {
      const r = i * DR;
      const echo = amp[b * nr + i]! * db(-lossDb[b * nr + i]!);
      const haze = look.losses ? db(-5 - 0.3 * r) : 0;
      const noise = look.losses ? db(-31 + 0.055 * r) : 0;
      const m = Math.hypot(echo, haze, noise) * Math.SQRT1_2;
      rowR[i] = m * gauss();
      rowI[i] = m * gauss();
    }
    for (let i = 0; i < nr; i++) {
      let x = 0;
      let y = 0;
      let s = 0;
      for (let k = -an; k <= an; k++) {
        const q = i + k;
        if (q < 0 || q >= nr) continue;
        const w = ax[k + an]!;
        x += w * rowR[q]!;
        y += w * rowI[q]!;
        if (mirror[b * nr + q]) s += (w / ax[an]!) * mirror[b * nr + q]! * db(-lossDb[b * nr + q]!);
      }
      re[b * nr + i] = x * gainA;
      im[b * nr + i] = y * gainA;
      mir[b * nr + i] = s;
    }
  }

  const grey = new Float32Array(N);
  const dTheta = (2 * half) / BEAMS;
  for (let i = 0; i < nr; i++) {
    const r = i * DR + 2;
    const focus = look.losses ? 70 : 80;
    const widthMm = 0.75 + (look.losses ? 0.021 : 0.014) * Math.abs(r - focus);
    const k = kernel(clamp(widthMm / (r * dTheta), 0.8, 14));
    const n = (k.length - 1) / 2;
    const gain = 1 / Math.sqrt(k.reduce((s, v) => s + v * v, 0));
    for (let b = 0; b < BEAMS; b++) {
      let x = 0;
      let y = 0;
      let s = 0;
      for (let q = -n; q <= n; q++) {
        const c = Math.min(BEAMS - 1, Math.max(0, b + q)) * nr + i;
        const w = k[q + n]!;
        x += w * re[c]!;
        y += w * im[c]!;
        s += w * mir[c]!;
      }
      x = x * gain + s;
      y *= gain;
      const power = x * x + y * y;
      const level = TISSUE_AT + (10 * Math.log10(power + 1e-9)) / RANGE;
      grey[b * nr + i] = clamp(level) ** 1.25;
    }
  }
  return { grey, nr };
}

function drawMock(g: CanvasRenderingContext2D, l: EchoLayout, dpr: number, slice: Slice, look: Look, seed: number): void {
  const half = (l.sector.angleDeg * Math.PI) / 360;
  // two looks averaged, as scanners do, to calm the grain
  const { grey, nr } = simulate(slice, half, l.sector.depthMm, look, seed);
  const second = simulate(slice, half, l.sector.depthMm, look, seed + 1).grey;
  for (let i = 0; i < grey.length; i++) grey[i] = (grey[i]! + second[i]!) / 2;
  const W = g.canvas.width;
  const H = g.canvas.height;
  const img = g.getImageData(0, 0, W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const lat = ((x + 0.5) / dpr - l.apex.x) / l.pxPerMm;
      const dep = ((y + 0.5) / dpr - l.apex.y) / l.pxPerMm;
      const r = Math.hypot(lat, dep);
      const a = Math.atan2(lat, dep);
      if (r >= l.sector.depthMm - 0.3 || Math.abs(a) >= half - 0.3 / Math.max(r, 1)) continue;
      const u = clamp(((a + half) / (2 * half)) * BEAMS - 0.5, 0, BEAMS - 1.001);
      const v = clamp(r / DR, 0, nr - 1.001);
      const b = Math.floor(u);
      const i = Math.floor(v);
      const at = (p: number, q: number): number => grey[(b + p) * nr + i + q]!;
      const c = (at(0, 0) * (1 - u + b) + at(1, 0) * (u - b)) * (1 - v + i) + (at(0, 1) * (1 - u + b) + at(1, 1) * (u - b)) * (v - i);
      const o = 4 * (y * W + x);
      img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.round(255 * c);
      img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
}

/** The app's own look, drawn on the page instead of in its worker. */
function drawLive(g: CanvasRenderingContext2D, l: EchoLayout, dpr: number, slice: Slice): void {
  const c = document.createElement('canvas');
  const { width, height } = g.canvas;
  if (!createRenderer(c, () => {}).draw({ slice, layout: l, colour: false, scale: dpr, width, height })) throw new Error('no WebGL 2');
  g.save();
  g.resetTransform();
  g.globalCompositeOperation = 'destination-over';
  g.drawImage(c, 0, 0);
  g.restore();
}

export interface Picture {
  readonly view: string;
  readonly look: string;
  readonly large: string;
  readonly small: string;
}

export function renderAll(width: number, dpr: number): Picture[] {
  const parts = buildHeartModel();
  const out: Picture[] = [];
  for (const view of ['a4c', 'plax'] as const) {
    const slice = sliceParts(parts, planeFromPose(viewPreset(view, parts).pose));
    const l = echoLayout({ width, height: Math.round(width * 0.72) });
    const items = prepareItems(echoDrawList(slice, l));
    for (const look of ['today', 'a', 'b', 'c', 'live'] as const) {
      const c = document.createElement('canvas');
      c.width = width * dpr;
      c.height = l.viewport.height * dpr;
      const g = c.getContext('2d')!;
      g.fillStyle = '#000';
      g.scale(dpr, dpr);
      paintEcho(g, l, look === 'today' ? items : [], { labels: false, colour: false }, [], look === 'live');
      if (look === 'live') drawLive(g, l, dpr, slice);
      else if (look !== 'today') drawMock(g, l, dpr, slice, LOOKS[look], view === 'a4c' ? 11 : 23);
      g.globalCompositeOperation = 'destination-over';
      g.fillStyle = '#000';
      g.fillRect(0, 0, width, l.viewport.height);
      const s = document.createElement('canvas');
      s.width = width;
      s.height = l.viewport.height;
      s.getContext('2d')!.drawImage(c, 0, 0, s.width, s.height);
      out.push({ view, look, large: c.toDataURL('image/webp', 0.82), small: s.toDataURL('image/webp', 0.7) });
    }
  }
  return out;
}
