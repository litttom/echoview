import { describe, expect, it } from 'vitest';
import { buildHeartModel, pointInMesh } from '../../src/anatomy';
import { add, cross, dot, norm, scale, sub, type ProbePose, type Vec3 } from '../../src/core';
import {
  createSkin,
  MAX_LEAN_DEG,
  nearestView,
  poseOfState,
  ProbeControlModel,
  RANGES,
  SKIN_REGION,
  WINDOWS,
  windowHomes,
} from '../../src/controls';
import { viewPreset, viewPresets, VIEW_IDS } from '../../src/views';

// H1: the probe on the chest skin, moved by touch and by the controls (plan §4 decision 4).
const presets = viewPresets();
const chest = buildHeartModel().find((p) => p.id === 'chest')!.mesh;
const skin = createSkin(chest);

const angle = (a: Vec3, b: Vec3): number => Math.atan2(norm(cross(a, b)), dot(a, b)) * (180 / Math.PI);

/** The face is on the drawn chest surface: just inside is in the mesh, just outside is not. */
function expectOnSkin(pose: ProbePose, what: string): void {
  const { out } = skin.frame(pose.position);
  expect(pointInMesh(add(pose.position, scale(out, -0.01)), chest), `${what}: just inside`).toBe(true);
  expect(pointInMesh(add(pose.position, scale(out, 0.01)), chest), `${what}: just outside`).toBe(false);
}

/** The whole probe handle is outside the chest. */
function expectHandleOutside(pose: ProbePose, what: string): void {
  for (const mm of [5, 20, 45, 70]) {
    expect(pointInMesh(add(pose.position, scale(pose.beam, -mm)), chest), `${what}: ${mm} mm up the handle`).toBe(false);
  }
  // the edges of the drawn handle (`buildProbe`: 14 to 70 mm up, 22/2.8 and 12/2.6 mm to each side) press in by under 4 mm
  const { out } = skin.frame(pose.position);
  const across = cross(pose.marker, pose.beam);
  for (const mm of [14, 30, 70]) {
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      const edge = add(add(scale(pose.beam, -mm), scale(pose.marker, (a * 22) / 2.8)), scale(across, (b * 12) / 2.6));
      expect(pointInMesh(add(add(pose.position, edge), scale(out, 4)), chest), `${what}: edge ${mm} mm up`).toBe(false);
    }
  }
}

function expectSamePose(a: ProbePose, b: ProbePose, what: string): void {
  for (const k of ['position', 'beam', 'marker'] as const) expect(norm(sub(a[k], b[k])), `${what}: ${k}`).toBeLessThan(1e-9);
}

/** What must hold after every move: on the skin, handle outside, and controls that say exactly what the probe does. */
function expectSound(m: ProbeControlModel, what: string): void {
  expectOnSkin(m.pose(), what);
  expectHandleOutside(m.pose(), what);
  expect(m.leanDeg(), what).toBeLessThanOrEqual(MAX_LEAN_DEG + 1e-6);
  expectSamePose(poseOfState(m.state()), m.pose(), what);
}

