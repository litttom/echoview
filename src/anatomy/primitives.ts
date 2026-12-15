/**
 * Closed solids for the parametric heart (step A1): bodies of revolution,
 * swept tubes, thin sheets (valve leaflets), crescents (the right ventricle)
 * and hollow shells (the pericardium). All return outward-oriented meshes.
 */
import { add, cross, dot, norm, normalize, scale, sub, type Vec3 } from '../core';
import { basisAround, catmullRom, finishMesh, invert, loft, merge, orientOutward, ringPoint, toPartMesh, type MeshBuilder } from './mesh';
import type { PartMesh } from '../core';

/** A local axis frame: `origin` + t·`axis` + a·`u` + b·`v`. */
export interface AxisFrame {
  readonly origin: Vec3;
  readonly axis: Vec3;
  readonly u: Vec3;
  readonly v: Vec3;
}

export function axisFrame(origin: Vec3, axis: Vec3, uHint: Vec3): AxisFrame {
  const w = normalize(axis);
  const [u, v] = basisAround(w, uHint);
  return { origin, axis: w, u, v };
}

/** The point at axial `t`, offsets `a` along u and `b` along v. */
export function at(f: AxisFrame, t: number, a = 0, b = 0): Vec3 {
  return add(f.origin, add(scale(f.axis, t), add(scale(f.u, a), scale(f.v, b))));
}

/**
 * Body of revolution with an elliptical section: semi-axes `radius(t)` =
 * [along u, along v] for t from `t0` to `t1`. A zero radius at an end gives a
 * pole, otherwise the end is capped flat.
 */
export function revolve(
  f: AxisFrame,
  t0: number,
  t1: number,
  radius: (t: number) => readonly [number, number],
  rings: number,
  segments: number,
  /** Optional off-axis shift of each ring's centre, in (u, v). */
  shift?: (t: number) => readonly [number, number],
): PartMesh {
  return finishMesh(revolveBuilder(f, t0, t1, radius, rings, segments, shift));
}

function revolveBuilder(
  f: AxisFrame,
  t0: number,
  t1: number,
  radius: (t: number) => readonly [number, number],
  rings: number,
  segments: number,
  shift?: (t: number) => readonly [number, number],
): MeshBuilder {
  const out: Vec3[][] = [];
  for (let i = 0; i <= rings; i++) {
    // cosine spacing: denser near the ends, where poles curve fastest
    const s = (1 - Math.cos((Math.PI * i) / rings)) / 2;
    const t = t0 + (t1 - t0) * s;
    const [ra, rb] = radius(t);
    const [sa, sb] = shift ? shift(t) : [0, 0];
    const c = at(f, t, sa, sb);
    if (ra < 1e-3 && rb < 1e-3) {
      out.push([c]);
      continue;
    }
    const ring: Vec3[] = [];
    for (let k = 0; k < segments; k++) ring.push(ringPoint(c, f.u, f.v, ra, rb, (2 * Math.PI * k) / segments));
    out.push(ring);
  }
  return loft(out, { startCap: 'fan', endCap: 'fan' });
}

/** Ellipsoid with semi-axes `r` along (axis, u, v). */
export function ellipsoid(f: AxisFrame, r: readonly [number, number, number], rings: number, segments: number): PartMesh {
  const [rt, ra, rb] = r;
  return revolve(
    f,
    -rt,
    rt,
    (t) => {
      const k = Math.sqrt(Math.max(0, 1 - (t / rt) ** 2));
      return [ra * k, rb * k];
    },
    rings,
    segments,
  );
}

/** A centreline through control points (uniform Catmull-Rom) with parallel-transport frames. */
export interface Centreline {
  readonly points: Vec3[];
  readonly tangents: Vec3[];
  readonly normals: Vec3[];
  readonly binormals: Vec3[];
  /** Curve parameter of each sample, 0..1 (control point i sits at i / (n - 1)). */
  readonly params: number[];
}

