import { describe, expect, it } from 'vitest';
import { dot, patientToPlane, planeFromPose, poseFromAngles, validateParts, type PlanePoint, type ProbePose } from '../../src/core';
import { MITRAL_CENTRE, buildHeartModel, pointInMesh } from '../../src/anatomy';
import { coverageOfPose, isCut, isShown, VIEW_IDS, viewPreset, viewPresets, type ViewCoverage, type ViewId } from '../../src/views';
import { debugHash, viewsReport } from '../../src/views/report';
import { poseOfView, viewFromHash } from '../../debug/view-state';

const parts = buildHeartModel();
const ids = new Set(parts.map((p) => p.id));
const chest = parts.find((p) => p.id === 'chest')!.mesh;
const presets = viewPresets(parts);
const coverage = new Map<ViewId, ViewCoverage>(presets.map((v) => [v.id, coverageOfPose(parts, v.pose)]));
const cov = (id: ViewId) => coverage.get(id)!;
const anchor = (id: ViewId, part: string): PlanePoint => {
  const r = cov(id).slice.regions.find((x) => x.partId === part);
  if (!r) throw new Error(`${id} does not cut ${part}`);
  return r.anchor;
};
/** Depth of the part's nearest point to the probe, mm. */
const nearest = (id: ViewId, part: string): number =>
  Math.min(...cov(id).slice.regions.find((x) => x.partId === part)!.polygons.flatMap((p) => p.outer.map((q) => q.depth)));
const near = (a: readonly number[], b: readonly number[]) => a.every((x, i) => Math.abs(x - b[i]!) < 1e-9);

describe('view presets: data', () => {
  it('has the twelve standard views of plan §1, in exam order', () => {
    expect(presets.map((v) => v.id)).toEqual([...VIEW_IDS]);
    expect(VIEW_IDS).toHaveLength(12);
  });

  it('is built on a valid model', () => {
    expect(validateParts(parts)).toEqual([]);
  });

  it.each(presets.map((v) => [v.id, v] as const))('%s names real parts, and none twice', (_, v) => {
    for (const id of [...v.expected, ...v.excluded]) expect(ids.has(id), id).toBe(true);
    expect(new Set([...v.expected, ...v.excluded]).size).toBe(v.expected.length + v.excluded.length);
    expect(v.expected.length).toBeGreaterThan(0);
    expect(v.excluded.length).toBeGreaterThan(0);
    expect(v.name && v.short && v.windowNote && v.markerNote && v.guideline).toBeTruthy();
  });

  it.each(presets.map((v) => [v.id, v] as const))('%s pose is the poseFromAngles pose of its rotation', (_, v) => {
    const again: ProbePose = poseFromAngles(v.pose.position, v.pose.beam, v.rotationDeg);
    expect(near(again.beam, v.pose.beam)).toBe(true);
    expect(near(again.marker, v.pose.marker)).toBe(true);
    expect(v.rotationDeg).toBeGreaterThanOrEqual(-180);
    expect(v.rotationDeg).toBeLessThanOrEqual(180);
  });

  it('is cached per model and found by id', () => {
    expect(viewPresets(parts)).toBe(presets);
    expect(viewPreset('a4c', parts).id).toBe('a4c');
    expect(() => viewPreset('nope' as ViewId, parts)).toThrow();
  });
});

describe('view presets: windows', () => {
  it.each(presets.map((v) => [v.id, v] as const))('%s has its probe on the chest wall, beam going in', (_, v) => {
    const [x, y, z] = v.pose.position;
    expect(pointInMesh([x, y - 1, z], chest)).toBe(false);
    const inside = [x + 3 * v.pose.beam[0], y + 3 * v.pose.beam[1], z + 3 * v.pose.beam[2]] as const;
    expect(pointInMesh(inside, chest)).toBe(true);
  });

  it.each(presets.map((v) => [v.id, v] as const))('%s sits in its window', (_, v) => {
    const [x, , z] = v.pose.position;
    switch (v.window) {
      case 'parasternal': // left of the sternum (±15 mm), 2nd-5th intercostal spaces
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(60);
        expect(z).toBeGreaterThan(30);
        expect(z).toBeLessThan(130);
        break;
      case 'apical': // over the LV apex: left, low
        expect(x).toBeGreaterThan(50);
        expect(z).toBeLessThan(30);
        break;
      case 'subcostal': // below the xiphisternal junction, near the midline
        expect(z).toBeLessThan(-20);
        expect(Math.abs(x)).toBeLessThan(30);
        break;
      case 'suprasternal': // above the manubrium, midline
        expect(z).toBeGreaterThan(175);
        expect(Math.abs(x)).toBeLessThan(10);
        break;
    }
  });

  it('shares one probe position per apical and subcostal window, as rotating and tilting the probe would', () => {
    const at = (id: ViewId) => viewPreset(id, parts).pose.position;
    for (const id of ['a5c', 'a2c', 'a3c'] as const) expect(near(at(id), at('a4c'))).toBe(true);
    expect(near(at('subcostal-ivc'), at('subcostal-4c'))).toBe(true);
    expect(near(at('psax-mv'), at('plax'))).toBe(true);
  });
});

