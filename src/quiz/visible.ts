import { isInSector, type SectorSettings } from '../core';
import { pickRegion, type Slice } from '../slice/geometry';
import { CASE_SECTOR } from './case-views';

/**
 * How much of some parts can be seen in an image, mm² (plan step P4): their cut
 * inside the sector, but for what lies in the shadow of lung or bone. Unlike a
 * measurement it does not ask where they lie, so it holds for every image.
 */
const BEAM_DEG = 1.5;
const STEP_MM = 2;
/** Air or bone a beam may cross before what lies behind counts as in its shadow, mm. */
const SHADOW_MM = 4;
/** Bone this near the probe is scanned past (`LOOK.shadowBoneFromMm`), mm. */
const NEAR_MM = 20;

const casts = (partId: string): boolean => partId.startsWith('lung-') || partId === 'sternum';

export function visibleArea(slice: Slice, parts: readonly string[], sector: SectorSettings = CASE_SECTOR): number {
  if (!slice.regions.some((r) => parts.includes(r.partId))) return 0;
  const step = (BEAM_DEG * Math.PI) / 180;
  let area = 0;
  for (let a = step / 2 - (sector.angleDeg * Math.PI) / 360; ; a += step) {
    if (!isInSector({ lateral: Math.sin(a), depth: Math.cos(a) }, sector)) break;
    let shadow = 0;
    for (let r = STEP_MM / 2; r < sector.depthMm && shadow <= SHADOW_MM; r += STEP_MM) {
      const id = pickRegion(slice, { lateral: r * Math.sin(a), depth: r * Math.cos(a) })?.partId;
      if (id === undefined) continue;
      if (parts.includes(id)) area += r * step * STEP_MM;
      else if (casts(id) && r > NEAR_MM) shadow += STEP_MM;
    }
  }
  return area;
}
