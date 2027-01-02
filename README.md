# EchoView

A phone-friendly trainer for transthoracic echocardiography: a virtual probe on
a beating 3D heart, and beside it the echo image that probe position gives.

**Use it: <https://litttom.github.io/echoview/>**

Educational aid only, not for clinical use. Every image is drawn from a model;
there are no patient images. Not affiliated with or endorsed by the Intensive
Care Society, whose mark FUSIC is. An accredited trainer has not yet checked the
cases.

## What it does

- **Echo and 3D together.** The echo image and the 3D heart show the same scan
  plane. Tap a structure in either to name it in both.
- **Twelve standard views**, one tap each, from the parasternal, apical,
  subcostal and suprasternal windows.
- **Moving the probe** with sliders and buttons, or by dragging it over the
  chest in the 3D view. It stays on the skin.
- **A beating heart**, with breathing: 60 beats a minute, four beats a breath.
- **A scan look** with grain, blur, bright borders and shadow, which can be
  switched off for a plain, labelled picture.
- **A quiz** on naming views and structures.
- **Cases:** a patient whose heart is normal or has one of 11 conditions
  (pericardial and pleural effusion, dilated or impaired left or right
  ventricle, low preload). Find five views, answer the seven FUSIC Heart
  questions, and compare each answer with a normal heart.

[CHANGELOG.md](CHANGELOG.md) holds the release notes; the app shows them as
"What's new".

## How it works

A static site: TypeScript, Vite and Three.js, no server, no accounts, nothing
stored. The heart is a function of a state (phase of the beat, breathing,
condition), so a condition is data, not another model. One builder makes the
meshes and cuts the echo slices from them, in a web worker where there is one.

| Folder | What is in it |
|---|---|
| `src/core` | the contracts: parts, poses, the heart's state |
| `src/anatomy`, `src/pathology` | the heart, how it moves, and the conditions |
| `src/slice` | the cutting, the plain echo image and the worker; `budget.ts` holds the speed and memory limits |
| `src/look` | the scan look (WebGL 2; without it the plain image shows) |
| `src/scene`, `src/views`, `src/controls` | the 3D view, the standard views, the probe controls |
| `src/quiz`, `src/app` | questions, cases and the page itself |

Background: [the anatomy and its sources](docs/anatomy.md),
[the standard views](docs/views-reference.md),
[the findings in the cases](docs/fusic-reference.md),
[the plan for version 2](docs/echoview-v2.md).

## Working on it

Needs Node 20 or later.

```bash
npm ci
npm run dev        # the app, with live reload
npm run check      # lint, types, unit tests
npm run test:e2e   # browser tests at 390x844, speed and memory limits included
```

The browser tests need Chromium once: `npx playwright install chromium`. Every
push to `main` is tested and published to the site.
