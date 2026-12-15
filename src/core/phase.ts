/** v1 shows one static cardiac phase (plan §4 decision 1); the model is built at end-diastole. */
export const CARDIAC_PHASE = 'end-diastole' as const;
export type CardiacPhase = typeof CARDIAC_PHASE;
