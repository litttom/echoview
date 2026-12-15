import { describe, expect, it } from 'vitest';
import { cross, dot, poseFromAngles, rockPose, rotatePose, tiltPose, type ProbePose, type Vec3 } from '../../src/core';
import {
  MM_PER_DEG,
  ProbeControlModel,
  RANGES,
  WINDOWS,
  compareToPreset,
  nearestText,
  nearestView,
  poseOfState,
  stateAtPreset,
  windowHomes,
  wrapDeg,
  type ControlPreset,
} from '../../src/controls';
import { viewPreset, viewPresets } from '../../src/views';

const presets = viewPresets();
const angle = (a: Vec3, b: Vec3): number => (Math.acos(Math.min(1, Math.max(-1, dot(a, b)))) * 180) / Math.PI;

function expectVec(a: Vec3, b: Vec3, eps = 1e-9): void {
  for (let i = 0; i < 3; i++) expect(a[i]).toBeCloseTo(b[i] as number, -Math.log10(eps));
}
function expectPose(a: ProbePose, b: ProbePose, eps = 1e-9): void {
  expectVec(a.position, b.position, eps);
  expectVec(a.beam, b.beam, eps);
  expectVec(a.marker, b.marker, eps);
}

describe('windows and homes', () => {
  it('every window has a home: the first preset of that window', () => {
    const homes = windowHomes(presets);
    expect([...homes.keys()].sort()).toEqual([...WINDOWS].sort());
    expect(homes.get('parasternal')?.id).toBe('plax');
    expect(homes.get('apical')?.id).toBe('a4c');
    expect(homes.get('subcostal')?.id).toBe('subcostal-4c');
    expect(homes.get('suprasternal')?.id).toBe('suprasternal');
  });

  it('every preset is reproduced exactly by its control state', () => {
    for (const p of presets) {
      const pose = poseOfState(stateAtPreset(p));
      expectPose(pose, p.pose, 1e-9);
    }
  });

  it('sliding to a window puts the probe at that window’s home pose and zeroes tilt and rock', () => {
    const m = new ProbeControlModel(presets, 'plax');
    m.setTilt(20);
    m.stepRock(2);
    for (const w of WINDOWS) {
      expect(m.setWindow(w)).toBe(true);
      const home = windowHomes(presets).get(w) as ControlPreset;
      expect(m.state()).toMatchObject({ window: w, tiltDeg: 0, rockDeg: 0 });
      expect(m.state().home.id).toBe(home.id);
      expectPose(m.pose(), home.pose);
    }
  });

  it('setPreset jumps to any standard view', () => {
    const m = new ProbeControlModel(presets, 'plax');
    m.setPreset('psax-mv');
    expectPose(m.pose(), viewPreset('psax-mv').pose);
    expect(m.state().window).toBe('parasternal');
  });
});

