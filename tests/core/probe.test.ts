import { describe, expect, it } from 'vitest';
import { AXES, dot, makePose, poseFromAngles, rockPose, rotatePose, tiltPose, type Vec3 } from '../../src/core';
import { expectVec } from './helpers';

const S = Math.SQRT1_2;
const apex: Vec3 = [10, -5, 40];

describe('ProbePose', () => {
  it('makePose normalises the beam and makes the marker perpendicular to it', () => {
    const p = makePose(apex, [0, 2, 0], [0, 1, 1]);
    expectVec(p.position, apex);
    expectVec(p.beam, [0, 1, 0]);
    expectVec(p.marker, [0, 0, 1]);
  });

  it('makePose rejects a zero beam or a marker parallel to the beam', () => {
    expect(() => makePose(apex, [0, 0, 0], [0, 0, 1])).toThrow();
    expect(() => makePose(apex, [0, 1, 0], [0, 3, 0])).toThrow();
  });
});

describe('poseFromAngles (marker rotation from the superior reference)', () => {
  it('rotation 0 puts the marker towards the head', () => {
    const p = poseFromAngles(apex, AXES.posterior, 0);
    expectVec(p.marker, AXES.superior);
  });

  it('positive rotation is clockwise as seen looking along the beam: +90 turns head to patient left', () => {
    expectVec(poseFromAngles(apex, AXES.posterior, 90).marker, AXES.left);
    expectVec(poseFromAngles(apex, AXES.posterior, -90).marker, AXES.right);
  });

  it('-60 points the marker to the right shoulder (PLAX-like)', () => {
    expectVec(poseFromAngles(apex, AXES.posterior, -60).marker, [-Math.sin(Math.PI / 3), 0, 0.5]);
  });

  it('projects the superior reference onto the plane across an oblique beam', () => {
    const p = poseFromAngles(apex, [0, 1, -1], 0);
    expectVec(p.beam, [0, S, -S]);
    expectVec(p.marker, [0, S, S]);
    expect(dot(p.beam, p.marker)).toBeCloseTo(0, 9);
  });

  it('refuses a beam along the head-foot axis (no reference), asking for an explicit marker', () => {
    expect(() => poseFromAngles(apex, AXES.inferior, 0)).toThrow(/marker/);
  });
});

describe('probe manoeuvres keep the apex fixed', () => {
  const base = makePose(apex, AXES.posterior, AXES.superior); // normal = right

  it('rotatePose turns the marker about the beam (clockwise looking along the beam)', () => {
    const p = rotatePose(base, 90);
    expectVec(p.position, apex);
    expectVec(p.beam, AXES.posterior);
    expectVec(p.marker, AXES.left);
  });

  it('tiltPose fans the plane: positive tips the beam towards the plane normal, marker fixed', () => {
    const p = tiltPose(base, 90);
    expectVec(p.position, apex);
    expectVec(p.marker, AXES.superior);
    expectVec(p.beam, AXES.right);
  });

  it('rockPose angles within the plane: positive tips the beam towards the marker side', () => {
    const p = rockPose(base, 90);
    expectVec(p.position, apex);
    expectVec(p.beam, AXES.superior);
    expectVec(p.marker, AXES.anterior);
  });
});
