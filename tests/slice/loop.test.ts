import { afterEach, describe, expect, it, vi } from 'vitest';
import { END_SYSTOLE, NORMAL_CONDITIONS, REST_STATE, heartState, loopStates, planeFromPose, type HeartState, type Part } from '../../src/core';
import { buildHeartModel, createHeartModel } from '../../src/anatomy';
import { viewPreset } from '../../src/views';
import { pickRegion, sliceParts, pointInPolygon } from '../../src/slice/geometry';
import { labelPlaces } from '../../src/slice/labels';
import { answerer, type MeshReply, type SliceFailure, type WorkerRequest } from '../../src/slice/reply';
import { createHeartSource } from '../../src/slice/source';
import { createSlicer, type LoopSlice } from '../../src/slice/slicer';

/** The loop of slices and meshes one builder makes for both views (plan step K1, §4 decision 2). */

const rest = buildHeartModel();
const model = createHeartModel(rest);
const plax = planeFromPose(viewPreset('plax', rest).pose);
const a4c = planeFromPose(viewPreset('a4c', rest).pose);
const PHASES = 6;
const states = loopStates(NORMAL_CONDITIONS, { phases: PHASES, beatsPerBreath: 1 });
const soon = <T>(p: Promise<T>): Promise<T | 'stalled'> => Promise.race([p, new Promise<'stalled'>((r) => setTimeout(() => r('stalled'), 4000))]);

type PartsAt = (s: HeartState) => readonly Part[];
function setup(parts: PartsAt = model.parts) {
  const slices: LoopSlice[] = [];
  const failures: SliceFailure[] = [];
  const source = createHeartSource({ local: () => parts });
  const slicer = createSlicer(source, (r) => slices.push(r), (f) => failures.push(f));
  return { source, slicer, slices, failures };
}

afterEach(() => vi.unstubAllGlobals());

describe('slices of a state', () => {
  it('cuts the meshes of that state', () => {
    const state = heartState({ cardiac: END_SYSTOLE });
    const r = answerer(model.parts)({ seq: 1, plane: plax, state });
    expect(r).toMatchObject({ seq: 1, slice: sliceParts(model.parts(state), plax) });
  });

  it('cuts the rest heart when no state is asked for, exactly as v1 did', () => {
    const answer = answerer(model.parts);
    // also right after a loop at the same plane: nothing of the loop sticks
    answer({ seq: 1, plane: plax, state: states[3]! });
    answer({ seq: 2, plane: plax, state: states[4]!, steady: true });
    expect(answer({ seq: 3, plane: plax })).toMatchObject({ seq: 3, slice: sliceParts(rest, plax) });
  });

  it('keeps labels still through a loop: an anchor moves only when its structure leaves it', () => {
    const answer = answerer(model.parts);
    const first = answer({ seq: 0, plane: plax, state: states[0]! });
    if (!('slice' in first)) throw new Error('no slice');
    for (const [k, state] of states.slice(1).entries()) {
      const r = answer({ seq: k + 1, plane: plax, state, steady: true });
      if (!('slice' in r)) throw new Error('no slice');
      for (const region of r.slice.regions) {
        const before = first.slice.regions.find((x) => x.partId === region.partId);
        const inside = region.polygons.some((p) => pointInPolygon(region.anchor, p));
        expect(inside, `${region.partId} anchor inside at ${k + 1}`).toBe(true);
        if (['chest', 'liver', 'lung-left'].includes(region.partId) && before) expect(region.anchor).toEqual(before.anchor);
      }
    }
  });
});

