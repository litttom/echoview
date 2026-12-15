import { describe, expect, it } from 'vitest';
import { validateParts } from '../../src/core';
import { sliceParts } from '../../src/slice/geometry';
import { demoParts } from '../../debug/demo-parts';
import { DEFAULT_VIEW, poseOfView, viewFromHash, viewToHash } from '../../debug/view-state';
import { planeFromPose } from '../../src/core';

describe('debug page (works before the heart model exists)', () => {
  it('has a valid scene of test solids, nested wall/cavity included', () => {
    const parts = demoParts();
    expect(validateParts(parts)).toEqual([]);
    expect(parts.some((p) => p.inside !== undefined)).toBe(true);
  });

  it('shows a non-empty slice of the test solids at the default view', () => {
    const s = sliceParts(demoParts(), planeFromPose(poseOfView(DEFAULT_VIEW)));
    expect(s.regions.length).toBeGreaterThan(0);
  });

  it('keeps any pose in the URL hash so slices can be shared', () => {
    const v = { ...DEFAULT_VIEW, x: 12.5, y: -3, z: 40, azimuth: -30, elevation: 15, rotation: 75, source: 'demo' };
    expect(viewFromHash(viewToHash(v))).toEqual(v);
    expect(viewFromHash('')).toEqual(DEFAULT_VIEW);
    expect(viewFromHash('#rotation=abc')).toEqual(DEFAULT_VIEW);
  });
});