/** A repeatable stream of numbers in [0, 1). */
function numbers(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

describe('the chest skin', () => {
  it('has every standard view on it, inside the region the probe may use', () => {
    for (const p of presets) {
      expect(norm(sub(skin.at(p.pose.position), p.pose.position)), p.id).toBeLessThan(1e-5);
      expectOnSkin(p.pose, p.id);
      expectHandleOutside(p.pose, p.id);
    }
  });

  it('brings any point to the surface, never to the back, the neck or the hips', () => {
    const r = numbers(7);
    for (let i = 0; i < 300; i++) {
      const q: Vec3 = [r() * 700 - 350, r() * 600 - 200, r() * 700 - 350];
      const p = skin.at(q);
      expectOnSkin({ position: p, beam: [0, 1, 0], marker: [0, 0, 1] }, String(q));
      expect(p[2]).toBeGreaterThanOrEqual(SKIN_REGION.zMin);
      expect(p[2]).toBeLessThanOrEqual(SKIN_REGION.zMax);
      expect(p[1]).toBeLessThan(140);
      expect(norm(sub(skin.at(p), p)), 'a skin point stays').toBeLessThan(1e-6);
    }
  });

  it('has a frame of unit directions that turns smoothly along the skin', () => {
    let last: Vec3 | null = null;
    for (let x = -150; x <= 150; x += 1) {
      const { out, up, side } = skin.frame([x, 0, 60]);
      for (const v of [out, up, side]) expect(norm(v)).toBeCloseTo(1, 12);
      expect(Math.abs(dot(out, up)) + Math.abs(dot(out, side)) + Math.abs(dot(up, side))).toBeLessThan(1e-12);
      if (last) expect(angle(last, out), `x=${x}`).toBeLessThan(2.5);
      last = out;
    }
  });

  it('finds where a line of sight enters and leaves the chest', () => {
    const h = skin.hit([20, -500, 60], [0, 1, 0])!;
    expect(h.near[1]).toBeLessThan(5);
    expect(h.far[1]).toBeGreaterThan(200);
    expect(skin.hit([400, -500, 60], [0, 1, 0])).toBeNull();
  });
});

describe('moving the probe', () => {
  const model = (start: (typeof VIEW_IDS)[number] = 'plax'): ProbeControlModel => new ProbeControlModel(presets, start, skin);

  it('slides over the skin to anywhere, keeping how it is held against the skin', () => {
    for (const id of VIEW_IDS) {
      const m = model(id);
      const lean = m.leanDeg();
      const f = skin.frame(m.pose().position);
      const held = [dot(m.pose().marker, f.up), dot(m.pose().marker, f.side)];
      const r = numbers(11);
      for (let i = 0; i < 60; i++) {
        const to: Vec3 = [r() * 400 - 200, r() * 100 - 50, r() * 400 - 150];
        expect(m.slideTo(to), `${id} to ${to}`).toBe(true);
        expect(norm(sub(m.pose().position, skin.at(to)))).toBeLessThan(1e-9);
        expect(m.leanDeg()).toBeCloseTo(lean, 6);
        const g = skin.frame(m.pose().position);
        expect(dot(m.pose().marker, g.up)).toBeCloseTo(held[0]!, 8);
        expect(dot(m.pose().marker, g.side)).toBeCloseTo(held[1]!, 8);
        expectSound(m, `${id} at ${to}`);
      }
      // the way does not matter: back at the start the probe is held as before
      m.slideTo(viewPreset(id).pose.position);
      expect(norm(sub(m.pose().beam, viewPreset(id).pose.beam)), id).toBeLessThan(1e-6);
      expect(norm(sub(m.pose().marker, viewPreset(id).pose.marker)), id).toBeLessThan(1e-6);
    }
  });

  it('sliding across the back from behind stays on the flank it is on', () => {
    for (const side of [1, -1]) {
      const m = model();
      m.slideTo([side * 160, 115, 60]);
      const flank = m.pose().position;
      expect(flank[0] * side).toBeGreaterThan(150);
      for (const x of [60, 5, -5, -60]) {
        m.slideTo([side * x, 230, 60]);
        expect(m.pose().position[0] * side, `behind the back at ${x}`).toBeGreaterThan(150);
      }
      expectSound(m, 'at the flank');
    }
  });

  it('turning by touch turns the marker about the beam only', () => {
    const m = model();
    const before = m.pose();
    m.turnBy(12.5);
    m.turnBy(12.5);
    expect(norm(sub(m.pose().beam, before.beam))).toBeLessThan(1e-9);
    expect(m.pose().position).toEqual(before.position);
    expect(angle(before.marker, m.pose().marker)).toBeCloseTo(25, 6);
    expect(dot(cross(before.marker, m.pose().marker), before.beam)).toBeGreaterThan(0);
  });

  it('leaning by touch follows the asked rotation, never turns the probe, and stops at the lean limit', () => {
    const m = model();
    const { beam, marker, position } = m.pose();
    // the part along the beam is left out
    m.leanBy(add(scale(marker, 10), scale(beam, 40)));
    expect(angle(beam, m.pose().beam)).toBeCloseTo(10, 6);
    expect(norm(sub(m.pose().marker, marker))).toBeLessThan(1e-9);
    expect(m.pose().position).toEqual(position);
    for (const id of VIEW_IDS) {
      for (let k = 0; k < 360; k += 30) {
        const n = model(id);
        const { out, up, side } = skin.frame(n.pose().position);
        const d = add(scale(up, Math.cos(k / 57.3)), scale(side, Math.sin(k / 57.3)));
        for (let i = 0; i < 40; i++) n.leanBy(scale(cross(out, d), 5));
        expectSound(n, `${id} leant towards ${k}°`);
        expect(n.leanDeg(), `${id} towards ${k}°`).toBeGreaterThan(50);
      }
    }
  });

  it('sliders obey the skin too: where the full tilt would push the handle into the chest they stop short', () => {
    let stopped = 0;
    for (const id of VIEW_IDS) {
      for (const [set, r] of [['setTilt', RANGES.tilt], ['setRock', RANGES.rock]] as const) {
        for (const to of [r.min, r.max]) {
          const m = model(id);
          m[set](to);
          expectSound(m, `${id} ${set}(${to})`);
          const got = set === 'setTilt' ? m.state().tiltDeg : m.state().rockDeg;
          if (got !== to) {
            stopped++;
            expect(m.leanDeg(), `${id} ${set}(${to}) stopped at ${got}`).toBeGreaterThan(MAX_LEAN_DEG - 1.5);
          }
        }
      }
    }
    expect(stopped).toBeGreaterThan(0);
  });

  it('the window is the one the probe is at, wherever the hold is measured from', () => {
    const m = model('plax');
    for (const id of VIEW_IDS) {
      m.slideTo(viewPreset(id).pose.position);
      expect(m.state().window, id).toBe(viewPreset(id).window);
    }
    // held as for A4C at its place, the readouts are A4C's zero
    m.setPreset('a4c');
    m.slideTo([30, 0, 60]);
    m.slideTo(viewPreset('a4c').pose.position);
    expect(m.state().home.id).toBe('a4c');
    expect(Math.abs(m.state().tiltDeg) + Math.abs(m.state().rockDeg)).toBeLessThan(1e-6);
  });

  it('touch re-homes to the nearest view without the pose moving; a slider keeps the home and the other numbers', () => {
    const m = model('plax');
    m.setRotation(48);
    expect(m.state()).toMatchObject({ rotationDeg: 48, tiltDeg: 0, rockDeg: 0 });
    expect(m.state().home.id).toBe('plax');
    const before = m.pose();
    m.turnBy(0);
    expect(m.state().home.id.startsWith('psax')).toBe(true);
    expectSamePose(m.pose(), before, 'touched');
  });

  it('a slider moves its own angle from wherever touch left the probe', () => {
    const m = model('plax');
    m.slideTo([60, 0, 20]);
    m.turnBy(33.3);
    m.leanBy([7, 3, -4]);
    const { zero, rockDeg, rotationDeg, home } = m.state();
    const before = m.pose();
    m.setTilt(m.state().tiltDeg + 10);
    expect(m.state()).toMatchObject({ zero, rockDeg, rotationDeg, home });
    expect(m.pose().position).toEqual(before.position);
    expect(angle(before.beam, m.pose().beam)).toBeGreaterThan(5);
    expect(angle(before.beam, m.pose().beam)).toBeLessThan(11);
    expectSound(m, 'after the slider');
  });

  it.each([2026, 7, 451])('any mix of touch, sliders and buttons keeps the probe on the skin and the controls true (seed %i)', (seed) => {
    const r = numbers(seed);
    const m = model('plax');
    for (let i = 0; i < 1000; i++) {
      const what = Math.floor(r() * 10);
      const touched = what < 6 || what === 9;
      if (what < 3) m.slideTo(add(m.pose().position, [r() * 60 - 30, r() * 60 - 30, r() * 60 - 30]));
      else if (what === 3) m.turnBy(r() * 60 - 30);
      else if (what < 6) m.leanBy([r() * 40 - 20, r() * 40 - 20, r() * 40 - 20]);
      else if (what === 6) m.setRotation(r() * 360 - 180);
      else if (what === 7) m.setTilt(r() * 120 - 60);
      else if (what === 8) m.stepRock(r() < 0.5 ? -1 : 1);
      else if (i % 50 === 0) m.setWindow(WINDOWS[Math.floor(r() * 4)]!);
      else {
        const before = m.pose();
        expect(m.turnBy(0)).toBe(true);
        expectSamePose(m.pose(), before, `step ${i} re-homed`);
      }
      if (touched) expect(m.state().home, `step ${i}`).toBe(nearestView(m.pose(), presets)!.preset);
      expectSound(m, `step ${i}`);
    }
  });

  it('past the usual range a control goes back or stays, and does not jump', () => {
    const m = model('plax');
    // a long lean towards the feet, away from every view near the breastbone
    m.slideTo([0, 0, 90]);
    let past = false;
    for (let k = 0; k < 360 && !past; k += 10) {
      m.setPreset('plax');
      m.leanBy(scale([Math.cos(k / 57.3), 0, Math.sin(k / 57.3)], 75));
      past = Math.abs(m.state().rockDeg) > RANGES.rock.max + 1;
    }
    expect(past).toBe(true);
    const at = m.state().rockDeg;
    m.stepRock(Math.sign(at)); // further out
    expect(Math.abs(m.state().rockDeg - at)).toBeLessThan(1);
    m.stepRock(-Math.sign(at));
    expect(Math.abs(at) - Math.abs(m.state().rockDeg)).toBeGreaterThan(3);
    expect(Math.abs(at) - Math.abs(m.state().rockDeg)).toBeLessThan(7);
  });

  it('without a skin there is nothing to slide on', () => {
    const m = new ProbeControlModel(presets, 'plax');
    expect(m.slideTo([60, 0, 20])).toBe(false);
    expectSamePose(m.pose(), windowHomes(presets).get('parasternal')!.pose, 'unmoved');
  });
});
