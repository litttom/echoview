import { describe, expect, it } from 'vitest';
import { buildHeartModel, createHeartModel } from '../../src/anatomy';
import { DEFAULT_SECTOR, REST_STATE, planeFromPose, rotatePose, tiltPose } from '../../src/core';
import { BEAMS, createBeamMap, DB_MIN, DB_SPAN, depthScale, fillBeamMap, samplePoint, SAMPLES, type BeamMap } from '../../src/look/beam-map';
import { LOOK } from '../../src/look/strengths';
import { NAMED_CONDITIONS } from '../../src/pathology';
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

  // the tint's opacity tells the shader whether the grain travels with the heart
  it.each(all)('$id: only the grain in the lungs lies still', ({ slice }) => {
    const m = mapOf(slice);
    const wrong = new Set<string>();
    m.region.forEach((r, j) => {
      const region = slice.regions[r];
      const air = region !== undefined && shadeOf({ id: region.partId, kind: region.kind }) === 'air';
      if (m.tint[j]! >>> 24 !== (air ? 0 : 255)) wrong.add(region?.partId ?? 'outside');
    });
    expect([...wrong]).toEqual([]);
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

describe('pleural fluid in a deep image (plan v2, P4)', () => {
  it('leaves images of the usual depth or less as they are', () => {
    expect(depthScale(DEFAULT_SECTOR.depthMm)).toBe(1);
    expect(depthScale(80)).toBe(1);
    expect(depthScale(200)).toBeCloseTo(0.8);
  });

  const model = createHeartModel(parts);
  const pleural = NAMED_CONDITIONS.filter((c) => c.findings.includes('pleural-fluid')).flatMap((c) => c.shownIn.map((v) => ({ c, v })));
  it('is tested for both sides', () => expect(pleural.map(({ c, v }) => `${c.id} ${v.view}`)).toHaveLength(3));

  for (const { c, v } of pleural) {
    it(`${c.id}, ${v.view}: black fluid in the open, outlined, beside tissue that stands out from the noise`, () => {
      const deep = { ...DEFAULT_SECTOR, depthMm: v.depthMm };
      const slice = sliceParts(model.parts({ ...REST_STATE, conditions: c.conditions }), planeFromPose(presets.find((p) => p.id === v.view)!.pose));
      const m = createBeamMap();
      fillBeamMap(m, slice, deep);
      const noise = (j: number): number => LOOK.noiseDb + LOOK.noisePerMm * ((((j % SAMPLES) + 0.5) * deep.depthMm) / SAMPLES) * depthScale(deep.depthMm);
      const isFluid = (j: number): boolean => slice.regions[m.region[j]!]?.partId.startsWith('pleural-fluid') ?? false;
      const isChest = (j: number): boolean => slice.regions[m.region[j]!]?.partId === 'chest';
      let fluid = 0;
      let open = 0;
      let edges = 0;
      let outlined = 0;
      const beside: number[] = [];
      for (let j = 6; j < m.region.length - 6; j++) {
        if (!isFluid(j)) continue;
        fluid++;
        const depth = (((j % SAMPLES) + 0.5) * deep.depthMm) / SAMPLES;
        const unshadowed = LOOK.bloodDb - LOOK.depthPerMm * Math.max(0, depth * depthScale(deep.depthMm) - LOOK.depthFromMm);
        if (levelDb(m, j) > Math.max(DB_MIN, unshadowed) - 3) open++;
        if (j % SAMPLES > 6 && !isFluid(j - 1)) {
          edges++;
          // the line is well above the noise
          const line = Math.max(...[-2, -1, 0, 1, 2].map((d) => (m.echo[2 * (j + d) + 1]! / 255) * 16));
          if (20 * Math.log10(line || 1e-6) > noise(j) + 6) outlined++;
          if (isChest(j - 3)) beside.push(levelDb(m, j - 3) - noise(j - 3));
        }
      }
      expect(fluid).toBeGreaterThan(1000);
      expect(open / fluid).toBeGreaterThan(0.8);
      expect(outlined / edges).toBeGreaterThan(0.8);
      expect(mean(beside)).toBeGreaterThan(6);
    });
  }
});
