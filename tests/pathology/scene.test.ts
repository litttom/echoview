import { describe, expect, it } from 'vitest';
import type { Mesh } from 'three';
import { withConditions } from '../../src/core';
import { MODEL_TRIANGLE_BUDGET, SCENE_TRIANGLE_BUDGET, triangleCount } from '../../src/anatomy';
import { namedCondition } from '../../src/pathology';
import { createSceneContent, drawables, visibleTriangles } from '../../src/scene/content';
import { createScenePlayback } from '../../src/scene/playback';
import { DEMO_POSE } from '../../src/scene/pose';
import { answerer, type MeshFrame } from '../../src/slice/reply';
import { MOTION_BUDGET } from '../../src/slice/budget';
import { model, phasesOf, rest } from './helpers';

/** Fluid in the 3D scene: named, highlightable, see-through and within budget (plan step P2). */

const everything = () => withConditions({ pericardialFluid: namedCondition('pericardial-effusion-large').conditions.pericardialFluid, pleuralFluid: { leftMm: namedCondition('pleural-effusion-left').conditions.pleuralFluid.leftMm, rightMm: namedCondition('pleural-effusion-right').conditions.pleuralFluid.rightMm } });
const setup = (conditions = everything()) => {
  const content = createSceneContent(rest, DEMO_POSE);
  const playback = createScenePlayback(content);
  const answer = answerer(model.parts);
  phasesOf(conditions).forEach((s, i) => {
    const r = answer({ seq: i, meshes: s });
    if (!('meshes' in r)) throw new Error(r.error);
    playback.set(i, r.meshes as MeshFrame);
  });
  return { content, playback };
};

describe('fluid in the 3D scene', () => {
  it('is known by name and colour while it is there, and gone with the loop', () => {
    const { content, playback } = setup();
    playback.show(0);
    expect(content.info('pericardial-fluid')).toMatchObject({ label: 'Pericardial fluid' });
    expect(content.info('pleural-fluid-left')).toMatchObject({ label: 'Left pleural fluid' });
    playback.clear();
    expect(content.info('pericardial-fluid')).toBeUndefined();
    expect(drawables(content.scene)).toHaveLength(drawables(createSceneContent(rest, DEMO_POSE).scene).length);
  });

  it('can be highlighted, and stays so from phase to phase', () => {
    const { content, playback } = setup();
    playback.show(0);
    content.setHighlight('pericardial-fluid');
    expect(content.highlight()).toBe('pericardial-fluid');
    const look = (): unknown => (content.parts.get('pericardial-fluid') as Mesh).material;
    const lit = look();
    playback.show(3);
    expect(look()).toBe(lit);
    expect(drawables(content.scene)).toContain(content.parts.get('pericardial-fluid'));
    content.setHighlight(null);
    expect(look()).not.toBe(lit);
    content.setHighlight('pericardial-fluid');
    playback.clear();
    expect(content.highlight()).toBeNull();
  });

  it('lights up when it comes back, or first comes, while its highlight is asked for, as its caption says (P2-7)', () => {
    const { content, playback } = setup();
    playback.clear();
    content.setHighlight('pericardial-fluid');
    expect(content.highlight()).toBeNull();
    content.addPart(model.parts(phasesOf(everything())[0]!).find((p) => p.id === 'pericardial-fluid')!);
    expect(content.highlight()).toBe('pericardial-fluid');
    content.removePart('pericardial-fluid');
    content.setHighlight(null);
    content.addPart(model.parts(phasesOf(everything())[0]!).find((p) => p.id === 'pericardial-fluid')!);
    expect(content.highlight()).toBeNull();
  });

  it('never hides the heart: it is see-through', () => {
    const { content, playback } = setup();
    playback.show(0);
    for (const id of ['pericardial-fluid', 'pleural-fluid-left', 'pleural-fluid-right']) {
      const m = (content.parts.get(id) as Mesh).material as { transparent: boolean; opacity: number; depthWrite: boolean };
      expect(m, id).toMatchObject({ transparent: true, depthWrite: false });
      expect(m.opacity).toBeLessThan(0.6);
    }
  });

  it('keeps model and scene within their triangle and draw-call budgets with every fluid present', () => {
    const { content, playback } = setup();
    for (let i = 0; i < 8; i++) {
      playback.show(i);
      expect(drawables(content.scene).length).toBeLessThanOrEqual(MOTION_BUDGET.drawCalls);
      expect(visibleTriangles(content.scene)).toBeLessThanOrEqual(SCENE_TRIANGLE_BUDGET);
    }
    expect(triangleCount(model.parts(phasesOf(everything())[1]!))).toBeLessThanOrEqual(MODEL_TRIANGLE_BUDGET);
  });
});