describe('view presets: index marker (ASE)', () => {
  const v = (id: ViewId) => viewPreset(id, parts);
  const rot = (id: ViewId) => v(id).rotationDeg;
  const turn = (from: ViewId, to: ViewId) => ((rot(to) - rot(from) + 540) % 360) - 180;

  it('PLAX: marker towards the right shoulder', () => {
    const m = v('plax').pose.marker;
    expect(m[0]).toBeLessThan(0); // patient right
    expect(m[2]).toBeGreaterThan(0); // head
  });

  it('PSAX: PLAX turned about 90° clockwise, marker towards the patient’s left', () => {
    for (const id of ['psax-av', 'psax-mv', 'psax-pm', 'psax-apex'] as const) {
      expect(v(id).pose.marker[0]).toBeGreaterThan(0.5);
      expect(Math.abs(turn('plax', id) - 90)).toBeLessThan(15);
    }
  });

  it('apical: A4C marker to the patient’s left; A2C about 60° counterclockwise from it; A3C about 60° further', () => {
    expect(v('a4c').pose.marker[0]).toBeGreaterThan(0.5);
    expect(Math.abs(turn('a4c', 'a2c') + 60)).toBeLessThan(15);
    expect(Math.abs(turn('a2c', 'a3c') + 60)).toBeLessThan(15);
    expect(Math.abs(turn('a4c', 'a5c'))).toBeLessThan(20);
  });

  it('subcostal: 4C marker to the patient’s left; IVC view about 90° counterclockwise, marker to the head', () => {
    expect(v('subcostal-4c').pose.marker[0]).toBeGreaterThan(0.5);
    expect(v('subcostal-ivc').pose.marker[2]).toBeGreaterThan(0.5);
    expect(Math.abs(turn('subcostal-4c', 'subcostal-ivc') + 90)).toBeLessThan(15);
  });

  it('suprasternal: marker towards the descending aorta (posterior and left)', () => {
    const m = v('suprasternal').pose.marker;
    expect(m[0]).toBeGreaterThan(0);
    expect(m[1]).toBeGreaterThan(0);
  });
});

describe('view presets: what each plane cuts', () => {
  it.each(presets.flatMap((v) => v.expected.map((p) => [v.id, p] as const)))('%s shows %s', (id, part) => {
    expect(isShown(cov(id), part)).toBe(true);
  });

  it.each(presets.flatMap((v) => v.excluded.map((p) => [v.id, p] as const)))('%s does not cut %s', (id, part) => {
    expect(isCut(cov(id), part)).toBe(false);
  });

  it.each(presets.map((v) => [v.id] as const))('%s slices cleanly (closed cuts, no warnings)', (id) => {
    expect(cov(id).slice.warnings).toEqual([]);
  });
});

