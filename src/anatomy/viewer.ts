/**
 * Test page for the anatomy model (plan step A1): renders every part in 3D
 * with plain WebGL (the app's Three.js scene is B2's), in the Three.js
 * orientation from `src/core` (Y up, viewer in front of the patient).
 * Drag to orbit, wheel or pinch to zoom, tick parts on and off.
 * Run: `npx vite` and open /src/anatomy/viewer.html.
 */
import { patientToThree, type Part, type Vec3 } from '../core';
import { MODEL_TRIANGLE_BUDGET, buildHeartModel, cardiac, triangleCount } from './index';

/** Context parts drawn see-through so the heart stays visible. */
const SEE_THROUGH: Record<string, number> = { chest: 0.12, 'lung-left': 0.18, 'lung-right': 0.18, liver: 0.25, pericardium: 0.3, sternum: 0.5 };

const canvas = document.getElementById('c') as HTMLCanvasElement;
const gl = canvas.getContext('webgl', { antialias: true });
if (!gl) throw new Error('WebGL unavailable');

const vs = `attribute vec3 p; attribute vec3 n; uniform mat4 mvp; varying vec3 vn;
void main(){ vn = n; gl_Position = mvp * vec4(p, 1.0); }`;
const fs = `precision mediump float; varying vec3 vn; uniform vec3 col; uniform float alpha; uniform vec3 light;
void main(){ float d = abs(dot(normalize(vn), light)); gl_FragColor = vec4(col * (0.35 + 0.65 * d), alpha); }`;

function shader(type: number, src: string): WebGLShader {
  const s = gl!.createShader(type)!;
  gl!.shaderSource(s, src);
  gl!.compileShader(s);
  if (!gl!.getShaderParameter(s, gl!.COMPILE_STATUS)) throw new Error(gl!.getShaderInfoLog(s) ?? 'shader');
  return s;
}
const prog = gl.createProgram()!;
gl.attachShader(prog, shader(gl.VERTEX_SHADER, vs));
gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, fs));
gl.linkProgram(prog);
gl.useProgram(prog);
const aP = gl.getAttribLocation(prog, 'p');
const aN = gl.getAttribLocation(prog, 'n');
const uMvp = gl.getUniformLocation(prog, 'mvp');
const uCol = gl.getUniformLocation(prog, 'col');
const uAlpha = gl.getUniformLocation(prog, 'alpha');
const uLight = gl.getUniformLocation(prog, 'light');

interface Drawn {
  part: Part;
  buf: WebGLBuffer;
  count: number;
  col: [number, number, number];
  alpha: number;
  on: boolean;
}

/** Flat-shaded, non-indexed buffer: position + face normal per vertex, in Three.js space. */
function upload(part: Part): Drawn {
  const P = part.mesh.positions;
  const I = part.mesh.indices;
  const data = new Float32Array((I.length / 3) * 18);
  let o = 0;
  for (let t = 0; t < I.length; t += 3) {
    const v = [0, 1, 2].map((k) => patientToThree([P[3 * I[t + k]!]!, P[3 * I[t + k]! + 1]!, P[3 * I[t + k]! + 2]!]));
    const [a, b, c] = v as [Vec3, Vec3, Vec3];
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    const l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
    for (const p of [a, b, c]) {
      data.set([p[0], p[1], p[2], n[0]! / l, n[1]! / l, n[2]! / l], o);
      o += 6;
    }
  }
  const buf = gl!.createBuffer()!;
  gl!.bindBuffer(gl!.ARRAY_BUFFER, buf);
  gl!.bufferData(gl!.ARRAY_BUFFER, data, gl!.STATIC_DRAW);
  const hex = parseInt(part.colour.slice(1), 16);
  return {
    part,
    buf,
    count: I.length,
    col: [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255],
    alpha: SEE_THROUGH[part.id] ?? 1,
    on: true,
  };
}

const parts = buildHeartModel();
const drawn = parts.map(upload);

// --- panel ---
const summary = document.getElementById('summary')!;
summary.textContent = `${parts.length} parts · ${triangleCount(parts).toLocaleString('en')} triangles (budget ${MODEL_TRIANGLE_BUDGET.toLocaleString('en')})`;
const list = document.getElementById('list')!;
for (const d of drawn) {
  const row = document.createElement('label');
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = d.on;
  box.addEventListener('change', () => {
    d.on = box.checked;
    draw();
  });
  const sw = document.createElement('span');
  sw.className = 'sw';
  sw.style.background = d.part.colour;
  row.append(box, sw, `${d.part.label} (${d.part.kind})`);
  list.append(row);
}
const toggle = document.getElementById('toggle')!;
toggle.addEventListener('click', () => {
  list.hidden = !list.hidden;
  toggle.textContent = list.hidden ? 'Show list' : 'Hide list';
});

