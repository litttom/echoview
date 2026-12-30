import { describe, expect, it } from 'vitest';
import { add, cross, dot, norm, normalize, rotatePose, scale, sub, type ProbePose, type Vec3 } from '../../src/core';
import { buildHeartModel } from '../../src/anatomy';
import { createSkin, ProbeControlModel } from '../../src/controls';
import type { SceneCamera } from '../../src/scene';
import { viewPreset, viewPresets, VIEW_IDS } from '../../src/views';
import { SCENE_DRAGS, TOUCH_RADIUS_PX } from '../../src/app/gestures';
import {
  HANDLE_RADIUS_PX,
  layoutProbe,
  leanFor,
  markerAngle,
  skinUnder,
  targetAt,
  turnBetween,
  turnSense,
  type Rect,
} from '../../src/app/probe-touch';

// H1: what a touch in the 3D view lands on and what a drag from there asks of the controls.
const presets = viewPresets();
const skin = createSkin(buildHeartModel().find((p) => p.id === 'chest')!.mesh);
const SIZE = { width: 390, height: 453 };

/** A pinhole camera like the scene's (40° high, looking at the heart from `azimuth`, radians). */
function cameraFrom(azimuth: number, elevation = 0.15, distance = 620): SceneCamera {
  const target: Vec3 = [15, 70, 60];
  const back = normalize([
    Math.cos(elevation) * Math.sin(azimuth), -Math.cos(elevation) * Math.cos(azimuth), Math.sin(elevation),
  ]);
  const right = normalize(cross([0, 0, 1], back));
  const up = cross(back, right);
  const eye = add(target, scale(back, distance));
  const f = SIZE.height / 2 / Math.tan((20 * Math.PI) / 180);
  return {
    ...SIZE, right, up, back,
    project(p) {
      const d = sub(p, eye);
      const k = f / -dot(d, back);
      return { x: SIZE.width / 2 + k * dot(d, right), y: SIZE.height / 2 - k * dot(d, up) };
    },
    ray(x, y) {
      const d = add(add(scale(right, x - SIZE.width / 2), scale(up, SIZE.height / 2 - y)), scale(back, -f));
      return { origin: eye, direction: normalize(d) };
    },
  };
}
const front = cameraFrom(0.35);
/** What covers the scene at 390 px: the echo inset and the two buttons. */
const covers: Rect[] = [
  { x0: 242, y0: 60, x1: 382, y1: 200 },
  { x0: 8, y0: 8, x1: 76, y1: 52 },
  { x0: 285, y0: 8, x1: 382, y1: 52 },
];
const apart = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

describe('what a touch is on', () => {
  it('every movement has its own target, at least 44 px across; the rest orbits', () => {
    expect(SCENE_DRAGS).toEqual({ probe: 'slide', turn: 'turn', tilt: 'tilt', elsewhere: 'orbit' });
    expect(2 * TOUCH_RADIUS_PX).toBeGreaterThanOrEqual(44);
  });

  it('at every standard view and turn both handles are in view, uncovered, and apart from each other and the probe', () => {
    for (const id of VIEW_IDS) {
      for (let turn = 0; turn < 360; turn += 15) {
        const l = layoutProbe(rotatePose(viewPreset(id).pose, turn), front, covers);
        const what = `${id} turned ${turn}°`;
        for (const h of [l.turn, l.tilt]) {
          expect(h, what).not.toBeNull();
          expect(apart(h!, l.face), what).toBeCloseTo(HANDLE_RADIUS_PX, 6);
          expect(h!.x >= 24 && h!.x <= SIZE.width - 24 && h!.y >= 24 && h!.y <= SIZE.height - 24, what).toBe(true);
          for (const c of covers) {
            expect(h!.x > c.x0 - 24 && h!.x < c.x1 + 24 && h!.y > c.y0 - 24 && h!.y < c.y1 + 24, what).toBe(false);
          }
        }
        expect(apart(l.turn!, l.tilt!), what).toBeGreaterThanOrEqual(44);
        expect([l.turn!, l.tilt!, l.face].map((p) => targetAt(p, l)), what).toEqual(['turn', 'tilt', 'probe']);
      }
    }
  });

  it('the probe can be grabbed along its handle; away from it the scene is orbited', () => {
    const l = layoutProbe(viewPreset('subcostal-4c').pose, front);
    const middle = { x: (l.face.x + l.tail.x) / 2, y: (l.face.y + l.tail.y) / 2 };
    expect(apart(l.face, l.tail)).toBeGreaterThan(30);
    expect(targetAt(middle, l)).toBe('probe');
    expect(targetAt({ x: l.face.x, y: l.face.y - 130 }, l)).toBe('elsewhere');
  });
});

