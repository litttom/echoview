/**
 * The state of the heart (plan step K1, v2 §4 decision 1): two clocks plus
 * condition parameters. The model, the slicer and the 3D scene are functions
 * of it. A pathology is a set of `Conditions`, never a separate model.
 */

/** Cardiac phase of end-diastole: the start of the beat, and the phase the rest model is built at. */
export const END_DIASTOLE = 0;
/** Cardiac phase of end-systole, when the ventricles are smallest. */
export const END_SYSTOLE = 0.35;

/** A ventricle's size and how well it contracts. The two directions are separate: MAPSE and TAPSE are lengthwise. */
export interface VentricleConditions {
  /** Diameter of the cavity at end-diastole, 1 = normal. */
  readonly size: number;
  /** Inward contraction, 1 = normal, 0 = none, above 1 = vigorous. */
  readonly inward: number;
  /** Lengthwise contraction (the valve ring's travel to the apex), 1 = normal. */
  readonly lengthwise: number;
}

export interface Conditions {
  readonly lv: VentricleConditions;
  readonly rv: VentricleConditions;
  /** Flattening of the septum towards the LV, 0 = round, 1 = flat: in diastole (volume overload), in systole too (pressure overload). */
  readonly septum: { readonly diastole: number; readonly systole: number };
  readonly ivc: {
    /** Diameter at end-expiration, 1 = normal. */
    readonly size: number;
    /** Share of that diameter lost on breathing in, 0..1. */
    readonly collapse: number;
  };
  /** Depth of fluid at end-diastole behind and in front of the heart, mm. */
  readonly pericardialFluid: { readonly posteriorMm: number; readonly anteriorMm: number };
  /** Depth of fluid on each side of the chest, mm. */
  readonly pleuralFluid: { readonly leftMm: number; readonly rightMm: number };
}

type Overrides<T> = { readonly [K in keyof T]?: Partial<T[K]> };
export type ConditionOverrides = Overrides<Conditions>;

/** The normal heart. */
export const NORMAL_CONDITIONS: Conditions = freeze({
  lv: { size: 1, inward: 1, lengthwise: 1 },
  rv: { size: 1, inward: 1, lengthwise: 1 },
  septum: { diastole: 0, systole: 0 },
  // a normal IVC narrows in quiet breathing as well, clearly but by less than the half or more of a sniff (docs/fusic-reference.md)
  ivc: { size: 1, collapse: 0.35 },
  pericardialFluid: { posteriorMm: 0, anteriorMm: 0 },
  pleuralFluid: { leftMm: 0, rightMm: 0 },
});

function freeze<T extends object>(o: T): T {
  for (const v of Object.values(o)) if (typeof v === 'object' && v !== null) freeze(v as object);
  return Object.freeze(o);
}

/** One parameter by its path, e.g. `lv.size`. */
export type ConditionPath = { [G in keyof Conditions]: `${G}.${Extract<keyof Conditions[G], string>}` }[keyof Conditions];

/** Smallest and largest usable value of each parameter; `above` excludes the lower end. */
const RANGE: Readonly<Record<ConditionPath, { readonly min: number; readonly max: number; readonly above?: true }>> = {
  'lv.size': { min: 0, max: 3, above: true },
  'lv.inward': { min: 0, max: 2 },
  'lv.lengthwise': { min: 0, max: 2 },
  'rv.size': { min: 0, max: 3, above: true },
  'rv.inward': { min: 0, max: 2 },
  'rv.lengthwise': { min: 0, max: 2 },
  'septum.diastole': { min: 0, max: 1 },
  'septum.systole': { min: 0, max: 1 },
  'ivc.size': { min: 0, max: 3, above: true },
  'ivc.collapse': { min: 0, max: 1 },
  'pericardialFluid.posteriorMm': { min: 0, max: 60 },
  'pericardialFluid.anteriorMm': { min: 0, max: 60 },
  'pleuralFluid.leftMm': { min: 0, max: 100 },
  'pleuralFluid.rightMm': { min: 0, max: 100 },
};
/** Every parameter's path, in a fixed order. */
export const CONDITION_PATHS = Object.freeze(Object.keys(RANGE)) as readonly ConditionPath[];

