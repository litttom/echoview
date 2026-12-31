import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBeat, type Beat } from '../../src/app/beat';

/** The beat's clock against a builder that takes its time (plan step R2). */

type Args = Parameters<typeof createBeat>[0];
afterEach(() => vi.unstubAllGlobals());

function setup() {
  let tick: ((now: number) => void) | undefined;
  vi.stubGlobal('requestAnimationFrame', (f: (now: number) => void) => ((tick = f), 1));
  vi.stubGlobal('cancelAnimationFrame', () => (tick = undefined));
  const answers: (() => void)[] = [];
  const held = new Set<number>();
  const seen = { echo: -1, scene: -1 };
  const beat: Beat = createBeat({
    echo: { setLoop() {}, showFrame: (i: number) => void (seen.echo = i) },
    scene: { playback: { set: (i: number) => held.add(i), show: (i: number) => held.has(i) && ((seen.scene = i), true) } },
    source: { meshes: (_: unknown, reply: (r: unknown) => void) => answers.push(() => reply({ meshes: {} })) },
  } as unknown as Args);
  return { beat, seen, at: (ms: number) => tick?.(performance.now() + ms), answer: () => answers.shift()?.() };
}

describe('the beat while its loop loads', () => {
  it('paused before the 3D phase is there, both views still settle on the same one', () => {
    const { beat, seen, at, answer } = setup();
    beat.start();
    at(210); // the fifth phase of 24 in a second
    beat.pause();
    expect(seen.echo).toBeGreaterThan(2);
    expect(seen.scene).toBe(-1);
    for (let i = 0; i < 24; i++) answer();
    expect(seen.scene).toBe(seen.echo);
  });
});
