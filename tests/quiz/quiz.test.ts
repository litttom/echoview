import { describe, expect, it } from 'vitest';
import { DEFAULT_SECTOR, planeFromPose, type Part } from '../../src/core';
import { buildHeartModel } from '../../src/anatomy';
import { sliceParts, type Slice } from '../../src/slice/geometry';
import { VIEW_IDS, viewPresets, type ViewId } from '../../src/views';
import {
  QUESTION_KINDS,
  accuracy,
  addAnswer,
  buildDeck,
  checkAnswer,
  checkName,
  checkTap,
  checkView,
  emptyScore,
  nameQuestion,
  pointOnPart,
  quizData,
  quizView,
  seededRandom,
  structurePool,
  tapQuestion,
  viewQuestion,
  weakest,
  type NameQuestion,
  type ViewQuestion,
} from '../../src/quiz';

const parts = buildHeartModel();
const presets = viewPresets(parts);
const data = quizData(parts, presets);
const slices = new Map<ViewId, Slice>(presets.map((v) => [v.id, sliceParts(parts, planeFromPose(v.pose))]));
const slice = (id: ViewId) => slices.get(id)!;

describe('quiz data: only presets and labels', () => {
  it('has every preset, in order, with its expected parts as targets and the model labels', () => {
    expect(data.views.map((v) => v.id)).toEqual([...VIEW_IDS]);
    for (const p of presets) {
      const v = quizView(data, p.id);
      expect(v.name).toBe(p.name);
      expect(v.short).toBe(p.short);
      expect(v.window).toBe(p.window);
      expect(v.targets.map((t) => t.id)).toEqual([...p.expected]);
      for (const t of v.targets) expect(t.label).toBe(parts.find((x) => x.id === t.id)!.label);
    }
  });

  it('carries a label fix straight into the prompts and choices', () => {
    const renamed: Part[] = parts.map((p) => (p.id === 'lv-cavity' ? { ...p, label: 'LV cavity (renamed)' } : p));
    const d = quizData(renamed, presets);
    const v = quizView(d, 'plax');
    const target = v.targets.find((t) => t.id === 'lv-cavity')!;
    expect(tapQuestion(v, target).prompt).toBe('Tap the LV cavity (renamed)');
    expect(nameQuestion(d, v, target, seededRandom(3)).choices.map((c) => c.label)).toContain('LV cavity (renamed)');
  });

  it('carries a preset fix straight into the targets', () => {
    const fixed = presets.map((p) => (p.id === 'psax-apex' ? { ...p, expected: [...p.expected, 'rv-cavity'] } : p));
    expect(quizView(quizData(parts, fixed), 'psax-apex').targets.map((t) => t.id)).toContain('rv-cavity');
  });

  it('refuses a preset that expects a part the model lacks', () => {
    const broken = presets.map((p) => (p.id === 'a4c' ? { ...p, expected: [...p.expected, 'no-such-part'] } : p));
    expect(() => quizData(parts, broken)).toThrow(/a4c expects part no-such-part/);
  });

  it('draws distractors only from structures the presets name', () => {
    const pool = new Set(structurePool(data).map((s) => s.id));
    expect(pool.has('chest')).toBe(false);
    expect(pool.has('lung-left')).toBe(false);
    for (const p of presets) for (const id of p.expected) expect(pool.has(id)).toBe(true);
  });
});

