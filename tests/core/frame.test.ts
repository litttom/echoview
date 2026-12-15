import { describe, expect, it } from 'vitest';
import {
  AXES,
  MM_PER_THREE_UNIT,
  PATIENT_FRAME,
  PATIENT_TO_THREE_MATRIX,
  cross,
  patientToThree,
  threeToPatient,
  type Vec3,
} from '../../src/core';
import { expectVec } from './helpers';

describe('patient frame (LPS, right-handed, mm)', () => {
  it('is named, in millimetres, with a stated origin', () => {
    expect(PATIENT_FRAME.name).toBe('LPS');
    expect(PATIENT_FRAME.units).toBe('mm');
    expect(PATIENT_FRAME.handedness).toBe('right');
    expect(PATIENT_FRAME.origin.length).toBeGreaterThan(20);
  });

  it('has +x = patient left, +y = posterior, +z = superior', () => {
    expectVec(AXES.left, [1, 0, 0]);
    expectVec(AXES.posterior, [0, 1, 0]);
    expectVec(AXES.superior, [0, 0, 1]);
    expectVec(AXES.right, [-1, 0, 0]);
    expectVec(AXES.anterior, [0, -1, 0]);
    expectVec(AXES.inferior, [0, 0, -1]);
  });

  it('is right-handed: left x posterior = superior', () => {
    expectVec(cross(AXES.left, AXES.posterior), AXES.superior);
    expectVec(cross(AXES.posterior, AXES.superior), AXES.left);
    expectVec(cross(AXES.superior, AXES.left), AXES.posterior);
  });
});

describe('conversion to Three.js space', () => {
  it('maps superior to +Y (up), anterior to +Z (towards a viewer facing the patient), left to +X', () => {
    expectVec(patientToThree(AXES.superior), [0, 1, 0]);
    expectVec(patientToThree(AXES.anterior), [0, 0, 1]);
    expectVec(patientToThree(AXES.left), [1, 0, 0]);
  });

  it('applies the stated unit scale', () => {
    expectVec(patientToThree([10, 20, 30]), [10 / MM_PER_THREE_UNIT, 30 / MM_PER_THREE_UNIT, -20 / MM_PER_THREE_UNIT]);
  });

  it('is a proper rotation (keeps handedness) and round-trips', () => {
    const a: Vec3 = [3, -1, 2];
    const b: Vec3 = [-0.5, 4, 1.5];
    expectVec(cross(patientToThree(a), patientToThree(b)), patientToThree(cross(a, b)).map((c) => c / MM_PER_THREE_UNIT) as unknown as Vec3);
    expectVec(threeToPatient(patientToThree(a)), a);
    expectVec(threeToPatient(patientToThree(b)), b);
  });

  it('exposes the same map as a column-major 4x4 matrix (Matrix4.fromArray)', () => {
    const m = PATIENT_TO_THREE_MATRIX;
    expect(m).toHaveLength(16);
    const p: Vec3 = [7, -3, 11];
    const out: Vec3 = [
      m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!,
      m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!,
      m[2]! * p[0] + m[6]! * p[1] + m[10]! * p[2] + m[14]!,
    ];
    expectVec(out, patientToThree(p));
    expect(m[15]).toBe(1);
    // determinant of the upper 3x3 is positive (no mirror)
    const det =
      m[0]! * (m[5]! * m[10]! - m[9]! * m[6]!) -
      m[4]! * (m[1]! * m[10]! - m[9]! * m[2]!) +
      m[8]! * (m[1]! * m[6]! - m[5]! * m[2]!);
    expect(det).toBeGreaterThan(0);
  });
});
