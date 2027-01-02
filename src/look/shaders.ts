import { BEAMS, DB_MIN, DB_SPAN, SAMPLES, SURFACE_MAX } from './beam-map';
import { LOOK, type LookStrengths } from './strengths';
import { SHIFT_BEAMS, SHIFT_SAMPLES } from './tissue-map';

/**
 * The drawing passes of the ultrasound look (plan v2, step R3), WebGL 2. The
 * first three draw one pixel per sample (x) and beam (y); blurring there, not
 * on the screen, keeps the work small and the same on every phone.
 *
 * 1. `echoShader`: random echoes of the tissue, scaled by the beam map. Two
 *    independent fields (x, y and z, w), averaged in the end as scanners do.
 * 2. `alongShader`: blurred along the beam.
 * 3. `acrossShader`: blurred across the beams, then turned into grey, tinted
 *    when "Color" is on.
 * 4. `screenShader`: bent into the sector.
 */

/** Texels per side of the noise volume; the grain repeats every NOISE_SIDE * grainMm. */
export const NOISE_SIDE = 48;
/** Noise bytes 0-255 stand for -NOISE_RANGE..NOISE_RANGE standard deviations. */
export const NOISE_RANGE = 3.5;
/** Taps on each side of the centre: along the beam, and across it (spread over REACH standard deviations). */
const AXIAL_TAPS = 3;
const LATERAL_TAPS = 5;
const REACH = 2.2;

const f = (x: number): string => (Number.isInteger(x) ? `${x}.0` : String(x));

export const vertexShader = `#version 300 es
void main() {
  // one triangle that covers the target
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}`;

/** What both passes need to know of the blur across beams. */
const lateral = (k: LookStrengths): string => {
  const weights = Array.from({ length: LATERAL_TAPS + 1 }, (_, i) => Math.exp(-(((REACH * i) / LATERAL_TAPS) ** 2) / 2));
  const sum = weights.reduce((s, w, i) => s + (i ? 2 : 1) * w, 0);
  const squares = weights.reduce((s, w, i) => s + (i ? 2 : 1) * w * w, 0) / sum ** 2;
  return `
const float BEAMS = ${f(BEAMS)};
const float SAMPLES = ${f(SAMPLES)};
const float GRAIN = ${f(k.grainMm)};
uniform vec2 uSector; // opening angle (radians), depth (mm)
/** Standard deviation of the blur across beams at depth r, in beams. */
float spread(float r) {
  float mm = ${f(k.lateralMm)} + ${f(k.lateralPerMm)} * abs(r - ${f(k.focusMm)});
  return clamp(mm * BEAMS / (uSector.x * r), 0.5, 7.0);
}
/** Keeps the grain equally strong at every depth: blurring n independent echoes weakens them by sqrt(n). */
float grainGain(float r) {
  float beam = uSector.x * r / BEAMS;
  float tap = spread(r) * ${f(REACH / LATERAL_TAPS)} * beam;
  return inversesqrt(min(1.0, ${f(squares)} * max(1.0, max(GRAIN, beam) / tap)));
}
const float ACROSS[${weights.length}] = float[](${weights.map((w) => f(w / sum)).join(', ')});
`;
};

/** Weights of the blur along the beam. */
const AXIAL_DR = 160 / SAMPLES; // mm per sample at the default depth; at other depths the blur scales with the image
function axial(k: LookStrengths): { weights: number[]; gain: number } {
  const sigma = k.axialMm / AXIAL_DR;
  const weights = Array.from({ length: 2 * AXIAL_TAPS + 1 }, (_, i) => Math.exp(-((i - AXIAL_TAPS) ** 2) / (2 * sigma * sigma)));
  // as grainGain does across the beams: neighbours inside one grain are not independent
  const squares = weights.reduce((s, v) => s + v * v, 0) * Math.max(1, k.grainMm / AXIAL_DR);
  return { weights, gain: 1 / Math.sqrt(squares) };
}

