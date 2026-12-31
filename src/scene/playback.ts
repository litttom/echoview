import { BufferAttribute, BufferGeometry, type Sphere } from 'three';
import { vertexNormals } from '../anatomy';
import type { MeshFrame } from '../slice/reply';
import type { SceneContent } from './content';

/**
 * Plays the phases the builder made (`src/slice/source.ts`) in the 3D scene
 * (plan step K1, v2 §4 decision 2). A frame only swaps which vertex buffers
 * the parts are drawn from: no mesh is built, no draw call or triangle added,
 * and each buffer goes to the GPU once.
 */
export interface ScenePlayback {
  /** Keep the meshes of loop frame `i`; with `like`, parts it leaves out are as in that frame, which must be there. */
  set(i: number, frame: MeshFrame, like?: number): void;
  /** Show frame `i`; `false` (and the view stays as it is) while it is not there yet. */
  show(i: number): boolean;
  /** The frame on show, or `null` for the rest heart. */
  shown(): number | null;
  /** Drop every frame and show the rest heart. */
  clear(): void;
  /** Frames held. */
  count(): number;
  /** Vertex data held for the frames, bytes. */
  bytes(): number;
}

interface Shape {
  readonly position: BufferAttribute;
  readonly normal: BufferAttribute;
  readonly sphere: Sphere;
}

export function createScenePlayback(content: Pick<SceneContent, 'parts' | 'addPart' | 'removePart'>): ScenePlayback {
  const frames = new Map<number, { moved: ReadonlyMap<string, Shape>; added: ReadonlyMap<string, Shape>; bytes: number }>();
  const rest = new Map<string, Shape>();
  /** Parts the rest heart does not have: one mesh each, whose buffers are swapped like the others'. */
  const added = new Set<string>();
  let at: number | null = null;

  const shapeOf = (g: BufferGeometry): Shape => {
    if (!g.boundingSphere) g.computeBoundingSphere();
    return { position: g.getAttribute('position') as BufferAttribute, normal: g.getAttribute('normal') as BufferAttribute, sphere: g.boundingSphere! };
  };
  const put = (id: string, s: Shape): void => {
    const g = content.parts.get(id)?.geometry;
    if (!g || g.getAttribute('position') === s.position) return;
    g.setAttribute('position', s.position);
    g.setAttribute('normal', s.normal);
    g.boundingSphere = s.sphere;
  };
  const shape = (positions: Float32Array, normals: Float32Array): Shape => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(positions, 3));
    g.setAttribute('normal', new BufferAttribute(normals, 3));
    return shapeOf(g);
  };

  return {
    set(i, frame, like) {
      const base = like === undefined ? undefined : frames.get(like);
      const moved = new Map<string, Shape>(base?.moved);
      let bytes = 0;
      for (const m of frame.moved) {
        const part = content.parts.get(m.id);
        if (!part) continue;
        if (!rest.has(m.id)) rest.set(m.id, shapeOf(part.geometry));
        moved.set(m.id, shape(m.positions, m.normals));
        bytes += m.positions.byteLength + m.normals.byteLength;
      }
      const own = new Map<string, Shape>(base?.added);
      for (const p of frame.added) {
        const there = added.has(p.id);
        const { geometry } = content.addPart(p);
        if (geometry.getAttribute('position').count !== p.mesh.positions.length / 3) throw new Error(`${p.id} must keep its vertices through a loop`);
        if (!there) content.parts.get(p.id)!.visible = false; // until its frame is shown
        added.add(p.id);
        const positions = Float32Array.from(p.mesh.positions);
        own.set(p.id, shape(positions, vertexNormals(p.mesh)));
        bytes += 2 * positions.byteLength;
      }
      frames.set(i, { moved, added: own, bytes });
    },
    show(i) {
      const f = frames.get(i);
      if (!f) return false;
      for (const [id, still] of rest) put(id, f.moved.get(id) ?? still);
      for (const id of added) {
        const s = f.added.get(id);
        if (s) put(id, s);
        content.parts.get(id)!.visible = s !== undefined;
      }
      at = i;
      return true;
    },
    clear() {
      for (const [id, still] of rest) put(id, still);
      for (const id of added) content.removePart(id);
      added.clear();
      at = null;
      frames.clear();
      rest.clear();
    },
    shown: () => at,
    count: () => frames.size,
    bytes: () => [...frames.values()].reduce((n, f) => n + f.bytes, 0),
  };
}
