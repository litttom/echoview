/**
 * The joins of the heart, checked where the user sees them: on the slices of
 * the standard views (plan step F2). Atria open into the ventricles through
 * the valves over the whole orifice, the septa meet at the crux, the valve
 * leaflets hang from their hinges, and the right ventricle is a smooth
 * crescent round the left.
 */
import { describe, expect, it } from 'vitest';
import { END_SYSTOLE, NORMAL_CONDITIONS, conditionsKey, heartState, patientToPlane, planeFromPose, type PlanePoint } from '../../src/core';
import { createHeartModel, AORTIC_VALVE, LA_CENTRE, LV_AXIS, MITRAL_CENTRE, RA_CENTRE, TRICUSPID_CENTRE, buildHeartModel, cardiac } from '../../src/anatomy';
import { NAMED_CONDITIONS } from '../../src/pathology';
import { pickRegion, pointInPolygon, sliceParts, type Slice } from '../../src/slice/geometry';
import { viewPreset, type ViewId } from '../../src/views';

const parts = buildHeartModel();
const model = createHeartModel(parts);
interface Cut {
  readonly slice: Slice;
  readonly to: (p: readonly [number, number, number]) => PlanePoint;
}
const cuts = new Map<string, Cut>();
/** The slice of a view at a cardiac phase; `to` finds tissue of the rest heart in it, where it is at that phase. */
const cut = (id: ViewId, cardiac = 0, conditions = NORMAL_CONDITIONS): Cut => {
  const key = `${id} ${cardiac} ${conditionsKey(conditions)}`;
  let c = cuts.get(key);
  if (!c) {
    const plane = planeFromPose(viewPreset(id, parts).pose);
    const state = heartState({ cardiac, conditions });
    const { toMoved } = model.motion(state);
    c = { slice: sliceParts(model.parts(state), plane), to: (p) => patientToPlane(toMoved(p), plane) };
    cuts.set(key, c);
  }
  return c;
};
const top = (c: Cut, q: PlanePoint) => pickRegion(c.slice, q)?.partId ?? 'none';
const region = (c: Cut, id: string) => {
  const r = c.slice.regions.find((x) => x.partId === id);
  if (!r) throw new Error(`${id} is not cut`);
  return r;
};
const minus = (a: PlanePoint, b: PlanePoint) => ({ lateral: a.lateral - b.lateral, depth: a.depth - b.depth });
const unit = (a: PlanePoint) => {
  const n = Math.hypot(a.lateral, a.depth);
  return { lateral: a.lateral / n, depth: a.depth / n };
};
const go = (p: PlanePoint, d: PlanePoint, s: number): PlanePoint => ({ lateral: p.lateral + s * d.lateral, depth: p.depth + s * d.depth });
/** The heart's axis and the direction across it, as they lie in the slice. */
const axes = (c: Cut) => {
  const along = unit(minus(c.to([MITRAL_CENTRE[0] + 50 * LV_AXIS[0], MITRAL_CENTRE[1] + 50 * LV_AXIS[1], MITRAL_CENTRE[2] + 50 * LV_AXIS[2]]), c.to(MITRAL_CENTRE)));
  return { along, across: { lateral: -along.depth, depth: along.lateral } };
};
/** From q, how far the slice shows only `open` parts, going both ways along d, mm. */
const openWidth = (c: Cut, q: PlanePoint, d: PlanePoint, open: ReadonlySet<string>): number => {
  let n = 0;
  if (!open.has(top(c, q))) return 0;
  for (const sign of [1, -1]) for (let s = 0.5; s < 60 && open.has(top(c, go(q, d, sign * s))); s += 0.5) n += 0.5;
  return n;
};
const LEFT = new Set(['la-cavity', 'lv-cavity', 'mitral-anterior-leaflet', 'mitral-posterior-leaflet']);
const RIGHT = new Set(['ra-cavity', 'rv-cavity', 'tricuspid-valve']);

