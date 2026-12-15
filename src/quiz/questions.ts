/**
 * Quiz questions (plan step Q1), generated from `QuizData` only:
 * - `tap`:  "Tap the left ventricle" on a preset's echo image;
 * - `name`: one structure highlighted, pick its name from choices;
 * - `view`: "Which view is this?", pick the view from choices.
 * Deterministic for a seed, so tests and the e2e run see the same deck.
 */
import type { ViewId } from '../views';
import type { QuizData, QuizStructure, QuizView } from './data';

export type QuestionKind = 'tap' | 'name' | 'view';
export const QUESTION_KINDS: readonly QuestionKind[] = ['tap', 'name', 'view'];

interface QuestionBase {
  readonly kind: QuestionKind;
  /** The preset whose echo image the question shows. */
  readonly viewId: ViewId;
  /** The instruction shown above the image. */
  readonly prompt: string;
}

/** Tap the named structure on the image. */
export interface TapQuestion extends QuestionBase {
  readonly kind: 'tap';
  readonly target: QuizStructure;
}

/** The highlighted structure: which is it? */
export interface NameQuestion extends QuestionBase {
  readonly kind: 'name';
  readonly target: QuizStructure;
  /** Candidate structures, the target among them, in display order. */
  readonly choices: readonly QuizStructure[];
}

/** Which view is shown? */
export interface ViewQuestion extends QuestionBase {
  readonly kind: 'view';
  /** Candidate views, the shown one among them, in display order. */
  readonly choices: readonly QuizView[];
}

export type Question = TapQuestion | NameQuestion | ViewQuestion;

/** Default number of choices for `name` and `view` questions. */
export const DEFAULT_CHOICES = 4;

/** A small seeded PRNG (mulberry32): `() => [0, 1)`. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A shuffled copy (Fisher-Yates). */
export function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** "Left ventricle" -> "left ventricle" in a sentence; leaves acronyms ("LV cavity", "IVC") alone. */
export const lowerFirst = (s: string): string => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/** The view, by id; throws for an id the data lacks. */
export function quizView(data: QuizData, id: ViewId): QuizView {
  const v = data.views.find((x) => x.id === id);
  if (!v) throw new Error(`quiz: no view ${id}`);
  return v;
}

/**
 * Every structure any preset expects, once each, in first-seen order: the
 * pool distractors come from. Only parts the presets name, so the choices
 * stay echo structures (no chest wall, no lung), and change with the presets.
 */
export function structurePool(data: QuizData): QuizStructure[] {
  const seen = new Map<string, QuizStructure>();
  for (const v of data.views) for (const t of v.targets) if (!seen.has(t.id)) seen.set(t.id, t);
  return [...seen.values()];
}

/**
 * Distractors for a structure in a view, most confusable first: other
 * structures of the same view and kind (blood/tissue), then the rest of the
 * view, then other views' structures of the same kind, then the rest. Random
 * within each tier. Never the target or a structure with the target's label.
 */
export function structureDistractors(data: QuizData, view: QuizView, target: QuizStructure, count: number, rand: () => number): QuizStructure[] {
  const inView = new Set(view.targets.map((t) => t.id));
  const labels = new Set([target.label]);
  const tiers: QuizStructure[][] = [[], [], [], []];
  for (const s of structurePool(data)) {
    if (s.id === target.id || s.label === target.label) continue;
    tiers[(inView.has(s.id) ? 0 : 2) + (s.kind === target.kind ? 0 : 1)]!.push(s);
  }
  const out: QuizStructure[] = [];
  for (const tier of tiers) {
    for (const s of shuffled(tier, rand)) {
      if (out.length >= count) return out;
      if (labels.has(s.label)) continue;
      labels.add(s.label);
      out.push(s);
    }
  }
  return out;
}

