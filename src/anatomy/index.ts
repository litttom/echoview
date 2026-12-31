/**
 * EchoView anatomy (plan step A1): the stylised parametric heart and chest
 * as `src/core` parts. `buildHeartModel()` builds the rest heart,
 * `createHeartModel()` gives it in any state (K1); everything else is for
 * tests, tools and view presets. See docs/anatomy.md.
 */
export {
  buildHeartModel,
  triangleCount,
  cardiac,
  LV_BASE,
  LV_AXIS,
  SEPTAL,
  CARDIAC_W,
  MITRAL_CENTRE,
  TRICUSPID_CENTRE,
  AORTIC_VALVE,
  PULMONARY_VALVE,
  LA_CENTRE,
  RA_CENTRE,
  AORTA_CENTRELINE,
  IVC_CENTRELINE,
} from './heart';
export * from './model';
export { EJECTION_START, FILLING_START, contractionAt, inspirationAt, tissueMotion, type RestPoint, type TissueMotion } from './motion';
export { avOpening, semilunarOpening } from './beating-parts';
export { MOST_FLUID_MM } from './effusions';
export { pointInMesh, vertexNormals, verticesInside, vertexCentroid, bounds } from './geometry';

/**
 * Triangle budget of the anatomy model. The whole scene must stay within
 * 80 000 triangles (plan §2); the model may use 60 000, leaving 20 000 for
 * the probe, scan-plane fan, labels and anything B2 adds.
 */
export const MODEL_TRIANGLE_BUDGET = 60_000;
export const SCENE_TRIANGLE_BUDGET = 80_000;

/**
 * Blood pools that are meant to join (a valve or a vessel opening). Any
 * other pair of blood parts must stay apart.
 */
export const BLOOD_CONNECTIONS: readonly (readonly [string, string])[] = [
  ['la-cavity', 'lv-cavity'],
  ['lv-cavity', 'aorta-lumen'],
  ['ra-cavity', 'rv-cavity'],
  ['rv-cavity', 'rvot-lumen'],
  ['rvot-lumen', 'pa-lumen'],
  ['pa-lumen', 'rpa-lumen'],
  ['pa-lumen', 'lpa-lumen'],
  ['rpa-lumen', 'lpa-lumen'], // they meet at the bifurcation
  ['svc-lumen', 'ra-cavity'],
  ['ivc-lumen', 'ra-cavity'],
];
