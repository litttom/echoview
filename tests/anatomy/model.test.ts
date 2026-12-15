import { describe, expect, it } from 'vitest';
import { drawOrder, validateParts, type Part } from '../../src/core';
import {
  BLOOD_CONNECTIONS,
  MODEL_TRIANGLE_BUDGET,
  buildHeartModel,
  pointInMesh,
  triangleCount,
  verticesInside,
} from '../../src/anatomy';

const parts = buildHeartModel();
const byId = new Map(parts.map((p) => [p.id, p] as const));
const part = (id: string): Part => {
  const p = byId.get(id);
  if (!p) throw new Error(`no part ${id}`);
  return p;
};

describe('anatomy model: schema', () => {
  it('validates against the src/core part schema (labels, colours, closed outward meshes, nesting)', () => {
    expect(validateParts(parts)).toEqual([]);
  });

  it('has every structure the plan names', () => {
    const required = [
      'lv-wall', 'lv-cavity', 'rv-wall', 'rv-cavity', 'la-wall', 'la-cavity', 'ra-wall', 'ra-cavity',
      'aorta-wall', 'aorta-lumen', 'pa-wall', 'pa-lumen',
      'mitral-anterior-leaflet', 'mitral-posterior-leaflet', 'tricuspid-valve', 'aortic-valve', 'pulmonary-valve',
      'iv-septum', 'ia-septum', 'papillary-anterolateral', 'papillary-posteromedial',
      'pericardium', 'ivc-wall', 'ivc-lumen', 'svc-wall', 'svc-lumen', 'chest',
    ];
    for (const id of required) expect(byId.has(id), id).toBe(true);
  });

  it('gives every part a distinct label', () => {
    const labels = parts.map((p) => p.label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('marks cavities and lumens as blood and nests each inside its wall', () => {
    for (const p of parts) {
      if (p.id.endsWith('-cavity') || p.id.endsWith('-lumen')) {
        expect(p.kind, p.id).toBe('blood');
        expect(p.inside, p.id).toBe(p.id.replace(/-(cavity|lumen)$/, '-wall'));
      } else {
        expect(p.kind, p.id).toBe('tissue');
      }
    }
  });

  it('paints every wall and septum before any blood, and valves last', () => {
    const order = drawOrder(parts);
    const lastTissueAtDepth1 = Math.max(...order.map((id, i) => (part(id).kind === 'tissue' && part(id).inside === 'chest' ? i : -1)));
    const firstBlood = order.findIndex((id) => part(id).kind === 'blood');
    expect(lastTissueAtDepth1).toBeLessThan(firstBlood);
    for (const v of ['mitral-anterior-leaflet', 'tricuspid-valve', 'aortic-valve', 'pulmonary-valve']) {
      expect(order.indexOf(v)).toBeGreaterThan(order.lastIndexOf(order.filter((id) => part(id).kind === 'blood').at(-1)!));
    }
  });
});

describe('anatomy model: geometry', () => {
  it('puts each part geometrically inside the part it names as `inside`', () => {
    for (const p of parts) {
      if (p.inside === undefined) continue;
      const total = p.mesh.positions.length / 3;
      expect(verticesInside(p.mesh, part(p.inside).mesh), `${p.id} inside ${p.inside}`).toBe(total);
    }
  });

  it('keeps blood pools apart except where a valve or vessel opening joins them', () => {
    const allowed = new Set(BLOOD_CONNECTIONS.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));
    const blood = parts.filter((p) => p.kind === 'blood');
    const leaks: string[] = [];
    for (const a of blood) {
      for (const b of blood) {
        if (a === b || allowed.has(`${a.id}|${b.id}`)) continue;
        const n = verticesInside(a.mesh, b.mesh);
        if (n > 0) leaks.push(`${a.id} has ${n} vertices inside ${b.id}`);
      }
    }
    expect(leaks).toEqual([]);
  });

  it('joins every declared connection (the blood pools really meet)', () => {
    for (const [a, b] of BLOOD_CONNECTIONS) {
      const n = verticesInside(part(a).mesh, part(b).mesh) + verticesInside(part(b).mesh, part(a).mesh);
      expect(n, `${a} ~ ${b}`).toBeGreaterThan(0);
    }
  });

  it('has the anterior chest skin at the frame origin', () => {
    const chest = part('chest').mesh;
    expect(pointInMesh([0, 2, 0], chest)).toBe(true);
    expect(pointInMesh([0, -2, 0], chest)).toBe(false);
  });

  it(`stays within the model triangle budget (${MODEL_TRIANGLE_BUDGET})`, () => {
    expect(triangleCount(parts)).toBeLessThanOrEqual(MODEL_TRIANGLE_BUDGET);
  });

  it('is deterministic', () => {
    expect(buildHeartModel()).toBe(parts); // cached
  });
});
