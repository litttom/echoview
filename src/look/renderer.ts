import type { Slice } from '../slice/geometry';
import type { EchoLayout } from '../slice/image';
import { BEAMS, createBeamMap, fillBeamMap, SAMPLES, type BeamMap } from './beam-map';
import type { HeartState } from '../core';
import { acrossShader, alongShader, echoShader, NOISE_RANGE, NOISE_SIDE, screenShader, vertexShader } from './shaders';
import { SHIFT_BEAMS, SHIFT_SAMPLES, tissueMaps, type TissueMap } from './tissue-map';

/**
 * Draws the ultrasound look of a slice on a WebGL 2 canvas (plan v2, step
 * R3), its grain moving with the heart (R4). Runs in `look.worker.ts`, or on the page where a worker cannot draw;
 * no DOM here.
 */

/** One picture. `slice` is left out while it is the one drawn before. */
export interface LookRequest {
  readonly slice?: Slice;
  /** The heart's state in `slice`, sent with it; the rest heart when left out. */
  readonly state?: HeartState;
  readonly layout: EchoLayout;
  readonly colour: boolean;
  /** Device pixels per CSS pixel, and the canvas size in device pixels. */
  readonly scale: number;
  readonly width: number;
  readonly height: number;
}

export interface LookRenderer {
  /** `false` when it cannot be drawn: no WebGL 2, or its context is lost. */
  draw(request: LookRequest): boolean;
}

/** Same numbers on every load (mulberry32). */
function noiseBytes(): Uint8Array<ArrayBuffer> {
  // bytes of a normal distribution, by lookup: a uniform 12-bit number to its quantile
  const quantiles = new Uint8Array(4096);
  const N = 4096;
  let z = -NOISE_RANGE;
  let below = 0;
  const step = 1e-3;
  for (let i = 0; i < N; i++) {
    while (below < (i + 0.5) / N && z < NOISE_RANGE) {
      below += (step * Math.exp(-(z * z) / 2)) / Math.sqrt(2 * Math.PI);
      z += step;
    }
    quantiles[i] = Math.round(255 * (z / NOISE_RANGE / 2 + 0.5));
  }
  const out = new Uint8Array(4 * NOISE_SIDE ** 3);
  let a = 0xec40;
  for (let i = 0; i < out.length; i++) {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    out[i] = quantiles[(t ^ (t >>> 14)) >>> 20]!;
  }
  return out;
}

interface Gpu {
  /** Echoes of a new slice, blurred along the beams. */
  echoes(map: BeamMap, slice: Slice, layout: EchoLayout, shift: TissueMap | undefined): void;
  /** Their image, one pixel per sample and beam. */
  image(layout: EchoLayout, colour: boolean): void;
  screen(layout: EchoLayout, scale: number): void;
}

const RADIANS = Math.PI / 180;

