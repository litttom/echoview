/**
 * Quiz scoring (plan step Q1): totals, streaks, and a tally per view and per
 * structure so the UI can say what to practise. Immutable: each answer
 * returns a new score.
 */
import type { AnswerResult } from './check';
import type { Question, QuestionKind } from './questions';

export interface Tally {
  readonly asked: number;
  readonly correct: number;
}

export interface Score extends Tally {
  /** Correct answers in a row, ending with the last one. */
  readonly streak: number;
  readonly bestStreak: number;
  readonly byKind: Readonly<Record<QuestionKind, Tally>>;
  /** By view id: every question shows a view. */
  readonly byView: Readonly<Record<string, Tally>>;
  /** By part id: `tap` and `name` questions only. */
  readonly byStructure: Readonly<Record<string, Tally>>;
}

const ZERO: Tally = { asked: 0, correct: 0 };

export function emptyScore(): Score {
  return { ...ZERO, streak: 0, bestStreak: 0, byKind: { tap: ZERO, name: ZERO, view: ZERO }, byView: {}, byStructure: {} };
}

const bump = (t: Tally | undefined, ok: boolean): Tally => ({ asked: (t?.asked ?? 0) + 1, correct: (t?.correct ?? 0) + (ok ? 1 : 0) });

/** The score after answering `q` with `r`. */
export function addAnswer(s: Score, q: Question, r: AnswerResult): Score {
  const ok = r.correct;
  const streak = ok ? s.streak + 1 : 0;
  return {
    asked: s.asked + 1,
    correct: s.correct + (ok ? 1 : 0),
    streak,
    bestStreak: Math.max(s.bestStreak, streak),
    byKind: { ...s.byKind, [q.kind]: bump(s.byKind[q.kind], ok) },
    byView: { ...s.byView, [q.viewId]: bump(s.byView[q.viewId], ok) },
    byStructure: q.kind === 'view' ? s.byStructure : { ...s.byStructure, [q.target.id]: bump(s.byStructure[q.target.id], ok) },
  };
}

/** Share correct, 0..1 (0 before any answer). */
export function accuracy(t: Tally): number {
  return t.asked === 0 ? 0 : t.correct / t.asked;
}

/** Ids (views or structures) answered wrong at least once, weakest first (lowest accuracy, then most asked). */
export function weakest(tallies: Readonly<Record<string, Tally>>): string[] {
  return Object.entries(tallies)
    .filter(([, t]) => t.correct < t.asked)
    .sort(([a, x], [b, y]) => accuracy(x) - accuracy(y) || y.asked - x.asked || a.localeCompare(b))
    .map(([id]) => id);
}