export function centreline(ctrl: readonly Vec3[], samples: number, normalHint: Vec3 = [0, 1, 0]): Centreline {
  const points: Vec3[] = [];
  const params: number[] = [];
  for (let i = 0; i <= samples; i++) {
    params.push(i / samples);
    points.push(catmullRom(ctrl, i / samples));
  }
  const tangents = points.map((_, i) => {
    const a = points[Math.max(0, i - 1)]!;
    const b = points[Math.min(points.length - 1, i + 1)]!;
    return normalize(sub(b, a), 'centreline tangent');
  });
  const normals: Vec3[] = [];
  const binormals: Vec3[] = [];
  let [n] = basisAround(tangents[0]!, normalHint);
  for (let i = 0; i < points.length; i++) {
    const t = tangents[i]!;
    n = normalize(sub(n, scale(t, dot(n, t))), 'transported normal');
    normals.push(n);
    binormals.push(cross(t, n));
  }
  return { points, tangents, normals, binormals, params };
}

/**
 * Tube of circular section along a centreline; `radius(p)` by curve
 * parameter p ∈ [0, 1]. Both ends capped flat. `from`/`to` trim the
 * parameter range (a lumen sits a little inside its wall's ends).
 */
export function tube(
  line: Centreline,
  radius: (p: number) => number,
  segments: number,
  from = 0,
  to = 1,
): PartMesh {
  const rings: Vec3[][] = [];
  const idx = line.params.map((p, i) => [p, i] as const).filter(([p]) => p >= from - 1e-9 && p <= to + 1e-9);
  const ps = [from, ...idx.map(([p]) => p).filter((p) => p > from + 1e-6 && p < to - 1e-6), to];
  for (const p of ps) {
    const { c, n, b } = lineFrame(line, p);
    const r = radius(p);
    const ring: Vec3[] = [];
    for (let k = 0; k < segments; k++) ring.push(ringPoint(c, n, b, r, r, (2 * Math.PI * k) / segments));
    rings.push(ring);
  }
  return finishMesh(loft(rings, { startCap: 'fan', endCap: 'fan' }));
}

/** Centre, tangent and the radius-plane basis of a centreline at parameter p. */
export function lineFrame(line: Centreline, p: number): { c: Vec3; t: Vec3; n: Vec3; b: Vec3 } {
  const ps = line.params;
  let i = 0;
  while (i + 1 < ps.length - 1 && ps[i + 1]! < p) i++;
  const k = (p - ps[i]!) / (ps[i + 1]! - ps[i]!);
  const lerp = (a: Vec3, b: Vec3) => add(a, scale(sub(b, a), k));
  const t = normalize(lerp(line.tangents[i]!, line.tangents[i + 1]!));
  const n0 = lerp(line.normals[i]!, line.normals[i + 1]!);
  const n = normalize(sub(n0, scale(t, dot(n0, t))));
  return { c: lerp(line.points[i]!, line.points[i + 1]!), t, n, b: cross(t, n) };
}

/**
 * A thin closed sheet of thickness `thick` around the surface
 * `surface(u, v)`, u, v ∈ [0, 1]: two offset copies joined along all four
 * edges (a slab). Used for valve leaflets and septal plates.
 */
export function sheet(surface: (u: number, v: number) => Vec3, nu: number, nv: number, thick: number): PartMesh {
  const h = 1e-3;
  const normalAt = (u: number, v: number): Vec3 => {
    const du = sub(surface(Math.min(1, u + h), v), surface(Math.max(0, u - h), v));
    const dv = sub(surface(u, Math.min(1, v + h)), surface(u, Math.max(0, v - h)));
    const n = cross(du, dv);
    return norm(n) < 1e-12 ? [0, 0, 1] : normalize(n);
  };
  const rings: Vec3[][] = [];
  for (let i = 0; i <= nu; i++) {
    const u = i / nu;
    const top: Vec3[] = [];
    const bottom: Vec3[] = [];
    for (let j = 0; j <= nv; j++) {
      const v = j / nv;
      const p = surface(u, v);
      const n = normalAt(u, v);
      top.push(add(p, scale(n, thick / 2)));
      bottom.push(add(p, scale(n, -thick / 2)));
    }
    rings.push([...top, ...bottom.reverse()]);
  }
  return finishMesh(loft(rings, { startCap: 'strip', endCap: 'strip' }));
}

