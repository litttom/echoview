import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  FrontSide,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Scene,
  type Object3D,
} from 'three';
import {
  DEFAULT_SECTOR,
  PATIENT_TO_THREE_MATRIX,
  patientToThree,
  planeFromPose,
  sectorOutline,
  type Part,
  type ProbePose,
  type SectorSettings,
  type Vec3,
} from '../core';

/**
 * The 3D scene's content (plan step B2), without a renderer so it can be
 * tested in Node: the chest and heart parts from A1, the probe glyph with its
 * index marker, and the scan sector as a translucent fan. Everything lives
 * under one `patient` group in the patient frame (LPS, mm); the group's matrix
 * is `PATIENT_TO_THREE_MATRIX`, the only conversion to Three.js space (§4.1).
 */

/** Context parts drawn see-through so the heart stays visible (as in A1's viewer). */
export const SEE_THROUGH: Readonly<Record<string, number>> = Object.freeze({
  chest: 0.12,
  'lung-left': 0.16,
  'lung-right': 0.16,
  liver: 0.22,
  pericardium: 0.28,
  sternum: 0.45,
  'pericardial-fluid': 0.4,
  'pleural-fluid-left': 0.4,
  'pleural-fluid-right': 0.4,
});

/** Fan segments along the far arc: 32 triangles in the fill. */
export const FAN_SEGMENTS = 32;

export const FAN_COLOUR = '#3fb8ff';
export const PROBE_COLOUR = '#d8dde3';
export const MARKER_COLOUR = '#ff8a00';

/** Probe glyph size, mm: width along the marker, length out of the body, thickness. */
export const PROBE_SIZE = Object.freeze({ width: 22, length: 70, thickness: 12 });

export interface SceneContent {
  readonly scene: Scene;
  /** Patient-frame group (matrix = `PATIENT_TO_THREE_MATRIX`). */
  readonly patient: Group;
  /** One mesh per anatomy part, keyed by part id. */
  readonly parts: ReadonlyMap<string, Mesh>;
  /** Probe glyph; its local frame is x = marker, y = out of the body (−beam), z = −normal. */
  readonly probe: Group;
  /** The index marker on the probe's marker side. */
  readonly marker: Mesh;
  /** Translucent fan fill and its outline, positions in the patient frame. */
  readonly fan: Mesh;
  readonly fanOutline: LineLoop;
  /** Centre of the heart parts in Three.js space, for the camera. */
  readonly focus: Vec3;
  setPose(pose: ProbePose, sector?: SectorSettings): void;
  pose(): ProbePose;
  sector(): SectorSettings;
  /**
   * Highlight one part (M1), or none: drawn in its own colour, glowing and on
   * top of everything (also a cavity, normally hidden inside its walls).
   * An id that is not there clears the highlight until its part is added.
   */
  setHighlight(partId: string | null): void;
  highlight(): string | null;
  /** Colour on: parts in their A1 colours (as the echo tint); off: grey at the same luminance. */
  setColour(on: boolean): void;
  colour(): boolean;
  /** Adds a part that exists only in some states (an effusion); it is then known like any other. Returns its mesh, the same one each time. */
  addPart(part: Part): Mesh;
  /** Takes an added part away again, with its highlight. */
  removePart(partId: string): void;
  /** A part's display name, A1 colour and bounding-sphere centre (patient frame, mm). */
  info(partId: string): { label: string; colour: string; centre: Vec3 } | undefined;
}

/** Grey with the luminance of a `#rrggbb` colour (Colour off). */
export function greyOf(hex: string): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const l = Math.round(0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255));
  const h = l.toString(16).padStart(2, '0');
  return `#${h}${h}${h}`;
}

/** Render order of the highlighted part: after the see-through context, so it shows through the chest. */
export const HIGHLIGHT_ORDER = 3;
/** Opacity of a highlighted see-through context part: stronger than its own, still see-through. */
export const HIGHLIGHT_CONTEXT_OPACITY = 0.35;

