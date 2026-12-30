/**
 * Mesh building blocks for the parametric heart (step A1).
 *
 * Everything here makes closed triangle meshes in the patient frame (mm):
 * rings of points are lofted into a tube and its ends capped. Winding is not
 * tracked by hand: `finishMesh` orients every connected component
 * consistently and outward (positive volume) after construction.
 */
import { add, cross, dot, norm, normalize, scale, sub, type Vec3 } from '../core';
import type { PartMesh } from '../core';

/** A mesh under construction. */
export class MeshBuilder {
  readonly positions: number[] = [];
  readonly indices: number[] = [];

  vertex(p: Vec3): number {
    this.positions.push(p[0], p[1], p[2]);
    return this.positions.length / 3 - 1;
  }

  tri(a: number, b: number, c: number): void {
    if (a === b || b === c || a === c) return; // collapsed corner
    this.indices.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  point(i: number): Vec3 {
    const p = this.positions;
    return [p[3 * i]!, p[3 * i + 1]!, p[3 * i + 2]!];
  }
}

/** How a loft's end is closed. */
export type Cap =
  /** Fan to the ring's centroid (convex rings only). */
  | 'fan'
  /**
   * Strip between the ring's two halves: ring = [o0..on, i_n..i_0] (or with
   * shared tips o0 = i0, on = in left out once). Use for slab and crescent
   * cross-sections, which are not convex.
   */
  | 'strip'
  /** The ring is already a single point (a pole); nothing to add. */
  | 'none';

export interface LoftOptions {
  readonly startCap: Cap;
  readonly endCap: Cap;
  /** For `strip` caps: the ring's two halves share their end points. */
  readonly sharedTips?: boolean;
}

/**
 * Loft closed rings (each a loop of points, all the same length, or length
 * 1 for a pole) into one closed mesh.
 */
export function loft(rings: readonly (readonly Vec3[])[], opts: LoftOptions): MeshBuilder {
  const m = new MeshBuilder();
  const ids = rings.map((ring) => ring.map((p) => m.vertex(p)));
  for (let r = 0; r + 1 < ids.length; r++) {
    const a = ids[r]!;
    const b = ids[r + 1]!;
    if (a.length === 1 && b.length === 1) throw new Error('loft: two poles in a row');
    if (a.length === 1 || b.length === 1) {
      const pole = a.length === 1 ? a[0]! : b[0]!;
      const ring = a.length === 1 ? b : a;
      for (let k = 0; k < ring.length; k++) m.tri(pole, ring[k]!, ring[(k + 1) % ring.length]!);
      continue;
    }
    if (a.length !== b.length) throw new Error('loft: rings differ in length');
    const n = a.length;
    for (let k = 0; k < n; k++) m.quad(a[k]!, a[(k + 1) % n]!, b[(k + 1) % n]!, b[k]!);
  }
  capRing(m, ids[0]!, opts.startCap, opts.sharedTips ?? false);
  capRing(m, ids[ids.length - 1]!, opts.endCap, opts.sharedTips ?? false);
  return m;
}

function capRing(m: MeshBuilder, ring: readonly number[], cap: Cap, sharedTips: boolean): void {
  if (cap === 'none' || ring.length === 1) return;
  if (cap === 'fan') {
    let c: Vec3 = [0, 0, 0];
    for (const i of ring) c = add(c, m.point(i));
    const centre = m.vertex(scale(c, 1 / ring.length));
    for (let k = 0; k < ring.length; k++) m.tri(centre, ring[k]!, ring[(k + 1) % ring.length]!);
    return;
  }
  // strip: split the loop into two halves o (forward) and i (backward)
  const len = ring.length;
  let o: number[];
  let iBack: number[];
  if (sharedTips) {
    if (len % 2 !== 0) throw new Error('strip cap: shared-tip ring must have even length');
    const n = len / 2;
    o = ring.slice(0, n + 1);
    // i0 = o0, i1..i(n-1) from the back half, in = on
    iBack = [ring[0]!, ...ring.slice(n + 1).reverse(), ring[n]!];
  } else {
    if (len % 2 !== 0) throw new Error('strip cap: ring must have even length');
    const n = len / 2;
    o = ring.slice(0, n);
    iBack = ring.slice(n).reverse();
  }
  for (let k = 0; k + 1 < o.length; k++) m.quad(o[k]!, o[k + 1]!, iBack[k + 1]!, iBack[k]!);
}

/** Signed volume of a builder's triangles (mm³). */
function signedVolume(pos: readonly number[], idx: readonly number[]): number {
  let v6 = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = 3 * idx[t]!, b = 3 * idx[t + 1]!, c = 3 * idx[t + 2]!;
    v6 +=
      pos[a]! * (pos[b + 1]! * pos[c + 2]! - pos[b + 2]! * pos[c + 1]!) -
      pos[a + 1]! * (pos[b]! * pos[c + 2]! - pos[b + 2]! * pos[c]!) +
      pos[a + 2]! * (pos[b]! * pos[c + 1]! - pos[b + 1]! * pos[c]!);
  }
  return v6 / 6;
}

/**
 * Orient every connected component consistently (neighbours use a shared
 * edge in opposite directions), then flip each component whose volume is
 * negative, so all face outward.
 */
