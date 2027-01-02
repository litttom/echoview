# EchoView v2 — plan

> `PP` = the tracking-plans skill's `plan_page.py`. Side sessions run on the
> latest Opus, named explicitly (user's rule). Version 1's sessions are not
> counted here: the coordinator removes them again after each `PP hours`.
>
> **Overview page (live status).** `docs/echoview-v2.plan.json` holds the steps,
> dependencies and status of this plan; the tracking-plans skill builds it
> into an interactive page, published at https://claude.ai/artifact/SfZpnypNU7SR8wTxeNZwks. The JSON is the
> source; the published page is never edited directly.
>
> - **Step started, finished or blocked:** update at once, before the next
>   piece of work, not at the end of a turn: `PP set docs/echoview-v2.plan.json
>   <ID> active|done|blocked [--note "…"]`. "Ready" and progress follow.
>   **Started: always say which session:** `active --session` (bare: it
>   records this session's own id), so the session's hours count.
>   **Done: always say how it turned out:** `--outcome "<one line>"` for the
>   card and `--outcome-detail "<a few sentences>"` for the pane (what was
>   delivered, where it lives, what differs from the plan).
>   **Blocked: always say what by**, a step or something outside the plan:
>   `--by <ID>` or `--by "<person / approval / quota>"` (repeatable). The
>   card shows it; a blocked card without a reason tells nobody anything.
>   **Asana:** no Asana project found (user told on 2026-12-30). One ticket for the whole plan, none per step. The
>   coordinator offers ticket updates at milestones; nothing in Asana
>   changes without the user's yes.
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
>   other way is added with `PP join docs/echoview-v2.plan.json <local_… id>`.
>   The coordinator runs `PP hours
>   docs/echoview-v2.plan.json` before committing each status update it
>   publishes, after every handback and at least daily while steps are
>   active, and checks that every session is counted and today's date is
>   there; step sessions never run it. `PP check` warns about missing
>   sessions or stale hours: fix that before publishing.
> - **Views (the page's Views tab):** charts and diagrams of this plan's
>   progress, findings, architecture changes and data, kept in
>   `docs/echoview-v2.views/`. The session doing a step creates or refreshes the
>   views showing its work before setting it done
>   (`views_page.py refresh docs/echoview-v2.views <id> --step <ID>`,
>   `views_page.py check`). A views review session runs only when the user
>   agrees or asks; the coordinator offers one in one line when something
>   interesting has changed.
> - **Questions for the user go on the page, never only in chat:** a session
>   that needs a decision writes it on its step with `PP ask docs/echoview-v2.plan.json
>   <ID> --id <q> --question "…" --why "context, with the doc section" --option
>   "Label | detail" … --recommended "Label"` (always a recommendation; the
>   page adds the Other box), which blocks the step, then publishes and says
>   so in one line of its handback. The user answers on the page ("Waiting on
>   you"); the coordinator pulls the answers (`ArtifactData list`, collection
>   `answers`, `out_dir`, then `PP answers docs/echoview-v2.plan.json <dir>`),
>   commits, publishes, and forwards each to the session named in `send_to`.
> - **Then, in this order and without asking:** commit this doc, the JSON
>   and the views folder and push them (rejected: pull --rebase, push again); `git fetch`; only then
>   build with `PP build … -o <own scratchpad>/plan-page/echoview-v2.html` and
>   publish to the same URL (Artifact tool with `url`; read it first if this
>   session has not). The page must always be rebuildable from data on the
>   remote: `PP build` refuses uncommitted or unpushed data, and a
>   `--allow-dirty` preview is never published. Never publish a build older
>   than the live page's footer commit. A publish refused because another
>   session published first hands back the live page: never read it; `PP
>   live docs/echoview-v2.plan.json <saved page> --built <your page>` reads only
>   its BUILD line (exit 0: publish yours; 1: pull, rebuild, publish).
>
> **Step sessions.** One session per step, plus the coordinator
> (local_cf50fa50-3622-4257-a251-e3c367daa9b9), which owns `lanes`, `spine`, `critical`, the spine steps
> and this doc outside the step sections. Each step session changes only its
> own step's `steps` entry and its own step's part here.
> Conflicts in other people's lines: take theirs.
> Edits go through a detached worktree in the session's **own scratchpad**,
> never `$TMPDIR` (unsandboxed it is shared between sessions):
>
> ```bash
> P=<own scratchpad>/plan-<stream>
> git fetch origin && git worktree add --detach "$P" origin/main
> PP set "$P/docs/echoview-v2.plan.json" <ID> done --outcome "…" --outcome-detail "…"
> git -C "$P" commit -am "plan: <ID> done" && git -C "$P" push origin HEAD:main
> git -C "$P" fetch origin
> PP build "$P/docs/echoview-v2.plan.json" -o <own scratchpad>/plan-page/echoview-v2.html --label docs/echoview-v2.plan.json
> git worktree remove "$P"
> ```
>
> Each step session ends with a short handback to the coordinator (at most
> about ten lines; detail goes into the step's note and this doc). Handoffs
> across steps (K1 → R2/R4, R2 → P2, H1/P2 → P4) go through the coordinator,
> which starts the unblocked steps. A handoff message does not replace the
> page update.
>
> Starting steps (the user's rule: "Start any and all tasks that are (a) on
> the plan and (b) are not waiting on my input. Don't ask permission."):
> after every handback, every pulled answer and at every turn of its own,
> the coordinator runs `PP ready docs/echoview-v2.plan.json` and starts a session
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
> docs/echoview-v2.plan.json <ID>` (after `git fetch`); on FAILED the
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
> **Views.** The page's Views tab is built from `docs/echoview-v2.views/`
> (`views.json` + one folder per view). Step sessions draw: a step whose
> work produced a result, finding, structural change or dataset creates or
> updates the view showing it (generator, `data.json`, fragment, registry
> entry with a title and a one-sentence takeaway), runs `views_page.py
> refresh docs/echoview-v2.views <id> --step <ID>` and `views_page.py check`,
> looks at a local preview, and commits it with the step's `done` update.
> The coordinator (local_cf50fa50-3622-4257-a251-e3c367daa9b9) names the expected views on each step,
> never draws, and starts a "Views review <date>" session only when the
> user agrees or asks: it offers one in one line when something interesting
> has changed (`PP check` prints a `note:` after 3 done steps or a week),
> and does not start one on its own. The review fixes presentation, stamps
> `views_page.py reviewed`, republishes, and hands back missing views or
> wrong data, which the coordinator routes to the owning step.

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
- **K1 Heart state and motion contract.** Extends `src/core`, `src/anatomy`,
  the slicer and the 3D scene to take a state (§4, decisions 1 to 3), with a
  minimal proof: the left ventricle contracting in the echo view and in 3D.
  Also fixes what v1's release review left: the model is a global singleton
  each caller fetches, the worker ignores the parts it is given, and a slice
  that throws stalls the image for good. Done when tests pin the contract,
  all v1 tests pass, and echo and 3D playback, loop build time, a memory
  ceiling and the phase count while the probe moves meet stated budgets in
  the throttled benchmark. Track full.

### Lane A — Realism

- **E1 Study: what would look more real.** Two or three still mock-ups made
  offline from existing slices, beside today's image. Track none.
- **R2 Normal beating heart.** The full cycle for the normal state:
  ventricles thicken and shorten, atria fill, valves open and close, the IVC
  varies with breathing. Echo view and 3D play it, with a play/pause control
  and reduced-motion respected. Done when tests check normal ejection
  fraction, wall thickening and valve timing from the model, and budgets
  hold. Track standard.
- **R3 Ultrasound-like image.** After K2 and E1; does not wait for the
  beating heart. The look of mock-up C on the still image, which her review (G1) may
  adjust; method per §4 decision 5. Real grain, blur that
  grows with depth and sideways, bright interfaces where the beam meets them
  square on and drop-out where it runs along them, shadow behind bone and
  lung, gain falling with depth. A look toggle keeps the plain image. Labels,
  tapping and orientation unchanged. Done when the look works on every
  preset and while the probe moves, tests check it moves no boundary, budgets
  hold, and it is live. Track standard.
  - *Method (spike on A4C, 390x844, 4x CPU throttle, 2026-12-30):* WebGL 2
    fragment shaders on a second canvas under the echo canvas, drawn in a
    worker of its own. `src/look/beam-map.ts` reads off the slice what each of
    256 beams meets; the shaders add grain and blur per beam, then bend the
    result into the sector.

    | Way | Main thread per new slice |
    |---|---|
    | Plain image, for comparison | 1 ms |
    | Everything on the CPU (the study's script) | about 1550 ms |
    | Shaders on the page, copied into the echo canvas | 8 ms, plus 32 to 46 ms for the copy without a graphics chip |
    | Shaders on the page, canvas shown under the echo canvas | 10 ms, but the page waits 50 to 80 ms per frame without a graphics chip |
    | **Shaders in a worker (chosen)** | **1 to 2 ms, no long task; whole frame with the 3D scene 1 to 2 ms** |

  - *Strengths* are all in `src/look/strengths.ts`; drop-out is `dropoutDb`.
  - *Bone right under the probe casts no shadow.* In the model the breastbone
    lies in the way of the PSAX AV view and would black it out; on a patient
    she would scan through a window beside it.
- **R4 The look moves with the heart.** After K1 and R3. Speckle travels with
  the muscle through the state's rest-to-moved mapping (§4 decision 3), and
  the look plays with the beating loop. Done when tests show the grain
  follows the tissue between phases and the playing loop holds the frame
  budget. Track standard.
  - *Method:* the look worker asks `tissueMotion(state).toRest` where the
    tissue at 49 x 49 points of the sector was at rest (`src/look/tissue-map.ts`,
    3 to 12 ms per phase on a laptop, kept for as long as the probe stays), and
    the shader looks the grain up there. Any motion added to that field moves
    the grain too.
  - *Short axis:* the base of the heart slides through the image, 2 mm from one
    phase to the next. Taken literally that is new grain in every picture, which
    flickers; `slideMm` in `src/look/strengths.ts` slows it down.
  - *Labels and picture in one frame:* the worker hands back a finished picture
    and the page puts it up together with its labels and highlight. Switching
    labels or highlight acts at once, without waiting for a picture.

### Lane B — Probe

- **K2 One display state for the app shell.** Display state now lives in
  closures inside `mountShell`; it moves into one module before motion, look,
  touch probe and cases add to it. No visible change. Track standard.
- **H1 Move the probe by touch.** After K2. Grab the probe in the 3D view:
  drag slides it on the chest skin, and there are touch handles for rotating
  and tilting; dragging elsewhere still orbits. Pose ownership per §4
  decision 4. Done when browser tests at 390x844 drive every movement by
  touch, the probe never leaves or enters the skin (slider moves included),
  and controls and probe never disagree. Track standard.

### Lane C — Pathology

- **P1 FUSIC Heart reference.** Done: `docs/fusic-reference.md`. From the
  Intensive Care Society's current documents (assessment pack and training
  pack, both V1.3, 2025): the seven findings on the report form, the views,
  the published criterion or sign for each and the structures each view must
  show, which P4 uses. The current form does ask about pericardial fluid (the
  older V1.0 did not). Where FUSIC gives no criterion, another published
  source is named and marked. Twelve open questions with suggested answers
  are for the reviewers at G1 and G2. Its section 4 maps each finding to state
  parameters with proposed targets, for K1, P2 and P3. Track none.
- **P2 Pericardial and pleural effusion.** Visible in a still, so it needs
  only K1 and P1, and follows P1's suggested answers. Signs of tamponade, if P1 lists them, go to P3. Track full.
- **P3 Low preload and the ventricles.** Low preload, LV dilated, LV
  impaired, RV dilated, RV impaired, including septal flattening. Needs R2.
  Track full.
  For P2 and P3: done when each condition is a named state at realistic
  severities, tests measure its criterion on the slices of the views that
  should show it, and the normal state does not meet it.
- **P4 Case quiz.** A case hides a state (normal cases included). The user
  finds the requested views with the probe, reviews the loops, answers the
  findings as yes / no / unable to assess, and gets an explanation showing
  where the sign is, next to normal. The v1 quiz stays. A view counts as
  found when its slice of that heart shows the structures P1 requires, not
  when the pose is close to a normal preset. Starts once P2 and H1 are
  there; P3's conditions join as data. Done when every
  existing condition and normal can be played end to end at 390x844, answers come
  only from the state and P1's criteria, and nothing on screen gives the
  answer away. Track standard.
  - *Views.* Every case asks for the same five (PLAX, PSAX at the papillary
    muscles, A4C, SC4C, IVC) at the same 200 mm depth. What each must show is
    `src/quiz/case-views.ts`, from the reference's section 3; PLAX also takes
    the descending aorta, which separates pericardial from pleural fluid.
    The image is judged at end-diastole, on the case's own heart; what it
    still needs is worded from a normal heart at the same pose, because a
    large chamber reaches into images a normal one does not. Where a
    size or a movement is judged by eye, the image must also cut a normal
    heart at the same pose near its middle (`TRUE_TO_SIZE`). The limits come
    from a sweep of every image that counts, over windows, slides, turns and
    tilts, for normal and every condition: inside them the LV's width and
    squeeze, the RV's share and squeeze and the IVC's width never read on the
    wrong side. In about one low-preload IVC image in ten the vein, though
    small, narrows by less than half. `tests/quiz/true-to-size.test.ts` keeps
    a small version of the sweep. The window buttons land the probe off
    the standard view, and the nearest view is not named.
  - *Scoring.* A question scores one point if the images she found can answer
    it and her answer is right. "Can answer" means, for fluid that is there,
    that one of her own images shows it: at case size where it can be measured,
    or at least 15 cm² of it in plain sight. With 5 to 15 cm² in sight (a
    corner of it), yes is right and unable is fair. For everything else,
    that she found the views the reference names (no pleural fluid takes both
    sides of the chest, low preload the IVC and the LV, the size of the RV
    A4C: a normal one looks large in the subcostal view). An image in which
    the LV's width or the RV's share of it measures on the wrong side of the
    criterion cannot answer that question. "Unable to assess" is
    fair, without a point, when her images cannot answer, and wrong when they
    can. Yes or no without such an image does not count, right or wrong. So
    skipping views never raises the score.
  - *Not given away.* The 3D picture stays the normal heart; the echo image is
    grey and unnamed; the page's text and address are the same for every heart
    (tested). Four cases in ten are normal, each drawn afresh.
  - *A new condition* is an entry in `src/pathology/conditions.ts`. If its sign
    can be measured on a slice, `locate` in `src/quiz/findings.ts` can draw the
    measure in; without it the structure is outlined on two beating hearts.

### Spine

- **M1 Join everything.** Everything together on the site, every condition
  playable in the case quiz: realistic
  look, motion, touch probe and cases, budgets re-measured. Track standard.
- **G1 Gate: her review.** Once, on the finished app, on her phone: the look,
  the beating heart, the touch probe and the pathology cases, with the
  findings list beside them.
- **G2 Gate: a FUSIC mentor checks the pathology teaching.** Right after her
  review (user, 2026-12-30). A FUSIC-accredited mentor reads the findings
  list with its open questions and tries the cases.
- **F1 Fixes from both reviews.** Her findings are fixed as they come in,
  without waiting for the mentor. Track standard.
- **AR2 Architect review before it goes on the site.**
- **D1 Send her the link and the notes.** Track quick.

## 4. Architecture decisions

v1's decisions hold (`docs/echoview-v1.md` §4), except the single static
phase and the painting method. From the architect review of this plan:

1. **State = two clocks plus condition parameters.** A cardiac phase and a
   slower breathing phase; conditions are data. Presets, landmarks and the v1
   quiz are pinned to the normal heart at end-diastole. Rules out separate
   models per pathology and a single phase number.
2. **One builder of moving meshes.** The worker builds per-phase meshes,
   caches them per state and reuses them across poses; static parts are built
   once; the 3D scene gets its phases from the same source. Rules out
   rebuilding meshes on the main thread.
3. **The state maps rest tissue to moved tissue**, so speckle can travel with
   the muscle.
4. **The control model owns the probe pose.** Its state gains a free position
   on the skin. Sliders act on the current pose. Moving the probe by touch
   re-measures the readouts from the nearest standard view; a slider keeps its
   reference view, so it holds the value she set (changed in H1). The
   skin constraint lives in the model. Rules out a pose held by the scene.
5. **R3 chooses its rendering method** after a short spike on one preset under
   throttle. Slices stay the truth for picking, labels and quiz checks; the
   look is only a layer over them; the plain look is the fallback.
6. **No version boundary** (user, 2026-12-30). `main` is the site; each step
   merges when it is reviewed and its checks pass, so it must leave the app
   whole: unfinished features stay out of sight. Until F1 is done the case
   quiz says on screen that an accredited trainer has not checked it yet. Every change she would
   notice adds a plain line to `CHANGELOG.md`. Steps wait for each other only
   for a result or for the same files.

7. **Known problems are fixed as soon as they are found**, with release notes
   (user, 2026-12-30). The anatomy fixes first planned here as R1 are now
   step F2 of v1, so the moving heart starts from the corrected model.

### Motion budget (K1, R2)

Measured by `tests/scene/motion.spec.ts` at 390x844 and phone speed (4x CPU
throttle); the numbers live in `src/slice/budget.ts`. Chromium throttles the
page but not its workers, so build times are taken with the worker removed: the
same builder then runs on the throttled page. The loop figures there are the
builder's own work; `tests/scene/motion-worker.spec.ts` holds the time by the
clock for a new pose, with the worker and while the heart plays, to the same
1 s, and for the first loop to the same 3 s. The loop is one breath of four beats
(96 pictures); the later beats hold only what breathing moves, so they cost
little time and memory.

| What | Budget | Why |
|---|---|---|
| Phases of one beat | 24 | 24 pictures a second at 60 beats a minute |
| One frame, echo image with the scan look and 3D together | 33 ms main thread (median; 90th percentile half as much again) | v1's frame budget, for each view and for both |
| 3D scene while it plays | 80,000 triangles, 60 draw calls | v1's budget |
| First start: all phases built and cut for both views | 3 s | the still image is there meanwhile, and phases show as they arrive |
| New pose: all phases cut again | 1 s, as work and by the clock | the phase the beat is at comes first |
| Memory a loop holds: builder, echo image, 3D scene | 48 MB | safe on an older phone; the builder's own cache is capped at 20 MB |
| While the probe moves | one phase per pose, the one the beat is at; at least 12 different phases in 2 s | the heart keeps beating under a moving probe |

**All together (M1).** Measured again with every heart that moves
differently (the large pericardial effusion stands for the other effusions), the
scan look, and two hearts side by side (that effusion and a dilated right
ventricle). The builder was made faster without changing what it
makes: for all 12 hearts the meshes and cuts are bit for bit those of before,
and the slowest first loop (the large pericardial effusion) went from 2.7
to 3.3 s on CI to 1.4 to 2.1 s (CI machines differ that much). The frame time is the page's own work; what the
graphics chip adds is not in it. The timing tests by the clock take the best of
up to three tries, because other work on the machine can only make a try slower.
Where a worker cannot draw, the page draws the look itself: about 24 frames a
second at phone speed instead of 60. No real phone and no Safari was measured;
G1 is the first time the app runs on her phone.

**Left as they are (M1).** The impaired left ventricle clears our TAPSE limit by
a hair (18.01 mm against 18): any more travel of the right ventricle and the
septa part where they meet, which `tests/anatomy/joins.test.ts` rejects. The
accepted limits of the five case views stay as P4 measured them; the IVC takes
the tilt to about one degree, so a case has one-degree tilt buttons.

## 5. Decisions

- **AR1·C8 who vouches for the pathology teaching (2026-12-30):** a
  FUSIC-accredited mentor or supervisor, beside the first user's own review.
  The check comes once, after everything is joined and right after her
  review (G2); no building is held up for it.

Wording (user, 2026-12-30): updating the GitHub Pages site is not called a
release; that word is kept for an app store. "Release notes" is fine.

## 6. Notes for version 3

Not planned yet; ideas to pick up when version 3 is planned, after her review
and the mentor's check.

- **App-ready (user, 2026-12-31).** Version 3 gets EchoView ready to be an
  app. That includes a visual pass over the whole interface: it works well
  but looks purely functional today. Use the `impeccable` skill for it.
