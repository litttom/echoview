import type { Vec3 } from './vec';

/**
 * The one patient frame every EchoView module uses (plan §4 decision 1).
 *
 * DICOM "LPS": +x towards the patient's Left, +y Posterior, +z Superior
 * (head). Right-handed: left × posterior = superior. Units: millimetres.
 * The patient is supine-agnostic: the frame is anatomical, not gravitational.
 */
export const PATIENT_FRAME = {
  name: 'LPS',
  handedness: 'right',
  units: 'mm',
  axes: { x: 'patient left', y: 'posterior', z: 'superior (head)' },
  origin:
    'On the midline (x = 0), on the anterior skin surface over the sternum (y = 0), ' +
    'at the level of the xiphisternal junction (z = 0). The heart lies mostly at y > 0, z > 0; ' +
    'probe positions on the anterior chest have y close to 0.',
} as const;

/** Anatomical unit directions in the patient frame. */
export const AXES = {
  left: [1, 0, 0],
  right: [-1, 0, 0],
  posterior: [0, 1, 0],
  anterior: [0, -1, 0],
  superior: [0, 0, 1],
  inferior: [0, 0, -1],
} as const satisfies Record<string, Vec3>;

/**
 * Three.js scene units per millimetre is 1 / MM_PER_THREE_UNIT.
 * One Three.js unit is one millimetre: no scaling, but go through
 * `patientToThree` so the choice stays in one place.
 */
export const MM_PER_THREE_UNIT = 1;

/**
 * Patient (LPS, mm) to Three.js world (right-handed, +Y up, a camera on +Z
 * looking towards -Z): X = patient left, Y = superior, Z = anterior. A viewer
 * on +Z faces the patient's front, so the patient's left is on the viewer's
 * right, as in a frontal anatomy picture. A proper rotation (no mirror).
 */
export function patientToThree(p: Vec3): Vec3 {
  const k = 1 / MM_PER_THREE_UNIT;
  return [p[0] * k, p[2] * k, -p[1] * k];
}

/** Inverse of `patientToThree`. */
export function threeToPatient(t: Vec3): Vec3 {
  const k = MM_PER_THREE_UNIT;
  return [t[0] * k, -t[2] * k, t[1] * k];
}

const K = 1 / MM_PER_THREE_UNIT;
/**
 * `patientToThree` as a column-major 4x4 (for `new Matrix4().fromArray(...)`):
 * put patient-frame geometry under a group with this matrix.
 */
export const PATIENT_TO_THREE_MATRIX: readonly number[] = Object.freeze([
  K, 0, 0, 0, // column 0: image of patient +x
  0, 0, -K, 0, // column 1: image of patient +y
  0, K, 0, 0, // column 2: image of patient +z
  0, 0, 0, 1,
]);