describe('what a drag asks for', () => {
  const angle = (a: Vec3, b: Vec3): number => Math.atan2(norm(cross(a, b)), dot(a, b)) * (180 / Math.PI);
  const views = [0.35, -1.2, 1.4, Math.PI];

  it('the Turn handle goes round with the marker, degree for degree, from any side', () => {
    for (const az of views) {
      const cam = cameraFrom(az);
      for (const id of VIEW_IDS) {
        const pose = viewPreset(id).pose;
        const by = 30 * turnSense(pose, cam);
        const moved = markerAngle(rotatePose(pose, by), cam) - markerAngle(pose, cam);
        expect((((moved - 30) % 360) + 540) % 360 - 180, `${id} from ${az}`).toBeCloseTo(0, 6);
      }
    }
  });

  it('the angle of a finger going round is signed, and nothing near the centre', () => {
    const c = { x: 100, y: 100 };
    expect(turnBetween(c, { x: 100, y: 40 }, { x: 160, y: 100 })).toBeCloseTo(90, 9);
    expect(turnBetween(c, { x: 40, y: 101 }, { x: 40, y: 99 })).toBeCloseTo(1.9, 1);
    expect(turnBetween(c, { x: 105, y: 100 }, { x: 160, y: 100 })).toBe(0);
  });

  it("leaning moves the probe's tail with the finger, from any side", () => {
    for (const az of views) {
      const cam = cameraFrom(az);
      for (const id of ['plax', 'a4c', 'subcostal-4c'] as const) {
        for (const [dx, dy] of [[4, 0], [0, 4], [-4, 0], [0, -4]] as const) {
          const m = new ProbeControlModel(presets, id, skin);
          const tail = (p: ProbePose) => cam.project(add(p.position, scale(p.beam, -60)));
          const a = tail(m.pose());
          m.leanBy(leanFor(m.pose(), cam, dx, dy));
          const b = tail(m.pose());
          expect((b.x - a.x) * dx + (b.y - a.y) * dy, `${id} from ${az}: ${dx},${dy}`).toBeGreaterThanOrEqual(-0.1);
          expect(angle(viewPreset(id).pose.beam, m.pose().beam)).toBeLessThan(5);
        }
      }
    }
  });

  it('the probe goes to the skin under the finger; beside the chest it stops at the outline', () => {
    const from = front.project(viewPreset('plax').pose.position);
    const to = { x: from.x + 40, y: from.y + 60 };
    const p = skinUnder(front, skin, to, from, 'near')!;
    expect(apart(front.project(p), to)).toBeLessThan(1e-6);
    expect(norm(sub(skin.at(p), p))).toBeLessThan(1e-6);
    const out = skinUnder(front, skin, { x: from.x + 900, y: from.y }, from, 'near')!;
    const edge = front.project(out);
    expect(edge.y).toBeCloseTo(from.y, 3);
    expect(edge.x).toBeGreaterThan(from.x + 60);
    expect(edge.x).toBeLessThan(SIZE.width);
  });

  it('seen from behind, the probe stays on the front of the chest', () => {
    const cam = cameraFrom(Math.PI);
    const from = cam.project(viewPreset('plax').pose.position);
    const p = skinUnder(cam, skin, { x: from.x - 20, y: from.y + 20 }, from, 'far')!;
    expect(norm(sub(p, viewPreset('plax').pose.position))).toBeLessThan(60);
    expect(norm(sub(skin.at(p), p))).toBeLessThan(1e-6);
  });
});
