/**
 * Small geometric queries on part meshes, for tests and tools (step A1).
 */
import type { PartMesh, Vec3 } from '../core';

/** Unit vertex normals, each the area-weighted mean of the triangles round the vertex. */
export function vertexNormals(m: PartMesh): Float32Array {
  const p = m.positions;
  const ix = m.indices;
  const n = new Float32Array(p.length);
  for (let t = 0; t + 2 < ix.length; t += 3) {
    const a = 3 * ix[t]!, b = 3 * ix[t + 1]!, c = 3 * ix[t + 2]!;
    const e1x = p[b]! - p[a]!, e1y = p[b + 1]! - p[a + 1]!, e1z = p[b + 2]! - p[a + 2]!;
    const e2x = p[c]! - p[a]!, e2y = p[c + 1]! - p[a + 1]!, e2z = p[c + 2]! - p[a + 2]!;
    const x = e1y * e2z - e1z * e2y, y = e1z * e2x - e1x * e2z, z = e1x * e2y - e1y * e2x;
    n[a]! += x;
    n[a + 1]! += y;
    n[a + 2]! += z;
    n[b]! += x;
    n[b + 1]! += y;
    n[b + 2]! += z;
    n[c]! += x;
    n[c + 1]! += y;
    n[c + 2]! += z;
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.sqrt(n[i]! * n[i]! + n[i + 1]! * n[i + 1]! + n[i + 2]! * n[i + 2]!) || 1;
    n[i] = n[i]! / l;
    n[i + 1] = n[i + 1]! / l;
    n[i + 2] = n[i + 2]! / l;
  }
  return n;
}

/** Mean of a mesh's vertices (mm). */
export function vertexCentroid(m: PartMesh): Vec3 {
  const p = m.positions;
  const n = p.length / 3;
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < p.length; i += 3) {
    x += p[i]!;
    y += p[i + 1]!;
    z += p[i + 2]!;
  }
  return [x / n, y / n, z / n];
}

/** Axis-aligned bounds: [min, max]. */
export function bounds(m: PartMesh): [Vec3, Vec3] {
  const p = m.positions;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k]!, p[i + k]!);
      hi[k] = Math.max(hi[k]!, p[i + k]!);
    }
  }
  return [[lo[0]!, lo[1]!, lo[2]!], [hi[0]!, hi[1]!, hi[2]!]];
}

// A fixed, irrational-looking direction so rays rarely graze edges or vertices.
const RAY: Vec3 = (() => {
  const d = [0.5773, 0.6123, 0.5402];
  const l = Math.hypot(d[0]!, d[1]!, d[2]!);
  return [d[0]! / l, d[1]! / l, d[2]! / l];
})();

/**
 * Whether `q` is inside the closed mesh `m` (ray-crossing parity).
 * Points on the surface may go either way.
 */
export function pointInMesh(q: Vec3, m: PartMesh): boolean {
  const p = m.positions;
  const ix = m.indices;
  let crossings = 0;
  for (let t = 0; t < ix.length; t += 3) {
    const a = 3 * ix[t]!, b = 3 * ix[t + 1]!, c = 3 * ix[t + 2]!;
    // Möller–Trumbore
    const e1x = p[b]! - p[a]!, e1y = p[b + 1]! - p[a + 1]!, e1z = p[b + 2]! - p[a + 2]!;
    const e2x = p[c]! - p[a]!, e2y = p[c + 1]! - p[a + 1]!, e2z = p[c + 2]! - p[a + 2]!;
    const hx = RAY[1] * e2z - RAY[2] * e2y, hy = RAY[2] * e2x - RAY[0] * e2z, hz = RAY[0] * e2y - RAY[1] * e2x;
    const det = e1x * hx + e1y * hy + e1z * hz;
    if (Math.abs(det) < 1e-12) continue;
    const f = 1 / det;
    const sx = q[0] - p[a]!, sy = q[1] - p[a + 1]!, sz = q[2] - p[a + 2]!;
    const u = f * (sx * hx + sy * hy + sz * hz);
    if (u < 0 || u > 1) continue;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    const v = f * (RAY[0] * qx + RAY[1] * qy + RAY[2] * qz);
    if (v < 0 || u + v > 1) continue;
    if (f * (e2x * qx + e2y * qy + e2z * qz) > 0) crossings++;
  }
  return crossings % 2 === 1;
}

/** How many of `inner`'s vertices lie inside `outer`. */
export function verticesInside(inner: PartMesh, outer: PartMesh): number {
  const p = inner.positions;
  let n = 0;
  for (let i = 0; i < p.length; i += 3) if (pointInMesh([p[i]!, p[i + 1]!, p[i + 2]!], outer)) n++;
  return n;
}
