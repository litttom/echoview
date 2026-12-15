/**
 * What the quiz is built from (plan step Q1, architecture decision 5): the
 * view presets (`src/views`) and the part labels (`src/anatomy`), nothing
 * else. A fix to a preset's expected parts or to a label carries straight
 * into the questions; no quiz text names a structure or a view by hand.
 */
import type { Part } from '../core';
import type { EchoWindow, ViewId, ViewPreset } from '../views';

/** A structure the quiz can ask about: a part id and its display label. */
export interface QuizStructure {
  readonly id: string;
  readonly label: string;
  readonly kind: Part['kind'];
}

/** A view as the quiz sees it. */
export interface QuizView {
  readonly id: ViewId;
  readonly name: string;
  readonly short: string;
  readonly window: EchoWindow;
  /** The structures the preset must show (its `expected` list), in preset order: the targets of structure questions. */
  readonly targets: readonly QuizStructure[];
}

export interface QuizData {
  /** In the presets' order (`VIEW_IDS`). */
  readonly views: readonly QuizView[];
  /** Every labelled part of the model, by id: the pool for distractors and for naming a wrong tap. */
  readonly structures: ReadonlyMap<string, QuizStructure>;
}

/**
 * The quiz data for a model and its presets. Throws if a preset expects a
 * part the model lacks (a preset/model mismatch, which the view tests catch
 * too), so a broken preset never turns into a silent, shorter quiz.
 */
export function quizData(parts: readonly Part[], presets: readonly ViewPreset[]): QuizData {
  const structures = new Map<string, QuizStructure>(
    parts.map((p) => [p.id, Object.freeze({ id: p.id, label: p.label, kind: p.kind })]),
  );
  const views = presets.map((v) =>
    Object.freeze({
      id: v.id,
      name: v.name,
      short: v.short,
      window: v.window,
      targets: Object.freeze(
        v.expected.map((id) => {
          const s = structures.get(id);
          if (!s) throw new Error(`quiz: view ${v.id} expects part ${id}, which the model does not have`);
          return s;
        }),
      ),
    }),
  );
  return Object.freeze({ views: Object.freeze(views), structures });
}