describe('joins on the slices: atria open into the ventricles', () => {
  // from 8 mm on the atrial side of the hinge to 8 mm on the ventricular side
  const levels = Array.from({ length: 33 }, (_, i) => -8 + 0.5 * i);

  it.each([['a4c'], ['subcostal-4c'], ['a2c'], ['a3c'], ['plax']] as const)('%s: the mitral orifice is open, wall to wall, at every level', (id) => {
    const c = cut(id);
    const { along, across } = axes(c);
    for (const t of levels) expect(openWidth(c, go(c.to(MITRAL_CENTRE), along, t), across, LEFT), `${t} mm`).toBeGreaterThanOrEqual(24);
  });

  it.each([['a4c'], ['subcostal-4c']] as const)('%s: the tricuspid orifice is open, wall to wall, at every level', (id) => {
    const c = cut(id);
    const { along, across } = axes(c);
    for (const t of levels) expect(openWidth(c, go(c.to(TRICUSPID_CENTRE), along, t), across, RIGHT), `${t} mm`).toBeGreaterThanOrEqual(24);
  });

  it('A4C: no flat plate of wall beside the mitral orifice (the LV cavity is no wider than the orifice at the hinge)', () => {
    const c = cut('a4c');
    const { along, across } = axes(c);
    const mv = c.to(MITRAL_CENTRE);
    const width = (t: number) => openWidth(c, go(mv, along, t), across, LEFT);
    expect(Math.abs(width(2) - width(-2))).toBeLessThan(4);
  });
});

describe('joins on the slices: the crux', () => {
  it.each([['a4c'], ['subcostal-4c']] as const)('%s: the interatrial and interventricular septa meet', (id) => {
    const c = cut(id);
    const ia = region(c, 'ia-septum');
    const iv = region(c, 'iv-septum');
    const overlap = ia.polygons.some((p) => p.outer.some((q) => iv.polygons.some((r) => pointInPolygon(q, r))));
    expect(overlap).toBe(true);
  });

  it.each([['a4c'], ['subcostal-4c']] as const)('%s: only septum lies between the atria, 3-9 mm thick', (id) => {
    const c = cut(id);
    for (const t of [-5, -10, -15]) {
      const a = c.to(cardiac(t, ...sw(MITRAL_CENTRE)));
      const b = c.to(cardiac(t, ...sw(TRICUSPID_CENTRE)));
      const len = Math.hypot(b.lateral - a.lateral, b.depth - a.depth);
      const d = unit(minus(b, a));
      let wall = 0;
      const seen = new Set<string>();
      for (let s = 0; s <= len; s += 0.25) {
        const id2 = top(c, go(a, d, s));
        seen.add(id2);
        if (id2 !== 'la-cavity' && id2 !== 'ra-cavity') wall += 0.25;
      }
      for (const x of seen) expect(['la-cavity', 'ra-cavity', 'la-wall', 'ra-wall', 'ia-septum', 'iv-septum'], `${t} mm`).toContain(x);
      expect(seen.has('la-cavity') && seen.has('ra-cavity')).toBe(true);
      expect(wall, `${t} mm`).toBeGreaterThanOrEqual(3);
      expect(wall, `${t} mm`).toBeLessThanOrEqual(9);
    }
  });

  it('A4C: the tricuspid hinge is set 4-10 mm towards the apex from the mitral hinge', () => {
    const d = [0, 1, 2].reduce((s, i) => s + (TRICUSPID_CENTRE[i]! - MITRAL_CENTRE[i]!) * LV_AXIS[i]!, 0);
    expect(d).toBeGreaterThanOrEqual(4);
    expect(d).toBeLessThanOrEqual(10);
  });
});

/** (s, w) of a patient point: its coordinates across the LV axis. */
function sw(p: readonly [number, number, number]): [number, number] {
  const o = cardiac(0, 0, 0);
  const s = cardiac(0, 1, 0);
  const w = cardiac(0, 0, 1);
  const at = (e: readonly [number, number, number]) => (p[0] - o[0]) * (e[0] - o[0]) + (p[1] - o[1]) * (e[1] - o[1]) + (p[2] - o[2]) * (e[2] - o[2]);
  return [at(s), at(w)];
}

