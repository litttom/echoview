/**
 * The figures of the four-chamber before/after view, measured on the current
 * model: how wide the blood runs through each valve on the A4C slice (its
 * narrowest level within 4 mm of the hinge), what lies between the atria 10 mm
 * behind the crux, the subcostal 4C to IVC turn, and the triangle count.
 */
import { patientToPlane, planeFromPose, type PlanePoint, type Vec3 } from '../../../src/core';
import { LV_AXIS, MITRAL_CENTRE, TRICUSPID_CENTRE, buildHeartModel, triangleCount } from '../../../src/anatomy';
import { pickRegion, sliceParts } from '../../../src/slice/geometry';
import { viewPreset } from '../../../src/views';

const parts = buildHeartModel();
const plane = planeFromPose(viewPreset('a4c', parts).pose);
const slice = sliceParts(parts, plane);
const flat = (p: Vec3, t = 0): PlanePoint => patientToPlane([p[0] + t * LV_AXIS[0], p[1] + t * LV_AXIS[1], p[2] + t * LV_AXIS[2]], plane);
const top = (q: PlanePoint) => pickRegion(slice, q)?.partId ?? 'none';

const a = flat(MITRAL_CENTRE);
const b = flat(MITRAL_CENTRE, 50);
const n = Math.hypot(b.lateral - a.lateral, b.depth - a.depth);
const across = { lateral: -(b.depth - a.depth) / n, depth: (b.lateral - a.lateral) / n };
const step = (q: PlanePoint, s: number): PlanePoint => ({ lateral: q.lateral + s * across.lateral, depth: q.depth + s * across.depth });

function narrowest(centre: Vec3, open: readonly string[]): number {
  let worst = Infinity;
  for (let t = -4; t <= 4; t += 0.5) {
    const q = flat(centre, t);
    let w = 0;
    if (open.includes(top(q))) for (const sign of [1, -1]) for (let s = 0.5; s < 60 && open.includes(top(step(q, sign * s))); s += 0.5) w += 0.5;
    worst = Math.min(worst, w);
  }
  return worst;
}

/** Tissue seen between the two atria's blood, 10 mm behind the mitral hinge. */
function betweenAtria(): string[] {
  const p = flat(MITRAL_CENTRE, -10);
  const q = flat(TRICUSPID_CENTRE, -10);
  const seen: string[] = [];
  for (let k = 0; k <= 200; k++) {
    const id = top({ lateral: p.lateral + ((q.lateral - p.lateral) * k) / 200, depth: p.depth + ((q.depth - p.depth) * k) / 200 });
    if (!/cavity/.test(id) && !seen.includes(id)) seen.push(id);
  }
  return seen.map((id) => (id === 'chest' ? 'gap (chest tissue)' : (parts.find((x) => x.id === id)?.label ?? id).toLowerCase()));
}

const turn = Math.abs(((viewPreset('subcostal-ivc', parts).rotationDeg - viewPreset('subcostal-4c', parts).rotationDeg + 540) % 360) - 180);
console.log(JSON.stringify({
  mitral_mm: narrowest(MITRAL_CENTRE, ['la-cavity', 'lv-cavity', 'mitral-anterior-leaflet', 'mitral-posterior-leaflet']),
  tricuspid_mm: narrowest(TRICUSPID_CENTRE, ['ra-cavity', 'rv-cavity', 'tricuspid-valve']),
  between_atria: betweenAtria(),
  subcostal_turn_deg: Math.round(turn),
  triangles: triangleCount(parts),
}));
