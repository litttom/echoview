# Anatomy model

The heart and chest EchoView slices and renders: a **stylised parametric
model** built in code (`src/anatomy/`), not an imported mesh (plan §5,
decision A1·anatomy). It is built at rest, **normal and at end-diastole**
(`REST_STATE`), and moved from there (see "The heart's state"), in the shared patient frame of `src/core` (DICOM LPS, mm, origin on the
anterior skin at the xiphisternal junction, midline).

- **Model:** `buildHeartModel()` from `src/anatomy` returns 37 `Part`s
  (id, label, colour, `tissue`/`blood`, `inside`, closed mesh). Deterministic,
  built afresh on every call (mostly the pericardium envelope): build it once
  and pass it on. `createHeartModel()` gives the parts in any state.
- **Test page:** `npx vite`, then open `/src/anatomy/viewer.html` (plain
  WebGL, drag to orbit, pinch or wheel to zoom, parts on and off).
- **Tests:** `tests/anatomy/` (part schema, closed meshes, nesting, blood
  pools, chirality, sizes, triangle budget).
- **Plan view:** `anatomy-parts`, data from
  `npx vite-node src/anatomy/report-cli.ts`.

## Parts

| Group | Parts (ids) |
|---|---|
| Chambers | `lv-wall`/`lv-cavity`, `rv-wall`/`rv-cavity`, `la-wall`/`la-cavity`, `ra-wall`/`ra-cavity` |
| Great vessels and veins | `aorta-*` (root with sinuses, ascending, arch, descending to the diaphragm), `rvot-*` (RV outflow tract), `pa-*` (pulmonary trunk), `rpa-*`, `lpa-*`, `svc-*`, `ivc-*`; each a `-wall` (tissue) and `-lumen` (blood) |
| Valves | `mitral-anterior-leaflet`, `mitral-posterior-leaflet`, `tricuspid-valve` (open, end-diastole), `aortic-valve`, `pulmonary-valve` (closed) |
| Septa and papillary muscles | `iv-septum`, `ia-septum`, `papillary-anterolateral`, `papillary-posteromedial` |
| Pericardium and chest | `pericardium` (a 2 mm hollow sac), `chest` (torso, the root part), `sternum`, `lung-left`, `lung-right`, `liver` |

## The heart's state

Since v2 step K1 the model is a function of a `HeartState` (`src/core`): a
cardiac clock, a slower breathing clock, and condition parameters as data.

- **One field moves everything** (`src/anatomy/motion.ts`). `tissueMotion(state)`
  has `toMoved` (rest tissue to where it is now) and `toRest` (back), smooth and
  reversible. Every moved mesh is the rest mesh with its vertices carried by
  `toMoved`, so ids, triangles and joins stay as they are.
- **It has three parts, one after the other:** the IVC, the right ventricle,
  the left ventricle. Each part of the heart follows only its own clocks: the
  IVC the beat and the breath, everything else that moves the beat, and the
  chest, lungs and liver nothing.
- **Normal beat, as the tests in `tests/anatomy/beat.test.ts` and
  `motion.test.ts` measure it:**

  | | Diastole | Systole | |
  |---|---|---|---|
  | Left ventricle | 99 ml | 41 ml | ejection fraction 58 %, mitral ring travels 14 mm (MAPSE) |
  | Right ventricle | 105 ml | 50 ml | ejection fraction 52 %, free-wall ring travels 22 mm (TAPSE) |
  | Left atrium | 29 ml | 38 ml | fills while the ventricles empty, the atrial kick empties it |
  | IVC (inner diameter) | 19 mm breathing out | 12 mm breathing in | narrows by 35 % |

  The walls keep their volume, so they thicken as the ventricles narrow.
- **Valves and papillary muscles** (`src/anatomy/beating-parts.ts`) do more than
  follow the tissue. Leaflets swing on their hinges: the mitral and tricuspid
  valves open wide in early filling, drift half shut and open again for the
  atrial kick; the aortic and pulmonary valves open only while the ventricles
  eject; in between all four are shut for a moment. A closed mitral or
  tricuspid leaflet keeps 2 mm clear of the wall at its hinge. The papillary
  muscles keep their bulk.