describe('joins on the slices: valve leaflets', () => {
  /** Each separate piece of leaflet in the slice: its extent along the heart axis from the hinge, and the hinge's distance to the nearest wall. */
  const pieces = (id: ViewId, part: string, hinge: readonly [number, number, number], blood: ReadonlySet<string>) => {
    const c = cut(id);
    const { along } = axes(c);
    const h = c.to(hinge);
    return region(c, part).polygons.map((poly) => {
      const ts = poly.outer.map((q) => (q.lateral - h.lateral) * along.lateral + (q.depth - h.depth) * along.depth);
      const base = poly.outer[ts.indexOf(Math.min(...ts))]!;
      let gap = 20;
      for (let a = 0; a < 360; a += 10) {
        const d = { lateral: Math.cos((a * Math.PI) / 180), depth: Math.sin((a * Math.PI) / 180) };
        for (let s = 0.25; s < gap; s += 0.25) if (!blood.has(top(c, go(base, d, s)))) gap = s;
      }
      return { reach: Math.max(...ts) - Math.min(...ts), gap };
    });
  };

  it.each([
    ['a4c', 'mitral-anterior-leaflet'], ['a4c', 'mitral-posterior-leaflet'],
    ['a2c', 'mitral-anterior-leaflet'], ['a2c', 'mitral-posterior-leaflet'],
    ['a3c', 'mitral-anterior-leaflet'], ['a3c', 'mitral-posterior-leaflet'],
    ['plax', 'mitral-anterior-leaflet'], ['plax', 'mitral-posterior-leaflet'],
  ] as const)('%s: %s hangs from the wall into the ventricle', (id, part) => {
    const p = pieces(id, part, MITRAL_CENTRE, LEFT);
    expect(p).toHaveLength(1);
    expect(p[0]!.reach).toBeGreaterThanOrEqual(9);
    expect(p[0]!.gap).toBeLessThanOrEqual(3);
  });

  it('A4C: two tricuspid leaflets, one on the septum and one on the free wall', () => {
    const p = pieces('a4c', 'tricuspid-valve', TRICUSPID_CENTRE, RIGHT);
    expect(p).toHaveLength(2);
    for (const x of p) {
      expect(x.reach).toBeGreaterThanOrEqual(9);
      expect(x.gap).toBeLessThanOrEqual(3);
    }
  });
});

