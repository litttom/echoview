import type { ProbePose } from '../src/core';
export interface DebugView { x: number; y: number; z: number; azimuth: number; elevation: number; rotation: number; source: string }
export const DEFAULT_VIEW: DebugView = { x: 0, y: 0, z: 0, azimuth: 0, elevation: 0, rotation: 0, source: 'demo' };
export function poseOfView(_v: DebugView): ProbePose { throw new Error('not implemented'); }
export function viewToHash(_v: DebugView): string { throw new Error('not implemented'); }
export function viewFromHash(_h: string): DebugView { throw new Error('not implemented'); }
