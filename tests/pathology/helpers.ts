import { heartState, loopStates, planeFromPose, type Conditions, type HeartState } from '../../src/core';
import { buildHeartModel, createHeartModel } from '../../src/anatomy';
import { sliceParts, type Slice } from '../../src/slice/geometry';
import { viewPreset, type ViewId } from '../../src/views';

export const rest = buildHeartModel();
export const model = createHeartModel(rest);
/** End-diastole and the rest of the beat, as the app plays it (every third of its 24 phases). */
export const phasesOf = (conditions: Conditions): HeartState[] => loopStates(conditions, { phases: 8, beatsPerBreath: 1 });
export const still = (conditions: Conditions): HeartState => heartState({ conditions });
export const cut = (view: ViewId, state: HeartState): Slice => sliceParts(model.parts(state), planeFromPose(viewPreset(view, rest).pose));
export const FLUIDS = ['pericardial-fluid', 'pleural-fluid-left', 'pleural-fluid-right'];