describe('the right ventricle on the slices: a smooth crescent', () => {
  /** Sharpest bend of the outline over 6 mm steps where it faces away from the LV, degrees. */
  const sharpest = (c: Cut, keep: (q: PlanePoint) => boolean): number => {
    const ring = region(c, 'rv-cavity').polygons.map((p) => p.outer).sort((a, b) => b.length - a.length)[0]!;
    const pts: PlanePoint[] = [];
    let carry = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const len = Math.hypot(b.lateral - a.lateral, b.depth - a.depth);
      for (; carry < len; carry += 6) pts.push({ lateral: a.lateral + ((b.lateral - a.lateral) * carry) / len, depth: a.depth + ((b.depth - a.depth) * carry) / len });
      carry -= len;
    }
    let worst = 0;
    pts.forEach((q, i) => {
      const u = unit(minus(q, pts[(i + pts.length - 1) % pts.length]!));
      const v = unit(minus(pts[(i + 1) % pts.length]!, q));
      if (keep(q)) worst = Math.max(worst, (Math.acos(Math.min(1, u.lateral * v.lateral + u.depth * v.depth)) * 180) / Math.PI);
    });
    return worst;
  };

  it.each([['psax-mv'], ['psax-pm']] as const)('%s: the free wall curves without corners, and the cavity hugs the septum', (id) => {
    const c = cut(id);
    const lv = region(c, 'lv-cavity').anchor;
    const wall = region(c, 'lv-wall').polygons[0]!.outer;
    const rWall = Math.max(...wall.map((q) => Math.hypot(q.lateral - lv.lateral, q.depth - lv.depth)));
    const free = (q: PlanePoint) => Math.hypot(q.lateral - lv.lateral, q.depth - lv.depth) > rWall + 8;
    expect(sharpest(c, free)).toBeLessThan(35);
    // from the RV blood towards the LV's centre, the next thing is the septum
    const rv = region(c, 'rv-cavity').anchor;
    const d = unit(minus(lv, rv));
    let s = 0;
    while (s < 60 && RIGHT.has(top(c, go(rv, d, s)))) s += 0.25;
    expect(top(c, go(rv, d, s + 0.5))).toBe('iv-septum');
  });

  it('A4C: the RV narrows to its apex along a smooth free wall, short of the LV apex', () => {
    const c = cut('a4c');
    const { along } = axes(c);
    const mv = c.to(MITRAL_CENTRE);
    const t = (q: PlanePoint) => (q.lateral - mv.lateral) * along.lateral + (q.depth - mv.depth) * along.depth;
    expect(sharpest(c, (q) => t(q) > 15 && t(q) < 62 && !nearLv(c, q))).toBeLessThan(30);
    const reach = (id: string) => Math.max(...region(c, id).polygons.flatMap((p) => p.outer.map(t)));
    expect(reach('rv-cavity')).toBeLessThan(reach('lv-cavity') - 4);
  });

  it('A5C: the RV bulges above a rounded base and tapers to a point, not a wedge cut off at both ends', () => {
    const c = cut('a5c');
    const { along, across } = axes(c);
    const mv = c.to(MITRAL_CENTRE);
    const width = (t: number) => {
      let n = 0;
      for (let x = -90; x <= 90; x += 0.5) if (top(c, go(go(mv, along, t), across, x)) === 'rv-cavity') n += 0.5;
      return n;
    };
    const levels = Array.from({ length: 90 }, (_, t) => ({ t, w: width(t) })).filter((l) => l.w > 0);
    const widest = Math.max(...levels.map((l) => l.w));
    expect(levels.find((l) => l.w === widest)!.t).toBeGreaterThanOrEqual(levels[0]!.t + 5);
    expect(width(39)).toBeGreaterThan(0.7 * widest);
    expect(levels.at(-1)!.w).toBeLessThanOrEqual(3.5);
  });

  const nearLv = (c: Cut, q: PlanePoint) => {
    for (let a = 0; a < 360; a += 15) {
      const p = go(q, { lateral: Math.cos((a * Math.PI) / 180), depth: Math.sin((a * Math.PI) / 180) }, 3);
      if (['iv-septum', 'lv-wall'].includes(top(c, p))) return true;
    }
    return false;
  };
});

/** The heart in every state a case shows; fluid leaves the heart as it is (tests/pathology/layers.test.ts). */
const HEARTS = NAMED_CONDITIONS.filter((c) => !c.findings.some((f) => f.endsWith('-fluid')));

