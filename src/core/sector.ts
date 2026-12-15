import type { ProbePose } from './probe';
import { add, cross, dot, rotateAboutAxis, scale, sub, type Vec3 } from './vec';

/** Machine settings of the sector (phased-array) image. */
export interface SectorSettings {
  /** Full opening angle, degrees, in (0, 180]. */
  readonly angleDeg: number;
  /** Displayed depth from the apex, mm. */
  readonly depthMm: number;
}

/** Default adult TTE sector: 90° wide, 16 cm deep. */
export const DEFAULT_SECTOR: SectorSettings = Object.freeze({ angleDeg: 90, depthMm: 160 });

/**
 * The scan plane of a pose, as an orthonormal frame in patient space.
 * `lateral` = marker direction, `depth` = beam direction,
 * `normal` = lateral × depth.
 */
export interface ScanPlane {
  readonly origin: Vec3;
  readonly lateral: Vec3;
  readonly depth: Vec3;
  readonly normal: Vec3;
}

/** A point in the scan plane, mm: `lateral` along the marker, `depth` along the beam. */
export interface PlanePoint {
  readonly lateral: number;
  readonly depth: number;
}

export function planeFromPose(pose: ProbePose): ScanPlane {
  return {
    origin: pose.position,
    lateral: pose.marker,
    depth: pose.beam,
    normal: cross(pose.marker, pose.beam),
  };
}

/** Orthogonal projection of a patient-frame point into plane coordinates. */
export function patientToPlane(p: Vec3, plane: ScanPlane): PlanePoint {
  const d = sub(p, plane.origin);
  return { lateral: dot(d, plane.lateral), depth: dot(d, plane.depth) };
}

export function planeToPatient(q: PlanePoint, plane: ScanPlane): Vec3 {
  return add(plane.origin, add(scale(plane.lateral, q.lateral), scale(plane.depth, q.depth)));
}

/** Signed distance (mm) from the plane, positive on the `normal` side. */
export function signedDistanceToPlane(p: Vec3, plane: ScanPlane): number {
  return dot(sub(p, plane.origin), plane.normal);
}

/** Whether a plane point lies in the sector (apex included, edges inclusive). */
export function isInSector(q: PlanePoint, s: SectorSettings): boolean {
  const r = Math.hypot(q.lateral, q.depth);
  if (r > s.depthMm) return false;
  if (r === 0) return true;
  // 0 on the beam, π/2 along the transducer face, > π/2 behind it (never inside)
  const angle = Math.abs(Math.atan2(q.lateral, q.depth));
  return angle <= (s.angleDeg * Math.PI) / 360 + 1e-12;
}

/**
 * Fan outline in patient space for drawing the sector in 3D: the apex, then
 * `segments + 1` points on the far arc from the non-marker edge to the marker
 * edge (a triangle fan around the apex).
 */
export function sectorOutline(pose: ProbePose, s: SectorSettings, segments = 32): Vec3[] {
  const plane = planeFromPose(pose);
  const half = s.angleDeg / 2;
  const pts: Vec3[] = [pose.position];
  for (let i = 0; i <= segments; i++) {
    const deg = -half + (s.angleDeg * i) / segments;
    // rotate the beam in-plane towards the marker by `deg` (towards marker = about -normal)
    const dir = rotateAboutAxis(plane.depth, plane.normal, -deg);
    pts.push(add(pose.position, scale(dir, s.depthMm)));
  }
  return pts;
}