// --- camera: orbit round the heart ---
const target = patientToThree(cardiac(25, 10, 5));
let yaw = 0.35;
let pitch = 0.15;
let dist = 420;

function mul(a: number[], b: number[]): number[] {
  const r = new Array<number>(16).fill(0);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) r[j * 4 + i]! += a[k * 4 + i]! * b[j * 4 + k]!;
  return r;
}
function mvp(): number[] {
  const aspect = canvas.width / canvas.height;
  const f = 1 / Math.tan((40 * Math.PI) / 360);
  const near = 5, far = 3000;
  const proj = [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
  const eye: Vec3 = [
    target[0] + dist * Math.cos(pitch) * Math.sin(yaw),
    target[1] + dist * Math.sin(pitch),
    target[2] + dist * Math.cos(pitch) * Math.cos(yaw),
  ];
  const z = norm3([eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]]);
  const x = norm3([z[2], 0, -z[0]]); // up × z with up = +Y
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  const view = [
    x[0], y[0]!, z[0], 0,
    x[1], y[1]!, z[1], 0,
    x[2], y[2]!, z[2], 0,
    -(x[0] * eye[0] + x[1] * eye[1] + x[2] * eye[2]),
    -(y[0]! * eye[0] + y[1]! * eye[1] + y[2]! * eye[2]),
    -(z[0] * eye[0] + z[1] * eye[1] + z[2] * eye[2]),
    1,
  ];
  return mul(proj, view);
}
function norm3(v: [number, number, number] | number[]): [number, number, number] {
  const l = Math.hypot(v[0]!, v[1]!, v[2]!) || 1;
  return [v[0]! / l, v[1]! / l, v[2]! / l];
}

function draw(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(canvas.clientWidth * dpr);
  const h = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  gl!.viewport(0, 0, w, h);
  gl!.clearColor(0.08, 0.086, 0.1, 1);
  gl!.clear(gl!.COLOR_BUFFER_BIT | gl!.DEPTH_BUFFER_BIT);
  gl!.enable(gl!.DEPTH_TEST);
  gl!.uniformMatrix4fv(uMvp, false, new Float32Array(mvp()));
  gl!.uniform3fv(uLight, norm3([0.3, 0.6, 0.75]));
  gl!.enableVertexAttribArray(aP);
  gl!.enableVertexAttribArray(aN);
  // opaque first, then see-through parts without depth writes
  for (const pass of [false, true]) {
    gl!.depthMask(!pass);
    if (pass) {
      gl!.enable(gl!.BLEND);
      gl!.blendFunc(gl!.SRC_ALPHA, gl!.ONE_MINUS_SRC_ALPHA);
    } else gl!.disable(gl!.BLEND);
    for (const d of drawn) {
      if (!d.on || (d.alpha < 1) !== pass) continue;
      gl!.bindBuffer(gl!.ARRAY_BUFFER, d.buf);
      gl!.vertexAttribPointer(aP, 3, gl!.FLOAT, false, 24, 0);
      gl!.vertexAttribPointer(aN, 3, gl!.FLOAT, false, 24, 12);
      gl!.uniform3fv(uCol, d.col);
      gl!.uniform1f(uAlpha, d.alpha);
      gl!.drawArrays(gl!.TRIANGLES, 0, d.count);
    }
  }
  gl!.depthMask(true);
}

// --- input: drag to orbit, wheel / pinch to zoom ---
const pointers = new Map<number, { x: number; y: number }>();
let pinch = 0;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
});
canvas.addEventListener('pointerup', (e) => {
  pointers.delete(e.pointerId);
  pinch = 0;
});
canvas.addEventListener('pointermove', (e) => {
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  if (pointers.size === 1) {
    yaw -= (e.clientX - prev.x) * 0.008;
    pitch = Math.max(-1.5, Math.min(1.5, pitch + (e.clientY - prev.y) * 0.008));
  }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch) dist = Math.max(80, Math.min(1500, dist * (pinch / d)));
    pinch = d;
  }
  draw();
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  dist = Math.max(80, Math.min(1500, dist * Math.exp(e.deltaY * 0.001)));
  draw();
}, { passive: false });
window.addEventListener('resize', draw);
draw();