- **Conditions:** every parameter works as data (`MODELLED_CONDITIONS`; one
  added later is refused with an error until it is modelled, so a normal heart
  never stands in for a pathology). See "Ventricles" and "Fluid". A TAPSE of 12 mm or less
  takes `rv.lengthwise` below about 0.3.
- **Parts of some states only** are declared in `STATE_PARTS`
  (`src/anatomy/model.ts`): the effusions. A state part with the id of an
  existing part takes its place, vertex for vertex (`RESHAPED_PARTS`): the
  pericardium pushed out by fluid and the lungs lifted by it.
- **One builder.** The slice worker holds the only `createHeartModel()` in the
  app. It keeps the meshes of the phases it built (at most 20 MB), cuts them
  for the echo image and sends the 3D scene what moved (`src/slice/source.ts`).
- **In the app** (`src/app/beat.ts`) the heart beats 60 times and breathes 15
  times a minute, so the loop is one breath of four beats. The later beats hold
  only what differs from the first: the IVC. The play/pause control is in
  `src/app/display.ts`; the heart starts paused for people who ask for less
  motion, and lies still at end-diastole during a quiz.
- **To see it:** open the app with `?debug&condition=<id>` for a named condition
  (`src/pathology`).

## Ventricles

Settings of the same motion (v2 step P3), measured on the slices by
`src/pathology/ventricles.ts` and tested against the criteria of
[fusic-reference.md](fusic-reference.md), section 4.

- **`lv.size`** scales the LV's diameter at rest. The muscle keeps its volume,
  so a wide LV has a thinner wall (about 6 mm at 1.45). A large LV grows more
  to the back and the left than towards the breastbone and the RV; its length
  stays.
- **`rv.size`** scales the RV's depth. A large RV grows to the right and
  downwards; it cannot grow forwards, where the breastbone is.
- **`septum.diastole` and `septum.systole`** flatten the septum, 0 to 1, and it
  goes from one to the other with the contraction: diastole only for volume
  overload, both for pressure overload. The septum keeps its thickness, and the
  RV takes the room.
- **Papillary muscles** keep their bulk until they meet in an LV that empties
  (low preload); there they give way to each other.
- **The mitral and tricuspid leaflets** do not grow with a ventricle that is
  larger than normal: hanging open they keep their own length and thickness
  from the hinge on, or the valve would look narrowed. Shut, they still span
  the ring, which has widened.
- **The heart paints over the left lung**, which it reaches further into when
  the LV is dilated. The lung's own mesh does not move.
- **The RV:LV ratio is for A4C.** Subcostal 4C cuts even the normal heart at a
  slant (ratio 0.9), so no RV condition of size lists it.

## Fluid

Built by `src/anatomy/effusions.ts` (v2 step P2) from the rest heart, once per
setting. Criteria: [fusic-reference.md](fusic-reference.md).

- **Pericardial fluid** fills the space between the heart and the pericardium,
  which it pushes out. `posteriorMm` is the depth behind the left ventricle at
  end-diastole, `anteriorMm` in front of the right. It thins out towards the
  great vessels. In front it is flattened where the breastbone and the skin
  leave no more room, because the heart itself does not move back.
- **Pleural fluid** is a layer round the back of a lung, from beside the heart
  to the outer side. On the left it also fills the recess behind the descending
  aorta: `leftMm` is its depth there. `rightMm` is its depth beside the right
  heart. The layer does not move with the beat. The base of that lung
  floats up on it, so that no air lies between the probe (at the apex on the
  left, below the ribs on the right) and the fluid.
- **Most there is room for:** 25 mm behind and 20 mm in front of the heart,
  35 mm of pleural fluid (`MOST_FLUID_MM`). More is refused with an error.
- **Who gives way:** fluid paints over the lung and liver, which it pushes
  aside, and under the heart and vessels, which it never covers. The lung's own
  mesh keeps its shape, except for the lifted base.
- **`posteriorMm` is accurate from 15 mm up** (within 0.5 mm in PLAX). Smaller
  settings read up to about 5 mm too deep, because the layer starts from the 3 mm gap of
  the normal heart: put that right before adding a small effusion.
