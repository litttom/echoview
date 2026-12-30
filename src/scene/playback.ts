import { BufferAttribute, BufferGeometry, Mesh, MeshLambertMaterial, type Sphere } from 'three';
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

export function createScenePlayback(content: Pick<SceneContent, 'patient' | 'parts'>): ScenePlayback {
  const frames = new Map<number, { moved: ReadonlyMap<string, Shape>; added: readonly Mesh[]; own: readonly Mesh[]; bytes: number }>();
  const rest = new Map<string, Shape>();
  let shownAdded: readonly Mesh[] = [];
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
  const swapAdded = (added: readonly Mesh[]): void => {
    if (shownAdded.length) content.patient.remove(...shownAdded);
    if (added.length) content.patient.add(...added);
    shownAdded = added;
  };
  const free = (added: readonly Mesh[]): void => {
    for (const m of added) {
      m.geometry.dispose();
      (m.material as MeshLambertMaterial).dispose();
    }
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
        const g = new BufferGeometry();
        g.setAttribute('position', new BufferAttribute(m.positions, 3));
        g.setAttribute('normal', new BufferAttribute(m.normals, 3));
        moved.set(m.id, shapeOf(g));
        bytes += m.positions.byteLength + m.normals.byteLength;
      }
      const fresh = new Set(frame.added.map((p) => p.id));
      const own = frame.added.map((p) => {
        const g = new BufferGeometry();
        g.setAttribute('position', new BufferAttribute(Float32Array.from(p.mesh.positions), 3));
        g.setIndex(new BufferAttribute(Uint32Array.from(p.mesh.indices), 1));
        g.computeVertexNormals();
        const mesh = new Mesh(g, new MeshLambertMaterial({ color: p.colour }));
        mesh.name = p.id;
        bytes += 8 * p.mesh.positions.length + 4 * p.mesh.indices.length;
        return mesh;
      });
      // each frame frees only the meshes it made itself
      frames.set(i, { moved, added: [...(base?.added.filter((m) => !fresh.has(m.name)) ?? []), ...own], own, bytes });
    },
    show(i) {
      const f = frames.get(i);
      if (!f) return false;
      for (const [id, still] of rest) put(id, f.moved.get(id) ?? still);
      swapAdded(f.added);
      at = i;
      return true;
    },
    clear() {
      for (const [id, still] of rest) put(id, still);
      swapAdded([]);
      at = null;
      for (const f of frames.values()) free(f.own);
      frames.clear();
      rest.clear();
    },
    shown: () => at,
    count: () => frames.size,
    bytes: () => [...frames.values()].reduce((n, f) => n + f.bytes, 0),
  };
}