export function orientOutward(m: MeshBuilder): void {
  const idx = m.indices;
  const nt = idx.length / 3;
  const edgeTris = new Map<string, number[]>();
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  for (let t = 0; t < nt; t++) {
    for (let e = 0; e < 3; e++) {
      const k = key(idx[3 * t + e]!, idx[3 * t + ((e + 1) % 3)]!);
      const list = edgeTris.get(k);
      if (list) list.push(t);
      else edgeTris.set(k, [t]);
    }
  }
  const has = (t: number, a: number, b: number) => {
    for (let e = 0; e < 3; e++) if (idx[3 * t + e] === a && idx[3 * t + ((e + 1) % 3)] === b) return true;
    return false;
  };
  const flip = (t: number) => {
    const s = idx[3 * t + 1]!;
    idx[3 * t + 1] = idx[3 * t + 2]!;
    idx[3 * t + 2] = s;
  };
  const seen = new Uint8Array(nt);
  for (let start = 0; start < nt; start++) {
    if (seen[start]) continue;
    const comp: number[] = [];
    const queue = [start];
    seen[start] = 1;
    while (queue.length) {
      const t = queue.pop()!;
      comp.push(t);
      for (let e = 0; e < 3; e++) {
        const a = idx[3 * t + e]!;
        const b = idx[3 * t + ((e + 1) % 3)]!;
        for (const u of edgeTris.get(key(a, b))!) {
          if (u === t || seen[u]) continue;
          if (has(u, a, b)) flip(u); // neighbour must run b -> a
          seen[u] = 1;
          queue.push(u);
        }
      }
    }
    const sub = comp.flatMap((t) => [idx[3 * t]!, idx[3 * t + 1]!, idx[3 * t + 2]!]);
    if (signedVolume(m.positions, sub) < 0) for (const t of comp) flip(t);
  }
}

/** Reverse every triangle (an inner surface of a hollow shell). */
export function invert(m: MeshBuilder): MeshBuilder {
  for (let t = 0; t < m.indices.length; t += 3) {
    const s = m.indices[t + 1]!;
    m.indices[t + 1] = m.indices[t + 2]!;
    m.indices[t + 2] = s;
  }
  return m;
}

/** Concatenate meshes into one (components stay separate). */
export function merge(...parts: readonly MeshBuilder[]): MeshBuilder {
  const m = new MeshBuilder();
  for (const p of parts) {
    const off = m.positions.length / 3;
    m.positions.push(...p.positions);
    for (const i of p.indices) m.indices.push(i + off);
  }
  return m;
}

/** Concatenate finished part meshes into one part (e.g. the leaflets of one valve). */
export function mergeParts(...parts: readonly PartMesh[]): PartMesh {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const p of parts) {
    const off = positions.length / 3;
    for (let i = 0; i < p.positions.length; i++) positions.push(p.positions[i]!);
    for (let i = 0; i < p.indices.length; i++) indices.push(p.indices[i]! + off);
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}

/** Freeze into the `src/core` part mesh, coordinates rounded to 0.01 mm. */
export function toPartMesh(m: MeshBuilder): PartMesh {
  return {
    positions: Float32Array.from(m.positions, (v) => Math.round(v * 100) / 100),
    indices: Uint32Array.from(m.indices),
  };
}

/** Outward-oriented, ready-to-use closed mesh. */
export function finishMesh(m: MeshBuilder): PartMesh {
  orientOutward(m);
  return toPartMesh(m);
}

/** An orthonormal pair perpendicular to unit `w`, the first as close to `hint` as possible. */
export function basisAround(w: Vec3, hint: Vec3): [Vec3, Vec3] {
  let u = sub(hint, scale(w, dot(hint, w)));
  if (norm(u) < 1e-6) u = Math.abs(w[0]) < 0.9 ? cross(w, [1, 0, 0]) : cross(w, [0, 1, 0]);
  u = normalize(u);
  return [u, cross(w, u)];
}

/** Point on an elliptical ring: centre + a·cosθ·u + b·sinθ·v. */
export function ringPoint(c: Vec3, u: Vec3, v: Vec3, a: number, b: number, theta: number): Vec3 {
  return add(c, add(scale(u, a * Math.cos(theta)), scale(v, b * Math.sin(theta))));
}

/** Smooth 0→1 step on [e0, e1]. */
export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Catmull-Rom (centripetal-free, uniform) point on a polyline of control points, s ∈ [0, 1]. */
export function catmullRom(ctrl: readonly Vec3[], s: number): Vec3 {
  const n = ctrl.length - 1;
  const f = Math.min(n - 1e-9, Math.max(0, s * n));
  const i = Math.floor(f);
  const t = f - i;
  const p0 = ctrl[Math.max(0, i - 1)]!;
  const p1 = ctrl[i]!;
  const p2 = ctrl[i + 1]!;
  const p3 = ctrl[Math.min(n, i + 2)]!;
  const t2 = t * t, t3 = t2 * t;
  const out = [0, 0, 0].map(
    (_, k) =>
      0.5 *
      (2 * p1[k]! + (-p0[k]! + p2[k]!) * t + (2 * p0[k]! - 5 * p1[k]! + 4 * p2[k]! - p3[k]!) * t2 +
        (-p0[k]! + 3 * p1[k]! - 3 * p2[k]! + p3[k]!) * t3),
  );
  return [out[0]!, out[1]!, out[2]!];
}