describe('view presets: screen layout (marker side on screen right, near field at the top)', () => {
  it('PLAX: RV in front of the LV, LA behind the aortic root, the base (aorta) right of the apex', () => {
    expect(nearest('plax', 'rv-cavity')).toBeLessThan(nearest('plax', 'lv-cavity'));
    expect(anchor('plax', 'la-cavity').depth).toBeGreaterThan(anchor('plax', 'aorta-lumen').depth);
    expect(anchor('plax', 'aorta-lumen').lateral).toBeGreaterThan(anchor('plax', 'lv-cavity').lateral);
  });

  it('PSAX: RV in front of and to the screen left of the LV; at the AV level RA left, LA behind', () => {
    for (const id of ['psax-mv', 'psax-pm'] as const) {
      expect(nearest(id, 'rv-cavity')).toBeLessThan(nearest(id, 'lv-cavity'));
      expect(anchor(id, 'rv-cavity').lateral).toBeLessThan(anchor(id, 'lv-cavity').lateral);
    }
    expect(anchor('psax-av', 'ra-cavity').lateral).toBeLessThan(anchor('psax-av', 'aortic-valve').lateral);
    expect(anchor('psax-av', 'la-cavity').depth).toBeGreaterThan(anchor('psax-av', 'aortic-valve').depth);
  });

  it('PSAX PM: anterolateral papillary muscle on the screen right of the posteromedial one, both behind the LV centre', () => {
    expect(anchor('psax-pm', 'papillary-anterolateral').lateral).toBeGreaterThan(anchor('psax-pm', 'papillary-posteromedial').lateral);
    expect(anchor('psax-pm', 'papillary-anterolateral').depth).toBeGreaterThan(anchor('psax-pm', 'lv-cavity').depth);
    expect(anchor('psax-pm', 'papillary-posteromedial').depth).toBeGreaterThan(anchor('psax-pm', 'lv-cavity').depth);
  });

  it('A4C: left heart on the screen right, ventricles near the apex at the top, atria below', () => {
    expect(anchor('a4c', 'lv-cavity').lateral).toBeGreaterThan(anchor('a4c', 'rv-cavity').lateral);
    expect(anchor('a4c', 'la-cavity').lateral).toBeGreaterThan(anchor('a4c', 'ra-cavity').lateral);
    expect(anchor('a4c', 'la-cavity').depth).toBeGreaterThan(anchor('a4c', 'lv-cavity').depth);
    expect(anchor('a4c', 'ra-cavity').depth).toBeGreaterThan(anchor('a4c', 'rv-cavity').depth);
  });

  it('A5C: both atria are chambers in view, not grazed: at least 250 mm² of each, reaching 15 mm behind the mitral hinge', () => {
    const plane = planeFromPose(viewPreset('a5c', parts).pose);
    const hinge = patientToPlane(MITRAL_CENTRE, plane).depth;
    for (const id of ['la-cavity', 'ra-cavity']) {
      expect(cov('a5c').parts.find((p) => p.partId === id)!.visibleMm2, id).toBeGreaterThanOrEqual(250);
      const deepest = Math.max(...cov('a5c').slice.regions.find((r) => r.partId === id)!.polygons.flatMap((p) => p.outer.map((q) => q.depth)));
      expect(deepest, id).toBeGreaterThan(hinge + 15);
    }
  });

  it('A3C: aortic root on the screen right of the left atrium', () => {
    expect(anchor('a3c', 'aorta-lumen').lateral).toBeGreaterThan(anchor('a3c', 'la-cavity').lateral);
  });

  it('A2C: inferior wall (towards the liver) on the screen left', () => {
    // the plane's lateral axis points from the inferior to the anterior wall
    const plane = planeFromPose(viewPreset('a2c', parts).pose);
    expect(dot(plane.lateral, [0, 0, 1])).toBeGreaterThan(0);
  });

  it('subcostal 4C: liver in the near field; subcostal IVC: the IVC entering the RA from the screen left', () => {
    expect(nearest('subcostal-4c', 'liver')).toBeLessThan(nearest('subcostal-4c', 'rv-cavity'));
    expect(anchor('subcostal-ivc', 'ra-cavity').lateral).toBeGreaterThan(anchor('subcostal-ivc', 'ivc-lumen').lateral);
  });

  it('suprasternal: one continuous arch across the screen, the RPA beneath it', () => {
    const ao = cov('suprasternal').slice.regions.find((r) => r.partId === 'aorta-lumen')!;
    expect(ao.polygons).toHaveLength(1);
    const lat = ao.polygons[0]!.outer.map((p) => p.lateral);
    expect(Math.min(...lat)).toBeLessThan(-15);
    expect(Math.max(...lat)).toBeGreaterThan(15);
    const top = Math.min(...ao.polygons[0]!.outer.map((p) => p.depth));
    expect(anchor('suprasternal', 'rpa-lumen').depth).toBeGreaterThan(top);
  });
});

const committedSvgs = import.meta.glob('../../docs/views/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const committedData = import.meta.glob('../../docs/echoview-v1.views/view-coverage/data.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('views reference: committed images and data are current (python3 docs/echoview-v1.views/view-coverage/generate.py)', () => {
  const { rows, svgs } = viewsReport(parts);

  it('every preset passes in the report', () => {
    expect(rows.filter((r) => !r.pass).map((r) => r.id)).toEqual([]);
  });

  it.each(presets.map((v) => [v.id, v] as const))('%s: the debug page link reproduces the pose', (_, v) => {
    const p = poseOfView(viewFromHash(debugHash(v)));
    for (let i = 0; i < 3; i++) {
      expect(Math.abs(p.position[i]! - v.pose.position[i]!)).toBeLessThan(0.06);
      expect(Math.abs(p.beam[i]! - v.pose.beam[i]!)).toBeLessThan(0.002);
      expect(Math.abs(p.marker[i]! - v.pose.marker[i]!)).toBeLessThan(0.003);
    }
  });

  it('has exactly one committed image per preset', () => {
    expect(Object.keys(committedSvgs).map((k) => k.replace(/^.*\/(.*)\.svg$/, '$1')).sort()).toEqual(Object.keys(svgs).sort());
  });

  it.each(Object.keys(svgs).map((id) => [id] as const))('docs/views/%s.svg matches the preset', (id) => {
    expect(committedSvgs[`../../docs/views/${id}.svg`]).toBe(svgs[id]);
  });

  it('view-coverage data.json matches the presets', () => {
    const data = JSON.parse(Object.values(committedData)[0]!);
    const want = JSON.parse(JSON.stringify(rows)) as unknown[];
    expect(data.views).toHaveLength(want.length);
    want.forEach((row, i) => expect(data.views[i]).toMatchObject(row as object));
  });
});
