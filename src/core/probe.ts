import { AXES } from './frame';
import { cross, dot, normalize, rotateAboutAxis, scale, sub, type Vec3 } from './vec';

/**
 * Where the transducer is and how it is held, in the patient frame.
 *
 * - `position`: the transducer face on the skin, mm. It is the sector apex.
 * - `beam`: unit vector of the sector's centre line, into the body.
 * - `marker`: unit vector perpendicular to `beam`, in the scan plane, pointing
 *   to the side of the transducer's index marker (orientation notch). That
 *   side is drawn on the screen's right (see `planeToScreen`).
 *
 * The scan plane is spanned by `beam` and `marker`; its normal is
 * `marker × beam` (see `planeFromPose`). Construct with `makePose` or
 * `poseFromAngles`, change with `rotatePose` / `tiltPose` / `rockPose`.
 * Sector angle and depth are machine settings, kept apart in `SectorSettings`.
 */
export interface ProbePose {
  readonly position: Vec3;
  readonly beam: Vec3;
  readonly marker: Vec3;
}

/**
 * Build a pose; normalises `beam` and removes from `marker` its component
 * along the beam. Throws if either is zero or the marker is parallel to the beam.
 */
export function makePose(position: Vec3, beam: Vec3, marker: Vec3): ProbePose {
  const b = normalize(beam, 'beam');
  const m = normalize(sub(marker, scale(b, dot(marker, b))), 'marker (perpendicular to the beam)');
  return { position: [...position], beam: b, marker: m };
}

/**
 * Pose from a beam direction and an index-marker rotation, for presets.
 *
 * Rotation 0: the marker points as close to the patient's head as the beam
 * allows (superior, projected onto the plane perpendicular to the beam).
 * Positive degrees turn the marker clockwise as seen looking along the beam
 * into the patient (right-hand rule about the beam). With the beam straight
 * posterior: 0 = head, +90 = patient left, -90 = patient right, -60 = right
 * shoulder. Throws when the beam is within ~2.6° of the head-foot axis
 * (no usable reference): use `makePose` with an explicit marker there.
 */
export function poseFromAngles(position: Vec3, beam: Vec3, rotationDeg: number): ProbePose {
  const b = normalize(beam, 'beam');
  if (Math.abs(dot(b, AXES.superior)) > 0.999) {
    throw new Error('beam is along the head-foot axis: give the marker explicitly with makePose');
  }
  const ref = normalize(sub(AXES.superior, scale(b, dot(AXES.superior, b))));
  return makePose(position, b, rotateAboutAxis(ref, b, rotationDeg));
}

/** Rotate the transducer about its beam: positive = marker clockwise looking along the beam. */
export function rotatePose(pose: ProbePose, deg: number): ProbePose {
  return makePose(pose.position, pose.beam, rotateAboutAxis(pose.marker, pose.beam, deg));
}

/**
 * Tilt (fan) the scan plane through itself about the marker axis:
 * positive tips the beam towards the plane normal (`marker × beam`). Marker unchanged.
 */
export function tiltPose(pose: ProbePose, deg: number): ProbePose {
  return makePose(pose.position, rotateAboutAxis(pose.beam, pose.marker, deg), pose.marker);
}

/**
 * Rock (angle) within the scan plane about its normal: positive tips the beam
 * towards the marker side. The plane itself is unchanged.
 */
export function rockPose(pose: ProbePose, deg: number): ProbePose {
  const n = cross(pose.marker, pose.beam);
  return makePose(
    pose.position,
    rotateAboutAxis(pose.beam, n, -deg),
    rotateAboutAxis(pose.marker, n, -deg),
  );
}
