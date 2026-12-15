import { describe, expect, it } from 'vitest';
import { buildHeartModel } from '../../src/anatomy';
import { DEFAULT_SECTOR, isInSector, makePose, planeFromPose, screenToPlane, type Part, type ProbePose } from '../../src/core';
import { DEMO_POSE } from '../../src/scene/pose';
import { box, pickRegion, sliceParts } from '../../src/slice/geometry';
import { echoDrawList, echoLayout, pickEcho, sectorPath, shadeOf } from '../../src/slice';
import { viewPreset, type ViewId } from '../../src/views';

/**
 * Step B3 (echo image renderer), pure part: what the canvas paints is S1's
 * slice mapped to the screen with C0's convention, region for region.
 */

const parts = buildHeartModel();
const VIEWPORT = { width: 390, height: 420 };
const TEST_VIEWS: ViewId[] = ['plax', 'psax-mv', 'a4c', 'subcostal-4c'];
const TEST_POSES: [string, ProbePose][] = [
  ['demo', DEMO_POSE],
  ...TEST_VIEWS.map((id): [string, ProbePose] => [id, viewPreset(id, parts).pose]),
];

describe('echo image regions match S1 polygons', () => {
  it.each(TEST_POSES)('%s: same parts, same order, same rings', (_name, pose) => {
    const slice = sliceParts(parts, planeFromPose(pose));
    const layout = echoLayout(VIEWPORT, DEFAULT_SECTOR);
    const items = echoDrawList(slice, layout);
    expect(items.map((i) => i.partId)).toEqual(slice.regions.map((r) => r.partId));
    expect(items.length).toBeGreaterThan(3);
    items.forEach((item, k) => {
      const region = slice.regions[k]!;
      expect(item.polygons.length).toBe(region.polygons.length);
      item.polygons.forEach((poly, j) => {
        const ref = region.polygons[j]!;
        const back = poly.outer.map((p) => screenToPlane(p, layout));
        expect(back.length).toBe(ref.outer.length);
        back.forEach((q, i) => {
          expect(q.lateral).toBeCloseTo(ref.outer[i]!.lateral, 6);
          expect(q.depth).toBeCloseTo(ref.outer[i]!.depth, 6);
        });
        expect(poly.holes.length).toBe(ref.holes.length);
      });
    });
  });

  it('shades blood dark, valves and pericardium bright, myocardium as speckled tissue', () => {
    const shade = (id: string) => shadeOf(parts.find((p) => p.id === id)!);
    for (const id of ['lv-cavity', 'ra-cavity', 'aorta-lumen']) expect(shade(id)).toBe('blood');
    for (const id of ['mitral-anterior-leaflet', 'aortic-valve', 'tricuspid-valve', 'pericardium']) expect(shade(id)).toBe('bright');
    for (const id of ['lv-wall', 'iv-septum', 'papillary-anterolateral']) expect(shade(id)).toBe('tissue');
  });
});

describe('echo image orientation (C0 screen convention)', () => {
  // Beam straight back (posterior), marker to the patient's left.
  const pose = makePose([0, 0, 0], [0, 1, 0], [1, 0, 0]);
  const solid = (id: string, x: number, y: number): Part => ({
    id,
    label: id,
    colour: '#888888',
    kind: 'tissue',
    mesh: box([x, y, 0], [10, 10, 10]),
  });
  const layout = echoLayout(VIEWPORT, DEFAULT_SECTOR);

  it('puts the sector apex at the top centre and fits the whole sector', () => {
    expect(layout.apex.x).toBeCloseTo(VIEWPORT.width / 2, 6);
    expect(layout.apex.y).toBeGreaterThanOrEqual(0);
    expect(layout.apex.y).toBeLessThan(VIEWPORT.height * 0.1);
    for (const p of sectorPath(layout)) {
      expect(p.x).toBeGreaterThanOrEqual(-1e-6);
      expect(p.x).toBeLessThanOrEqual(VIEWPORT.width + 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(layout.apex.y - 1e-6);
      expect(p.y).toBeLessThanOrEqual(VIEWPORT.height + 1e-6);
    }
  });

  it('draws the marker side on screen right and depth downwards', () => {
    const slice = sliceParts([solid('marker-side', 30, 60), solid('deep', -5, 120)], planeFromPose(pose));
    const items = echoDrawList(slice, layout);
    const centre = (id: string) => {
      const pts = items.find((i) => i.partId === id)!.polygons[0]!.outer;
      return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
    };
    const m = centre('marker-side');
    const d = centre('deep');
    expect(m.x).toBeGreaterThan(layout.apex.x + 20);
    expect(d.y).toBeGreaterThan(m.y + 30);
    expect(Math.abs(d.x - layout.apex.x)).toBeLessThan(20);
  });
});

describe('echo image picking', () => {
  it.each(TEST_POSES)('%s: a tap picks the topmost S1 region under it, nothing outside the sector', (_name, pose) => {
    const slice = sliceParts(parts, planeFromPose(pose));
    const layout = echoLayout(VIEWPORT, DEFAULT_SECTOR);
    let picked = 0;
    for (const item of echoDrawList(slice, layout)) {
      const q = screenToPlane(item.anchor, layout);
      if (!isInSector(q, DEFAULT_SECTOR)) continue;
      expect(pickEcho(slice, layout, item.anchor)?.partId).toBe(pickRegion(slice, q)?.partId);
      picked++;
    }
    expect(picked).toBeGreaterThan(2);
    // bottom corners of the viewport: inside the chest in the plane, outside the sector on screen
    expect(pickEcho(slice, layout, { x: 1, y: VIEWPORT.height - 1 })).toBeUndefined();
    expect(pickEcho(slice, layout, { x: VIEWPORT.width - 1, y: VIEWPORT.height - 1 })).toBeUndefined();
  });

  it('picks the LV cavity in the middle of an apical 4-chamber view', () => {
    const slice = sliceParts(parts, planeFromPose(viewPreset('a4c', parts).pose));
    const layout = echoLayout(VIEWPORT, DEFAULT_SECTOR);
    const lv = echoDrawList(slice, layout).find((i) => i.partId === 'lv-cavity');
    expect(lv).toBeDefined();
    expect(pickEcho(slice, layout, lv!.anchor)?.partId).toBe('lv-cavity');
  });
});