export function echoShader(k: LookStrengths = LOOK): string {
  return `#version 300 es
precision highp float;
precision highp sampler2D; // the default would let a phone read the echoes coarsely
precision highp sampler3D;
uniform sampler2D uEcho;
uniform sampler3D uNoise;
uniform sampler2D uShift; // from each point back to where its tissue is in the rest heart, mm
uniform sampler2D uTint; // its opacity: 1 = the grain moves with the tissue, 0 = it lies still
uniform vec3 uOrigin; // the scan plane in the patient frame, mm
uniform vec3 uLateral;
uniform vec3 uDepth;
out vec4 field;
${lateral(k)}
// turned away from the patient axes, so no standard plane runs along the noise volume
const mat3 TURN = mat3(0.62, 0.55, -0.56, -0.77, 0.32, -0.55, -0.12, 0.77, 0.62);
/**
 * The grain belongs to the tissue: the noise is looked up where the tissue is in the resting patient, not on the
 * screen. Tissue that slides through the image changes the grain only slowly (slideMm), as the beam is thick.
 */
vec4 grain(vec2 plane) {
  const vec2 GRID = vec2(${f(SHIFT_SAMPLES)}, ${f(SHIFT_BEAMS)});
  vec3 shift = texture(uShift, (gl_FragCoord.xy / vec2(SAMPLES, BEAMS) * (GRID - 1.0) + 0.5) / GRID).xyz * texelFetch(uTint, ivec2(gl_FragCoord.xy), 0).a;
  vec3 across = cross(uLateral, uDepth);
  shift -= ${f(1 - k.grainMm / k.slideMm)} * dot(shift, across) * across;
  vec3 tissue = uOrigin + plane.x * uLateral + plane.y * uDepth + shift;
  return (texture(uNoise, TURN * tissue / (GRAIN * ${f(NOISE_SIDE)})) - 0.5) * ${f(2 * NOISE_RANGE * Math.SQRT1_2)};
}
float power(float level) { return exp2(${f(Math.LOG2E * Math.LN10 / 10)} * level); }
void main() {
  float angle = uSector.x * (gl_FragCoord.y / BEAMS - 0.5);
  float r = gl_FragCoord.x * uSector.y / SAMPLES;
  vec2 e = texelFetch(uEcho, ivec2(gl_FragCoord.xy), 0).rg;
  float strength = sqrt(power(e.r * ${f(DB_SPAN)} + ${f(DB_MIN)}) + power(${f(k.hazeDb)} - ${f(k.hazePerMm)} * r) + power(${f(k.noiseDb)} + ${f(k.noisePerMm)} * r * min(1.0, ${f(k.depthSetMm)} / uSector.y)));
  // surfaces are not random: take back the gain that keeps the grain strong in the blurs that follow
  float surface = e.g * ${f(SURFACE_MAX / axial(k).gain)} / grainGain(r);
  field = strength * grain(r * vec2(sin(angle), cos(angle))) + vec4(surface, 0.0, surface, 0.0);
}`;
}

export function alongShader(k: LookStrengths = LOOK): string {
  const { weights, gain } = axial(k);
  return `#version 300 es
precision highp float;
precision highp sampler2D; // the default would let a phone read the echoes coarsely
uniform sampler2D uField;
out vec4 field;
const float W[${weights.length}] = float[](${weights.map((v) => f(v * gain)).join(', ')});
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  field = vec4(0.0);
  for (int q = 0; q < ${weights.length}; q++) {
    int i = at.x + q - ${AXIAL_TAPS};
    if (i >= 0 && i < ${SAMPLES}) field += W[q] * texelFetch(uField, ivec2(i, at.y), 0);
  }
}`;
}

export function acrossShader(k: LookStrengths = LOOK): string {
  return `#version 300 es
precision highp float;
precision highp sampler2D; // the default would let a phone read the echoes coarsely
uniform sampler2D uField;
uniform sampler2D uTint;
uniform float uColour;
out vec4 colour;
${lateral(k)}
float grey(vec2 echo) {
  float level = ${f(k.muscleAt)} + ${f(10 / Math.LN10 / k.rangeDb)} * log(dot(echo, echo) + 1e-9);
  return pow(clamp(level, 0.0, 1.0), ${f(k.gamma)});
}
void main() {
  float r = gl_FragCoord.x * uSector.y / SAMPLES;
  vec2 at = gl_FragCoord.xy / vec2(SAMPLES, BEAMS);
  float gap = spread(r) * ${f(REACH / LATERAL_TAPS)} / BEAMS;
  vec4 echo = vec4(0.0);
  for (int q = -${LATERAL_TAPS}; q <= ${LATERAL_TAPS}; q++) {
    echo += ACROSS[abs(q)] * texture(uField, vec2(at.x, at.y + float(q) * gap));
  }
  echo *= grainGain(r);
  float g = 0.5 * (grey(echo.xy) + grey(echo.zw));
  vec3 tint = mix(vec3(1.0), 2.0 * texelFetch(uTint, ivec2(gl_FragCoord.xy), 0).rgb, uColour);
  colour = vec4(min(vec3(1.0), g * tint), 1.0);
}`;
}

export const screenShader = `#version 300 es
precision highp float;
precision highp sampler2D; // the default would let a phone read the echoes coarsely
uniform sampler2D uImage;
uniform vec2 uSector; // opening angle (radians), depth (mm)
uniform vec4 uView; // apex x, apex y (from the top), mm per pixel, canvas height; pixels
out vec4 colour;
void main() {
  vec2 p = (vec2(gl_FragCoord.x, uView.w - gl_FragCoord.y) - uView.xy) * uView.z;
  float r = length(p);
  float angle = atan(p.x, p.y);
  if (r > uSector.y + uView.z) {
    colour = vec4(0.0);
    return;
  }
  // the sector's edges, one pixel soft; clear outside
  float side = clamp(0.5 - (abs(angle) - 0.5 * uSector.x) * r / uView.z, 0.0, 1.0);
  float end = clamp(0.5 + (uSector.y - r) / uView.z, 0.0, 1.0);
  colour = texture(uImage, vec2(r / uSector.y, angle / uSector.x + 0.5)) * side * end;
}`;
