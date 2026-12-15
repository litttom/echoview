/**
 * EchoView echo image (plan step B3): S1's slice (`./geometry`) turned into
 * the 2D echo image, with shading, sector mask and C0's screen convention.
 * `image.ts` is the pure, tested mapping; `paint.ts` draws it on a canvas;
 * `view.ts` mounts it and slices in a worker (`slicer.ts`).
 */
export * from './shading';
export * from './image';
export * from './paint';
export * from './view';