/**
 * A crescent wrapped round an axis (the right ventricle round the left):
 * at each axial t, the region between the arc of radius `inner(t)` and the
 * bulge `inner(t) + depth(t)·cos(πθ/2φ)^0.6`, for θ ∈ [−φ(t), φ(t)] about
 * the frame's u direction. Tips shared, ends capped by strips.
 */
export function crescent(
  f: AxisFrame,
  t0: number,
  t1: number,
  inner: (t: number) => number,
  depth: (t: number) => number,
  halfAngle: (t: number) => number,
  /** Extra outward offset of the bulge and inward offset of the inner arc (a wall around a cavity). */
  pad: number,
  rings: number,
  arcPoints: number,
  /** Rotation of the crescent's centre about the axis, radians from u towards v. */
  centreAngle = 0,
): PartMesh {
  const out: Vec3[][] = [];
  for (let i = 0; i <= rings; i++) {
    const t = t0 + ((t1 - t0) * i) / rings;
    const ri = inner(t) - pad;
    const phi = halfAngle(t);
    const d = depth(t) + 2 * pad;
    const c = at(f, t);
    const outer: Vec3[] = [];
    const inn: Vec3[] = [];
    for (let k = 0; k <= arcPoints; k++) {
      const th = -phi + (2 * phi * k) / arcPoints;
      const bump = Math.pow(Math.max(0, Math.cos((Math.PI / 2) * (th / phi))), 0.6);
      const ro = k === 0 || k === arcPoints ? ri : ri + d * bump;
      const a = th + centreAngle;
      outer.push(ringPoint(c, f.u, f.v, ro, ro, a));
      inn.push(ringPoint(c, f.u, f.v, ri, ri, a));
    }
    // ring: outer o0..on, then inner i(n-1)..i1 (tips shared)
    const ring = [...outer, ...inn.slice(1, arcPoints).reverse()];
    out.push(ring);
  }
  return finishMesh(loft(out, { startCap: 'strip', endCap: 'strip', sharedTips: true }));
}

/**
 * A star-shaped closed surface round `f.origin`: radius `r(dir)` in every
 * direction, polar angle measured from `f.axis`.
 */
export function starSurface(f: AxisFrame, r: (dir: Vec3) => number, rings: number, segments: number): MeshBuilder {
  const out: Vec3[][] = [];
  for (let i = 0; i <= rings; i++) {
    const pol = (Math.PI * i) / rings;
    if (i === 0 || i === rings) {
      const d = scale(f.axis, i === 0 ? 1 : -1);
      out.push([add(f.origin, scale(d, r(d)))]);
      continue;
    }
    const ring: Vec3[] = [];
    for (let k = 0; k < segments; k++) {
      const az = (2 * Math.PI * k) / segments;
      const d = add(scale(f.axis, Math.cos(pol)), add(scale(f.u, Math.sin(pol) * Math.cos(az)), scale(f.v, Math.sin(pol) * Math.sin(az))));
      ring.push(add(f.origin, scale(d, r(d))));
    }
    out.push(ring);
  }
  return loft(out, { startCap: 'none', endCap: 'none' });
}

/** Hollow shell: the region between two nested star surfaces (outer − inner). */
export function hollowStar(f: AxisFrame, outer: (d: Vec3) => number, thickness: number, rings: number, segments: number): PartMesh {
  const o = starSurface(f, outer, rings, segments);
  const i = starSurface(f, (d) => outer(d) - thickness, rings, segments);
  orientOutward(o);
  orientOutward(i);
  return toPartMesh(merge(o, invert(i)));
}
