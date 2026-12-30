import { describe, expect, it } from 'vitest';
import type { BufferAttribute } from 'three';
import { NORMAL_CONDITIONS, heartState, loopStates, type HeartState } from '../../src/core';
import { SCENE_TRIANGLE_BUDGET, buildHeartModel, createHeartModel } from '../../src/anatomy';
import { createSceneContent, drawables, visibleTriangles } from '../../src/scene/content';
import { createScenePlayback } from '../../src/scene/playback';
import { DEMO_POSE } from '../../src/scene/pose';
import { answerer, type MeshFrame } from '../../src/slice/reply';

/** The 3D scene plays the phases the worker built (plan step K1, §4 decision 2). */

const rest = buildHeartModel();
const model = createHeartModel(rest);
const states = loopStates(NORMAL_CONDITIONS, { phases: 4, beatsPerBreath: 1 });
const frame = (s: HeartState): MeshFrame => {
  const r = answerer(model.parts)({ seq: 0, meshes: s });
  if (!('meshes' in r)) throw new Error('no meshes');
  return r.meshes;
};
const setup = () => {
  const content = createSceneContent(rest, DEMO_POSE);
  return { content, playback: createScenePlayback(content) };
};
const positions = (c: ReturnType<typeof setup>['content'], id: string) => Array.from((c.parts.get(id)!.geometry.getAttribute('position') as BufferAttribute).array);
const meshOf = (s: HeartState, id: string) => Array.from(model.parts(s).find((p) => p.id === id)!.mesh.positions);

describe('scene playback', () => {
  it('shows a phase, the next one, and the rest heart again', () => {
    const { content, playback } = setup();
    states.forEach((s, i) => playback.set(i, frame(s)));
    expect(playback.show(1)).toBe(true);
    expect(positions(content, 'lv-wall')).toEqual(meshOf(states[1]!, 'lv-wall'));
    expect(playback.show(2)).toBe(true);
    expect(positions(content, 'lv-wall')).toEqual(meshOf(states[2]!, 'lv-wall'));
    expect(playback.show(0)).toBe(true); // end-diastole, which moves nothing
    expect(positions(content, 'lv-wall')).toEqual(meshOf(states[0]!, 'lv-wall'));
    playback.show(2);
    playback.clear();
    expect(positions(content, 'lv-wall')).toEqual(meshOf(heartState(), 'lv-wall'));
    expect(playback.bytes()).toBe(0);
  });

  it('takes the later beats as what differs from the first, and shows them whole', () => {
    const { content, playback } = setup();
    const [first, later] = [heartState({ cardiac: 0.25 }), heartState({ cardiac: 0.25, breathing: 0.5 })];
    const r = answerer(model.parts)({ seq: 0, meshes: later, like: first });
    if (!('meshes' in r)) throw new Error('no meshes');
    expect(r.meshes.moved.map((m) => m.id).sort()).toEqual(['ivc-lumen', 'ivc-wall']);
    playback.set(1, frame(first));
    const held = playback.bytes();
    playback.set(5, r.meshes, 1);
    expect(playback.bytes() - held).toBeLessThan(held / 5);
    playback.show(5);
    for (const id of ['lv-wall', 'ivc-lumen']) expect(positions(content, id)).toEqual(meshOf(later, id));
    playback.show(1);
    for (const id of ['lv-wall', 'ivc-lumen']) expect(positions(content, id)).toEqual(meshOf(first, id));
  });

  it('keeps the shown phase when one is not there yet', () => {
    const { content, playback } = setup();
    playback.set(1, frame(states[1]!));
    playback.show(1);
    expect(playback.show(3)).toBe(false);
    expect(positions(content, 'lv-wall')).toEqual(meshOf(states[1]!, 'lv-wall'));
  });

  it('draws as many objects and triangles as the still scene, within budget', () => {
    const { content, playback } = setup();
    const before = [drawables(content.scene).length, visibleTriangles(content.scene)];
    playback.set(1, frame(states[1]!));
    playback.show(1);
    expect([drawables(content.scene).length, visibleTriangles(content.scene)]).toEqual(before);
    expect(before[0]).toBeLessThanOrEqual(60);
    expect(before[1]).toBeLessThanOrEqual(SCENE_TRIANGLE_BUDGET);
  });

  it('keeps labels, highlights and picking working on the moving part', () => {
    const { content, playback } = setup();
    playback.set(1, frame(states[1]!));
    playback.show(1);
    content.setHighlight('lv-wall');
    expect(content.highlight()).toBe('lv-wall');
    const mesh = content.parts.get('lv-wall')!;
    const s = mesh.geometry.boundingSphere!;
    const p = mesh.geometry.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < p.count; i++) expect(Math.hypot(p.getX(i) - s.center.x, p.getY(i) - s.center.y, p.getZ(i) - s.center.z)).toBeLessThanOrEqual(s.radius + 1e-3);
  });

  it('adds a part that exists only in this state, and takes it away with the loop', () => {
    const { content, playback } = setup();
    const pap = rest.find((p) => p.id === 'papillary-anterolateral')!;
    const n = drawables(content.scene).length;
    playback.set(0, { state: states[0]!, moved: [], added: [{ ...pap, id: 'test-fluid', kind: 'fluid' }] });
    playback.show(0);
    expect(drawables(content.scene)).toHaveLength(n + 1);
    playback.clear();
    expect(drawables(content.scene)).toHaveLength(n);
  });
});
