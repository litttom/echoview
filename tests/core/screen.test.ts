import { describe, expect, it } from 'vitest';
import {
  AXES,
  DEFAULT_SECTOR,
  makePose,
  patientToPlane,
  planeFromPose,
  planeToScreen,
  screenToPlane,
  sectorScreenLayout,
} from '../../src/core';

const s60 = { angleDeg: 60, depthMm: 160 };

describe('sectorScreenLayout', () => {
  it('puts the apex at top centre and fits the sector in a square viewport (hand-worked: 2 px/mm)', () => {
    const l = sectorScreenLayout({ width: 320, height: 320 }, s60);
    expect(l.apex).toEqual({ x: 160, y: 0 });
    expect(l.pxPerMm).toBeCloseTo(2, 9);
  });

  it('is limited by height in a wide viewport and by width in a narrow one', () => {
    expect(sectorScreenLayout({ width: 640, height: 320 }, s60).pxPerMm).toBeCloseTo(2, 9);
    const narrow = sectorScreenLayout({ width: 160, height: 640 }, s60);
    expect(narrow.pxPerMm).toBeCloseTo(1, 9);
    expect(narrow.apex).toEqual({ x: 80, y: 0 });
  });

  it('fits the default 90 degree sector across a 390 px wide phone', () => {
    const l = sectorScreenLayout({ width: 390, height: 844 }, DEFAULT_SECTOR);
    expect(l.pxPerMm).toBeCloseTo(390 / (2 * 160 * Math.SQRT1_2), 9);
  });
});

describe('planeToScreen / screenToPlane', () => {
  const l = sectorScreenLayout({ width: 320, height: 320 }, s60);

  it('draws depth downwards and the marker side to screen right (hand-worked)', () => {
    expect(planeToScreen({ lateral: 40, depth: 100 }, l)).toEqual({ x: 240, y: 200 });
    expect(planeToScreen({ lateral: -40, depth: 100 }, l)).toEqual({ x: 80, y: 200 });
    expect(planeToScreen({ lateral: 0, depth: 0 }, l)).toEqual({ x: 160, y: 0 });
  });

  it('inverts', () => {
    const q = screenToPlane({ x: 240, y: 200 }, l);
    expect(q.lateral).toBeCloseTo(40, 9);
    expect(q.depth).toBeCloseTo(100, 9);
  });

  it('end to end: a structure on the marker side of the probe appears to the right of the apex', () => {
    // marker to the head, beam posterior: a point 40 mm superior and 100 mm deep
    const pose = makePose([0, 0, 0], AXES.posterior, AXES.superior);
    const px = planeToScreen(patientToPlane([0, 100, 40], planeFromPose(pose)), l);
    expect(px.x).toBeCloseTo(240, 9);
    expect(px.y).toBeCloseTo(200, 9);
  });
});
