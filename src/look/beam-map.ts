import type { PlanePoint, SectorSettings } from '../core';
import type { Slice, SliceRegion } from '../slice/geometry';
import { shadeOf, SHADE_LEVEL, TINT, type Shade } from '../slice/shading';
import { LOOK, type LookStrengths } from './strengths';

/**
 * What each beam of the sector meets, read off S1's slice (plan v2, step R3):
 * the input of the ultrasound look. Pure and without a canvas, so tests check
 * its boundaries against the slice itself. One row per beam (left edge of the
 * image first), one column per sample along it (probe first).
 */
export const BEAMS = 256;
export const SAMPLES = 512;

/** dB stored in one byte: 0 is `DB_MIN`, 255 is `DB_MIN + DB_SPAN`. */
export const DB_MIN = -80;
export const DB_SPAN = 100;
/** Surface echo (amplitude) that a full byte stands for. */
export const SURFACE_MAX = 16;

export interface BeamMap {
  /** Two channels per sample: tissue echo after losses (dB, see DB_MIN), surface echo after losses (amplitude, see SURFACE_MAX). */
  readonly echo: Uint8Array;
  /** RGBA per sample: half the factor each colour channel is multiplied by when "Color" is on. */
  readonly tint: Uint32Array;
  /** Index into `slice.regions` of what is on top at each sample, or -1. */
  readonly region: Int16Array;
}

export function createBeamMap(): BeamMap {
  const n = BEAMS * SAMPLES;
  return { echo: new Uint8Array(2 * n), tint: new Uint32Array(n), region: new Int16Array(n) };
}

const db = (x: number): number => 10 ** (x / 20);
const smooth = (lo: number, hi: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

/** Angle of a beam from the image's centre line, radians, positive towards the marker side (screen right). */
export const beamAngle = (beam: number, s: SectorSettings): number =>
  ((s.angleDeg * Math.PI) / 180) * ((beam + 0.5) / BEAMS - 0.5);

/** Where a sample is in the image plane, mm. */
export function samplePoint(beam: number, sample: number, s: SectorSettings): PlanePoint {
  const a = beamAngle(beam, s);
  const r = ((sample + 0.5) * s.depthMm) / SAMPLES;
  return { lateral: r * Math.sin(a), depth: r * Math.cos(a) };
}

/** Outline directions are averaged over this length, so the model's facets do not show as steps in brightness. */
const FACET_MM = 2.5;

/** Unit normals of a ring's edges (sign irrelevant), averaged over neighbours. */
function normals(ring: readonly PlanePoint[]): Float64Array {
  const n = ring.length;
  const dx = new Float64Array(n);
  const dy = new Float64Array(n);
  const len = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const q = ring[(i + 1) % n]!;
    dx[i] = q.lateral - ring[i]!.lateral;
    dy[i] = q.depth - ring[i]!.depth;
    len[i] = Math.hypot(dx[i]!, dy[i]!);
  }
  const out = new Float64Array(2 * n);
  for (let i = 0; i < n; i++) {
    let x = dx[i]!;
    let y = dy[i]!;
    for (const step of [1, n - 1]) {
      let run = 0;
      for (let k = 1, j = (i + step) % n; k < n / 2 && run < FACET_MM; k++, j = (j + step) % n) {
        run += len[j]!;
        x += dx[j]!;
        y += dy[j]!;
      }
    }
    const l = Math.hypot(x, y) || 1;
    out[2 * i] = -y / l;
    out[2 * i + 1] = x / l;
  }
  return out;
}

/** Grid (mm cells over the sector) of how square-on the nearest surfaces lie to the beam. */
const CELL = 3;

class SquareOn {
  private readonly w: number;
  private readonly h: number;
  private readonly sum: Float32Array;
  private readonly weight: Float32Array;

  constructor(private readonly reach: number) {
    this.w = Math.ceil((2 * reach) / CELL) + 2;
    this.h = Math.ceil(reach / CELL) + 2;
    this.sum = new Float32Array(this.w * this.h);
    this.weight = new Float32Array(this.w * this.h);
  }

