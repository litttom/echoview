/** A 3-vector. In `src/core` it is always in the patient frame (mm) unless a name says otherwise. */
export type Vec3 = readonly [number, number, number];

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const norm = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);

/** Unit vector along `a`; throws on a (near) zero vector. */
export function normalize(a: Vec3, what = 'vector'): Vec3 {
  const n = norm(a);
  if (!(n > 1e-12) || !Number.isFinite(n)) throw new Error(`${what} must be a non-zero finite vector`);
  return scale(a, 1 / n);
}

/**
 * Rotate `v` about the unit `axis` by `deg` degrees, right-hand rule
 * (counter-clockwise when the axis points at the viewer; clockwise when
 * looking along the axis). Rodrigues' formula.
 */
export function rotateAboutAxis(v: Vec3, axis: Vec3, deg: number): Vec3 {
  const t = (deg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const k = axis;
  const kv = cross(k, v);
  const kdv = dot(k, v);
  return [
    v[0] * c + kv[0] * s + k[0] * kdv * (1 - c),
    v[1] * c + kv[1] * s + k[1] * kdv * (1 - c),
    v[2] * c + kv[2] * s + k[2] * kdv * (1 - c),
  ];
}
