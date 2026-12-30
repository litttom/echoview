#!/usr/bin/env python3
"""Regenerate the A2 view presets' slice images, the view-coverage data and
docs/views-reference.md.

Run from anywhere in the repository:
    python3 docs/echoview-v1.views/view-coverage/generate.py

Reads the presets and their slices from src/views (npx vite-node
src/views/report-cli.ts) and adds the guideline review written below (REVIEW:
what each slice shows and whether it agrees with the ASE guideline). Writes
docs/views/<id>.svg, this folder's data.json and docs/views-reference.md.
tests/views checks that the images and data are current.
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))

# The comparison with the guideline, per view: (agrees, verdict, what the slice shows).
REVIEW = {
    'plax': (True, 'Agrees.', 'RV in the near field, then the septum, LV cavity and inferolateral wall; both mitral leaflets, with the anterior leaflet running on from the aortic root; LVOT, closed aortic valve and root on the screen right; LA behind the root; the descending aorta in cross-section behind the LA. The apex is towards the screen left. No right atrium or tricuspid valve.'),
    'psax-av': (True, 'Agrees.', 'Closed aortic valve in the centre (one dome in the model, so no three-cusp "Mercedes" sign), LA behind it, RA and the tricuspid valve on the screen left with the interatrial septum between the atria, and the RV and RVOT curving over the front to the pulmonary valve and trunk on the right. The IVC appears deep on the left, joining the RA from behind and below.'),
    'psax-mv': (True, 'Agrees.', 'Round LV with both mitral leaflets open inside it ("fish mouth"), the septum, and the RV crescent in front and to the screen left, with the tricuspid valve in the RV. No LA, RA or aortic valve. The IVC again shows deep on the left.'),
    'psax-pm': (True, 'Agrees.', 'Round LV at mid-ventricle with the anterolateral papillary muscle at about 4 o\'clock and the posteromedial one at about 7-8 o\'clock, the septum, and the RV crescent in front. No mitral leaflets.'),
    'psax-apex': (True, 'Agrees.', 'Small round LV cavity beyond the papillary muscles with the tip of the RV beside the septum.'),
    'a4c': (True, 'Agrees.', 'Apex at the top; LV and LA on the screen right, RV and RA on the left; interventricular and interatrial septa in a line down the middle, meeting at the crux; each atrium opens into its ventricle through the valve, with two mitral and two tricuspid leaflets hanging from the hinges, the tricuspid slightly nearer the apex. No LVOT or aortic valve.'),
    'a5c': (True, 'Agrees.', 'A4C tilted anteriorly: the LVOT and the aortic valve open in the middle, between the RA and the LA, with the LV, RV and septum above. The LA opens through the mitral valve on the right; the SVC shows at the far edge, behind the RA.'),
    'a2c': (True, 'Agrees.', 'LV and LA only, with the mitral valve between them and the posteromedial papillary muscle; the inferior wall on the screen left (the liver lies outside it there), the anterior wall on the right. No RV, RA, septum or aortic valve. Beyond the LA, at the edge of the sector, the model shows a pulmonary artery branch; the guideline does not list far-field structures for this view.'),
    'a3c': (True, 'Agrees.', 'The PLAX seen from the apex: LV, LA, both mitral leaflets, and the LVOT with the aortic valve and root on the screen right; a strip of RV beside the anteroseptum. No RA or tricuspid valve.'),
    'subcostal-4c': (True, 'Agrees.', 'Liver in the near field, then the RV, with the four chambers lying across the screen and the septa across the beam. The atria lie at the far edge of the 160 mm sector; real exams often use more depth for subcostal views.'),
    'subcostal-ivc': (True, 'Agrees.', 'Long axis of the IVC running through the liver and into the RA, with the head on the screen right; beyond the RA, the tricuspid valve and part of the RV. Hepatic veins are not modelled.'),
    'suprasternal': (True, 'Agrees.', 'One continuous aortic arch from the ascending aorta to the descending aorta on the screen right, the right pulmonary artery in cross-section beneath it, and the SVC on the screen left. The arch branches (brachiocephalic, carotid, subclavian) are not modelled. The model has no neck, so the window is taken 25 mm above the top of the manubrium.'),
}

CORRECTIONS = [
    ('Anterior mitral leaflet faces the aortic valve', 'In A1 it was centred about 89° away from the aortic valve, so PLAX and A3C cut only its edge. A2 centred it on the aortic valve (aorto-mitral continuity), with the posterior leaflet opposite; F2 then widened it towards the septum.', ['plax', 'a3c']),
    ('Liver reaches forward under the xiphisternum', 'Its left lobe now lies between the subcostal window and the heart, so the subcostal views look through it (centre and radii changed; its top stays below the pericardium).', ['subcostal-4c', 'subcostal-ivc']),
]
CORRECTIONS_F2 = [
    ('Atria open into the ventricles', 'The LV narrows to an oval base that just holds the mitral orifice and the outflow tract, and each atrium narrows to its valve and runs into its ventricle, so no plate of wall is left beside the valves.', ['a4c', 'a5c', 'a2c', 'a3c', 'plax', 'subcostal-4c']),
    ('Septa meet at the crux', 'The atria lie against one interatrial septum that starts where the mitral and tricuspid hinges meet the interventricular septum; before, chest tissue showed between them.', ['a4c', 'subcostal-4c', 'psax-av']),
    ('Leaflets hang from the hinges', 'Both mitral leaflets reach the wall, the anterior one also on the septal side, and the tricuspid valve has septal, anterior and posterior leaflets.', ['a4c', 'a2c', 'a3c', 'plax', 'psax-mv']),
    ('RV is a smooth crescent', 'It follows the outside of the LV, with a rounded base and a tapering apex, and runs on into the outflow tract.', ['a4c', 'psax-av', 'psax-mv', 'psax-pm']),
    ('Subcostal 4C to IVC is about a quarter turn', 'The IVC runs up on the right of the midline and enters the RA from below near the septum, so the turn is 99° instead of 131°.', ['subcostal-4c', 'subcostal-ivc']),
]


def main() -> None:
    out = subprocess.run(['npx', 'vite-node', 'src/views/report-cli.ts'], cwd=ROOT, check=True, capture_output=True, text=True).stdout
    report = json.loads(out.strip().splitlines()[-1])
    os.makedirs(os.path.join(ROOT, 'docs', 'views'), exist_ok=True)
    for vid, svg in report['svgs'].items():
        with open(os.path.join(ROOT, 'docs', 'views', f'{vid}.svg'), 'w', encoding='utf-8') as f:
            f.write(svg)
    data = report['data']
    missing = [v['id'] for v in data['views'] if v['id'] not in REVIEW]
    if missing:
        sys.exit(f'no guideline review for {", ".join(missing)}: add it to REVIEW')
    for v in data['views']:
        agrees, verdict, shows = REVIEW[v['id']]
        v['agrees'] = agrees
        v['verdict'] = verdict
        v['slice'] = shows
    data['agreeing'] = sum(1 for v in data['views'] if v['agrees'])
    # M1: each preset is a button of the app's View row, which sets one pose for the 3D scene and the echo image
    # (tests/app/linked.spec.ts checks every button at 390x844).
    out = subprocess.run(['npx', 'vite-node', 'docs/echoview-v1.views/view-coverage/linked-cli.ts'], cwd=ROOT, check=True, capture_output=True, text=True).stdout
    buttons = {b['id']: b['text'] for b in json.loads(out.strip().splitlines()[-1])}
    for v in data['views']:
        v['appButton'] = buttons.get(v['id'])
    data['linked'] = sum(1 for v in data['views'] if v['appButton'])
    data['corrections'] = [{'title': t, 'text': x, 'views': vs} for t, x, vs in CORRECTIONS]
    data['corrections_f2'] = [{'title': t, 'text': x, 'views': vs} for t, x, vs in CORRECTIONS_F2]
    with open(os.path.join(HERE, 'data.json'), 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=1)
        f.write('\n')
    with open(os.path.join(ROOT, 'docs', 'views-reference.md'), 'w', encoding='utf-8') as f:
        f.write(reference(data))
    print(f"{data['passing']}/{data['total']} presets pass, {data['agreeing']} agree; wrote docs/views/*.svg, view-coverage/data.json, docs/views-reference.md", file=sys.stderr)


def reference(d: dict) -> str:
    L = []
    w = L.append
    w('# Standard TTE views: presets against the guideline')
    w('')
    w('<!-- Generated by python3 docs/echoview-v1.views/view-coverage/generate.py; edit the generator, not this file. -->')
    w('')
    w('Plan step A2. Each standard view of plan §1 is a preset in `src/views/presets.ts`: its window, a probe pose built with `poseFromAngles` from anatomical aims on the model (never by hand), the index-marker direction, and the structures it must show and must not cut. `tests/views/presets.test.ts` checks every preset against the model; this page shows each preset\'s flat slice beside what the guideline says the view must show.')
    w('')
    w('- **Reference:** Mitchell C, Rahko PS, Blauwet LA, et al. *Guidelines for performing a comprehensive transthoracic echocardiographic examination in adults: recommendations from the American Society of Echocardiography.* J Am Soc Echocardiogr 2019;32:1-64 (plan §5, AR1·C3). The guideline lines are our summary in our own words; no text or figures are copied.')
    w('- **Images:** the slices as the S1 debug page draws them (same slicer, screen layout, colours and labels; wall, pericardium and chest labels left out), in `docs/views/`. Each view\'s **debug link** opens the same slice in `npx vite debug` (append the hash to the page URL); a test checks that the link reproduces the pose and that the committed images are current.')
    w('- **Screen convention** (`src/core`): sector apex at the top, index-marker side on the screen right, 90° sector, 160 mm deep, end-diastole.')
    w('- **Shown** means at least 25 mm² of the part is the topmost one inside the sector; **not cut** means no part of it lies anywhere in the sector, not even hidden under another part.')
    w('')
    w(f"**Result:** {d['passing']} of {d['total']} presets pass their checks, and {d['agreeing']} of {d['total']} slices agree with the guideline's description (gaps and model limits noted per view).")
    w('')
    w('## Model corrections made by A2')
    w('')
    for c in d['corrections']:
        w(f"- **{c['title']}.** {c['text']}")
    w('- **New landmarks** exported for the presets: `LA_CENTRE`, `RA_CENTRE`, `AORTA_CENTRELINE`, `IVC_CENTRELINE` (the IVC mesh now reads its centreline from the export).')
    w('')
    w('## Model corrections made by F2')
    w('')
    for c in d['corrections_f2']:
        w(f"- **{c['title']}.** {c['text']}")
    w('')
    w('The anatomy tests, chirality checks and triangle budget still pass.')
    w('')
    w('## Summary')
    w('')
    w('| View | Window | Marker | Rotation | Checks | Guideline |')
    w('|---|---|---|---|---|---|')
    for v in d['views']:
        checks = f"{'pass' if v['pass'] else 'FAIL'} ({len(v['expected'])} shown, {len(v['excluded'])} not cut)"
        w(f"| [{v['short']}](#{v['id']}) | {v['window']} | {v['markerNote']} | {v['rotationDeg']}° | {checks} | {v['verdict']} |")
    w('')
    w('Rotation is the `poseFromAngles` index-marker rotation (0° = towards the head, + = clockwise looking along the beam). From A4C, A2C is about 55° counterclockwise and A3C about 49° further, against the guideline\'s "rotate about 60° counterclockwise" steps; from the subcostal 4C, the IVC view is about 99° counterclockwise (about 90° in the guideline); the PSAX views are PLAX turned about 90° clockwise.')
    for v in d['views']:
        w('')
        w(f'<a id="{v["id"]}"></a>')
        w('')
        w(f"## {v['short']}: {v['name']}")
        w('')
        w(f"![{v['short']} slice]({v['image']})")
        w('')
        w(f"- **Window:** {v['windowNote']}. Probe at ({', '.join(str(x) for x in v['position'])}) mm, beam ({', '.join(str(x) for x in v['beam'])}).")
        w(f"- **Index marker:** {v['markerNote']}; rotation {v['rotationDeg']}°.")
        w(f"- **Guideline:** {v['guideline']}")
        w(f"- **Slice:** {v['slice']}")
        w(f"- **Agreement:** {v['verdict']}")
        w('- **Must show:** ' + ', '.join(f"{e['label']} ({e['visibleMm2']} mm²)" for e in v['expected']))
        w('- **Must not cut:** ' + ', '.join(e['label'] for e in v['excluded']))
        w(f"- **Debug link:** `{v['debugHash']}`")
    w('')
    w('## Limits')
    w('')
    w('- The model is stylised (see `docs/anatomy.md`): no ribs or lung shadowing, so windows are not limited by acoustic access; the lungs sit lateral to the heart.')
    w("- Presets are derived from the model's landmarks, so they follow the model if it changes; the tests then say which view stopped agreeing.")
    para = [v['position'] for v in d['views'] if v['window'] == 'parasternal']
    w(f"- The parasternal windows sit where the PLAX plane meets the chest wall: {min(p[0] for p in para):g}-{max(p[0] for p in para):g} mm left of the midline, {min(p[2] for p in para):g}-{max(p[2] for p in para):g} mm above the xiphisternal junction.")
    w("- Final judgement on view correctness is the first user's, at gate G1.")
    return '\n'.join(L) + '\n'


if __name__ == '__main__':
    main()
