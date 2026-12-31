import { NORMAL_CONDITIONS, loopStates, type Conditions } from '../core';
import type { SceneView } from '../scene';
import { MOTION_BUDGET, type EchoView, type HeartSource } from '../slice';

/**
 * One clock for the beating heart in both views (plan steps K1 and R2): asks
 * the builder for every phase and shows the same one in the echo image and in
 * 3D. The loop lasts one breath, so the IVC narrows and widens over a few
 * beats. Whether it plays is `./display`'s to say; the shell calls this.
 */
export interface Beat {
  /** Play, from where it was paused; the first time, load the loop too: phases show as they arrive. */
  start(): void;
  /** Hold the heart in the phase it is in. */
  pause(): void;
  /** Back to the still heart at end-diastole, and drop the loop. */
  stop(): void;
  /** Resolves once every phase is there for both views at the newest pose. */
  ready(): Promise<void>;
  /** Show one phase in both views, until the clock's next one. */
  show(frame: number): void;
  figures(): BeatFigures;
}

export interface BeatFigures {
  /** Phases of one beat, and of the whole loop. */
  readonly phases: number;
  readonly loopFrames: number;
  readonly echoFrames: number;
  readonly sceneFrames: number;
  /** The builder's work for every slice, ms, and the time from the pose until the last one was there. */
  readonly echoLoopMs: number;
  readonly echoLoopWallMs: number;
  /** Time from the start until every 3D phase was there, ms. */
  readonly meshLoopMs: number;
  /** Memory the loop holds, estimate. `builder`: the meshes and cuts the worker keeps. */
  readonly bytes: { readonly echo: number; readonly scene: number; readonly builder: number };
}

/** A resting heart and quiet breathing: 60 beats and 15 breaths a minute. */
export const BEAT_MS = 1000;
export const BEATS_PER_BREATH = 4;

/** What the builder remembers of the rest heart's 24,000 vertices (`RestPoint`), bytes: measured in Node. */
export const REST_POINTS_BYTES = 7_000_000;

const LATER_BEATS_AT_ONCE = 8;

export function createBeat({ echo, scene, source }: { echo: Pick<EchoView, 'setLoop' | 'showFrame' | 'looped' | 'loop'>; scene: Pick<SceneView, 'playback'>; source: HeartSource }, conditions: Conditions = NORMAL_CONDITIONS): Beat {
  const { phases } = MOTION_BUDGET;
  const states = loopStates(conditions, { phases, beatsPerBreath: BEATS_PER_BREATH });
  const loopMs = BEAT_MS * BEATS_PER_BREATH;
  let run = 0; // goes up with every load and stop, so late answers of an old one are dropped
  let loaded = false;
  let playing = false;
  let timer = 0;
  let played = 0; // ms into the loop at the last pause
  let meshes: Promise<void> = Promise.resolve();
  let meshLoopMs = 0;
  let wanted = 0; // the frame last asked for

  const show = (frame: number): void => {
    wanted = frame;
    echo.showFrame(frame);
    scene.playback?.show(frame);
  };
  /**
   * The first beat one phase after another, so slices for a moving probe get
   * their turn in between; of the later ones several at a time, for they are
   * quickly made: they differ from the first only in what breathing moves.
   */
  const load = (mine: number): Promise<void> =>
    new Promise((resolve) => {
      const since = performance.now();
      const there = new Set<number>();
      let asked = 0;
      let open = 0;
      const next = (): void => {
        if (mine !== run || !scene.playback || (asked === states.length && open === 0)) {
          if (mine === run) meshLoopMs = performance.now() - since;
          resolve();
          return;
        }
        while (asked < states.length && open < (asked < phases ? 1 : LATER_BEATS_AT_ONCE)) ask(asked++);
      };
      const ask = (i: number): void => {
        const first = i % phases;
        const like = there.has(first) ? first : undefined;
        open++;
        source.meshes(
          states[i]!,
          (r) => {
            open--;
            if (mine === run) {
              if ('meshes' in r) {
                scene.playback?.set(i, r.meshes, like);
                there.add(i);
                // the clock may have been paused on it before it was there
                if (i === wanted && !playing) scene.playback?.show(i);
              } else console.error(`EchoView: no 3D meshes for phase ${i}: ${r.error}`);
            }
            next();
          },
          like === undefined ? undefined : states[like],
        );
      };
      next();
    });
  const pause = (): void => {
    playing = false;
    cancelAnimationFrame(timer);
  };

  return {
    start() {
      if (playing) return;
      playing = true;
      if (!loaded) {
        loaded = true;
        played = 0;
        echo.setLoop(states);
        meshes = load(++run);
      }
      const since = performance.now() - played;
      const tick = (now: number): void => {
        played = Math.max(0, now - since) % loopMs;
        show(Math.floor((played / loopMs) * states.length));
        timer = requestAnimationFrame(tick);
      };
      timer = requestAnimationFrame(tick);
    },
    pause,
    stop() {
      pause();
      if (!loaded) return;
      loaded = false;
      run++;
      echo.setLoop(null);
      scene.playback?.clear();
    },
    async ready() {
      await Promise.all([meshes, echo.looped()]);
    },
    show,
    figures() {
      const { frames, buildMs, wallMs, bytes } = echo.loop();
      const held = scene.playback?.bytes() ?? 0;
      return {
        phases,
        loopFrames: states.length,
        echoFrames: frames,
        sceneFrames: scene.playback?.count() ?? 0,
        echoLoopMs: buildMs,
        echoLoopWallMs: wallMs,
        meshLoopMs,
        // the builder keeps positions where the scene has normals too, the cuts without their drawings, and its notes on the rest heart
        bytes: { echo: bytes, scene: held, builder: held / 2 + bytes / 2 + (held > 0 ? REST_POINTS_BYTES : 0) },
      };
    },
  };
}
