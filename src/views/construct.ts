/**
 * Helpers that turn anatomical aims into probe poses. Every pose comes out of
 * `poseFromAngles` (plan step A2: presets are never built by hand), so each
 * preset also carries the index-marker rotation the app's controls use.
 */
import { add, cross, dot, normalize, poseFromAngles, scale, sub, type PartMesh, type ProbePose, type Vec3 } from '../core';
import { pointInMesh } from '../anatomy';

/** A pose and the `poseFromAngles` rotation that produced it. */
export interface AimedPose {
  readonly pose: ProbePose;
  /** Index-marker rotation, `poseFromAngles` convention: 0 = towards the head, + = clockwise looking along the beam. Degrees, −180..180. */
  readonly rotationDeg: number;
}

/**
 * Where the anterior chest wall is at (x, z): the first point inside the
 * chest mesh going posteriorly (+y) from in front of the patient, mm.
 */
export function skinPoint(chest: PartMesh, x: number, z: number): Vec3 {
  let lo = -40;
  let hi = NaN;
  for (let y = lo; y < 160; y += 4) {
    if (pointInMesh([x, y, z], chest)) {
      hi = y;
      break;
    }
    lo = y;
  }
  if (Number.isNaN(hi)) throw new Error(`no chest wall at x=${x}, z=${z}`);
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    if (pointInMesh([x, m, z], chest)) hi = m;
    else lo = m;
  }
  return [x, hi, z];
}

/**
 * The chest-wall point at height `z` that lies in the plane through `point`
 * with unit normal `normal`, searching x in [xMin, xMax] (the plane must
 * cross the chest wall once there), mm.
 */
export function skinInPlane(chest: PartMesh, point: Vec3, normal: Vec3, z: number, xMin: number, xMax: number): Vec3 {
  const f = (x: number) => dot(sub(skinPoint(chest, x, z), point), normal);
  let lo = xMin;
  let hi = xMax;
  const flo = f(lo);
  if (flo * f(hi) > 0) throw new Error(`skinInPlane: the plane does not cross the chest wall at z=${z} for x in [${xMin}, ${xMax}]`);
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2;
    if (f(m) * flo > 0) lo = m;
    else hi = m;
  }
  return skinPoint(chest, (lo + hi) / 2, z);
}

/**
 * Where a line leaves the chest: from `inside`, walk along `outwards` until
 * the point is no longer in the chest mesh, mm. The probe sits there.
 */
export function skinAlong(chest: PartMesh, inside: Vec3, outwards: Vec3): Vec3 {
  const d = normalize(outwards);
  if (!pointInMesh(inside, chest)) throw new Error('skinAlong: start point is outside the chest');
  let lo = 0;
  let hi = 0;
  for (let s = 5; s < 400; s += 5) {
    if (!pointInMesh(add(inside, scale(d, s)), chest)) {
      hi = s;
      break;
    }
    lo = s;
  }
  if (hi === 0) throw new Error('skinAlong: never left the chest');
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (pointInMesh(add(inside, scale(d, mid)), chest)) lo = mid;
    else hi = mid;
  }
  return add(inside, scale(d, lo));
}

/**
 * The `poseFromAngles` rotation that turns the marker towards `markerHint`
 * (made perpendicular to the beam), and the pose built from it.
 */
export function aimedPose(position: Vec3, beam: Vec3, markerHint: Vec3): AimedPose {
  const b = normalize(beam, 'beam');
  const m0 = poseFromAngles(position, b, 0).marker;
  const m90 = poseFromAngles(position, b, 90).marker;
  const h = normalize(sub(markerHint, scale(b, dot(markerHint, b))), 'marker hint (perpendicular to the beam)');
  const rotationDeg = (Math.atan2(dot(h, m90), dot(h, m0)) * 180) / Math.PI;
  return { pose: poseFromAngles(position, b, rotationDeg), rotationDeg };
}

/** Unit normal of the plane through three points (right-handed order). */
export function planeNormal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  return normalize(cross(sub(b, a), sub(c, a)), 'plane through three points');
}

/** `v` with its component along unit `n` removed. */
export function inPlane(v: Vec3, n: Vec3): Vec3 {
  return sub(v, scale(n, dot(v, n)));
}

/** Same direction as `v`, flipped if needed so that it has a positive component along `towards`. */
export function orient(v: Vec3, towards: Vec3): Vec3 {
  return dot(v, towards) < 0 ? scale(v, -1) : v;
}