- **Pleural settings are approximate:** 22 mm on the left reads 25.5 mm behind the
  aorta, and small settings read several mm too deep; on the right, 25 mm and more
  all read 20.5 mm in subcostal 4C. Put that right before adding graded pleural cases.
- **Fluid also shows in views a condition does not list:** left pleural fluid beside
  the left heart in subcostal 4C, right pleural fluid at the edge of PLAX, far from
  the descending aorta.
- **Depth settings are three-dimensional.** A view that cuts the layer at a slant,
  or crosses the groove between two chambers, shows more than the setting.
- **The image must reach 20 cm** in the parasternal long-axis view to show
  what lies behind the descending aorta; the usual 16 cm stops inside it.
  `shownIn` in `src/pathology/conditions.ts` says how deep each view needs.

## How slices are painted

The model is built for the slicer's painting order (`drawOrder`: shallower
nesting first, ties in list order):

1. `chest` (depth 0), then everything `inside: 'chest'` (depth 1): lungs,
   liver, pericardium, then all walls, then the septa, which paint over the
   walls they lie in.
2. Cavities and lumens (depth 2, `inside` their wall) paint over all tissue.
3. Valves and papillary muscles (depth 3, `inside` the blood they sit in)
   paint last.

Walls are solid bodies, not hollow shells: a cut through a wall and its
cavity shows the wall as the ring the cavity leaves uncovered. Where two
chambers meet at an open valve (LA to LV, RA to RV) or a vessel leaves a
chamber (LV to aorta, RV to RVOT to pulmonary trunk), the upstream wall and
blood run a few mm into the downstream chamber, so the blood pools join and
no wall is left across the orifice. Atrial walls paint first, then the RV wall,
then the LV wall, so each ventricle covers the end of its atrium. Tests check that each `inside` part lies
within its parent, and that blood pools touch only at those listed
connections (`BLOOD_CONNECTIONS`).

## Geometry and sizes (adult, end-diastole)

Built in a cardiac frame (`cardiac(t, s, w)`): `t` along the LV long axis
from the mitral plane to the apex (left, anterior, inferior), `s` towards
the septum and RV (right, anterior), `w` the third axis (mostly superior).

| Structure | Model | Reference (normal adult) |
|---|---|---|
| LV internal diameter | 46 mm | LVIDd 42-58 mm (men), 38-52 mm (women) [1] |
| LV wall | 8.5-9 mm | septum and posterior wall 6-10 mm (men) [1] |
| LV length, mitral plane to endocardial apex | 82 mm | ~ 70-90 mm in apical 4-chamber [1] |
| RV basal width | ~ 30-31 mm crescent depth, wraps ±80° round the septum | RV basal diameter 25-41 mm [1] |
| Mitral orifice | D-shaped, ~ 27-31 mm across | annulus ~ 30 mm [3] |
| Tricuspid annulus | 28 × 30 mm | 28 ± 5 mm [3] |
| Tricuspid offset | tricuspid annulus 5.5 mm towards the apex from the mitral | apical displacement < 8 mm/m² normal [2] |
| Aortic annulus / sinuses (lumen) | 22 mm / 31 mm | annulus 20-26 mm; sinuses 31-37 mm (men) [1] |
| Ascending aorta, arch, descending (lumen) | 27-28 / 25-26 / 20-22 mm | ascending < 37 mm [1] |
| Left atrium | rounded dome, ~ 35 mm from the mitral hinge to the roof, ~ 33-37 mm across | LA AP diameter 27-40 mm [1] |
| Right atrium | rounded dome, ~ 44 mm from the tricuspid hinge to the roof, ~ 45 mm across | RA minor axis ~ 30-45 mm [1] |
| Pulmonary trunk (lumen) | 21-22 mm | ~ 15-29 mm [3] |
| IVC / SVC | 22 / 20 mm outer, 19 / 17 mm lumen | IVC ≤ 21 mm [1] |
| Pericardium | 2 mm sac, ~ 3 mm off the chambers | normal pericardium 1-2 mm [3] |

