import { describe, expect, it } from 'vitest';
import { Vector3, type BufferAttribute, type MeshLambertMaterial, type Object3D } from 'three';
import {
  DEFAULT_SECTOR,
  add,
  dot,
  makePose,
  patientToThree,
  rotatePose,
  scale,
  sectorOutline,
  tiltPose,
  type ProbePose,
  type Vec3,
} from '../../src/core';
import { SCENE_TRIANGLE_BUDGET, buildHeartModel, pointInMesh } from '../../src/anatomy';
import {
  DEMO_POSE,
  FAN_SEGMENTS,
  PROBE_SIZE,
  createSceneContent,
  drawables,
  visibleTriangles,
} from '../../src/scene';

const parts = buildHeartModel();
const DRAW_CALL_BUDGET = 60;

/** World (Three.js) position of a local point, after the update the renderer does each frame. */
function worldOf(obj: Object3D, p: Vec3): Vec3 {
  let root = obj;
  while (root.parent) root = root.parent;
  root.updateMatrixWorld();
  const v = obj.localToWorld(new Vector3(...p));
  return [v.x, v.y, v.z];
}

function expectClose(a: Vec3, b: Vec3, tol = 1e-3): void {
  for (let i = 0; i < 3; i++) expect(a[i]).toBeCloseTo(b[i]!, -Math.log10(tol));
}

function fanPoints(c: ReturnType<typeof createSceneContent>): Vec3[] {
  const attr = c.fan.geometry.getAttribute('position') as BufferAttribute;
  const out: Vec3[] = [];
  for (let i = 0; i < attr.count; i++) out.push([attr.getX(i), attr.getY(i), attr.getZ(i)]);
  return out;
}

describe('fan follows the probe pose', () => {
  const content = createSceneContent(parts, DEMO_POSE);

  const check = (pose: ProbePose, sector = DEFAULT_SECTOR): void => {
    const expected = sectorOutline(pose, sector, FAN_SEGMENTS);
    const got = fanPoints(content);
    expect(got).toHaveLength(expected.length);
    got.forEach((p, i) => expectClose(p, expected[i]!, 1e-3));
    // and in Three.js space through the patient group, the one conversion
    expectClose(worldOf(content.fan, got[0]!), patientToThree(pose.position), 1e-3);
    expectClose(worldOf(content.fan, got[got.length - 1]!), patientToThree(expected[expected.length - 1]!), 1e-3);
  };

  it('matches src/core sectorOutline at the start pose', () => check(DEMO_POSE));

  it('moves with rotation, tilt, a new position and new sector settings', () => {
    const poses = [
      rotatePose(DEMO_POSE, 90),
      tiltPose(DEMO_POSE, -25),
      makePose([-20, 5, -10], [0.2, 1, 0.3], [0, 0, 1]),
    ];
    for (const p of poses) {
      content.setPose(p);
      check(p);
      expect(content.pose()).toBe(p);
    }
    const narrow = { angleDeg: 60, depthMm: 120 };
    content.setPose(DEMO_POSE, narrow);
    check(DEMO_POSE, narrow);
    // the sector setting sticks when only the pose changes
    content.setPose(rotatePose(DEMO_POSE, 10));
    check(rotatePose(DEMO_POSE, 10), narrow);
    expect(content.sector()).toEqual(narrow);
  });

  it('draws one triangle per segment around the apex and an outline on the same points', () => {
    const idx = content.fan.geometry.getIndex()!;
    expect(idx.count / 3).toBe(FAN_SEGMENTS);
    for (let t = 0; t < idx.count; t += 3) expect(idx.getX(t)).toBe(0);
    expect(content.fanOutline.geometry.getAttribute('position')).toBe(content.fan.geometry.getAttribute('position'));
    expect(content.fan.material).toMatchObject({ transparent: true, depthWrite: false });
  });
});

describe('probe glyph', () => {
  const content = createSceneContent(parts, DEMO_POSE);

  it.each([
    ['start pose', DEMO_POSE],
    ['rotated', rotatePose(DEMO_POSE, 135)],
    ['tilted', tiltPose(DEMO_POSE, 30)],
  ] as const)('sits at the apex with its marker on the marker side (%s)', (_name, pose) => {
    content.setPose(pose);
    // local origin is the transducer face = sector apex
    expectClose(worldOf(content.probe, [0, 0, 0]), patientToThree(pose.position));
    // local +y points out of the body (against the beam), local +x to the marker
    expectClose(worldOf(content.probe, [0, 10, 0]), patientToThree(add(pose.position, scale(pose.beam, -10))));
    expectClose(worldOf(content.probe, [10, 0, 0]), patientToThree(add(pose.position, scale(pose.marker, 10))));
    // a proper rotation, no mirror
    expect(content.probe.matrix.determinant()).toBeCloseTo(1, 6);

    // the index marker lies beyond the body's marker-side face, near the transducer face
    const g = content.marker.geometry;
    g.computeBoundingBox();
    const c = g.boundingBox!.getCenter(new Vector3());
    const world = worldOf(content.marker, [c.x, c.y, c.z]);
    const rel = (() => {
      const apex = patientToThree(pose.position);
      return [world[0] - apex[0], world[1] - apex[1], world[2] - apex[2]] as Vec3;
    })();
    expect(dot(rel, patientToThree(pose.marker))).toBeGreaterThan(PROBE_SIZE.width / 2);
    expect(-dot(rel, patientToThree(pose.beam))).toBeGreaterThan(0);
    expect(-dot(rel, patientToThree(pose.beam))).toBeLessThan(PROBE_SIZE.length / 4);
  });

  it('starts on the chest skin, beam into the body', () => {
    const chest = parts.find((p) => p.id === 'chest')!;
    expect(pointInMesh(add(DEMO_POSE.position, scale(DEMO_POSE.beam, 2)), chest.mesh)).toBe(true);
    expect(pointInMesh(add(DEMO_POSE.position, scale(DEMO_POSE.beam, -2)), chest.mesh)).toBe(false);
  });
});

describe('scene budget (plan §2)', () => {
  const content = createSceneContent(parts, DEMO_POSE);

  it(`draws at most ${DRAW_CALL_BUDGET} objects and ${SCENE_TRIANGLE_BUDGET} triangles`, () => {
    const d = drawables(content.scene);
    expect(d.length).toBeLessThanOrEqual(DRAW_CALL_BUDGET);
    expect(visibleTriangles(content.scene)).toBeLessThanOrEqual(SCENE_TRIANGLE_BUDGET);
  });

  it('has one mesh per anatomy part under the patient group, with the part colour', () => {
    expect(content.parts.size).toBe(parts.length);
    for (const part of parts) {
      const m = content.parts.get(part.id)!;
      expect(m.parent).toBe(content.patient);
      expect((m.material as MeshLambertMaterial).color.getHexString()).toBe(part.colour.slice(1).toLowerCase());
    }
  });

  it('hides only blood pools, which sit inside opaque walls', () => {
    for (const part of parts) expect(content.parts.get(part.id)!.visible).toBe(part.kind !== 'blood');
  });
});
