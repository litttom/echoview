#!/usr/bin/env python3
"""Data for the four-chamber before/after view (step F2).

    python3 docs/echoview-v1.views/four-chamber-before-after/generate.py

"after" is measured on the current model (measure.ts) and shows the committed
A4C slice, docs/views/a4c.svg. "before" is the model at BEFORE: its slice is
read from git, its figures come from running this same measure.ts at that
commit.
"""
import json
import os
import subprocess
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
BEFORE = 'a4458a0'
BEFORE_FIGURES = {'mitral_mm': 12.5, 'tricuspid_mm': 21.5, 'between_atria': ['left atrial wall', 'gap (chest tissue)', 'interatrial septum', 'right atrial wall'], 'subcostal_turn_deg': 131, 'triangles': 43280}


def run(*cmd: str) -> str:
    return subprocess.run(cmd, cwd=ROOT, check=True, capture_output=True, text=True).stdout


def image(svg: str) -> str:
    return 'data:image/svg+xml,' + urllib.parse.quote(svg)


def main() -> None:
    after = json.loads(run('npx', 'vite-node', 'docs/echoview-v1.views/four-chamber-before-after/measure.ts').strip().splitlines()[-1])
    with open(os.path.join(ROOT, 'docs', 'views', 'a4c.svg'), encoding='utf-8') as f:
        now = f.read()
    data = {
        'generated_by': 'python3 docs/echoview-v1.views/four-chamber-before-after/generate.py',
        'before': {'commit': BEFORE, 'image': image(run('git', 'show', f'{BEFORE}:docs/views/a4c.svg')), **BEFORE_FIGURES},
        'after': {'image': image(now), **after},
    }
    with open(os.path.join(HERE, 'data.json'), 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=1)
        f.write('\n')


if __name__ == '__main__':
    main()
