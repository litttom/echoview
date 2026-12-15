# EchoView v1 — plan

<!-- upkeep rules go here once the page is published -->

## 1. Goal

A phone-friendly web app that helps a doctor learning transthoracic
echocardiography (TTE) relate what is on the echo screen to the heart's
internal anatomy. Inspired by AngioView (which does the same for coronary
angiography views): a 3D heart with a virtual probe, the scan plane drawn as a
fan slicing through the heart, and the resulting 2D echo image beside it,
oriented as on the machine, with structures labelled and colour-matched
between 3D and 2D.

The first user is a doctor currently learning echo (the requester's sister).
She is the domain reviewer: anatomy and view correctness are checked by her
before the version is called done (gate G1).

Educational aid only, not for clinical use. The app says so.

### In scope for v1

- 3D chest + heart model, rotatable by touch, with a probe on the chest wall.
- Scan plane shown as a sector (fan) through the 3D heart.
- Linked 2D "echo" image: stylised slice of the model in a sector mask
  (grey speckled myocardium, dark blood pools, bright pericardium/valves),
  oriented by the standard screen convention (sector apex at the top, index
  marker to screen right).
- Labels: structures in the 2D image named and colour-matched to the 3D
  model; tap a structure in either view to highlight it in both. Labels and
  colour toggles, like AngioView.
- Presets for the standard TTE views: PLAX, PSAX (AV, MV, papillary,
  apical levels), A4C, A5C, A2C, A3C (APLAX), subcostal 4C, subcostal IVC,
  suprasternal (aortic arch).
- Probe controls: rotate (about the beam axis), tilt / angle (rock and
  fan), and slide between windows; readout of the current window and
  nearest standard view, like AngioView's LAO/CRA readout.
- Quiz mode (simple): "name this structure" and "which view is this?".
- Deployed as a static site she can open on her phone, no install.

### Out of scope for v1

- Real ultrasound physics (attenuation, shadowing, Doppler, artefacts).
- Cardiac motion / beating heart (candidate for v2).
- Pathology, TOE views, measurements, accounts or progress tracking.

## 2. Approach

- **Stack.** Static single-page app: Vite + TypeScript + Three.js. No
  backend. Builds to static files.
- **One coordinate frame.** The heart model, probe poses and view presets all
  live in one patient-anchored frame (x = patient left, y = anterior/posterior,
  z = head). Every module uses it; the plan's tests check presets in it.
- **Anatomy model (A1).** A heart built from named parts (LV, RV, LA, RA,
  aorta/aortic root, pulmonary artery, mitral/tricuspid/aortic/pulmonary
  valves, IVC, SVC, pericardium, papillary muscles, interventricular and
  interatrial septa, descending aorta, coronary sinus optional) as closed
  meshes with a label and colour each. Whether these come from a stylised,
  hand-built parametric model or from an openly licensed anatomical mesh is
  decision A1·anatomy (see §5).
- **Slicing (B3).** The 2D image is computed by intersecting the scan plane
  with each part's mesh, filling the resulting cross-section polygons,
  then shading tissue vs blood with procedural speckle and masking to the
  sector. Runs per frame on a phone; must stay above ~30 fps.
- **View presets (A2).** Each standard view is data: window, probe position
  on the chest, beam direction, rotation of the index marker, and the list
  of structures it must cut. Tests assert each preset's plane actually cuts
  those structures and not the ones it must avoid (e.g. PLAX must not cut
  the RA).

## 3. Steps

Ids, streams and deps are in `docs/echoview-v1.plan.json`; this section has the
detail.

### Head

- **AR1 Architect review of the plan.** Before any work and before the
  sign-off questions go to the user.

### Lane A — Anatomy and views

- **A1 Heart model.** Build the named-part heart and chest model in the
  shared frame, with labels and colours, loadable by the scene. Done when the
  model renders in a test page, every part has a label and colour, parts are
  closed meshes (slicing relies on it), and a short anatomy note in
  `docs/anatomy.md` lists sources and simplifications. Track standard.
- **A2 Standard view presets.** Define the presets listed in §1 as data, with
  per-view expected and excluded structures and the index-marker convention.
  Done when the tests pass for every preset and `docs/views-reference.md`
  documents each view (window, marker direction, what should be seen).
  Track standard.

### Lane B — App and rendering

- **B1 App scaffold and deploy pipeline.** Vite + TS + Three.js project,
  phone-first layout modelled on AngioView (top toggles, main view, inset,
  controls panel), lint/typecheck/test in CI, a static deploy of the empty
  shell to the chosen host. Done when CI is green and the shell opens on a
  phone from the deploy URL. Track standard.
- **B2 3D scene with probe and fan.** Chest + heart from A1, orbit by touch,
  probe glyph on the chest, sector plane rendered as a translucent fan,
  index-marker indicator on the probe. Done when the fan follows a probe pose
  passed in code and the scene runs smoothly on a mid-range phone.
  Track standard.
- **B3 Slice renderer (2D echo image).** Plane–mesh intersection to labelled
  polygons, stylised echo shading, sector mask, screen orientation
  convention. Done when tests on known planes produce the expected polygons
  and the rendered image matches the convention. Track full (geometry is easy
  to get subtly wrong; tests first).
- **B4 Probe controls.** Touch controls for rotate, tilt/angle and slide
  between windows, with degree readouts and nearest-view readout. Done when
  every control moves the probe pose correctly and is usable one-handed on a
  phone. Track standard.

### Spine

- **M1 Join: linked views, presets and labels.** Wire presets (A2) into the
  scene (B2), renderer (B3) and controls (B4); labels and colour-matching
  between 3D and 2D; tap-to-highlight; Labels/Color toggles; disclaimer.
  Done when every preset shows a correct linked 3D+2D pair and structures
  highlight across both. Track standard.
- **Q1 Quiz mode.** Structure-naming and view-identification quizzes built on
  the presets. Track standard.
- **G1 Gate: clinical review.** The requester's sister uses the deployed
  preview and reports anatomy or view errors and usability problems. A
  person decides; no session works this step.
- **F1 Fixes from clinical review.** Fix what G1 found. Track standard.
- **AR2 Architect review of the release.** Before deploy.
- **D1 Release v1.** Deploy the reviewed build to the production URL and hand
  the link over. Track quick.

## 4. Architecture decisions

(Filled in after the architect review of the plan.)

## 5. Open decisions

Asked on the plan page after AR1:

- **A1·anatomy** — stylised parametric heart vs openly licensed anatomical
  mesh.
- **B1·hosting** — where the static site is hosted (the GitHub repo is
  private).
- **Q1·scope** — quiz in v1 or deferred.
