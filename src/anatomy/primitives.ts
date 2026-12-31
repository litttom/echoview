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
export function sheet(surface: (u: number, v: number) => Vec3, nu: number, nv: number, thick: number, finish: (m: MeshBuilder) => PartMesh = finishMesh): PartMesh {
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
  return finish(loft(rings, { startCap: 'strip', endCap: 'strip' }));
}

/** Offset of a ring's centre from the frame's axis, in (u, v), mm. */
export type RingCentre = (t: number) => readonly [number, number];

/**
 * A closed solid lofted through polar rings: at each axial t of `ts` the ring
 * `radius(t, θ)` (θ from u towards v) round `centre(t)`. Rings must be
 * star-shaped about their centre; a ring of near-zero radius becomes a pole,
 * otherwise the ends are capped flat.
 */
export function ringSolid(f: AxisFrame, ts: readonly number[], centre: RingCentre, radius: (t: number, th: number) => number, segments: number): PartMesh {
  const rings = ts.map((t) => {
    const [a, b] = centre(t);
    const c = at(f, t, a, b);
    const rs = Array.from({ length: segments }, (_, k) => radius(t, (2 * Math.PI * k) / segments));
    if (Math.max(...rs) < 1e-3) return [c];
    return rs.map((r, k) => ringPoint(c, f.u, f.v, r, r, (2 * Math.PI * k) / segments));
  });
  return finishMesh(loft(rings, { startCap: 'fan', endCap: 'fan' }));
}

/**
 * A slab between two surfaces round an axis (the interventricular septum):
 * at each axial t of `ts`, the region from `inner(t, θ)` to `outer(t, θ)` for
 * θ in `range(t)`.
 */
export function shellSector(
  f: AxisFrame,
  ts: readonly number[],
  centre: RingCentre,
  inner: (t: number, th: number) => number,
  outer: (t: number, th: number) => number,
  range: (t: number) => readonly [number, number],
  arcPoints: number,
): PartMesh {
  const rings = ts.map((t) => {
    const [a, b] = centre(t);
    const c = at(f, t, a, b);
    const [th0, th1] = range(t);
    const arc = (r: (t: number, th: number) => number) =>
      Array.from({ length: arcPoints + 1 }, (_, k) => {
        const th = th0 + ((th1 - th0) * k) / arcPoints;
        return ringPoint(c, f.u, f.v, r(t, th), r(t, th), th);
      });
    return [...arc(outer), ...arc(inner).reverse()];
  });
  return finishMesh(loft(rings, { startCap: 'strip', endCap: 'strip' }));
}

/**
 * A crescent wrapped round a body (the right ventricle round the left): at
 * each axial t of `ts`, the region between the body's surface `inner(t, θ)`
 * and a bulge `depth(t)` deep in the middle that thins smoothly to nothing at
 * both ends of `range(t)`. The tips are shared; the ends are capped by strips.
 */
export function crescent(
  f: AxisFrame,
  ts: readonly number[],
  centre: RingCentre,
  inner: (t: number, th: number) => number,
  depth: (t: number) => number,
  range: (t: number) => readonly [number, number],
  arcPoints: number,
): PartMesh {
  const rings = ts.map((t) => {
    const [a, b] = centre(t);
    const c = at(f, t, a, b);
    const [th0, th1] = range(t);
    const outer: Vec3[] = [];
    const inn: Vec3[] = [];
    for (let k = 0; k <= arcPoints; k++) {
      // points closer together near the tips, where the bulge curves fastest
      const x = -Math.cos((Math.PI * k) / arcPoints); // −1..1
      const th = (th0 + th1) / 2 + ((th1 - th0) / 2) * x;
      const ri = inner(t, th);
      const ro = k === 0 || k === arcPoints ? ri : ri + depth(t) * Math.pow(Math.cos((Math.PI / 2) * x), 0.7);
      outer.push(ringPoint(c, f.u, f.v, ro, ro, th));
      inn.push(ringPoint(c, f.u, f.v, ri, ri, th));
    }
    // ring: outer o0..on, then inner i(n-1)..i1 (tips shared)
    return [...outer, ...inn.slice(1, arcPoints).reverse()];
  });
  return finishMesh(loft(rings, { startCap: 'strip', endCap: 'strip', sharedTips: true }));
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
