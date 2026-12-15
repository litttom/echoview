import { describe, expect, it } from 'vitest';
import type { MeshLambertMaterial } from 'three';
import { buildHeartModel } from '../../src/anatomy';
import { rotatePose, tiltPose } from '../../src/core';
import { ProbeControlModel } from '../../src/controls';
import { HIGHLIGHT_CONTEXT_OPACITY, HIGHLIGHT_ORDER, SEE_THROUGH, createSceneContent, greyOf } from '../../src/scene';
import { labelOrder } from '../../src/slice';
import { VIEW_IDS, viewPresets } from '../../src/views';
import { nextHighlight, selectedView, viewButtons, VIEW_BUTTON_TEXT } from '../../src/app/linking';

const presets = viewPresets();

describe('View row (M1)', () => {
  it('has one button per preset, in exam order, with distinct short text and the full name', () => {
    const b = viewButtons(presets);
    expect(b.map((x) => x.id)).toEqual([...VIEW_IDS]);
    expect(b).toHaveLength(12);
    expect(new Set(b.map((x) => x.text)).size).toBe(12);
    for (const x of b) {
      expect(x.name).toBe(presets.find((p) => p.id === x.id)!.name);
      expect(x.text.length).toBeLessThanOrEqual(9);
    }
    expect(Object.keys(VIEW_BUTTON_TEXT).sort()).toEqual([...VIEW_IDS].sort());
  });

  it('selects each preset when the probe is on it, through the controls', () => {
    const model = new ProbeControlModel(presets, 'plax');
    for (const p of presets) {
      model.setPreset(p.id);
      expect(selectedView(model.pose(), presets)).toBe(p.id);
    }
  });

  it('selects nothing once the probe is turned or tilted off the preset', () => {
    const a4c = presets.find((p) => p.id === 'a4c')!.pose;
    expect(selectedView(rotatePose(a4c, 5), presets)).toBeNull();
    expect(selectedView(tiltPose(a4c, 3), presets)).toBeNull();
  });
});

describe('highlight (M1)', () => {
  it('a tap selects a structure, a tap on it again or on nothing clears it', () => {
    expect(nextHighlight(null, 'lv-cavity')).toBe('lv-cavity');
    expect(nextHighlight('lv-cavity', 'rv-cavity')).toBe('rv-cavity');
    expect(nextHighlight('lv-cavity', 'lv-cavity')).toBeNull();
    expect(nextHighlight('lv-cavity', undefined)).toBeNull();
    expect(nextHighlight(null, undefined)).toBeNull();
  });

  it('the 3D scene shows a highlighted cavity on top in its own colour and restores it after', () => {
    const parts = buildHeartModel();
    const c = createSceneContent(parts, presets[0]!.pose);
    const lv = c.parts.get('lv-cavity')!;
    const before = { material: lv.material, visible: lv.visible, order: lv.renderOrder };
    expect(before.visible).toBe(false);
    c.setHighlight('lv-cavity');
    expect(c.highlight()).toBe('lv-cavity');
    expect(lv.visible).toBe(true);
    expect(lv.renderOrder).toBe(HIGHLIGHT_ORDER);
    const m = lv.material as MeshLambertMaterial;
    expect(m.depthTest).toBe(false);
    expect(`#${m.color.getHexString()}`).toBe(parts.find((p) => p.id === 'lv-cavity')!.colour.toLowerCase());
    c.setHighlight('rv-cavity');
    expect(lv.material).toBe(before.material);
    expect(lv.visible).toBe(false);
    expect(lv.renderOrder).toBe(before.order);
    c.setHighlight('no-such-part');
    expect(c.highlight()).toBeNull();
    expect(c.parts.get('rv-cavity')!.visible).toBe(false);
  });

  it('a highlighted see-through context part stays see-through and depth-tested, so it never hides the heart', () => {
    const c = createSceneContent(buildHeartModel(), presets[0]!.pose);
    for (const id of Object.keys(SEE_THROUGH)) {
      const mesh = c.parts.get(id);
      if (!mesh) continue;
      const order = mesh.renderOrder;
      c.setHighlight(id);
      const m = mesh.material as MeshLambertMaterial;
      expect(m.opacity).toBe(HIGHLIGHT_CONTEXT_OPACITY);
      expect(m.depthTest).toBe(true);
      expect(mesh.renderOrder).toBe(order);
      c.setHighlight(null);
      expect(mesh.renderOrder).toBe(order);
    }
  });

  it('Color off greys every part at its luminance, on restores the A1 colours (also under a highlight)', () => {
    const parts = buildHeartModel();
    const c = createSceneContent(parts, presets[0]!.pose);
    c.setHighlight('lv-wall');
    c.setColour(false);
    c.setHighlight(null);
    for (const p of parts) {
      const m = c.parts.get(p.id)!.material as MeshLambertMaterial;
      expect(`#${m.color.getHexString()}`).toBe(greyOf(p.colour));
    }
    c.setColour(true);
    for (const p of parts) {
      const m = c.parts.get(p.id)!.material as MeshLambertMaterial;
      expect(`#${m.color.getHexString()}`).toBe(p.colour.toLowerCase());
    }
    expect(greyOf('#ffffff')).toBe('#ffffff');
    expect(greyOf('#000000')).toBe('#000000');
  });

  it('names each part with its A1 label and colour', () => {
    const parts = buildHeartModel();
    const c = createSceneContent(parts, presets[0]!.pose);
    for (const p of parts) {
      const i = c.info(p.id)!;
      expect(i.label).toBe(p.label);
      expect(i.colour).toBe(p.colour);
    }
    expect(c.info('nope')).toBeUndefined();
  });
});

describe('label order (shared by echo and 3D)', () => {
  it('puts the highlighted part first, then blood, bright, tissue, air; only in-sector anchors', () => {
    const items = [
      { partId: 'wall', shade: 'tissue' as const, inSector: true },
      { partId: 'lung', shade: 'air' as const, inSector: true },
      { partId: 'cav', shade: 'blood' as const, inSector: true },
      { partId: 'out', shade: 'blood' as const, inSector: false },
      { partId: 'valve', shade: 'bright' as const, inSector: true },
    ];
    expect(labelOrder(items).map((i) => i.partId)).toEqual(['cav', 'valve', 'wall', 'lung']);
    expect(labelOrder(items, 'lung').map((i) => i.partId)).toEqual(['lung', 'cav', 'valve', 'wall']);
  });
});
