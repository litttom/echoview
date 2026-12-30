/**
 * EchoView echo image (plan step B3): S1's slice (`./geometry`) turned into
 * the 2D echo image, with shading, sector mask and C0's screen convention.
 * `image.ts` is the pure, tested mapping; `paint.ts` draws it on a canvas;
 * `view.ts` mounts it; `source.ts` is the one builder of slices and moving
 * meshes, in a worker, which the 3D scene uses too (K1).
 */
export * from './shading';
export * from './image';
export * from './paint';
export * from './view';
export { createHeartSource, type HeartSource } from './source';
export { MOTION_BUDGET } from './budget';