describe('loop at a settled pose', () => {
  it('shows the phase asked for first, then fills the others in playing order', async () => {
    const { slicer, slices, failures } = setup();
    const seq = slicer.request(plax, { states, at: 4 });
    expect(await soon(slicer.settled())).not.toBe('stalled');
    expect(slices[0]).toMatchObject({ seq, frame: 4 });
    expect(await soon(slicer.looped())).not.toBe('stalled');
    expect(slices.map((s) => s.frame)).toEqual([4, 5, 0, 1, 2, 3]);
    expect(slices.every((s) => s.seq === seq)).toBe(true);
    expect(failures).toEqual([]);
  });

  it('drops the rest of a loop when the probe moves on', async () => {
    // phases that take a phone's time: without a worker several quick ones are answered before the page gets its turn
    const { slicer, slices } = setup((s) => {
      const until = performance.now() + 8;
      while (performance.now() < until);
      return model.parts(s);
    });
    slicer.request(plax, { states, at: 0 });
    await soon(slicer.settled());
    const next = slicer.request(a4c, { states, at: 2 });
    expect(await soon(slicer.looped())).not.toBe('stalled');
    const from = slices.findIndex((s) => s.seq === next);
    expect(slices.slice(from).every((s) => s.seq === next)).toBe(true);
    expect(slices.slice(from)).toHaveLength(PHASES);
    expect(from).toBeLessThan(PHASES);
  });

  it('a request without a loop is one slice of the rest heart', async () => {
    const { slicer, slices } = setup();
    slicer.request(plax);
    expect(await soon(slicer.looped())).not.toBe('stalled');
    expect(slices).toHaveLength(1);
    expect(slices[0]!.slice).toEqual(sliceParts(model.parts(REST_STATE), plax));
  });

  it('goes on past a phase that throws, reports it, and still slices the next pose', async () => {
    const broken: PartsAt = (s) => {
      if (s.cardiac === states[2]!.cardiac) throw new Error('phase 2 broke');
      return model.parts(s);
    };
    const { slicer, slices, failures } = setup(broken);
    slicer.request(plax, { states, at: 0 });
    expect(await soon(slicer.looped())).not.toBe('stalled');
    expect(slices.map((s) => s.frame)).toEqual([0, 1, 3, 4, 5]);
    expect(failures.map((f) => [f.frame, f.error])).toEqual([[2, 'phase 2 broke']]);
    slicer.request(a4c, { states, at: 0 });
    expect(await soon(slicer.settled())).not.toBe('stalled');
    expect(slices.at(-1)!.slice.plane).toEqual(a4c);
  });
});

describe('a loop of several beats', () => {
  const beats = loopStates(NORMAL_CONDITIONS, { phases: 3, beatsPerBreath: 4 });
  // the IVC, which breathing moves, is cut here
  const ivcView = planeFromPose(viewPreset('subcostal-ivc', rest).pose);

  it('gives every phase the same slice as cutting its meshes whole', async () => {
    const { slicer, slices, failures } = setup();
    slicer.request(ivcView, { states: beats, at: 7, soon: [10, 1] });
    expect(await soon(slicer.looped())).not.toBe('stalled');
    expect(failures).toEqual([]);
    expect(slices.slice(0, 3).map((s) => s.frame)).toEqual([7, 10, 1]);
    expect(slices.map((s) => s.frame).sort((a, b) => a - b)).toEqual(beats.map((_, i) => i));
    for (const { frame, slice } of slices) {
      const whole = sliceParts(model.parts(beats[frame]!), ivcView);
      const shape = (s: typeof whole) => s.regions.map((r) => [r.partId, r.polygons]);
      expect(shape(slice), `frame ${frame}`).toEqual(shape(whole));
    }
  });

  it('sends only what breathing moves for the later beats, and shares the rest', async () => {
    const r = answerer(model.parts)({ seq: 1, plane: ivcView, state: beats[7]!, like: beats[1]! });
    if (!('slice' in r)) throw new Error(r.error);
    expect(r.slice.regions.map((x) => x.partId).sort()).toEqual(['ivc-lumen', 'ivc-wall']);
    expect(r.order).toEqual(sliceParts(model.parts(beats[7]!), ivcView).regions.map((x) => x.partId));
    const { slicer, slices } = setup();
    slicer.request(ivcView, { states: beats, at: 0 });
    await soon(slicer.looped());
    const region = (frame: number, id: string) => slices.find((s) => s.frame === frame)!.slice.regions.find((x) => x.partId === id);
    expect(region(7, 'ra-cavity')).toBe(region(1, 'ra-cavity'));
    expect(region(7, 'ivc-lumen')).not.toEqual(region(1, 'ivc-lumen'));
  });

  it('still gets its later beats when the first one failed', async () => {
    const { slicer, slices, failures } = setup((s) => {
      if (s === beats[1]) throw new Error('broke');
      return model.parts(s);
    });
    slicer.request(ivcView, { states: beats, at: 0 });
    expect(await soon(slicer.looped())).not.toBe('stalled');
    expect(failures.map((f) => f.frame)).toEqual([1]);
    expect(slices.find((s) => s.frame === 4)!.slice.regions.map((r) => r.partId)).toEqual(sliceParts(model.parts(beats[4]!), ivcView).regions.map((r) => r.partId));
  });
});

