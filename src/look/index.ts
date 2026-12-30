/**
 * The ultrasound look of the echo image (plan v2, step R3): a layer over S1's
 * slices. `strengths.ts` holds every strength, `beam-map.ts` reads what each
 * beam meets off the slice, `shaders.ts` draws it, `layer.ts` runs them.
 */
export * from './strengths';
export * from './layer';
