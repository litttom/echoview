/** The phase the rest model, the presets and the view quiz belong to; `REST_STATE` in `state.ts` is the state. */
export const CARDIAC_PHASE = 'end-diastole' as const;
export type CardiacPhase = typeof CARDIAC_PHASE;