function partGeometry(part: Part): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(Float32Array.from(part.mesh.positions), 3));
  const n = part.mesh.positions.length / 3;
  g.setIndex(new BufferAttribute(n > 65535 ? Uint32Array.from(part.mesh.indices) : Uint16Array.from(part.mesh.indices), 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** A closed box with per-vertex colour, appended to `pos`/`col`/`idx` (outward CCW). */
function pushBox(
  pos: number[],
  col: number[],
  idx: number[],
  min: readonly [number, number, number],
  max: readonly [number, number, number],
  colour: Color,
): void {
  // 6 faces x 4 vertices, each face with its own corners (flat normals)
  const faces: [number, number, number][][] = [
    [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], // +x
    [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], // -x
    [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]], // +y
    [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], // -y
    [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], // +z
    [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], // -z
  ];
  for (const f of faces) {
    const base = pos.length / 3;
    for (const c of f) {
      pos.push(c[0] ? max[0] : min[0], c[1] ? max[1] : min[1], c[2] ? max[2] : min[2]);
      col.push(colour.r, colour.g, colour.b);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

/**
 * Probe glyph as two meshes in the probe's local frame: the body (from the
 * transducer face at y = 0 out of the body to y = length) and the index
 * marker, an orange ridge on the +x (marker) side near the face.
 */
function buildProbe(): { probe: Group; marker: Mesh } {
  const { width, length, thickness } = PROBE_SIZE;
  const probe = new Group();
  probe.name = 'probe';
  probe.matrixAutoUpdate = false;

  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const body = new Color(PROBE_COLOUR);
  pushBox(pos, col, idx, [-width / 2, 0, -thickness / 2], [width / 2, 14, thickness / 2], body); // head
  pushBox(pos, col, idx, [-width / 2.8, 14, -thickness / 2.6], [width / 2.8, length, thickness / 2.6], body); // handle
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const bodyMesh = new Mesh(g, new MeshLambertMaterial({ vertexColors: true }));
  bodyMesh.name = 'probe-body';
  probe.add(bodyMesh);

  const mpos: number[] = [];
  const mcol: number[] = [];
  const midx: number[] = [];
  pushBox(mpos, mcol, midx, [width / 2, 3, -thickness / 4], [width / 2 + 5, 11, thickness / 4], new Color(MARKER_COLOUR));
  const mg = new BufferGeometry();
  mg.setAttribute('position', new BufferAttribute(new Float32Array(mpos), 3));
  mg.setIndex(midx);
  mg.computeVertexNormals();
  const marker = new Mesh(mg, new MeshBasicMaterial({ color: MARKER_COLOUR }));
  marker.name = 'probe-marker';
  probe.add(marker);
  return { probe, marker };
}

function buildFan(): { fan: Mesh; fanOutline: LineLoop } {
  const n = FAN_SEGMENTS + 2; // apex + arc points
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(3 * n), 3));
  const idx: number[] = [];
  for (let i = 1; i <= FAN_SEGMENTS; i++) idx.push(0, i, i + 1);
  g.setIndex(idx);
  const fan = new Mesh(
    g,
    new MeshBasicMaterial({ color: FAN_COLOUR, transparent: true, opacity: 0.35, side: DoubleSide, depthWrite: false }),
  );
  fan.name = 'fan';
  fan.renderOrder = 3;
  // the outline shares the fill's position buffer: apex, arc, back to the apex
  const og = new BufferGeometry();
  og.setAttribute('position', g.getAttribute('position'));
  const fanOutline = new LineLoop(og, new LineBasicMaterial({ color: FAN_COLOUR }));
  fanOutline.name = 'fan-outline';
  fanOutline.renderOrder = 3;
  return { fan, fanOutline };
}

export function createSceneContent(parts: readonly Part[], initialPose: ProbePose): SceneContent {
  const scene = new Scene();
  scene.background = null;
  const patient = new Group();
  patient.name = 'patient';
  patient.matrixAutoUpdate = false;
  patient.matrix.fromArray(PATIENT_TO_THREE_MATRIX as number[]);
  patient.matrixWorldNeedsUpdate = true;
  scene.add(patient);

  scene.add(new HemisphereLight(0xffffff, 0x445066, 1.6));
  const sun = new DirectionalLight(0xffffff, 1.4);
  sun.position.set(150, 250, 400);
  scene.add(sun);

  const meshes = new Map<string, Mesh>();
  const named = new Map<string, Part>();
  const makeMesh = (part: Part): Mesh => {
    const alpha = SEE_THROUGH[part.id];
    const see = alpha !== undefined;
    const mesh = new Mesh(
      partGeometry(part),
      new MeshLambertMaterial({ color: part.colour, transparent: see, opacity: alpha ?? 1, depthWrite: !see, side: FrontSide }),
    );
    mesh.name = part.id;
    mesh.userData['partId'] = part.id;
    mesh.userData['kind'] = part.kind;
    // see-through context draws after the opaque heart, the outer chest last
    if (see) mesh.renderOrder = part.id === 'chest' ? 2 : 1;
    // cavities sit inside opaque walls: never visible in 3D, so not drawn
    mesh.visible = part.kind !== 'blood';
    meshes.set(part.id, mesh);
    named.set(part.id, part);
    patient.add(mesh);
    return mesh;
  };
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let heartParts = 0;
  for (const part of parts) {
    const mesh = makeMesh(part);
    if (SEE_THROUGH[part.id] === undefined) {
      const c = mesh.geometry.boundingSphere!.center;
      sx += c.x;
      sy += c.y;
      sz += c.z;
      heartParts++;
    }
  }
  const k = heartParts ? 1 / heartParts : 0;
  const focus = patientToThree([sx * k, sy * k, sz * k]);

  const { probe, marker } = buildProbe();
  const { fan, fanOutline } = buildFan();
  patient.add(probe, fan, fanOutline);

  let highlighted: string | null = null;
  let wanted: string | null = null; // asked for, though the part may not be there yet or any more
  let colourOn = true;
  let hiMaterial: MeshLambertMaterial | null = null;
  const restore = new Map<string, { material: Mesh['material']; visible: boolean; renderOrder: number }>();
  const highlight = (partId: string | null): void => {
    const id = partId !== null && meshes.has(partId) ? partId : null;
    if (id === highlighted) return;
    if (highlighted !== null) {
      const m = meshes.get(highlighted)!;
      const r = restore.get(highlighted)!;
      m.material = r.material;
      m.visible = r.visible;
      m.renderOrder = r.renderOrder;
      restore.delete(highlighted);
      hiMaterial?.dispose();
      hiMaterial = null;
    }
    highlighted = id;
    if (id === null) return;
    const m = meshes.get(id)!;
    restore.set(id, { material: m.material, visible: m.visible, renderOrder: m.renderOrder });
    const c = named.get(id)!.colour;
    // context parts (chest, lungs, liver …) stay see-through and in place, so they never hide the heart
    const context = SEE_THROUGH[id] !== undefined;
    hiMaterial = new MeshLambertMaterial({
      color: c,
      emissive: c,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: context ? HIGHLIGHT_CONTEXT_OPACITY : 0.9,
      depthTest: context,
      depthWrite: false,
      side: FrontSide,
    });
    m.material = hiMaterial;
    m.visible = true;
    if (!context) m.renderOrder = HIGHLIGHT_ORDER;
  };
  const setColour = (on: boolean): void => {
    colourOn = on;
    for (const [id, mesh] of meshes) {
      const mat = (restore.get(id)?.material ?? mesh.material) as MeshLambertMaterial;
      const c = named.get(id)!.colour;
      mat.color.set(on ? c : greyOf(c));
    }
  };

  let current = initialPose;
  let currentSector: SectorSettings = DEFAULT_SECTOR;

  const setPose = (pose: ProbePose, sector: SectorSettings = currentSector): void => {
    current = pose;
    currentSector = sector;
    // fan: apex + far arc, straight from src/core
    const pts = sectorOutline(pose, sector, FAN_SEGMENTS);
    const attr = fan.geometry.getAttribute('position') as BufferAttribute;
    pts.forEach((p, i) => attr.setXYZ(i, p[0], p[1], p[2]));
    attr.needsUpdate = true;
    fan.geometry.computeBoundingSphere();
    fanOutline.geometry.computeBoundingSphere();
    // probe: columns marker, −beam, −normal (a proper rotation), origin at the apex
    const plane = planeFromPose(pose);
    const m = plane.lateral;
    const b = plane.depth;
    const n = plane.normal;
    probe.matrix.set(
      m[0], -b[0], -n[0], pose.position[0],
      m[1], -b[1], -n[1], pose.position[1],
      m[2], -b[2], -n[2], pose.position[2],
      0, 0, 0, 1,
    );
    probe.matrixWorldNeedsUpdate = true;
  };
  setPose(initialPose);

  return {
    scene,
    patient,
    parts: meshes,
    probe,
    marker,
    fan,
    fanOutline,
    focus,
    setPose,
    pose: () => current,
    sector: () => currentSector,
    setHighlight(partId) {
      wanted = partId;
      highlight(partId);
    },
    highlight: () => highlighted,
    setColour,
    colour: () => colourOn,
    addPart(part) {
      const there = meshes.get(part.id);
      if (there) return there;
      const mesh = makeMesh(part);
      if (!colourOn) (mesh.material as MeshLambertMaterial).color.set(greyOf(part.colour));
      if (part.id === wanted) highlight(wanted);
      return mesh;
    },
    removePart(partId) {
      const mesh = meshes.get(partId);
      if (!mesh) return;
      if (highlighted === partId) highlight(null);
      patient.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as MeshLambertMaterial).dispose();
      meshes.delete(partId);
      named.delete(partId);
    },
    info(partId) {
      const part = named.get(partId);
      const mesh = meshes.get(partId);
      if (!part || !mesh) return undefined;
      const c = mesh.geometry.boundingSphere!.center;
      return { label: part.label, colour: part.colour, centre: [c.x, c.y, c.z] };
    },
  };
}

/** Drawable objects that would issue a draw call (visible meshes and lines). */
export function drawables(root: Object3D): Object3D[] {
  const out: Object3D[] = [];
  root.traverseVisible((o) => {
    if ((o as Mesh).isMesh || (o as LineLoop).isLine) out.push(o);
  });
  return out;
}

/** Triangles of the visible meshes (the renderer's count for one frame). */
export function visibleTriangles(root: Object3D): number {
  let t = 0;
  root.traverseVisible((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const g = m.geometry;
    t += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
  });
  return t;
}
