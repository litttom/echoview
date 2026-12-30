import { NORMAL_CONDITIONS, loopStates, type Conditions } from '../core';
import type { SceneView } from '../scene';
import { MOTION_BUDGET, type EchoView, type HeartSource } from '../slice';

/**
 * One clock for the beating heart in both views (plan step K1): asks the
 * builder for every phase and shows the same one in the echo image and in 3D.
 * A proof, reachable only with `?debug`: users see no motion until R2 brings
 * the whole beat and its play/pause control.
 */
export interface Beat {
  /** Load the loop and play it, one beat a second; phases show as they arrive. */
  start(): void;
  /** Back to the still heart. */
  stop(): void;
  /** Resolves once every phase is there for both views at the newest pose. */
  ready(): Promise<void>;
  /** Show one phase in both views, until the clock's next one. */
  show(frame: number): void;
  figures(): BeatFigures;
}

export interface BeatFigures {
  readonly phases: number;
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

const BEAT_MS = 1000;

export function createBeat({ echo, scene, source }: { echo: EchoView; scene: SceneView; source: HeartSource }, conditions: Conditions = NORMAL_CONDITIONS): Beat {
  const states = loopStates(conditions, { phases: MOTION_BUDGET.phases, beatsPerBreath: 1 });
  let run = 0; // goes up with every start and stop, so late answers of an old one are dropped
  let on = false;
  let timer = 0;
  let meshes: Promise<void> = Promise.resolve();
  let meshLoopMs = 0;

  const show = (frame: number): void => {
    echo.showFrame(frame);
    scene.playback?.show(frame);
  };
  /** One phase after another, so slices for a moving probe get their turn in between. */
  const load = (mine: number): Promise<void> =>
    new Promise((resolve) => {
      const since = performance.now();
      const step = (i: number): void => {
        if (mine !== run || !scene.playback || i === states.length) {
          if (mine === run) meshLoopMs = performance.now() - since;
          resolve();
          return;
        }
        source.meshes(states[i]!, (r) => {
          if (mine === run) {
            if ('meshes' in r) scene.playback?.set(i, r.meshes);
            else console.error(`EchoView: no 3D meshes for phase ${i}: ${r.error}`);
          }
          step(i + 1);
        });
      };
      step(0);
    });

  return {
    start() {
      if (on) return;
      on = true;
      echo.setLoop(states);
      meshes = load(++run);
      const since = performance.now();
      const tick = (now: number): void => {
        show(Math.floor((Math.max(0, now - since) / BEAT_MS) * states.length) % states.length);
        timer = requestAnimationFrame(tick);
      };
      timer = requestAnimationFrame(tick);
    },
    stop() {
      if (!on) return;
      on = false;
      cancelAnimationFrame(timer);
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
        phases: states.length,
        echoFrames: frames,
        sceneFrames: scene.playback?.count() ?? 0,
        echoLoopMs: buildMs,
        echoLoopWallMs: wallMs,
        meshLoopMs,
        // the builder keeps positions where the scene has normals too, and the cuts without their drawings
        bytes: { echo: bytes, scene: held, builder: held / 2 + bytes / 2 },
      };
    },
  };
}
