/**
 * Every strength of the ultrasound look (plan v2, step R3), in one place: to
 * make an effect milder or stronger, change it here and nowhere else.
 * Levels are in decibels (dB) relative to ordinary muscle; +6 dB is about
 * twice the echo.
 */
export const LOOK = Object.freeze({
  /** Displayed range, dB; where ordinary muscle sits in it (0 black, 1 white); contrast curve. */
  rangeDb: 52,
  muscleAt: 0.57,
  gamma: 1.25,

  /** Echo of each kind of tissue. */
  bloodDb: -40,
  tissueDb: 0,
  brightDb: 9,
  airDb: -11,
  chestDb: -6,

  /**
   * Drop-out: how much a wall loses where it runs along the beam. One
   * strength for all walls, kept mild so that in the apical four-chamber view
   * the septum and side walls stay visible.
   */
  dropoutDb: 7,
  /** Drop-out is complete below the first and gone above the second (cosine between beam and surface normal). */
  dropoutFrom: 0.1,
  dropoutTo: 0.75,

  /** Bright line where the beam meets a surface square on: at the lung, at a valve, pericardium or bone, elsewhere. */
  surfaceAirDb: 22,
  surfaceBrightDb: 18,
  surfaceDb: 13,
  /** How fast that line fades as the surface turns away from the beam (power of the cosine). */
  surfaceFalloff: 5,
  /** The pleura round fluid shows from any side, at least this share of its full line: it is what outlines an effusion beside the lung. */
  pleuraAtLeast: 0.35,

  /** Shadow: dB lost per mm inside bone and lung, and in what lies behind them, up to a limit. */
  shadowBonePerMm: 5,
  shadowLungPerMm: 0.55,
  shadowBehindPerMm: 1.5,
  shadowMaxDb: 34,
  /**
   * Bone right under the probe casts no shadow up to the first depth (mm), a
   * full one from the second: she scans through a window beside it, and in the
   * model the breastbone lies in the way of the aortic valve short axis.
   */
  shadowBoneFromMm: 20,
  shadowBoneFullMm: 35,
  /** Gain falling with depth: dB lost per mm beyond a depth. */
  depthFromMm: 60,
  depthPerMm: 0.13,
  /**
   * Images up to this depth (mm) follow the two depth rules here and the noise's as they stand. A deeper one takes
   * them stretched to its own depth, as a sonographer sets the gain and a lower frequency for it: else noise
   * would fill everything black down there, and fluid behind the heart could not be told from tissue.
   */
  depthSetMm: 160,
  /** Haze: its level at the probe, and dB lost per mm away from it. */
  hazeDb: -7,
  hazePerMm: 0.3,
  /** Machine noise at the probe, and its rise per mm. */
  noiseDb: -32,
  noisePerMm: 0.055,

  /** Blur along the beam (standard deviation, mm). */
  axialMm: 0.45,
  /** Blur across the beams (standard deviation, mm) at the focus, and its growth per mm away from it. */
  lateralMm: 0.75,
  lateralPerMm: 0.02,
  focusMm: 70,
  /** Size of the tissue grains that scatter the beam, mm. */
  grainMm: 0.5,
  /**
   * How far tissue slides through the image until its grain is a new one, mm. Longer than the beam is thick, so that
   * a short axis, which the base of the heart slides through, does not flicker as it beats.
   */
  slideMm: 12,
});

export type LookStrengths = typeof LOOK;
