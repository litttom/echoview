/**
 * Probe controls (plan step B4): rotate, tilt, angle (rock) and slide between
 * acoustic windows, with degree and nearest-standard-view readouts. The model
 * and readout maths are pure (`model.ts`, `nearest.ts`, `skin.ts`); `panel.ts` is the DOM.
 * Pose maths are `src/core`'s; the presets are A2's (`src/views`).
 */
export * from './model';
export * from './nearest';
export * from './skin';
export * from './panel';
