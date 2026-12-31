import type { PaintOptions } from '../slice';
import type { ViewId } from '../views';
import type { Content } from './gestures';

/**
 * What the app shell shows (plan step K2 of version 2): one typed state,
 * changed only by its setters, with a change subscription the shell draws
 * from. No DOM here. The probe pose is not part of it: `ProbeControlModel`
 * owns that, and `view` only says which View button is lit for it.
 */

/**
 * `asking`: a question is open, so nothing on screen may name the answer;
 * `finding`: the same, with the probe in reach (the case quiz, P4);
 * `revealed`: answered, or the final score; `off`: no quiz.
 */
export type QuizPhase = 'off' | 'finding' | 'asking' | 'revealed';

/** A highlighted structure. `named: false` is a quiz question's: outlined on the echo image only, without its name. */
export interface Highlight {
  readonly partId: string;
  readonly named: boolean;
}

export interface DisplayState {
  /** The Labels toggle. */
  readonly labels: boolean;
  /** The Color toggle. */
  readonly colour: boolean;
  /** The Scan look toggle: the ultrasound look (`src/look`), or the plain image. */
  readonly look: boolean;
  readonly highlight: Highlight | null;
  /** The preset the probe is on, or `null` when it is on none. */
  readonly view: ViewId | null;
  /** Which content is in the main view; the other one is in the inset. */
  readonly main: Content;
  readonly quiz: QuizPhase;
  /** The probe has been moved by touch: the hints that it can be are no longer shown (H1). */
  readonly probeTouched: boolean;
  /** The heart is to beat: the play/pause control (R2). A quiz holds it still all the same (`heartbeat`). */
  readonly playing: boolean;
}

export const INITIAL_DISPLAY: DisplayState = Object.freeze({
  labels: true,
  colour: true,
  look: true,
  highlight: null,
  view: null,
  main: 'echo',
  quiz: 'off',
  probeTouched: false,
  playing: true,
});

/** Called after a change with the new state and the one before it. */
export type DisplayListener = (state: DisplayState, before: DisplayState) => void;

export interface Display {
  /** The state now; a new object after every change, never mutated. */
  state(): DisplayState;
  setLabels(on: boolean): void;
  setColour(on: boolean): void;
  setLook(on: boolean): void;
  setHighlight(partId: string | null, named?: boolean): void;
  setView(id: ViewId | null): void;
  setMain(content: Content): void;
  /** Closing the quiz (`off`) also clears the highlight it left. */
  setQuiz(phase: QuizPhase): void;
  setProbeTouched(): void;
  setPlaying(on: boolean): void;
  /**
   * Called after every change, not when a setter changes nothing. Listeners
   * draw; they do not call setters. Returns an unsubscribe function.
   */
  onChange(listener: DisplayListener): () => void;
}

const sameHighlight = (a: Highlight | null, b: Highlight | null): boolean =>
  a === b || (a !== null && b !== null && a.partId === b.partId && a.named === b.named);

export function createDisplay(initial: DisplayState = INITIAL_DISPLAY): Display {
  let state = initial;
  const listeners = new Set<DisplayListener>();

  const set = (patch: Partial<DisplayState>): void => {
    const next = { ...state, ...patch };
    if (sameHighlight(next.highlight, state.highlight)) next.highlight = state.highlight;
    if ((Object.keys(next) as (keyof DisplayState)[]).every((k) => next[k] === state[k])) return;
    const before = state;
    state = Object.freeze(next);
    for (const listener of [...listeners]) listener(state, before);
  };

  return {
    state: () => state,
    setLabels: (labels) => set({ labels }),
    setColour: (colour) => set({ colour }),
    setLook: (look) => set({ look }),
    setHighlight: (partId, named = true) => set({ highlight: partId === null ? null : { partId, named } }),
    setView: (view) => set({ view }),
    setMain: (main) => set({ main }),
    setQuiz: (quiz) => set(quiz === 'off' ? { quiz, highlight: null } : { quiz }),
    setProbeTouched: () => set({ probeTouched: true }),
    setPlaying: (playing) => set({ playing }),
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Whether the probe and its handles can be dragged: the 3D view is the main one, and no quiz is running or one that asks for a view. */
export const probeInReach = (s: DisplayState): boolean => s.main === 'scene' && (s.quiz === 'off' || s.quiz === 'finding');

/** Whether an answer is still open: nothing on screen may name or colour a structure. */
export const answerOpen = (s: DisplayState): boolean => s.quiz === 'asking' || s.quiz === 'finding';

/** What the heart does: it beats, is held in the phase it is in, or lies still at end-diastole, which the quiz asks about. */
export const heartbeat = (s: DisplayState): 'beats' | 'held' | 'still' => (s.quiz !== 'off' ? 'still' : s.playing ? 'beats' : 'held');

/** The structure highlighted by name in both views, or `null` (also while a quiz question outlines one). */
export const namedHighlight = (s: DisplayState): string | null => (s.highlight?.named ? s.highlight.partId : null);

/**
 * How the echo image is painted. While a question is open it has no labels
 * and is grey with a white outline: tissue tints and the highlight's part
 * colour tell structures apart.
 */
export function echoOptions(s: DisplayState): Partial<PaintOptions> {
  const asking = answerOpen(s);
  return {
    labels: s.labels && !asking,
    colour: s.colour && !asking,
    look: s.look,
    highlight: s.highlight?.partId ?? null,
    highlightLabel: s.highlight?.named ?? true,
    highlightColour: asking ? '#fff' : undefined,
  };
}
