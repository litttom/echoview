# EchoView v2 — plan

<!-- upkeep -->

## 1. Goal

Version 1 (`docs/echoview-v1.md`) links a 3D heart, a probe and an echo view.
Its first user, a doctor learning echo, reviewed it on 2026-12-30, was happy
with it, and asked for:

1. **More realistic echo images.**
2. **Direct manipulation of the probe**, with the views following. The
   sliders work well and stay.
3. **A pathology quiz:** find the views, analyse them, identify the
   pathology, covering the set FUSIC Heart pathologies (e.g. pericardial
   effusion). Normal findings stay the core of the app.

v2 delivers these three. Educational aid only, not for clinical use, and not
affiliated with or endorsed by the Intensive Care Society (FUSIC is its mark).

### In scope

- A beating heart: one cardiac cycle, looped, in the echo view and in 3D.
- Anatomy that joins up: chambers meeting at the valves and the crux.
- A more ultrasound-like image, with the plain v1 look still available.
- Moving the probe by touch on the 3D chest.
- The FUSIC Heart findings as states of the model, and a case quiz on them.

### Out of scope

- Doppler, colour flow, valve disease grading, measurements by calliper.
- Real patient images or clips, and copying figures from guidelines.
- Accounts, saved progress, certification claims.

## 2. Approach

- **Motion comes first.** The v1 model is one still (end-diastole). Impaired
  ventricular function and a collapsing IVC are only visible in motion, so
  the pathology quiz depends on a beating heart; so does much of the realism.
- **One heart state contract (K1).** The model becomes a function of a state:
  cardiac phase plus a small set of condition parameters (chamber sizes,
  contraction, wall thickness, effusion depths, IVC size and collapse).
  Normal is the default state. Part ids stay the same in every state; parts
  that exist only in some states (effusions) are declared. Pathologies are
  data on top of this contract, never separate models.
- **Cost of motion.** Slicing one pose took about 50 ms at phone speed in v1,
  in a worker. A beating image cannot re-slice every frame, so a settled pose
  plays a cached loop of slices and a moving probe may drop to fewer phases.
  K1 sets the budget and proves it before anything builds on it.
- **Budgets carried over.** Frame at most 33 ms main thread at 4x CPU
  throttle and 390x844; scene at most 80k triangles and 60 draw calls.
- **The state is ground truth.** Quiz answers derive from the state's
  parameters and P1's published criteria, and tests check that the finding
  is really visible in the slices (measured there, not assumed).

## 3. Steps

### Head

- **AR1 Architect review of the plan.**
- **K1 Heart state and motion contract.** Extends `src/core` (phase, state
  type, normal state) and the interfaces of `src/anatomy` and the slicer to
  take a state, with a minimal proof: the left ventricle contracting,
  through the worker, as a cached loop. Existing views stay unchanged at
  end-diastole. Done when tests pin the contract, all v1 tests pass, and the
  loop's build time and playback meet a stated budget in the throttled
  benchmark. Track full.

### Lane A — Realism

- **R1 Anatomy that joins up.** At end-diastole, normal heart: atria open
  into the ventricles through the valves, septa meet at the crux, valve
  leaflets show, the right ventricle wraps the left as a smooth crescent, no
  flat valve plane, and the subcostal 4C to IVC turn is near the
  guideline's 90 degrees. Done when tests check the joins on the slices,
  all 12 presets still agree with the ASE guideline, and
  `docs/views-reference.md` is regenerated. Track standard.
- **R2 Normal beating heart.** The full cycle for the normal state:
  ventricles thicken and shorten, atria fill, valves open and close, the IVC
  varies with breathing. Echo view and 3D play it, with a play/pause control
  and reduced-motion respected. Done when tests check normal ejection
  fraction, wall thickening and valve timing from the model, and budgets
  hold. Track standard.
- **R3 Ultrasound-like image.** Speckle tied to the tissue so it moves with
  it, blur that grows with depth and sideways, bright interfaces where the
  beam meets them square on and drop-out where it runs along them, shadow
  behind bone and lung, gain falling with depth. A look toggle keeps the
  plain image. Labels, tapping and orientation unchanged. Done when the
  look works on every preset, tests check it moves no boundary, and budgets
  hold. Track standard.

### Lane B — Probe

- **H1 Move the probe by touch.** Grab the probe in the 3D view: drag slides
  it on the chest skin, and there are touch handles for rotating and
  tilting; dragging elsewhere still orbits. The echo image, sliders and
  nearest-view readout follow, and sliders move the probe as now. Done when
  browser tests at 390x844 drive every movement by touch, the probe never
  leaves or enters the skin, and controls and probe never disagree. Track
  standard.

### Lane C — Pathology

- **P1 FUSIC Heart reference.** From the Intensive Care Society's current
  published documents: the findings a FUSIC Heart scan reports, the views it
  uses, and the published criterion or visual sign for each, with sources;
  then how each maps to state parameters. A first search of the reporting
  form shows LV dilated, LV impaired, RV dilated, RV impaired, low preload
  and pleural fluid; whether pericardial effusion is on the current form is
  open and she named it, so it is in. Written in our own words in
  `docs/fusic-reference.md`, one page she can check. Track none.
- **G1 Gate: she confirms the list.** One page to read: the findings, the
  signs and the views. Before anything is modelled.
- **P2 Fluid and filling.** Pericardial effusion (with and without signs of
  tamponade if P1 lists them), pleural fluid, low preload. Track full.
- **P3 Ventricles.** LV dilated, LV impaired, RV dilated, RV impaired,
  including septal flattening. Track full.
  For P2 and P3: done when each condition is a named state at realistic
  severities, tests measure its criterion on the slices of the views that
  should show it, and the normal state does not meet it.
- **P4 Case quiz.** A case hides a state (normal cases included). The user
  finds the requested views with the probe, reviews the loops, answers the
  findings as yes / no / unable to assess, and gets an explanation showing
  where the sign is, next to normal. The v1 quiz stays. Done when every
  condition and normal can be played end to end at 390x844, answers come
  only from the state and P1's criteria, and nothing on screen gives the
  answer away. Track standard.

### Spine

- **M1 Join and preview.** Everything together on the preview URL: realistic
  look, motion, touch probe and cases, budgets re-measured. Track standard.
- **G2 Gate: her review.** She uses the preview on her phone.
- **F1 Fixes from her review.** Track standard.
- **AR2 Architect review of the release.**
- **D1 Release v2.** Track quick.

## 4. Architecture decisions

v1's decisions hold (`docs/echoview-v1.md` §4), except the single static
phase, which K1 replaces.

## 5. Decisions

(Filled in from the plan page.)