const SPLIT = new Map(CONDITION_PATHS.map((p) => [p, p.split('.') as [keyof Conditions, string]] as const));

/** The value at a path. */
export function conditionAt(c: Conditions, path: ConditionPath): number {
  const [group, key] = SPLIT.get(path)!;
  return (c[group] as unknown as Record<string, number>)[key]!;
}

/** The normal heart with some parameters changed. Throws on a value outside its parameter's range. */
export function withConditions(o: ConditionOverrides): Conditions {
  const n = NORMAL_CONDITIONS;
  const c: Conditions = {
    lv: { ...n.lv, ...o.lv },
    rv: { ...n.rv, ...o.rv },
    septum: { ...n.septum, ...o.septum },
    ivc: { ...n.ivc, ...o.ivc },
    pericardialFluid: { ...n.pericardialFluid, ...o.pericardialFluid },
    pleuralFluid: { ...n.pleuralFluid, ...o.pleuralFluid },
  };
  for (const path of CONDITION_PATHS) {
    const v = conditionAt(c, path);
    const { min, max, above } = RANGE[path];
    if (!(v >= min && v <= max) || (above && v === min)) throw new Error(`heart condition ${path} must be ${above ? 'above' : 'from'} ${min} to ${max}, got ${v}`);
  }
  return freeze(c);
}

/** The parameters that differ from the normal heart. */
export function changedConditions(c: Conditions): ConditionPath[] {
  return CONDITION_PATHS.filter((p) => conditionAt(c, p) !== conditionAt(NORMAL_CONDITIONS, p));
}

/** A key that is equal for equal conditions. */
export function conditionsKey(c: Conditions): string {
  return CONDITION_PATHS.map((p) => conditionAt(c, p)).join('|');
}

export interface HeartState {
  /** Where in the beat, 0..1 (1 excluded): 0 = end-diastole, `END_SYSTOLE` = end-systole. */
  readonly cardiac: number;
  /** Where in the breath, 0..1 (1 excluded): 0 = end-expiration, 0.5 = full inspiration. */
  readonly breathing: number;
  readonly conditions: Conditions;
}

/** A clock that moves parts. */
export type Clock = 'cardiac' | 'breathing';

/**
 * The normal heart at end-diastole and end-expiration. The view presets, the
 * anatomical landmarks and the view quiz belong to this state.
 */
export const REST_STATE: HeartState = Object.freeze({ cardiac: END_DIASTOLE, breathing: 0, conditions: NORMAL_CONDITIONS });

const wrap = (x: number, clock: Clock): number => {
  if (!Number.isFinite(x)) throw new Error(`${clock} phase must be a finite number, got ${x}`);
  const r = x - Math.floor(x);
  return r === 1 ? 0 : r; // a tiny negative rounds up to 1
};

/** A state; what is left out is as at rest. The clocks wrap round. */
export function heartState(s: Partial<HeartState> = {}): HeartState {
  return Object.freeze({
    cardiac: wrap(s.cardiac ?? 0, 'cardiac'),
    breathing: wrap(s.breathing ?? 0, 'breathing'),
    conditions: s.conditions ?? NORMAL_CONDITIONS,
  });
}

/** Whether a state is the rest state (`REST_STATE`). */
export function isRest(s: HeartState): boolean {
  return s.cardiac === END_DIASTOLE && s.breathing === 0 && changedConditions(s.conditions).length === 0;
}

/** How a loop samples the two clocks. */
export interface LoopSpec {
  /** Phases of one beat. */
  readonly phases: number;
  /** Beats in one breath; the loop is one breath long. 1 for a loop of a single beat. */
  readonly beatsPerBreath: number;
}

/** The states of a loop in playing order: `phases × beatsPerBreath` of them, the first at end-diastole. */
export function loopStates(conditions: Conditions, { phases, beatsPerBreath }: LoopSpec): HeartState[] {
  const n = phases * beatsPerBreath;
  return Array.from({ length: n }, (_, i) => heartState({ cardiac: (i % phases) / phases, breathing: i / n, conditions }));
}
