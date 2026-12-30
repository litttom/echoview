import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Part, ScanPlane } from '../../src/core';
import { demoParts } from '../../debug/demo-parts';
import { DEFAULT_VIEW, poseOfView } from '../../debug/view-state';
import { planeFromPose } from '../../src/core';
import { answerRequest, type SliceFailure, type SliceReply, type SliceRequest, type SliceResponse } from '../../src/slice/reply';
import { createSlicer } from '../../src/slice/slicer';
import { createHeartSource } from '../../src/slice/source';

const good = planeFromPose(poseOfView(DEFAULT_VIEW));
const bad = null as unknown as ScanPlane; // sliceParts throws on it

/** Fails the test instead of hanging when a slicer never settles. */
const soon = (p: Promise<void>): Promise<string> =>
  Promise.race([p.then(() => 'settled'), new Promise<string>((r) => setTimeout(() => r('stalled'), 500))]);

function setup(parts: () => readonly Part[] = demoParts) {
  const slices: SliceResponse[] = [];
  const failures: SliceFailure[] = [];
  const slicer = createSlicer(createHeartSource({ local: () => parts }), (r) => slices.push(r), (f) => failures.push(f));
  return { slicer, slices, failures };
}

/** A worker that answers like slice.worker.ts, or fails to load. */
function fakeWorker(mode: 'ok' | 'broken') {
  return class {
    onmessage: ((e: { data: SliceReply }) => void) | null = null;
    onerror: ((e: { preventDefault(): void }) => void) | null = null;
    postMessage(req: SliceRequest): void {
      setTimeout(() => {
        if (mode === 'ok') this.onmessage?.({ data: answerRequest(demoParts, req) });
        else this.onerror?.({ preventDefault() {} });
      }, 0);
    }
    terminate(): void {}
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('answerRequest', () => {
  it('answers with a slice, or with the error of a slice that throws', () => {
    expect(answerRequest(demoParts, { seq: 3, plane: good })).toMatchObject({ seq: 3, slice: { plane: good } });
    const f = answerRequest(demoParts, { seq: 4, plane: bad });
    expect(f).toEqual({ seq: 4, error: expect.stringMatching(/./) });
  });
});

for (const mode of ['no worker', 'worker', 'worker that cannot load'] as const) {
  describe(`slicer after a slice that throws (${mode})`, () => {
    const stub = (): void => {
      vi.stubGlobal('Worker', mode === 'no worker' ? undefined : fakeWorker(mode === 'worker' ? 'ok' : 'broken'));
    };

    it('reports the failure, settles and slices the next pose', async () => {
      stub();
      const { slicer, slices, failures } = setup();
      const seq = slicer.request(bad);
      expect(await soon(slicer.settled())).toBe('settled');
      expect(failures.map((f) => f.seq)).toEqual([seq]);
      expect(slices).toEqual([]);
      const next = slicer.request(good);
      expect(await soon(slicer.settled())).toBe('settled');
      expect(slices.map((s) => s.seq)).toEqual([next]);
    });

    it('goes on to a pose asked for while the failing one was in flight', async () => {
      stub();
      const { slicer, slices, failures } = setup();
      slicer.request(bad);
      const next = slicer.request(good);
      expect(await soon(slicer.settled())).toBe('settled');
      expect(failures).toHaveLength(1);
      expect(slices.map((s) => s.seq)).toEqual([next]);
    });
  });
}

describe('slicer when the model cannot be built', () => {
  it('reports a failure for every request and still settles', async () => {
    vi.stubGlobal('Worker', undefined);
    const { slicer, failures } = setup(() => {
      throw new Error('no model');
    });
    slicer.request(good);
    expect(await soon(slicer.settled())).toBe('settled');
    slicer.request(good);
    expect(await soon(slicer.settled())).toBe('settled');
    expect(failures.map((f) => f.error)).toEqual(['no model', 'no model']);
  });
});
