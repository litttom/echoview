/**
 * The ultrasound look of the echo image (plan v2, step R3): a layer over S1's
 * slices. `strengths.ts` holds every strength, `beam-map.ts` reads what each
 * beam meets off the slice, `shaders.ts` and `renderer.ts` draw it (in
 * `look.worker.ts`), and `layer.ts` is what the echo image uses.
 */
export * from './strengths';
export { createLookLayer, type LookLayer } from './layer';
