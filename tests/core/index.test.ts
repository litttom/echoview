import { expect, it } from 'vitest';
import * as core from '../../src/core';

it('src/core/index is the one entry point for the shared contracts', () => {
  for (const name of [
    'PATIENT_FRAME', 'AXES', 'MM_PER_THREE_UNIT', 'PATIENT_TO_THREE_MATRIX', 'patientToThree', 'threeToPatient',
    'makePose', 'poseFromAngles', 'rotatePose', 'tiltPose', 'rockPose',
    'DEFAULT_SECTOR', 'planeFromPose', 'patientToPlane', 'planeToPatient', 'signedDistanceToPlane', 'isInSector', 'sectorOutline',
    'sectorScreenLayout', 'planeToScreen', 'screenToPlane',
    'checkMesh', 'meshVolume', 'validateParts', 'drawOrder', 'CARDIAC_PHASE',
  ]) {
    expect(core, name).toHaveProperty(name);
  }
});