describe.each(HEARTS)('the joins hold through the beat: $id', ({ id: heart, conditions }) => {
  // a small LV has a narrower orifice, and its papillary muscles fill it, which leaves less room for a straight line;
  // every other heart lets the blood through as the normal one does: a narrow gap would read as mitral stenosis
  const [orifice, passage, right] = heart === 'normal' ? [19, 8, 6] : heart === 'low-preload' ? [17, 3.5, 5] : [17, 7.5, 5];
  // tension, ejection, end-systole, relaxation, early filling, mid-diastole, atrial kick
  const phases = [0.05, 0.17, END_SYSTOLE, 0.43, 0.55, 0.75, 0.95];
  // from 6 mm on the atrial side of the hinge to 4 mm on the ventricular side: below that the moving leaflets and walls take over
  const levels = Array.from({ length: 21 }, (_, i) => -6 + 0.5 * i);

  it.each(phases)('phase %s: both AV orifices stay open wall to wall between chamber and chamber, leaflets apart', (phase) => {
    for (const [id, centre, open] of [
      ['a4c', MITRAL_CENTRE, LEFT], ['a2c', MITRAL_CENTRE, LEFT], ['a3c', MITRAL_CENTRE, LEFT], ['plax', MITRAL_CENTRE, LEFT],
      ['a4c', TRICUSPID_CENTRE, RIGHT],
    ] as const) {
      const c = cut(id, phase, conditions);
      const { along, across } = axes(c);
      for (const t of levels) expect(openWidth(c, go(c.to(centre), along, t), across, open), `${id} ${t} mm`).toBeGreaterThanOrEqual(orifice);
    }
  });

  it.each(phases)('phase %s: the septa meet at the crux, and only septum lies between the atria', (phase) => {
    const c = cut('a4c', phase, conditions);
    const iv = region(c, 'iv-septum');
    expect(region(c, 'ia-septum').polygons.some((p) => p.outer.some((q) => iv.polygons.some((r) => pointInPolygon(q, r))))).toBe(true);
    for (const t of [-5, -10, -15]) {
      const a = c.to(cardiac(t, ...sw(MITRAL_CENTRE)));
      const b = c.to(cardiac(t, ...sw(TRICUSPID_CENTRE)));
      const d = unit(minus(b, a));
      const seen: string[] = [];
      for (let s = 0; s <= Math.hypot(b.lateral - a.lateral, b.depth - a.depth); s += 0.25) seen.push(top(c, go(a, d, s)));
      // the wall the ventricular septum lies in shows as a sliver of its edge
      const sliver = seen.filter((x) => x === 'lv-wall' || x === 'rv-wall').length / 4;
      expect(sliver, `${t} mm`).toBeLessThanOrEqual(1);
      for (const x of seen) expect(['la-cavity', 'ra-cavity', 'la-wall', 'ra-wall', 'ia-septum', 'iv-septum', 'lv-wall', 'rv-wall'], `${t} mm`).toContain(x);
    }
  });

  /** Lines along the heart from atrium to ventricle, across the orifice: where those run that meet no leaflet, mm from the middle. */
  const leaks = (id: ViewId, phase: number, centre: readonly [number, number, number], open: ReadonlySet<string>): number[] => {
    const c = cut(id, phase, conditions);
    const { along, across } = axes(c);
    const through: number[] = [];
    for (let x = -30; x <= 30; x += 0.5) {
      const line = Array.from({ length: 153 }, (_, i) => top(c, go(go(c.to(centre), across, x), along, -8 + 0.25 * i)));
      if (line.every((p) => open.has(p) && !/leaflet|valve/.test(p))) through.push(x);
    }
    return through;
  };
  const mm = (xs: readonly number[]): number => xs.length / 2;
  /** Shut: about 2 mm beside each hinge (seen at a slant, a little more), and a seam of 1 mm where the leaflets meet. */
  const shut = (xs: readonly number[], what: string): void => {
    for (const side of [1, -1]) expect(mm(xs.filter((x) => side * x > 9)), `${what}, beside the hinge`).toBeLessThanOrEqual(2.5);
    expect(mm(xs.filter((x) => Math.abs(x) <= 9)), `${what}, in the middle`).toBeLessThanOrEqual(1);
  };

  // a closed leaflet keeps up to 2 mm clear of the wall at its hinge, so that it never cuts into it as it swings
  it('closed mitral and tricuspid leaflets shut the orifice but for that clearance; open ones let the blood through', () => {
    for (const phase of [0.05, 0.17, 0.3, END_SYSTOLE, 0.41]) {
      for (const id of ['a4c', 'a2c', 'a3c', 'plax'] as const) shut(leaks(id, phase, MITRAL_CENTRE, LEFT), `${id} ${phase}`);
      shut(leaks('a4c', phase, TRICUSPID_CENTRE, RIGHT), `tricuspid ${phase}`);
    }
    for (const phase of [0.52, 0.6, 0.93]) {
      expect(mm(leaks('a4c', phase, MITRAL_CENTRE, LEFT)), `mitral ${phase}`).toBeGreaterThan(passage);
      expect(mm(leaks('a4c', phase, TRICUSPID_CENTRE, RIGHT)), `tricuspid ${phase}`).toBeGreaterThan(right);
    }
  }, 30_000);
});

it('keeps the atria and the aortic valve where the presets aim (landmarks lie in their own blood)', () => {
  const c = cut('a4c');
  expect(LA_CENTRE[0]).toBeGreaterThan(RA_CENTRE[0]);
  expect(top(c, c.to(MITRAL_CENTRE))).toMatch(/cavity|leaflet/);
  expect(AORTIC_VALVE[2]).toBeGreaterThan(MITRAL_CENTRE[2]);
});