/** Distractor views, most confusable first: same window, then the rest; random within each. */
export function viewDistractors(data: QuizData, view: QuizView, count: number, rand: () => number): QuizView[] {
  const others = data.views.filter((v) => v.id !== view.id);
  const same = shuffled(others.filter((v) => v.window === view.window), rand);
  const rest = shuffled(others.filter((v) => v.window !== view.window), rand);
  return [...same, ...rest].slice(0, count);
}

export function tapQuestion(view: QuizView, target: QuizStructure): TapQuestion {
  return { kind: 'tap', viewId: view.id, target, prompt: `Tap the ${lowerFirst(target.label)}` };
}

export function nameQuestion(data: QuizData, view: QuizView, target: QuizStructure, rand: () => number, choices = DEFAULT_CHOICES): NameQuestion {
  const options = shuffled([target, ...structureDistractors(data, view, target, choices - 1, rand)], rand);
  return { kind: 'name', viewId: view.id, target, choices: options, prompt: 'Name the highlighted structure' };
}

export function viewQuestion(data: QuizData, view: QuizView, rand: () => number, choices = DEFAULT_CHOICES): ViewQuestion {
  const options = shuffled([view, ...viewDistractors(data, view, choices - 1, rand)], rand);
  return { kind: 'view', viewId: view.id, choices: options, prompt: 'Which view is this?' };
}

export interface DeckOptions {
  /** Question kinds to mix, in turn. Default: all three. */
  readonly kinds?: readonly QuestionKind[];
  /** Views to draw from. Default: every preset. */
  readonly views?: readonly ViewId[];
  /** Number of questions. Default: one per view and kind (every view gets every kind). */
  readonly length?: number;
  /** Seed for the order and the choices. Default 1. */
  readonly seed?: number;
  /** Choices per `name`/`view` question. Default 4. */
  readonly choices?: number;
}

/**
 * A deck of questions. The views come round in shuffled rounds, so every
 * chosen view appears before any appears twice; the kind moves on by one
 * each round (from a seeded start), so over `kinds.length` rounds every view
 * gets every kind; a view's targets come round the same way, so no
 * structure repeats in a view before all of them have been asked.
 */
export function buildDeck(data: QuizData, options: DeckOptions = {}): Question[] {
  const kinds = options.kinds ?? QUESTION_KINDS;
  if (kinds.length === 0) throw new Error('quiz: no question kinds');
  const views = (options.views ?? data.views.map((v) => v.id)).map((id) => quizView(data, id));
  if (views.length === 0) throw new Error('quiz: no views');
  const length = options.length ?? views.length * kinds.length;
  const choices = options.choices ?? DEFAULT_CHOICES;
  const rand = seededRandom(options.seed ?? 1);

  const targetQueues = new Map<ViewId, QuizStructure[]>();
  const nextTarget = (v: QuizView): QuizStructure => {
    let q = targetQueues.get(v.id);
    if (!q || q.length === 0) {
      q = shuffled(v.targets, rand);
      targetQueues.set(v.id, q);
    }
    return q.shift()!;
  };

  // which kind a view starts on depends on the seed, so a one-round deck does not always ask PLAX the same kind
  const shift = Math.floor(rand() * kinds.length);
  const deck: Question[] = [];
  let order: QuizView[] = [];
  for (let i = 0; i < length; i++) {
    const round = Math.floor(i / views.length);
    const slot = i % views.length;
    if (slot === 0) order = shuffled(views, rand);
    const view = order[slot]!;
    // a view's kind in a round: its fixed place in `views` plus the round, so each view cycles through all kinds
    const kind = kinds[(views.indexOf(view) + round + shift) % kinds.length]!;
    if (kind === 'view' || view.targets.length === 0) deck.push(viewQuestion(data, view, rand, choices));
    else if (kind === 'tap') deck.push(tapQuestion(view, nextTarget(view)));
    else deck.push(nameQuestion(data, view, nextTarget(view), rand, choices));
  }
  return deck;
}