describe('label places', () => {
  it.each(['plax', 'a4c', 'psax-pm', 'subcostal-ivc'] as const)('%s: one place per structure, on it at end-diastole and, where it can be, at end-systole', (id) => {
    const plane = planeFromPose(viewPreset(id, rest).pose);
    const [d, s] = [REST_STATE, heartState({ cardiac: END_SYSTOLE })].map((x) => sliceParts(model.parts(x), plane));
    const places = labelPlaces(d!, s!);
    const on = (slice: typeof d, part: string) => pickRegion(slice!, places.get(part)!)?.partId === part;
    let both = 0;
    for (const { partId } of d!.regions) {
      expect(places.has(partId), partId).toBe(true);
      if (on(d, partId) && on(s, partId)) both++;
    }
    for (const part of ['lv-cavity', 'rv-cavity', 'la-cavity', 'ra-cavity']) if (places.has(part) && s!.regions.some((r) => r.partId === part)) expect(on(d, part) && on(s, part), part).toBe(true);
    expect(both / d!.regions.length).toBeGreaterThan(0.6);
  });
});

describe('one builder for both views', () => {
  it('sends the 3D scene the meshes that moved, with unit normals, and leaves the still parts out', async () => {
    const { source } = setup();
    const state = heartState({ cardiac: END_SYSTOLE });
    const r = await soon(new Promise<MeshReply>((done) => source.meshes(state, done)));
    if (r === 'stalled' || !('meshes' in r)) throw new Error('no meshes');
    const parts = model.parts(state);
    const ids = r.meshes.moved.map((m) => m.id);
    expect(ids).toContain('lv-wall');
    expect(ids).not.toContain('chest');
    expect(r.meshes.added).toEqual([]);
    for (const m of r.meshes.moved) {
      expect(Array.from(m.positions)).toEqual(Array.from(parts.find((p) => p.id === m.id)!.mesh.positions));
      expect(m.normals.length).toBe(m.positions.length);
      for (let i = 0; i < m.normals.length; i += 300) expect(Math.hypot(m.normals[i]!, m.normals[i + 1]!, m.normals[i + 2]!)).toBeCloseTo(1, 4);
    }
  });

  it('reports meshes that cannot be built and goes on', async () => {
    const { source, slicer, slices } = setup((s) => {
      if (s.cardiac > 0) throw new Error('no mesh');
      return model.parts(s);
    });
    const r = await soon(new Promise<MeshReply>((done) => source.meshes(states[1]!, done)));
    expect(r).toMatchObject({ error: 'no mesh' });
    slicer.request(plax);
    await soon(slicer.settled());
    expect(slices).toHaveLength(1);
  });

  it('uses one worker for slices and meshes, and answers all that was asked when it fails to load', async () => {
    let made = 0;
    const seen: WorkerRequest[] = [];
    class Broken {
      onmessage: unknown = null;
      onerror: ((e: { preventDefault(): void }) => void) | null = null;
      constructor() {
        made++;
        setTimeout(() => this.onerror?.({ preventDefault() {} }), 20);
      }
      postMessage(r: WorkerRequest): void {
        seen.push(r);
      }
      terminate(): void {}
    }
    vi.stubGlobal('Worker', Broken);
    const { source, slicer, slices } = setup();
    expect(source.inWorker).toBe(true);
    slicer.request(plax);
    const meshes = new Promise<MeshReply>((done) => source.meshes(states[1]!, done));
    expect(await soon(meshes)).toHaveProperty('meshes');
    expect(await soon(slicer.settled())).not.toBe('stalled');
    expect(slices).toHaveLength(1);
    expect(made).toBe(1);
    // first the rest heart, so the worker does not build it again, then the two requests
    expect(seen).toHaveLength(3);
    expect(Object.keys(seen[0]!)).toEqual(['rest']);
    expect(source.inWorker).toBe(false);
  });
});