  add(x: number, y: number, len: number, cos: number): void {
    const i = Math.round((x + this.reach) / CELL);
    const j = Math.round(y / CELL);
    if (i < 0 || j < 0 || i >= this.w || j >= this.h) return;
    this.sum[j * this.w + i]! += len * cos;
    this.weight[j * this.w + i]! += len;
  }

  /** Spread every surface over its neighbourhood (binomial blur, both ways, three times). */
  spread(): void {
    const { w, h } = this;
    const tmp = new Float32Array(w * h);
    for (const f of [this.sum, this.weight]) {
      for (let pass = 0; pass < 3; pass++) {
        // the outermost cells lie outside the sector and only pass nothing on
        for (let k = 1; k < tmp.length - 1; k++) tmp[k] = f[k - 1]! + 2 * f[k]! + f[k + 1]!;
        for (let k = w; k < tmp.length - w; k++) f[k] = (tmp[k - w]! + 2 * tmp[k]! + tmp[k + w]!) / 16;
      }
    }
  }

  /** 1 = square on (or no surface near), 0 = along the beam. */
  at(x: number, y: number): number {
    const u = (x + this.reach) / CELL;
    const v = y / CELL;
    const i = Math.floor(u);
    const j = Math.floor(v);
    if (i < 0 || j < 0 || i + 1 >= this.w || j + 1 >= this.h) return 1;
    const fu = u - i;
    const fv = v - j;
    const k = j * this.w + i;
    const mix = (f: Float32Array): number =>
      (f[k]! * (1 - fu) + f[k + 1]! * fu) * (1 - fv) + (f[k + this.w]! * (1 - fu) + f[k + this.w + 1]! * fu) * fv;
    const w = mix(this.weight);
    return w > 1e-4 ? mix(this.sum) / w : 1;
  }
}

/** What the look needs to know of one region. */
interface Tissue {
  readonly shade: Shade;
  readonly chest: boolean;
  readonly bone: boolean;
  readonly wall: boolean;
  readonly fluid: boolean;
  readonly db: number;
  readonly tint: number;
}

const NEUTRAL = 0xff808080;

function tintOf(shade: Shade, partColour: string): number {
  if (shade === 'blood') return NEUTRAL;
  // the plain image's tint (`fillColour`), as factors of the grey
  const n = parseInt(partColour.replace('#', ''), 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const lum = 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]! || 1;
  const f = rgb.map((v) => Math.min(255, Math.round(127.5 * Math.min(255 / SHADE_LEVEL[shade], 1 - TINT + (TINT * v) / lum))));
  return (0xff000000 | (f[2]! << 16) | (f[1]! << 8) | f[0]!) >>> 0;
}

function tissueOf(r: SliceRegion, k: LookStrengths): Tissue {
  const shade = shadeOf({ id: r.partId, kind: r.kind });
  const chest = r.partId === 'chest';
  const level = { blood: k.bloodDb, tissue: chest ? k.chestDb : k.tissueDb, bright: k.brightDb, air: k.airDb }[shade];
  return {
    shade,
    chest,
    bone: r.partId === 'sternum',
    wall: !chest && (shade === 'tissue' || shade === 'bright'),
    fluid: r.kind === 'fluid',
    db: level,
    // no opacity = grain that stays where it is (`shaders.ts`): the lungs lie still while the heart beats beside them
    tint: shade === 'air' ? (tintOf(shade, r.colour) & 0xffffff) >>> 0 : tintOf(shade, r.colour),
  };
}

/** Room for a region's crossings per beam; the most found in the model is 36 (the pulmonary valve, cut lengthwise). */
const MAX_CROSSINGS = 96;

/** How far the depth rules are stretched in an image this deep: 1 = not. The shader has the same (`shaders.ts`). */
export const depthScale = (depthMm: number, k: LookStrengths = LOOK): number => Math.min(1, k.depthSetMm / depthMm);

