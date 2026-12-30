import { add, cross, dot, makePose, normalize, scale, sub, type PartMesh, type ProbePose, type Vec3 } from '../core';

/**
 * The chest skin as the probe's constraint (plan step H1), pure geometry on
 * the chest part's own mesh, so the probe sits on exactly the surface that is
 * drawn. The chest is convex and round an upright axis: every horizontal
 * direction from that axis meets the skin once, which makes "the skin point
 * for any point in space" well defined and continuous.
 */

/** Where the probe may go: up to this far round from the front (either side), and between these heights, mm. */
export const SKIN_REGION = Object.freeze({ aroundDeg: 95, zMin: -100, zMax: 205 });

/**
 * How far the probe may lean from standing upright on the skin, degrees. The
 * handle is about 16 mm wide, so at this lean its lower edge only just presses
 * into the skin (under 4 mm); further over it would sink in. The wider head at
 * the face presses in more, as a real probe held at a slant does.
 */
export const MAX_LEAN_DEG = 70;

/** Directions at a skin point: `out` of the body, `up` along the skin towards the head, `side` = up × out. */
export interface SkinFrame {
  readonly out: Vec3;
  readonly up: Vec3;
  readonly side: Vec3;
}

export interface Skin {
  /**
   * The allowed skin point for `p`: straight out from (or in to) the chest's
   * axis at the same height. A point behind the back goes to the flank `from`
   * is on (without `from`, the closer one), so a slide never jumps across.
   */
  at(p: Vec3, from?: Vec3): Vec3;
  /** The frame at `p`'s skin point. It turns smoothly over the mesh's facets. */
  frame(p: Vec3): SkinFrame;
  /** Where a line of sight enters (`near`) and leaves (`far`) the chest, or `null` when it misses. */
  hit(origin: Vec3, direction: Vec3): { readonly near: Vec3; readonly far: Vec3 } | null;
}

/** `pose` moved to `position` with the same hold: its directions in `to` are what they were in `from`. */
export function carryPose(pose: ProbePose, from: SkinFrame, to: SkinFrame, position: Vec3): ProbePose {
  const carry = (v: Vec3): Vec3 =>
    add(add(scale(to.out, dot(v, from.out)), scale(to.up, dot(v, from.up))), scale(to.side, dot(v, from.side)));
  return makePose(position, carry(pose.beam), carry(pose.marker));
}

const RAD = Math.PI / 180;
/** Tolerance on triangle edges, so a ray through a shared edge or vertex never slips between triangles. */
const EDGE = 1e-9;
const UP: Vec3 = [0, 0, 1];

export function createSkin(chest: PartMesh): Skin {
  const { positions: p, indices: ix } = chest;
  const vertex = (i: number): Vec3 => [p[3 * i]!, p[3 * i + 1]!, p[3 * i + 2]!];

  // area-weighted vertex normals, outward (the mesh's triangles are counter-clockwise from outside)
  const normals = new Float64Array(p.length);
  const lo = [Infinity, Infinity];
  const hi = [-Infinity, -Infinity];
  for (let t = 0; t < ix.length; t += 3) {
    const a = vertex(ix[t]!);
    const n = cross(sub(vertex(ix[t + 1]!), a), sub(vertex(ix[t + 2]!), a));
    for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) normals[3 * ix[t + k]! + c]! += n[c]!;
  }
  for (let i = 0; i < p.length; i += 3) {
    for (let c = 0; c < 2; c++) {
      lo[c] = Math.min(lo[c]!, p[i + c]!);
      hi[c] = Math.max(hi[c]!, p[i + c]!);
    }
  }
  const axis = [(lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2] as const;

  /** Calls `visit` for every triangle the line crosses: distance along it and barycentric weights. */
  const crossings = (o: Vec3, d: Vec3, visit: (s: number, t: number, u: number, v: number) => void): void => {
    for (let t = 0; t < ix.length; t += 3) {
      const a = 3 * ix[t]!, b = 3 * ix[t + 1]!, c = 3 * ix[t + 2]!;
      const e1x = p[b]! - p[a]!, e1y = p[b + 1]! - p[a + 1]!, e1z = p[b + 2]! - p[a + 2]!;
      const e2x = p[c]! - p[a]!, e2y = p[c + 1]! - p[a + 1]!, e2z = p[c + 2]! - p[a + 2]!;
      const hx = d[1] * e2z - d[2] * e2y, hy = d[2] * e2x - d[0] * e2z, hz = d[0] * e2y - d[1] * e2x;
      const det = e1x * hx + e1y * hy + e1z * hz;
      if (Math.abs(det) < 1e-12) continue;
      const f = 1 / det;
      const sx = o[0] - p[a]!, sy = o[1] - p[a + 1]!, sz = o[2] - p[a + 2]!;
      const u = f * (sx * hx + sy * hy + sz * hz);
      if (u < -EDGE || u > 1 + EDGE) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const v = f * (d[0] * qx + d[1] * qy + d[2] * qz);
      if (v < -EDGE || u + v > 1 + EDGE) continue;
      visit(f * (e2x * qx + e2y * qy + e2z * qz), t, u, v);
    }
  };

  /** The skin along the horizontal ray from the axis towards `q`, `q` clamped to the region. */
  const outwards = (q: Vec3, from: Vec3 = q): { point: Vec3; out: Vec3 } => {
    const z = Math.min(SKIN_REGION.zMax, Math.max(SKIN_REGION.zMin, q[2]));
    const max = SKIN_REGION.aroundDeg * RAD;
    const asked = Math.atan2(q[0] - axis[0], axis[1] - q[1]);
    const around = Math.abs(asked) <= max ? asked : from[0] >= axis[0] ? max : -max;
    const o: Vec3 = [axis[0], axis[1], z];
    const d: Vec3 = [Math.sin(around), -Math.cos(around), 0];
    let best = 0;
    let n: Vec3 | null = null;
    crossings(o, d, (s, t, u, v) => {
      if (s <= best) return;
      best = s;
      const [a, b, c] = [3 * ix[t]!, 3 * ix[t + 1]!, 3 * ix[t + 2]!];
      const w = 1 - u - v;
      n = [0, 1, 2].map((k) => w * normals[a + k]! + u * normals[b + k]! + v * normals[c + k]!) as unknown as Vec3;
    });
    if (!n) throw new Error('chest skin: the chest mesh is not closed round its axis');
    return { point: add(o, scale(d, best)), out: normalize(n) };
  };

  return {
    at: (q, from) => outwards(q, from).point,
    frame(q) {
      const { out } = outwards(q);
      const up = normalize(sub(UP, scale(out, dot(UP, out))));
      return { out, up, side: cross(up, out) };
    },
    hit(origin, direction) {
      let near = Infinity;
      let far = -Infinity;
      crossings(origin, direction, (s) => {
        near = Math.min(near, s);
        far = Math.max(far, s);
      });
      if (far < near) return null;
      return { near: add(origin, scale(direction, near)), far: add(origin, scale(direction, far)) };
    },
  };
}
