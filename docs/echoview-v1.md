# EchoView v1 — plan

> `PP` = `python3 ~/.claude/plugins/cache/der-jute-pluginladen/utils/<version>/skills/tracking-plans/scripts/plan_page.py` (the tracking-plans skill's `plan_page.py`).
>
> **Overview page (live status).** `docs/echoview-v1.plan.json` holds the steps,
> dependencies and status of this plan; the tracking-plans skill builds it
> into an interactive page, published at https://claude.ai/artifact/ECQzWefPsn9FzmjdcXugtT. The JSON is the
> source; the published page is never edited directly.
>
> - **Step started, finished or blocked:** update at once, before the next
>   piece of work, not at the end of a turn: `PP set docs/echoview-v1.plan.json
>   <ID> active|done|blocked [--note "…"]`. "Ready" and progress follow.
>   **Started: always say which session:** `active --session` (bare: it
>   records this session's own id), so the session's hours count.
>   **Done: always say how it turned out:** `--outcome "<one line>"` for the
>   card and `--outcome-detail "<a few sentences>"` for the pane (what was
>   delivered, where it lives, what differs from the plan).
>   **Blocked: always say what by**, a step or something outside the plan:
>   `--by <ID>` or `--by "<person / approval / quota>"` (repeatable). The
>   card shows it; a blocked card without a reason tells nobody anything.
> - **Code review:** every task has a `track` (`none`, `quick`, `standard`,
>   `full`). `standard` and `full` steps are done only after their review loop
>   passed or the user settled it on the card (`PP review`; `PP set … done`
>   refuses otherwise). The step session runs the loop with its own fresh
>   reviewers; nothing of it goes to the coordinator.
> - **Architect reviews:** `AR1` (before the work and before the user's
>   sign-off) and `AR2` (before the deploy) are run by the coordinator with
>   the `utils:plan-architect` subagent (the latest Fable): `PP arch` records
>   each round, the coordinator changes the plan or contests each blocking
>   concern (`PP respond`), and after four send-backs the user settles what is
>   left on the card. The outcome goes into this doc's **Architecture decisions** section;
>   step sessions follow those and hand back `blocked` if one has to break.
> - **Plan changed** (new or dropped step, other deps, new order): change
>   `steps`, `lanes`, `spine` and `critical` so they match this doc again, run
>   `PP fmt`, and change this doc in the same commit.
> - **Hours (mandatory):** every session working this plan is listed from
>   the moment it starts, by id (nobody renames a session for this): step
>   sessions record themselves with `PP set … <ID> active --session`; `PP
>   hours` lists the coordinator and adopts every session started from a
>   listed one (views reviews, Q&A, side threads); a session started any
>   other way is added with `PP join docs/echoview-v1.plan.json <local_… id>`.
>   The coordinator runs `PP hours
>   docs/echoview-v1.plan.json` before committing each status update it
>   publishes, after every handback and at least daily while steps are
>   active, and checks that every session is counted and today's date is
>   there; step sessions never run it. `PP check` warns about missing
>   sessions or stale hours: fix that before publishing.
> - **Views (the page's Views tab):** charts and diagrams of this plan's
>   progress, findings, architecture changes and data, kept in
>   `docs/echoview-v1.views/`. The session doing a step creates or refreshes the
>   views showing its work before setting it done
>   (`views_page.py refresh docs/echoview-v1.views <id> --step <ID>`,
>   `views_page.py check`). A views review session runs only when the user
>   agrees or asks; the coordinator offers one in one line when something
>   interesting has changed.
> - **Questions for the user go on the page, never only in chat:** a session
>   that needs a decision writes it on its step with `PP ask docs/echoview-v1.plan.json
>   <ID> --id <q> --question "…" --why "context, with the doc section" --option
>   "Label | detail" … --recommended "Label"` (always a recommendation; the
>   page adds the Other box), which blocks the step, then publishes and says
>   so in one line of its handback. The user answers on the page ("Waiting on
>   you"); the coordinator pulls the answers (`ArtifactData list`, collection
>   `answers`, `out_dir`, then `PP answers docs/echoview-v1.plan.json <dir>`),
>   commits, publishes, and forwards each to the session named in `send_to`.
> - **Then, in this order and without asking:** commit this doc, the JSON
>   and the views folder and push them (rejected: pull --rebase, push again); `git fetch`; only then
>   build with `PP build … -o <own scratchpad>/plan-page/echoview-v1.html` and
>   publish to the same URL (Artifact tool with `url`; read it first if this
>   session has not). The page must always be rebuildable from data on the
>   remote: `PP build` refuses uncommitted or unpushed data, and a
>   `--allow-dirty` preview is never published. Never publish a build older
>   than the live page's footer commit. A publish refused because another
>   session published first hands back the live page: never read it; `PP
>   live docs/echoview-v1.plan.json <saved page> --built <your page>` reads only
>   its BUILD line (exit 0: publish yours; 1: pull, rebuild, publish).
>
> **Step sessions.** One session per step, plus the coordinator
> (the coordinator session, local_cf50fa50-3622-4257-a251-e3c367daa9b9), which owns `lanes`, `spine`, `critical`, the spine steps
> and this doc outside the step sections. Each step session changes only its
> own step's `steps` entry and its own step's part here.
> Conflicts in other people's lines: take theirs.
> Edits go through a detached worktree in the session's **own scratchpad**,
> never `$TMPDIR` (unsandboxed it is shared between sessions):
>
> ```bash
> P=<own scratchpad>/plan-<stream>
> git fetch origin && git worktree add --detach "$P" origin/main
> PP set "$P/docs/echoview-v1.plan.json" <ID> done --outcome "…" --outcome-detail "…"
> git -C "$P" commit -am "plan: <ID> done" && git -C "$P" push origin HEAD:main
> git -C "$P" fetch origin
> PP build "$P/docs/echoview-v1.plan.json" -o <own scratchpad>/plan-page/echoview-v1.html --label docs/echoview-v1.plan.json
> git worktree remove "$P"
> ```
>
> Each step session ends with a short handback to the coordinator (at most
> about ten lines; detail goes into the step's note and this doc). Handoffs
> across steps (A1 → B2, A2/B3/B4 → M1, M1 → Q1/G1) go through the coordinator,
> which starts the unblocked steps. A handoff message does not replace the
> page update.
>
> Starting steps (the user's rule: "Start any and all tasks that are (a) on
> the plan and (b) are not waiting on my input. Don't ask permission."):
> after every handback, every pulled answer and at every turn of its own,
> the coordinator runs `PP ready docs/echoview-v1.plan.json` and starts a session
> for every step under "start now" (deps done, not active, not a gate, no
> open decisions, no unfinished step blocking it) in that turn, without
> asking or proposing. Only the steps under "waiting on you" (gates, open
> decisions, blockers naming a person or outside event) wait. Where the host
> refuses a start in a turn another session's message began (Claude Desktop
> allows only a proposal card there), it proposes one card per step, says so
> in one line, and starts every pending card itself on the user's next
> message of any kind, before answering it, without asking.
>
> One session per step, not per lane: the next step, even in the same lane,
> gets a new session that reads this doc and the previous step's note; only a
> follow-up within a still-open step goes to that step's session
> (`SendMessage`). Session titles and names may name the step (e.g. "B4
> Deploy dry run", `b4-deploy-run`); hours do not depend on them.
> The coordinator archives a step session automatically, without asking, as
> soon as its step is `done` and its work is committed and pushed or merged
> with a clean worktree; never while it has uncommitted changes or its step
> is open. A `standard`/`full` step is audited first: `PP audit
> docs/echoview-v1.plan.json <ID>` (after `git fetch`); on FAILED the
> coordinator sends the step session the audit's lines and does not archive;
> on INCOMPLETE it fixes what it could not check (fetch, `--repo`, the step's
> `sessions`) and reruns, and never passes it on to the user.
>
> Token budget: step sessions aim to finish under ~150k context and hand off
> at ~200k (state into the note and this doc, commit, push, hand back). The
> coordinator is one thread for the whole plan and never hands off to a new
> coordinator: it stays lean (no walkthroughs, research or drafting of its
> own; step notes and this doc, not whole files) and past ~250k asks the
> user to run `/compact` in its thread. Its replies are a few lines (what
> changed, what started, what waits on the user, a link): no plan recaps or
> restated handbacks, since the page shows them. Small tool output
> (slices, not whole files or logs); subagents only for short bounded jobs,
> never for a whole step, and never nested. Details: the tracking-plans
> skill's `references/token-efficiency.md`.
>
> Hours: every step session's first plan update is `PP set … <ID> active
> --session` (its own id). Sessions the coordinator starts are adopted by
> `PP hours` from the app's record of who started them; after each
> handback the coordinator runs `PP hours` and checks that the session is counted (no "no transcript" or
> unexplained "adopted session" lines); a session that did not record
> itself is added at once.
>
> **Views.** The page's Views tab is built from `docs/echoview-v1.views/`
> (`views.json` + one folder per view). Step sessions draw: a step whose
> work produced a result, finding, structural change or dataset creates or
> updates the view showing it (generator, `data.json`, fragment, registry
> entry with a title and a one-sentence takeaway), runs `views_page.py
> refresh docs/echoview-v1.views <id> --step <ID>` and `views_page.py check`,
> looks at a local preview, and commits it with the step's `done` update.
> The coordinator (the coordinator session, local_cf50fa50-3622-4257-a251-e3c367daa9b9) names the expected views on each step,
> never draws, and starts a "Views review <date>" session only when the
> user agrees or asks: it offers one in one line when something interesting
> has changed (`PP check` prints a `note:` after 3 done steps or a week),
> and does not start one on its own. The review fixes presentation, stamps
> `views_page.py reviewed`, republishes, and hands back missing views or
> wrong data, which the coordinator routes to the owning step.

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
- **One coordinate frame, one owner.** The heart model, probe poses and view
  presets all live in one patient-anchored, right-handed frame defined in
  `src/core` by step C0, with the only conversion to Three.js space. Every
  module imports it; none defines its own.
- **Anatomy model (A1).** A heart built from named parts (LV, RV, LA, RA,
  aorta/aortic root, pulmonary artery, mitral/tricuspid/aortic/pulmonary
  valves, IVC, SVC, pericardium, papillary muscles, interventricular and
  interatrial septa, descending aorta, coronary sinus optional) as closed
  meshes with a label and colour each. Whether these come from a stylised,
  hand-built parametric model or from an openly licensed anatomical mesh is
  decision A1·anatomy (see §5).
- **Slicing (S1, B3).** S1 is a pure geometry core: plane + closed meshes ->
  labelled 2D polygons, with a debug page, available early so anatomy and
  presets are judged by their slices. B3 turns slices into the echo image
  (shading, sector mask) and may use S1's polygons or a GPU clipping-plane
  method, as long as the result is filled, labelled, pickable, correctly
  oriented and inside the frame-time budget. S1 stays the tested reference.
- **Measurable phone criteria.** Performance and layout are checked by a
  CPU-throttled benchmark and viewport tests at 390x844, not "on a phone";
  real-phone checks are the user's (optional quick looks, then G1).
  Budget: whole scene ≤ 80k triangles and ≤ 60 draw calls; frame ≤ 33 ms
  under 4x CPU throttle at 390x844.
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

- **C0 Shared contracts.** Minimal TS + test tooling and `src/core`: the
  frame as a named right-handed convention with units and origin, the
  Three.js conversion, the `ProbePose` type, plane-from-pose, plane-to-screen
  (sector apex top, index marker to screen right), and the part schema
  slicing relies on (tissue vs blood, closed mesh, nesting). Track full.

### Lane A — Anatomy and views

- **S1 Slice geometry core and debug page.** Plane + closed meshes ->
  labelled polygons in sector coordinates, holes and degenerate cuts
  handled, plus a throwaway debug page. Runs beside A1. Track full.

- **A1 Heart model.** Build the named-part heart and chest model in the
  shared frame, with labels and colours, loadable by the scene. Done when the
  model renders in a test page, every part has a label and colour, parts are
  closed meshes (slicing relies on it), and a short anatomy note in
  `docs/anatomy.md` lists sources and simplifications. Track standard.
- **A2 Standard view presets.** Define the presets listed in §1 as data, with
  per-view expected and excluded structures and the index-marker convention.
  Done when the tests pass for every preset and `docs/views-reference.md`
  shows each preset's flat slice (from S1's debug page) beside what the ASE
  comprehensive TTE guideline says the view must show, and they agree.
  Track standard.

### Lane B — App and rendering

- **B1 App scaffold and deploy pipeline.** Vite + Three.js on top of C0's
  tooling; phone-first layout modelled on AngioView with a decided gesture
  map (which region orbits, taps, drags); lint/typecheck/test in CI; preview
  and production deploys on one host. Done when CI is green, the shell
  passes a 390x844 viewport test, and the preview URL works. Track standard.

  **Shell layout (B1, as built).** Top to bottom at 390x844, nothing
  scrolls: toggle rows (`#toggles`: View presets, Labels, Color), the view
  area (`#view-main` filling it, `#view-inset` a ~36% square in its
  bottom-right corner, where the echo fan leaves room), the controls panel
  (`#controls`: large Rotation and Tilt readouts, nearest view, a
  horizontal rotation slider and a vertical tilt slider) and a one-line
  disclaimer. The main view starts with the echo image, the inset with the
  3D scene.

  **Gesture map (decided in B1, code: `src/app/gestures.ts`).**

  | Region | Tap | One-finger drag | Pinch |
  |---|---|---|---|
  | Main view, echo image | highlight structure (M1) | nothing | nothing |
  | Main view, 3D scene | highlight structure (M1) | orbit camera (B2) | zoom (B2) |
  | Inset (either content) | swap main and inset | orbit, if it shows the 3D scene | nothing |
  | Toggle rows | select | nothing | nothing |
  | Controls panel | buttons | sliders only: horizontal = rotation about the beam, vertical = tilt (B4) | nothing |

  A tap is a touch that moves under 10 px and lasts at most 500 ms; longer
  still touches do nothing in v1. The view canvases and sliders set
  `touch-action: none`; the page never scrolls or zooms. Probing on the
  echo image itself (dragging the image to move the probe) is deliberately
  not mapped, so taps there stay unambiguous for M1.

  **Hosting (B1).** GitHub Pages from GitHub Actions
  (`.github/workflows/pages.yml`): `/` serves `main`, `/preview/` serves the
  `preview` branch (or `main` while that branch does not exist). For G1, push
  the build under review to `preview` so `/preview/` stays fixed while
  `main` moves on; D1 decides what `/` serves at release. Every
  deploy runs on `main` (the Pages environment accepts only the default
  branch; a push to `preview` dispatches it, `preview-dispatch.yml`) and
  rebuilds both paths; `version.txt` in each names the commits. CI
  (`.github/workflows/ci.yml`) runs lint, typecheck, unit tests and build,
  and the Playwright viewport test (`npm run test:e2e`) at 390x844.
- **B2 3D scene with probe and fan.** Chest + heart from A1, orbit by touch,
  probe glyph with index marker, sector drawn as a translucent fan following
  a C0 probe pose. Done when the fan follows the pose and the frame budget
  (§2) holds in the throttled benchmark. Track standard.

  **As built (B2).** `src/scene`: `createSceneContent` (Node-testable: A1
  parts, probe glyph with an orange index ridge on the marker side, fan from
  `sectorOutline`, all under one patient group with
  `PATIENT_TO_THREE_MATRIX`) and `mountScene` (renderer, on-demand render,
  orbit/zoom per the gesture map); start pose `DEMO_POSE` (left parasternal,
  beam at the mitral valve, marker to the right shoulder) until A2/B4 set
  poses via `setPose`. Blood pools are hidden in 3D (inside opaque walls);
  chest, lungs, liver, pericardium and sternum are see-through, front faces
  only. Benchmark `tests/scene/bench.spec.ts` (CI): "frame" = main-thread
  work of an orbit + pose + render frame under 4x CPU throttle, median ≤ 33
  ms and p90 ≤ 50 ms; the SwiftShader raster time is reported, not asserted
  (CDP does not throttle it and it measures the runner's CPU, not a phone
  GPU). Figures: Views tab, `render-perf`. `?debug` exposes the shell as
  `window.__echoview` for the browser tests.
- **B3 Echo image renderer.** Slice -> echo image: stylised shading, sector
  mask, screen convention from C0. Method is B3's choice (S1 polygons or GPU
  clipping-plane caps); S1 stays the reference and the source of labels.
  Done when the image matches S1 on test poses within the frame budget.
  Track full.
- **B4 Probe controls.** Rotate, tilt/angle and slide between windows, degree
  and nearest-view readouts. Done when control tests pass and the controls
  fit the B1 gesture map at 390x844. Track standard.

### Spine

- **M1 Join: linked views, presets and labels.** Wire presets (A2) into the
  scene (B2), renderer (B3) and controls (B4); labels and colour-matching
  between 3D and 2D; tap-to-highlight; Labels/Color toggles; disclaimer.
  Done when every preset shows a correct linked 3D+2D pair and structures
  highlight across both. Track standard.
- **Q1 Quiz mode.** Structure-naming and view-identification quizzes built
  only from preset and label data, so fixes carry through. Runs before G1 so
  the clinical review covers it. Track standard.
- **G1 Gate: clinical review.** The requester's sister uses the deployed
  preview and reports anatomy or view errors and usability problems. A
  person decides; no session works this step.
- **F1 Fixes from clinical review.** Fix what G1 found. Track standard.
- **F2 Fix the known anatomy flaws.** Moved here from v2 (decision below).
  At end-diastole, normal heart: atria open into the ventricles through the
  valves, septa meet at the crux, valve leaflets show, no flat valve plane,
  the right ventricle wraps the left as a smooth crescent, and the
  subcostal 4C to IVC turn is near the guideline's 90 degrees. Part ids stay
  the same. Done when tests check the joins on the slices, all 12 presets
  still agree with the ASE guideline, `docs/views-reference.md` is
  regenerated and each fix is in `CHANGELOG.md`. Track standard.
- **F3 Fix the known app flaws.** Beside F2, no shared files except
  `CHANGELOG.md`, which F3 creates. A slice that throws stalls the image and
  the quiz's `showView` for good; the fixed 3 mm quiz tap tolerance is wrong
  for large structures; the Color toggle hints at quiz answers; the Pages
  write permission belongs on the deploy job only; `debug/` is not
  type-checked and its README is stale; a duplicate `.nearest` CSS rule.
  Release notes, in plain words for the first user, are readable in the app.
  Track standard.
- **AR2 Architect review before it goes on the site.** Before deploy.
- **D1 Send her the link and the notes.** Finished work is already on the
  site (`main`). Retire the separate preview copy so there is one link, and
  send her the link with a summary of the changes. Track quick.

## 4. Architecture decisions

From the architect review of the plan (AR1, sound in round 2):

1. **`src/core` owns the shared contracts** (C0): one right-handed patient
   frame with units and origin, the only conversion to Three.js space,
   `ProbePose`, plane-from-pose, plane-to-screen, the part schema, default
   sector angle/depth, and one static cardiac phase (end-diastole) for v1.
   Rules out any module defining its own frame or pose maths.
2. **Slices are visible before presets are written** (S1 before A2): the
   pure geometry slicer and its debug page come first; A2 is judged on its
   slice images against the ASE comprehensive TTE guideline, and may correct
   the model. Rules out validating views only at M1/G1.
3. **B3 chooses the rendering method** against a stated requirement (filled,
   labelled, pickable, oriented, within budget); S1 stays the tested
   reference. Rules out locking in per-frame CPU slicing up front.
4. **Phone criteria are measurable** (throttled benchmark, 390x844 viewport
   tests, triangle and draw-call budget). Real-phone checks are the user's.
5. **Quiz content derives from preset and label data only**, and the quiz is
   built before the clinical review so G1 covers it.

Advisory notes: licensed meshes are often non-watertight, heavy, or
share-alike/non-commercial — any import records its licence in
`docs/anatomy.md` (C6). Correctness authority beyond the first user is a
question on the AR1 card (C3).

From the architect review of the release (AR2, sound in round 1), advisory:
a pinned production tag was proposed (R1, R2) and dropped by the user (§6). Carried to v2's K1: a slice
that throws stalls the slicer for good (R4), the model is a global singleton
and the worker ignores the parts it is given (R5), display state lives in
closures in `mountShell` (R6). The public repository has no licence (R7).

## 5. Decisions (answered 2026-12-15)

- **AR1·C3 correctness:** check against the ASE comprehensive TTE guideline
  plus the first user's review.
- **A1·anatomy:** stylised parametric heart for v1; a licensed mesh may be
  added later as a non-sliced 3D shell.
- **B1·hosting:** GitHub Pages; the repo is made public when B1 sets up the
  deploy, so nothing secret is ever committed.
- **Q1·scope:** quiz is in v1.

## 6. Clinical review findings (G1, 2026-12-30)

The first user is happy with the progress and reported no anatomy or view
errors. She asked for three things, all beyond v1's scope and planned in
`docs/echoview-v2.md`:

1. More realistic echo images.
2. Manipulating the probe directly, with the views following. The sliders
   work well and stay.
3. Keep the normal findings as the core, and add a quiz where the user finds
   the views and identifies the pathology, covering the set FUSIC Heart
   pathologies (e.g. pericardial effusion).

Known from the build (fixed in F2): the atria do not meet the
ventricles at the valves in the four-chamber views, and the subcostal 4C to
IVC turn is 131 degrees on the model against about 90 in the guideline.

Decision on the release (AR2·R3, 2026-12-30): known problems are fixed as
soon as they are found, not carried to a later version, and release notes
say what was fixed. So the two anatomy flaws and the open app flaws are
fixed in v1 (F2, F3), before AR2's last round and D1.

Wording (user, 2026-12-30): updating the GitHub Pages site is not called a
release; that word is kept for an app store. "Release notes" is fine.

Not held up by versions (user, 2026-12-30): everything that can be done now
is done now. Finished, reviewed work goes to `main` and so to the site at
once, and every change she would notice gets a plain line in `CHANGELOG.md`,
which is summarised for her. Nothing is pinned and no step waits for a
version.