describe('quiz deck', () => {
  const deck = buildDeck(data, { seed: 7 });

  it('gives every preset every question kind by default', () => {
    expect(deck).toHaveLength(VIEW_IDS.length * QUESTION_KINDS.length);
    for (const id of VIEW_IDS) {
      expect(new Set(deck.filter((q) => q.viewId === id).map((q) => q.kind))).toEqual(new Set(QUESTION_KINDS));
    }
  });

  it('shows every view once before any view twice', () => {
    for (let r = 0; r < 3; r++) {
      expect(new Set(deck.slice(r * 12, r * 12 + 12).map((q) => q.viewId)).size).toBe(12);
    }
  });

  it('is the same for the same seed and differs for another', () => {
    expect(buildDeck(data, { seed: 7 })).toEqual(deck);
    expect(buildDeck(data, { seed: 8 }).map((q) => q.viewId)).not.toEqual(deck.map((q) => q.viewId));
  });

  it('honours kinds, views and length', () => {
    const d = buildDeck(data, { kinds: ['tap'], views: ['a4c', 'plax'], length: 9, seed: 2 });
    expect(d).toHaveLength(9);
    expect(d.every((q) => q.kind === 'tap' && (q.viewId === 'a4c' || q.viewId === 'plax'))).toBe(true);
    expect(() => buildDeck(data, { kinds: [] })).toThrow();
    expect(() => buildDeck(data, { views: [] })).toThrow();
  });

  it('asks every target of a view before repeating one', () => {
    const v = quizView(data, 'a4c');
    const d = buildDeck(data, { kinds: ['tap'], views: ['a4c'], length: v.targets.length, seed: 5 });
    const asked = d.map((q) => (q.kind === 'tap' ? q.target.id : ''));
    expect(new Set(asked)).toEqual(new Set(v.targets.map((t) => t.id)));
  });
});

describe('name and view questions: choices', () => {
  it('gives four choices with distinct labels, the target among them, for every target of every preset', () => {
    for (const v of data.views) {
      for (const t of v.targets) {
        const q = nameQuestion(data, v, t, seededRandom(11));
        expect(q.choices).toHaveLength(4);
        expect(q.choices.map((c) => c.id)).toContain(t.id);
        expect(new Set(q.choices.map((c) => c.label)).size).toBe(4);
      }
    }
  });

  it('prefers structures of the same view and kind as distractors', () => {
    const v = quizView(data, 'a4c');
    const t = v.targets.find((x) => x.id === 'lv-cavity')!;
    const q = nameQuestion(data, v, t, seededRandom(1));
    // a4c shows three other blood cavities: they are the distractors
    expect(new Set(q.choices.map((c) => c.id))).toEqual(new Set(['lv-cavity', 'rv-cavity', 'la-cavity', 'ra-cavity']));
  });

  it('gives views from the same window first, the shown view among four distinct ones', () => {
    for (const v of data.views) {
      const q = viewQuestion(data, v, seededRandom(4));
      expect(q.choices).toHaveLength(4);
      expect(new Set(q.choices.map((c) => c.id)).size).toBe(4);
      expect(q.choices.map((c) => c.id)).toContain(v.id);
      const sameWindow = data.views.filter((x) => x.window === v.window && x.id !== v.id).length;
      const shownSame = q.choices.filter((c) => c.id !== v.id && c.window === v.window).length;
      expect(shownSame).toBe(Math.min(3, sameWindow));
    }
  });

  it('checks name and view answers', () => {
    const v = quizView(data, 'plax');
    const q = nameQuestion(data, v, v.targets[0]!, seededRandom(2)) as NameQuestion;
    const wrong = q.choices.find((c) => c.id !== q.target.id)!;
    expect(checkName(q, q.target.id)).toMatchObject({ correct: true, expectedLabel: q.target.label });
    expect(checkName(q, wrong.id)).toMatchObject({ correct: false, givenId: wrong.id, givenLabel: wrong.label });
    const vq = viewQuestion(data, v, seededRandom(2)) as ViewQuestion;
    const wv = vq.choices.find((c) => c.id !== 'plax')!;
    expect(checkView(vq, 'plax')).toMatchObject({ correct: true, expectedLabel: v.name });
    expect(checkView(vq, wv.id)).toMatchObject({ correct: false, givenLabel: wv.name });
    expect(checkAnswer(data, vq, { choice: 'plax' }).correct).toBe(true);
    expect(() => checkAnswer(data, vq, { tap: { lateral: 0, depth: 50 }, slice: slice('plax') })).toThrow();
  });
});