Position: mitral-plane centre at (20, 88, 62) mm; LV apex at about
(71, 32, 11) mm, behind the 5th intercostal space at the mid-clavicular
line; aortic valve near the left sternal border, behind the 3rd
intercostal space; the right atrium right of the sternum. Chirality is
tested on the meshes: LV left of and posterior to the RV, apex left /
anterior / inferior, aortic valve right of, posterior to and below the
pulmonary valve, the arteries crossing, LA most posterior, RA right of LA,
SVC from above and IVC from below, descending aorta left of the midline and
behind the LA.

## Simplifications

- **Shapes are stylised:** the LV is a half-prolate body that narrows to an
  oval base holding the mitral orifice and the outflow tract side by side; the
  RV is a crescent that follows the outside of the LV from a rounded base to
  its own apex; the atria are domes that narrow to their valves; vessels are round tubes on smooth centrelines. Trabeculae,
  moderator band, chordae, atrial appendages, pulmonary veins, coronary
  arteries and sinus, and the fossa ovalis are left out.
- **Valves are simple sheets:** the mitral leaflets are two open sheets
  hinged on the D-shaped orifice, the tricuspid three (septal, anterior,
  posterior; one part), the aortic and pulmonary valves each one shallow closed dome
  (no separate cusps or commissures).
- **Septa are separate plates** over the walls: the interventricular septum
  is the septal sector of the LV wall; the interatrial septum a plate filling
  the gap between the atria from the crux to the roof.
- **The pericardium** is a star-shaped envelope of the four chambers
  (3 mm out, 2 mm thick; further out with fluid); the great vessels pass
  through it, with no reflections or sinuses.
- **The chest** is a smooth torso (330 × 230 mm section) with a sternum,
  two lung ellipsoids and a liver; no ribs, spine, diaphragm or skin layers.
  The lungs are placed lateral to the heart and do not cover the windows.
- **One phase:** end-diastole only (mitral and tricuspid open, aortic and
  pulmonary closed).
- **Sizes** are typical normal adult values, not one person.
- **Adjusted by A2** after comparing the view slices with the guideline
  (`docs/views-reference.md`): the anterior mitral leaflet's sector is centred
  on the aortic valve (aorto-mitral continuity; it was about 90° off), and the
  liver's left lobe reaches forward under the xiphisternum so the subcostal
  views look through it. Landmarks `LA_CENTRE`, `RA_CENTRE`,
  `AORTA_CENTRELINE` and `IVC_CENTRELINE` are exported for the presets.
- **Adjusted by F2** (known flaws, checked on the slices by
  `tests/anatomy/joins.test.ts`): the atria open into the ventricles over the
  whole valve orifice, the septa meet at the crux, all leaflets hang from the
  wall, the RV is a smooth crescent joined to its outflow tract, and the IVC
  enters the RA from below near the septum, on the right of the midline, so the
  subcostal 4C to IVC turn is 99° (it was 131°).

## Triangle budget

Whole scene ≤ 80 000 triangles (plan §2). The model's own budget is
**60 000** (`MODEL_TRIANGLE_BUDGET`), leaving 20 000 for the probe, the
scan-plane fan, labels and anything else B2 adds. The model uses about
47 000 (tested). Each part is one mesh, so one draw call each: 37 parts, under
the 60-draw-call budget, but B2 should merge or skip see-through context parts
if it needs calls back.

## Sources and licences

Nothing is imported: no meshes, images or data files from elsewhere; all
geometry is generated by the code in `src/anatomy/`, which is the project's
own. Dimensions and relations come from:

1. Lang RM, Badano LP, Mor-Avi V, et al. *Recommendations for cardiac
   chamber quantification by echocardiography in adults: an update from the
   American Society of Echocardiography and the European Association of
   Cardiovascular Imaging.* J Am Soc Echocardiogr 2015;28:1-39.
2. Mitchell C, Rahko PS, Blauwet LA, et al. *Guidelines for performing a
   comprehensive transthoracic echocardiographic examination in adults:
   recommendations from the American Society of Echocardiography.*
   J Am Soc Echocardiogr 2019;32:1-64 (the plan's correctness reference).
3. Standard anatomy texts (relations of the great vessels, pericardium and
   mediastinum), used for qualitative placement only.

No text, figures or tables are copied from these sources; only published
normal ranges are cited.