function setUp(gl: WebGL2RenderingContext): Gpu | null {
  // echoes are signed and span a wide range: they need half-float targets
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return null;

  const program = (fragment: string): WebGLProgram | null => {
    const p = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertexShader], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (gl.getProgramParameter(p, gl.LINK_STATUS)) return p;
    if (!gl.isContextLost()) {
      const logs = (gl.getAttachedShaders(p) ?? []).map((s) => gl.getShaderInfoLog(s));
      console.error('EchoView: the ultrasound look is off, its shader failed:', gl.getProgramInfoLog(p), ...logs);
    }
    return null;
  };
  const [echo, along, across, screen] = [echoShader(), alongShader(), acrossShader(), screenShader].map(program);
  if (!echo || !along || !across || !screen) return null;

  /** A texture on a unit it keeps for good. */
  const texture = (unit: number, target: number, filter: number, wrap: number): WebGLTexture => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, t);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(target, w, wrap);
    return t;
  };
  /** A texture of one texel per sample and beam that a pass draws into. */
  const target = (unit: number, format: number): WebGLFramebuffer => {
    const t = texture(unit, gl.TEXTURE_2D, gl.LINEAR, gl.CLAMP_TO_EDGE);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, SAMPLES, BEAMS);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return fb;
  };
  const UNIT = { echo: 0, tint: 1, noise: 2, raw: 3, along: 4, image: 5, shift: 6 };
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  texture(UNIT.echo, gl.TEXTURE_2D, gl.NEAREST, gl.CLAMP_TO_EDGE);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8, SAMPLES, BEAMS);
  texture(UNIT.tint, gl.TEXTURE_2D, gl.NEAREST, gl.CLAMP_TO_EDGE);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, SAMPLES, BEAMS);
  texture(UNIT.noise, gl.TEXTURE_3D, gl.NEAREST, gl.REPEAT);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, NOISE_SIDE, NOISE_SIDE, NOISE_SIDE, 0, gl.RGBA, gl.UNSIGNED_BYTE, noiseBytes());
  texture(UNIT.shift, gl.TEXTURE_2D, gl.LINEAR, gl.CLAMP_TO_EDGE);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, SHIFT_SAMPLES, SHIFT_BEAMS);
  const still: TissueMap = new Float32Array(4 * SHIFT_SAMPLES * SHIFT_BEAMS);
  /** What the shift texture holds. */
  let shifted: TissueMap | undefined;
  const rawTarget = target(UNIT.raw, gl.RGBA16F);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return null;
  const alongTarget = target(UNIT.along, gl.RGBA16F);
  const imageTarget = target(UNIT.image, gl.RGBA8);

  const uniform = (p: WebGLProgram, name: string): WebGLUniformLocation | null => gl.getUniformLocation(p, name);
  const sampler = (p: WebGLProgram, name: string, unit: number): void => {
    gl.useProgram(p);
    gl.uniform1i(uniform(p, name), unit);
  };
  sampler(echo, 'uEcho', UNIT.echo);
  sampler(echo, 'uNoise', UNIT.noise);
  sampler(echo, 'uShift', UNIT.shift);
  sampler(echo, 'uTint', UNIT.tint);
  sampler(along, 'uField', UNIT.raw);
  sampler(across, 'uField', UNIT.along);
  sampler(across, 'uTint', UNIT.tint);
  sampler(screen, 'uImage', UNIT.image);
  const at = {
    sector: new Map([echo, across, screen].map((p) => [p, uniform(p, 'uSector')])),
    origin: uniform(echo, 'uOrigin'),
    lateral: uniform(echo, 'uLateral'),
    depth: uniform(echo, 'uDepth'),
    colour: uniform(across, 'uColour'),
    view: uniform(screen, 'uView'),
  };
  /** Next: draw with `p` into `fb` (`null`: the canvas). */
  const pass = (p: WebGLProgram, fb: WebGLFramebuffer | null, { sector }: EchoLayout): void => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    if (fb) gl.viewport(0, 0, SAMPLES, BEAMS);
    else gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.useProgram(p);
    const s = at.sector.get(p);
    if (s) gl.uniform2f(s, sector.angleDeg * RADIANS, sector.depthMm);
  };
  const upload = (unit: number, format: number, bytes: Uint8Array): void => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SAMPLES, BEAMS, format, gl.UNSIGNED_BYTE, bytes);
  };

  return {
    echoes(map, { plane }, layout, shift = still) {
      if (shift !== shifted) {
        shifted = shift;
        gl.activeTexture(gl.TEXTURE0 + UNIT.shift);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SHIFT_SAMPLES, SHIFT_BEAMS, gl.RGBA, gl.FLOAT, shift);
      }
      upload(UNIT.echo, gl.RG, map.echo);
      upload(UNIT.tint, gl.RGBA, new Uint8Array(map.tint.buffer));
      pass(echo, rawTarget, layout);
      gl.uniform3f(at.origin, ...plane.origin);
      gl.uniform3f(at.lateral, ...plane.lateral);
      gl.uniform3f(at.depth, ...plane.depth);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      pass(along, alongTarget, layout);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    image(layout, colour) {
      pass(across, imageTarget, layout);
      gl.uniform1f(at.colour, colour ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    screen(layout, scale) {
      pass(screen, null, layout);
      gl.uniform4f(at.view, layout.apex.x * scale, layout.apex.y * scale, 1 / (layout.pxPerMm * scale), gl.canvas.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

/** `changed`: the context was lost, or is back; ask for the picture again, with its slice. */
export function createRenderer(canvas: HTMLCanvasElement | OffscreenCanvas, changed: () => void): LookRenderer {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false }) as WebGL2RenderingContext | null;
  let gpu = gl && setUp(gl);
  let map: BeamMap | undefined;
  let slice: Slice | undefined;
  let state: HeartState | undefined;
  const shifts = tissueMaps();
  /** What the beam image holds. */
  let drawn: { slice: Slice; angleDeg: number; depthMm: number; colour: boolean } | undefined;

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); // asks the browser to give it back
    gpu = null;
    changed();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    drawn = undefined;
    gpu = gl && setUp(gl);
    changed();
  });

  return {
    draw(q) {
      if (q.slice) ({ slice, state } = q);
      if (!gl || !gpu || gl.isContextLost() || !slice) return false;
      if (canvas.width !== q.width || canvas.height !== q.height) {
        canvas.width = q.width;
        canvas.height = q.height;
      }
      const { angleDeg, depthMm } = q.layout.sector;
      const moved = drawn?.slice !== slice || drawn.angleDeg !== angleDeg || drawn.depthMm !== depthMm;
      if (moved) {
        fillBeamMap((map ??= createBeamMap()), slice, q.layout.sector);
        gpu.echoes(map, slice, q.layout, shifts(slice.plane, q.layout.sector, state));
      }
      if (moved || drawn?.colour !== q.colour) gpu.image(q.layout, q.colour);
      gpu.screen(q.layout, q.scale);
      drawn = { slice, angleDeg, depthMm, colour: q.colour };
      return true;
    },
  };
}
