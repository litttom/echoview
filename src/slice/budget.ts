/**
 * What the moving heart may cost (plan steps K1 and R2; reasons in
 * docs/echoview-v2.md, "Motion budget"). Times are at phone speed: 4x CPU
 * throttle, 390x844. `tests/scene/motion.spec.ts` measures against them.
 */
export const MOTION_BUDGET = Object.freeze({
  /** Phases of one beat: 24 a second at 60 beats a minute. The loop holds four beats, one breath. */
  phases: 24,
  /** Main-thread time of one frame, echo image and 3D scene together, ms. */
  frameMs: 33,
  triangles: 80_000,
  drawCalls: 60,
  /** First start: every phase built and cut for the echo image and the 3D scene, ms. */
  firstLoopMs: 3000,
  /** A new pose with the phases already built: every phase cut again, ms. */
  nextPoseLoopMs: 1000,
  /** All that a loop holds (builder, echo image, 3D scene), bytes. */
  memoryBytes: 48_000_000,
  /** Different phases seen in two seconds of moving the probe: one phase for each pose, the one the beat is at. */
  movingPhases: 12,
});