/** Fill `map` from a slice. Cost: the slice's edges times the beams each one spans, plus one pass over the samples. */
export function fillBeamMap(map: BeamMap, slice: Slice, s: SectorSettings, k: LookStrengths = LOOK): void {
  const { echo, tint, region } = map;
  const half = (s.angleDeg * Math.PI) / 360;
  const dr = s.depthMm / SAMPLES;
  const perBeam = (2 * half) / BEAMS;
  const sin = Float64Array.from({ length: BEAMS }, (_, b) => Math.sin(beamAngle(b, s)));
  const cos = Float64Array.from({ length: BEAMS }, (_, b) => Math.cos(beamAngle(b, s)));
  const tissues = slice.regions.map((r) => tissueOf(r, k));
  const square = new SquareOn(s.depthMm);
  const crossings = new Float64Array(BEAMS * MAX_CROSSINGS);
  const count = new Uint8Array(BEAMS);
  /** Crossings behind the probe: an odd number means the beam starts inside. */
  const behind = new Uint8Array(BEAMS);
  // where outlines cross beams: position in samples, |cosine| to the surface normal, beam, region
  const hits: number[] = [];
  region.fill(-1);

  slice.regions.forEach((reg, ri) => {
    const wall = tissues[ri]!.wall;
    count.fill(0);
    behind.fill(0);
    for (const ring of reg.polygons.flatMap((p) => [p.outer, ...p.holes])) {
      const nrm = normals(ring);
      const angle = Float64Array.from(ring, (p) => Math.atan2(p.lateral, p.depth));
      for (let i = 0; i < ring.length; i++) {
        const j = i + 1 < ring.length ? i + 1 : 0;
        const { lateral: px, depth: py } = ring[i]!;
        const { lateral: qx, depth: qy } = ring[j]!;
        const nx = nrm[2 * i]!;
        const ny = nrm[2 * i + 1]!;
        if (wall) {
          const len = Math.hypot(qx - px, qy - py);
          const steps = Math.ceil(len / CELL);
          for (let t = 0; t < steps; t++) {
            const x = px + ((t + 0.5) / steps) * (qx - px);
            const y = py + ((t + 0.5) / steps) * (qy - py);
            square.add(x, y, len / steps, Math.abs(nx * x + ny * y) / (Math.sqrt(x * x + y * y) || 1));
          }
        }
        // only the beams between the edge's two ends can cross it (any of them if it reaches behind the probe)
        let b0 = 0;
        let b1 = BEAMS - 1;
        if (py > 0 && qy > 0) {
          b0 = Math.max(0, Math.floor((Math.min(angle[i]!, angle[j]!) + half) / perBeam - 0.5));
          b1 = Math.min(BEAMS - 1, Math.ceil((Math.max(angle[i]!, angle[j]!) + half) / perBeam - 0.5));
        }
        for (let b = b0; b <= b1; b++) {
          const dx = sin[b]!;
          const dy = cos[b]!;
          const s0 = px * dy - py * dx;
          const s1 = qx * dy - qy * dx;
          if (s0 >= 0 === s1 >= 0) continue;
          const t = s0 / (s0 - s1);
          const r = (px + t * (qx - px)) * dx + (py + t * (qy - py)) * dy;
          if (r <= 0) {
            behind[b]! ^= 1;
            continue;
          }
          if (count[b]! < MAX_CROSSINGS) crossings[b * MAX_CROSSINGS + count[b]!++] = r;
          if (r < s.depthMm) hits.push(r / dr, Math.abs(nx * dx + ny * dy), b, ri);
        }
      }
    }
    for (let b = 0; b < BEAMS; b++) {
      if (behind[b] && count[b]! < MAX_CROSSINGS) crossings[b * MAX_CROSSINGS + count[b]!++] = 0;
      const at = b * MAX_CROSSINGS;
      const n = count[b]!;
      if (n > 1) crossings.subarray(at, at + n).sort();
      for (let i = 0; i + 1 < n; i += 2) {
        // a sample belongs to the region its centre lies in
        const from = Math.min(SAMPLES, Math.round(crossings[at + i]! / dr));
        const to = Math.min(SAMPLES, Math.round(crossings[at + i + 1]! / dr));
        if (to > from) region.fill(ri, b * SAMPLES + from, b * SAMPLES + to);
      }
    }
  });
  square.spread();

  // tissue echo after losses, one run of the same region at a time
  const lossAt = new Float32Array(BEAMS * SAMPLES);
  const depthLoss = Float32Array.from({ length: SAMPLES }, (_, i) => k.depthPerMm * Math.max(0, (i + 0.5) * dr * depthScale(s.depthMm, k) - k.depthFromMm));
  const toByte = 255 / DB_SPAN;
  const STRIDE = 8;
  for (let b = 0; b < BEAMS; b++) {
    const row = b * SAMPLES;
    let shadow = 0;
    for (let i = 0; i < SAMPLES; ) {
      const ri = region[row + i]!;
      const t = tissues[ri];
      let end = i + 1;
      while (end < SAMPLES && region[row + end] === ri) end++;
      tint.fill(t?.tint ?? NEUTRAL, row + i, row + end);
      const level = (t?.db ?? k.chestDb) - DB_MIN;
      const bone = t?.bone ? smooth(k.shadowBoneFromMm, k.shadowBoneFullMm, i * dr) * k.shadowBonePerMm : 0;
      const casts = dr * (t?.shade === 'air' ? k.shadowLungPerMm : bone);
      const wall = t?.wall ?? false;
      for (; i < end; ) {
        const stop = Math.min(end, i + STRIDE);
        const r = (i + 0.5) * dr;
        const faded = wall ? k.dropoutDb * (1 - smooth(k.dropoutFrom, k.dropoutTo, square.at(r * sin[b]!, r * cos[b]!))) : 0;
        for (; i < stop; i++) {
          const more = casts || (shadow > 0 ? k.shadowBehindPerMm * dr : 0);
          shadow = Math.min(k.shadowMaxDb, shadow + more);
          const loss = shadow + depthLoss[i]!;
          lossAt[row + i] = loss;
          const byte = (level - faded - loss) * toByte + 0.5;
          echo[2 * (row + i)] = byte > 0 ? (byte < 255 ? byte : 255) : 0;
          echo[2 * (row + i) + 1] = 0;
        }
      }
    }
  }

  // bright lines, only where the outline is on top and the tissue really changes across it
  const put = (j: number, amp: number): void => {
    const byte = Math.min(255, (amp * 255) / SURFACE_MAX + 0.5) | 0;
    if (byte > echo[2 * j + 1]!) echo[2 * j + 1] = byte;
  };
  for (let h = 0; h < hits.length; h += 4) {
    const at = hits[h]!;
    const n = Math.round(at);
    if (n < 4 || n >= SAMPLES - 4) continue;
    const row = hits[h + 2]! * SAMPLES;
    const ri = hits[h + 3]!;
    const before = region[row + n - 2]!;
    const after = region[row + n + 1]!;
    if (before === after || (before !== ri && after !== ri)) continue;
    const s0 = tissues[before]?.shade;
    const s1 = tissues[after]?.shade;
    if (!s0 || !s1 || s0 === s1) continue;
    const level = s1 === 'air' ? k.surfaceAirDb : s0 === 'bright' || s1 === 'bright' ? k.surfaceBrightDb : k.surfaceDb;
    // shared between the two samples it lies between, so a slanting line has no steps
    const i = Math.floor(at - 0.5);
    const f = at - 0.5 - i;
    const pleura = (tissues[before]!.fluid || tissues[after]!.fluid) && [tissues[before]!, tissues[after]!].some((t) => t.shade === 'air' || t.chest);
    const amp = db(level - lossAt[row + i]!) * Math.max(hits[h + 1]! ** k.surfaceFalloff, pleura ? k.pleuraAtLeast : 0);
    put(row + i, amp * (1 - f));
    put(row + i + 1, amp * f);
  }
}
