import { NORMAL_CONDITIONS, heartState, planeFromPose, type Conditions, type PlanePoint, type ProbePose } from '../core';
import { mountEcho, type EchoView, type HeartSource } from '../slice';
import type { Slice } from '../slice/geometry';
import { CASE_SECTOR } from '../quiz';
import type { Span } from '../pathology';
import { createBeat, type Beat } from './beat';

/**
 * The images of a case (plan step P4): the hidden heart on the shell's echo
 * image, and beside it, in the explanation, the same view of a normal heart.
 * The 3D scene never gets the hidden heart: its fluid would show there. It
 * stays the normal heart at rest.
 */
export interface CaseStage {
  /** Play this heart on the echo image. */
  show(conditions: Conditions): void;
  /** The heart cut at a pose at end-diastole, when findings are judged; `null` if it could not be cut. */
  cut(conditions: Conditions, pose: ProbePose): Promise<Slice | null>;
  /**
   * The explanation: this heart and the normal one, both at `pose`, with the
   * same structure outlined. With a `span` both are held at end-diastole,
   * where it was measured, and it is drawn in; otherwise both beat.
   */
  compare(o: { conditions: Conditions; pose: ProbePose; outline: string | null; span: Span | null; look: boolean }): void;
  /** Back to one image. */
  single(): void;
  setPlaying(on: boolean): void;
  /** Drop every loop: the echo image is the app's again. */
  stop(): void;
  /** Resolves once the images on show have been cut in every phase. */
  ready(): Promise<void>;
  /** The normal heart's image, once there was an explanation (tests). */
  normal(): EchoView | null;
  /** Memory the loops hold, estimate, bytes (tests). */
  bytes(): number;
}

/** A beat that only the echo image shows. */
const beatOn = (echo: EchoView, source: HeartSource, conditions: Conditions): Beat => createBeat({ echo, source, scene: { playback: null } }, conditions);

function div(cls: string, text = ''): HTMLElement {
  const e = document.createElement('div');
  e.className = cls;
  e.textContent = text;
  return e;
}

/** The measured line over an echo image, at the points of the scan plane it was taken at. */
function markOn(echo: EchoView): { readonly element: HTMLElement; set(span: Span | null): void } {
  const line = div('case-mark-line');
  const text = div('case-mark-text');
  const element = div('case-mark');
  element.append(line, text);
  let span: Span | null = null;
  const draw = (): void => {
    const at = (p: PlanePoint) => echo.screenAt(p);
    const [a, b] = span ? [at(span.from), at(span.to)] : [];
    element.hidden = !a || !b;
    if (!a || !b || !span) return;
    line.style.width = `${Math.hypot(b.x - a.x, b.y - a.y)}px`;
    line.style.transform = `translate(${a.x}px, ${a.y}px) rotate(${Math.atan2(b.y - a.y, b.x - a.x)}rad)`;
    text.textContent = `${Math.round(span.mm)} mm`;
    // on the side with more room
    const right = Math.max(a.x, b.x) < echo.element.clientWidth - 70;
    text.style.transform = `translate(${right ? Math.max(a.x, b.x) + 6 : Math.min(a.x, b.x) - 6}px, ${(a.y + b.y) / 2}px) translate(${right ? '0' : '-100%'}, -50%)`;
  };
  echo.onPaint(draw);
  return {
    element,
    set(next) {
      span = next;
      draw();
    },
  };
}

/** `main`: the slot of the echo image; `beside`: the empty one the normal heart goes into. */
export function createCaseStage(o: { echo: EchoView; source: HeartSource; setPose(pose: ProbePose): void; main: HTMLElement; beside: HTMLElement }): CaseStage {
  const { echo, source } = o;
  const mark = markOn(echo);
  o.main.append(mark.element);
  let playing = true;
  let beats: Beat[] = [];
  let normal: EchoView | null = null;

  const drop = (): void => {
    for (const b of beats) b.stop();
    beats = [];
    echo.setLoop(null);
    normal?.setLoop(null);
  };
  const play = (...next: Beat[]): void => {
    drop();
    beats = next;
    for (const b of beats) {
      // even a paused heart must be the case's: only a started beat loads it
      b.start();
      if (!playing) b.pause();
    }
  };
  const single = (): void => {
    o.beside.hidden = true;
    mark.set(null);
    normal?.setLoop(null);
  };

  return {
    show(conditions) {
      single();
      play(beatOn(echo, source, conditions));
    },
    cut: (conditions, pose) =>
      new Promise((resolve) => {
        source.slice({ plane: planeFromPose(pose), state: heartState({ conditions }) }, (r) => {
          if ('error' in r) console.error(`EchoView: the case could not be checked: ${r.error}`);
          resolve('slice' in r ? r.slice : null);
        });
      }),
    compare({ conditions, pose, outline, span, look }) {
      o.beside.hidden = false;
      if (!normal) {
        normal = mountEcho(pose, source, CASE_SECTOR);
        normal.element.dataset['content'] = 'normal';
        o.beside.prepend(normal.under, normal.element);
      }
      drop();
      o.setPose(pose);
      normal.setPose(pose, CASE_SECTOR);
      // an outline and no tint: what is black in the image has to stay black
      for (const e of [echo, normal]) e.setOptions({ labels: false, colour: false, highlight: outline, highlightLabel: !span, highlightColour: 'transparent', look });
      if (span) {
        echo.setLoop([heartState({ conditions })]);
        normal.setLoop([heartState({ conditions: NORMAL_CONDITIONS })]);
      } else play(beatOn(echo, source, conditions), beatOn(normal, source, NORMAL_CONDITIONS));
      mark.set(span);
    },
    single,
    setPlaying(on) {
      playing = on;
      for (const b of beats) if (on) b.start(); else b.pause();
    },
    stop() {
      single();
      drop();
    },
    async ready() {
      await Promise.all([echo.looped(), o.beside.hidden ? undefined : normal?.looped()]);
    },
    normal: () => normal,
    bytes: () => echo.loop().bytes * 1.5 + (normal?.loop().bytes ?? 0) * 1.5,
  };
}