describe('tap questions on the echo slice', () => {
  it('every target of every preset can be found and tapped inside the sector', () => {
    for (const v of data.views) {
      for (const t of v.targets) {
        const p = pointOnPart(slice(v.id), t.id);
        expect(p, `${v.id}: ${t.id}`).toBeDefined();
        const r = checkTap(data, tapQuestion(v, t), slice(v.id), p!, { toleranceMm: 0 });
        expect(r, `${v.id}: ${t.id}`).toMatchObject({ correct: true, givenId: t.id, givenLabel: t.label });
      }
    }
  });

  it('a tap on another structure is wrong and names what was tapped', () => {
    for (const v of data.views) {
      const [a, b] = v.targets.filter((t) => t.kind === 'blood');
      if (!a || !b) continue;
      const p = pointOnPart(slice(v.id), b.id)!;
      const r = checkTap(data, tapQuestion(v, a), slice(v.id), p, { toleranceMm: 0 });
      expect(r, v.id).toMatchObject({ correct: false, expectedId: a.id, givenId: b.id, givenLabel: b.label });
    }
  });

  it('a tap outside the sector hits nothing', () => {
    const v = quizView(data, 'a4c');
    const r = checkTap(data, tapQuestion(v, v.targets[0]!), slice('a4c'), { lateral: DEFAULT_SECTOR.depthMm, depth: 1 });
    expect(r).toMatchObject({ correct: false, givenId: undefined, givenLabel: undefined });
  });

  it('the tolerance forgives a near miss on a thin leaflet, not a far one', () => {
    const v = quizView(data, 'plax');
    const t = v.targets.find((x) => x.id === 'mitral-anterior-leaflet')!;
    const s = slice('plax');
    const on = pointOnPart(s, t.id)!;
    // walk sideways off the leaflet until the topmost structure changes
    let off = on;
    for (let dl = 0.25; dl < 20; dl += 0.25) {
      off = { lateral: on.lateral + dl, depth: on.depth };
      if (!checkTap(data, tapQuestion(v, t), s, off, { toleranceMm: 0 }).correct) break;
    }
    expect(checkTap(data, tapQuestion(v, t), s, off, { toleranceMm: 0 }).correct).toBe(false);
    expect(checkTap(data, tapQuestion(v, t), s, off).correct).toBe(true);
    const far = { lateral: on.lateral + 30, depth: on.depth + 30 };
    expect(checkTap(data, tapQuestion(v, t), s, far).correct).toBe(false);
  });

  it('checkAnswer routes a tap', () => {
    const v = quizView(data, 'a4c');
    const q = tapQuestion(v, v.targets[0]!);
    const p = pointOnPart(slice('a4c'), q.target.id)!;
    expect(checkAnswer(data, q, { tap: p, slice: slice('a4c') }).correct).toBe(true);
    expect(() => checkAnswer(data, q, { choice: q.target.id })).toThrow();
  });
});

describe('quiz score', () => {
  it('counts totals, streaks and tallies by kind, view and structure', () => {
    const v = quizView(data, 'a4c');
    const tq = tapQuestion(v, v.targets[0]!);
    const vq = viewQuestion(data, v, seededRandom(1));
    let s = emptyScore();
    s = addAnswer(s, tq, { correct: true, expectedId: tq.target.id, givenId: tq.target.id, expectedLabel: '', givenLabel: '' });
    s = addAnswer(s, vq, checkView(vq, 'a4c'));
    s = addAnswer(s, tq, { correct: false, expectedId: tq.target.id, givenId: 'x', expectedLabel: '', givenLabel: undefined });
    s = addAnswer(s, vq, checkView(vq, 'a4c'));
    expect(s).toMatchObject({ asked: 4, correct: 3, streak: 1, bestStreak: 2 });
    expect(s.byKind).toEqual({ tap: { asked: 2, correct: 1 }, name: { asked: 0, correct: 0 }, view: { asked: 2, correct: 2 } });
    expect(s.byView['a4c']).toEqual({ asked: 4, correct: 3 });
    expect(s.byStructure).toEqual({ [tq.target.id]: { asked: 2, correct: 1 } });
    expect(accuracy(s)).toBe(0.75);
    expect(accuracy(emptyScore())).toBe(0);
    expect(weakest({ a: { asked: 2, correct: 1 }, b: { asked: 1, correct: 0 }, c: { asked: 3, correct: 3 } })).toEqual(['b', 'a']);
  });
});