describe('each control moves the pose with src/core manoeuvres', () => {
  const m0 = (): ProbeControlModel => new ProbeControlModel(presets, 'plax');
  const plax = viewPreset('plax');

  it('rotation turns the marker about the beam, clockwise looking along it, and never moves the beam', () => {
    for (const d of [-90, -30, 15, 45, 120]) {
      const m = m0();
      expect(m.setRotation(Math.round(plax.rotationDeg) + d)).toBe(true);
      const expected = rotatePose(plax.pose, d + Math.round(plax.rotationDeg) - plax.rotationDeg);
      expectPose(m.pose(), expected, 1e-9);
      expectVec(m.pose().beam, plax.pose.beam);
      expectVec(m.pose().position, plax.pose.position);
    }
  });

  it('rotation is absolute in the poseFromAngles convention (0 = marker towards the head)', () => {
    const m = m0();
    m.setRotation(0);
    expectPose(m.pose(), poseFromAngles(plax.pose.position, plax.pose.beam, 0));
    expect(m.state().rotationDeg).toBe(0);
  });

  it('tilt fans the home plane about its marker (tiltPose); rotation is then kept about the new beam', () => {
    const m = m0();
    expect(m.setTilt(20)).toBe(true);
    const tilted = tiltPose(plax.pose, 20);
    expectVec(m.pose().beam, tilted.beam);
    expect(angle(m.pose().beam, plax.pose.beam)).toBeCloseTo(20, 9);
    // + tips the beam towards the home plane normal (marker × beam)
    expect(dot(m.pose().beam, cross(plax.pose.marker, plax.pose.beam))).toBeGreaterThan(0);
    expectPose(m.pose(), tilted);
    // rotating now turns about the tilted beam only
    const r = Math.round(plax.rotationDeg) + 30;
    m.setRotation(r);
    expectPose(m.pose(), rotatePose(tilted, r - plax.rotationDeg));
  });

  it('rock angles the beam within the home plane (rockPose), towards the marker side for +', () => {
    const m = m0();
    expect(m.stepRock(2)).toBe(true);
    expect(m.state().rockDeg).toBe(2 * RANGES.rock.step);
    const rocked = rockPose(plax.pose, 10);
    expectPose(m.pose(), rocked);
    expect(dot(m.pose().beam, plax.pose.marker)).toBeGreaterThan(0);
    const n = cross(plax.pose.marker, plax.pose.beam);
    expect(dot(m.pose().beam, n)).toBeCloseTo(0, 12);
  });

  it('the apex stays on the window for every control', () => {
    const m = m0();
    m.setTilt(-35);
    m.stepRock(-3);
    m.setRotation(77);
    expectVec(m.pose().position, plax.pose.position);
    expect(Math.abs(dot(m.pose().beam, m.pose().marker))).toBeLessThan(1e-12);
  });

  it('clamps tilt and rock to their ranges and wraps rotation beyond ±180', () => {
    const m = m0();
    m.setTilt(500);
    expect(m.state().tiltDeg).toBe(RANGES.tilt.max);
    m.setRock(-500);
    expect(m.state().rockDeg).toBe(RANGES.rock.min);
    m.setRock(0);
    m.setTilt(0);
    m.setRotation(190);
    expect(m.state().rotationDeg).toBe(-170);
    m.setRotation(180);
    expect(m.state().rotationDeg).toBe(180);
    expect(wrapDeg(-180)).toBe(-180);
    expect(wrapDeg(-0)).toBe(0);
    expect(Object.is(wrapDeg(-0), 0)).toBe(true);
    expect(wrapDeg(540)).toBe(-180);
  });

  it('tilt and rock are pure tiltPose / rockPose at every window home, to the range ends (marker included)', () => {
    for (const home of windowHomes(presets).values()) {
      for (const t of [RANGES.tilt.min, -30, 30, RANGES.tilt.max]) {
        const m = new ProbeControlModel(presets, home.id);
        m.setTilt(t);
        expectPose(m.pose(), tiltPose(home.pose, t), 1e-9);
      }
      for (const r of [RANGES.rock.min, RANGES.rock.max]) {
        const m = new ProbeControlModel(presets, home.id);
        m.setRock(r);
        const rocked = rockPose(home.pose, r);
        expectPose(m.pose(), rocked, 1e-9);
        // the marker stays in the home plane
        expect(dot(m.pose().marker, cross(home.pose.marker, home.pose.beam))).toBeCloseTo(0, 12);
      }
      const m = new ProbeControlModel(presets, home.id);
      m.setTilt(RANGES.tilt.max);
      m.setRock(RANGES.rock.min);
      m.setRotation(Math.round(home.rotationDeg) + 40);
      const expected = rotatePose(
        rockPose(tiltPose(home.pose, RANGES.tilt.max), RANGES.rock.min),
        Math.round(home.rotationDeg) + 40 - home.rotationDeg,
      );
      expectPose(m.pose(), expected, 1e-9);
    }
  });

  it('only an unknown window is refused', () => {
    const m = new ProbeControlModel(presets.filter((p) => p.window !== 'suprasternal'), 'plax');
    const before = m.state();
    expect(m.setWindow('suprasternal')).toBe(false);
    expect(m.state()).toBe(before);
    expect(m.windows()).toEqual(['parasternal', 'apical', 'subcostal']);
  });
});

describe('nearest standard view', () => {
  it('is the preset itself, on view, at each preset', () => {
    for (const p of presets) {
      const n = nearestView(p.pose, presets);
      expect(n?.preset.id, p.id).toBe(p.id);
      expect(nearestText(n)).toEqual({ name: p.short, off: 'on view' });
    }
  });

  it('reports how far off: a pure rotation or tilt by d is d° off', () => {
    const plax = viewPreset('plax');
    expect(compareToPreset(rotatePose(plax.pose, 12), plax).offDeg).toBeCloseTo(12, 9);
    expect(compareToPreset(tiltPose(plax.pose, 7), plax).offDeg).toBeCloseTo(7, 9);
    const m = new ProbeControlModel(presets, 'plax');
    m.setTilt(8);
    const n = nearestView(m.pose(), presets);
    expect(n?.preset.id).toBe('plax');
    expect(nearestText(n)).toEqual({ name: 'PLAX', off: '8° off' });
  });

  it('turning the probe from PLAX towards PSAX reaches a short-axis view', () => {
    const m = new ProbeControlModel(presets, 'plax');
    const psax = viewPreset('psax-av');
    m.setPreset('psax-av');
    const r = m.state().rotationDeg;
    m.setPreset('plax');
    m.setRotation(r);
    expect(nearestView(m.pose(), presets)?.preset.window).toBe('parasternal');
    expect(nearestView(m.pose(), presets)?.preset.id.startsWith('psax')).toBe(true);
    expect(psax.window).toBe('parasternal');
  });

  it('weighs distance on the skin, so another window loses to the probe’s own unless much closer in angle', () => {
    const a4c = viewPreset('a4c');
    const far = compareToPreset(viewPreset('plax').pose, a4c);
    expect(far.distanceMm).toBeGreaterThan(50);
    expect(MM_PER_DEG).toBeGreaterThan(0);
    expect(nearestText(null)).toEqual({ name: '—', off: '' });
    expect(nearestView(a4c.pose, [])).toBeNull();
  });
});
