/**
 * Test solids for the debug page, so slices can be looked at before the heart
 * model (A1) exists. Not anatomy: rough stand-ins placed where a heart sits
 * (patient frame, mm; origin on the skin at the xiphisternal junction,
 * +x left, +y posterior, +z superior).
 */
import type { Part } from '../src/core';
import { box, combine, ellipsoid, inverted, octahedron, tube } from '../src/slice/geometry';

export function demoParts(): Part[] {
  return [
    {
      id: 'shell',
      label: 'Hollow shell',
      colour: '#c8b89a',
      kind: 'tissue',
      mesh: combine(ellipsoid([10, 85, 55], [80, 60, 85], 48, 24), inverted(ellipsoid([10, 85, 55], [74, 54, 79], 48, 24))),
    },
    { id: 'lv-wall', label: 'Ellipsoid wall', colour: '#b5485a', kind: 'tissue', mesh: ellipsoid([35, 85, 35], [32, 28, 48], 40, 20) },
    {
      id: 'lv-cavity',
      label: 'Ellipsoid cavity',
      colour: '#2a0f18',
      kind: 'blood',
      inside: 'lv-wall',
      mesh: ellipsoid([35, 85, 38], [22, 18, 38], 40, 20),
    },
    { id: 'rv-box', label: 'Box', colour: '#7a5bc4', kind: 'tissue', mesh: box([-20, 60, 40], [30, 20, 50]) },
    { id: 'tube', label: 'Tube', colour: '#d9a441', kind: 'tissue', mesh: tube([10, 100, 105], 15, 11, 50, 32) },
    { id: 'octahedron', label: 'Octahedron', colour: '#3f9bb0', kind: 'tissue', mesh: octahedron([-25, 105, 15], 18) },
  ];
}
