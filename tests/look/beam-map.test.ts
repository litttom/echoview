import { describe, expect, it } from 'vitest';
import { buildHeartModel } from '../../src/anatomy';
import { DEFAULT_SECTOR, planeFromPose, rotatePose, tiltPose } from '../../src/core';
import { BEAMS, createBeamMap, DB_MIN, DB_SPAN, fillBeamMap, samplePoint, SAMPLES, type BeamMap } from '../../src/look/beam-map';
import { pickRegion, sliceParts, type Slice } from '../../src/slice/geometry';
import { shadeOf } from '../../src/slice/shading';
import { viewPresets } from '../../src/views';

const parts = buildHeartModel();
const sector = DEFAULT_SECTOR;
const presets = viewPresets();
const slices = new Map(presets.map((p) => [p.id, sliceParts(parts, planeFromPose(p.pose))]));
const moved = presets.map((p) => ({ id: `${p.id}, turned and tilted`, slice: sliceParts(parts, planeFromPose(tiltPose(rotatePose(p.pose, 23), 11))) }));
const all = [...presets.map((p) => ({ id: p.id as string, slice: slices.get(p.id)! })), ...moved];

const mapOf = (slice: Slice): BeamMap => {
  const m = createBeamMap();
  fillBeamMap(m, slice, sector);
  return m;
};
const levelDb = (m: BeamMap, j: number): number => (m.echo[2 * j]! / 255) * DB_SPAN + DB_MIN;
const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Tissue echo levels (dB) of a part in a view. */
function levels(m: BeamMap, slice: Slice, partId: string): number[] {
  const ri = slice.regions.findIndex((r) => r.partId === partId);
  const out: number[] = [];
  m.region.forEach((r, j) => {
    if (r === ri) out.push(levelDb(m, j));
  });
  return out;
}

describe('the ultrasound look moves no boundary (plan v2, R3)', () => {
  it('covers all 12 presets', () => expect(presets).toHaveLength(12));

  it.each(all)('$id: every sample along every beam is the structure a tap there picks', ({ slice }) => {
    const m = mapOf(slice);
    const wrong: string[] = [];
    // every 3rd beam and 5th sample: coprime with the map's size, so all depths and angles come up
    for (let b = 0; b < BEAMS; b += 3) {
      for (let i = b % 5; i < SAMPLES; i += 5) {
        const j = b * SAMPLES + i;
        const picked = pickRegion(slice, samplePoint(b, i, sector));
        const drawn = slice.regions[m.region[j]!];
        if (picked?.partId !== drawn?.partId) wrong.push(`beam ${b} sample ${i}: ${drawn?.partId} for ${picked?.partId}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it.each(all)('$id: bright lines lie on outlines only', ({ slice }) => {
    const m = mapOf(slice);
    let lines = 0;
    for (let b = 0; b < BEAMS; b++) {
      for (let i = 3; i < SAMPLES - 3; i++) {
        const j = b * SAMPLES + i;
        if (!m.echo[2 * j + 1]) continue;
        lines++;
        // within two samples (0.6 mm) of a change of structure
        expect(new Set(m.region.subarray(j - 2, j + 3)).size, `beam ${b} sample ${i}`).toBeGreaterThan(1);
      }
    }
    expect(lines).toBeGreaterThan(50);
  });
});

describe('what the look must still teach', () => {
  it('apical four-chamber: septum and side walls stand out from the blood beside them', () => {
    const slice = slices.get('a4c')!;
    const m = mapOf(slice);
    const blood = Math.max(mean(levels(m, slice, 'lv-cavity')), mean(levels(m, slice, 'rv-cavity')));
    for (const wall of ['iv-septum', 'lv-wall', 'rv-wall']) {
      const l = levels(m, slice, wall).sort((x, y) => x - y);
      expect(l.length, wall).toBeGreaterThan(100);
      // also where the wall is faintest (lowest tenth)
      expect(l[Math.floor(l.length / 10)]! - blood, wall).toBeGreaterThan(15);
    }
  });

  it.each(presets.map((p) => p.id))('%s: most of the heart is not lost in shadow', (id) => {
    const slice = slices.get(id)!;
    const m = mapOf(slice);
    const walls = slice.regions.filter((r) => shadeOf({ id: r.partId, kind: r.kind }) === 'tissue' && !/^(chest|liver)$/.test(r.partId));
    const l = walls.flatMap((r) => levels(m, slice, r.partId));
    expect(l.length).toBeGreaterThan(100);
    expect(l.filter((x) => x > -25).length / l.length).toBeGreaterThan(0.6);
  });

  it('lung and bone away from the probe cast a shadow', () => {
    const slice = slices.get('a5c')!;
    const m = mapOf(slice);
    const bone = slice.regions.findIndex((r) => r.partId === 'sternum');
    const at = m.region.indexOf(bone);
    expect(at).toBeGreaterThan(-1);
    const end = (Math.floor(at / SAMPLES) + 1) * SAMPLES - 1;
    expect(levelDb(m, end)).toBeLessThan(-35);
    expect(Math.min(...levels(m, slice, 'lung-left'))).toBeLessThan(-30);
  });
});

it('a map filled again holds nothing of the slice before', () => {
  const m = mapOf(slices.get('psax-mv')!);
  fillBeamMap(m, slices.get('suprasternal')!, sector);
  const fresh = mapOf(slices.get('suprasternal')!);
  expect(m.region).toEqual(fresh.region);
  expect(m.echo).toEqual(fresh.echo);
  expect(m.tint).toEqual(fresh.tint);
});
