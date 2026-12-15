"""Regenerate data.json for the 'render-perf' view from the throttled scene
benchmark (tests/scene/bench.spec.ts), which prints one line
`scene bench {json}`. Feed it the benchmark's output, e.g. a CI log:
    gh run view <run-id> --log | python3 docs/echoview-v1.views/render-perf/generate.py --step B2 --source "CI run <run-id>"
or a local run: npx playwright test tests/scene/bench.spec.ts | python3 ...
Each run is appended to `runs` (newest last), so later steps (B3) add theirs."""
import argparse
import datetime
import json
import os
import re
import sys


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--step", required=True)
    ap.add_argument("--source", required=True)
    a = ap.parse_args()
    line = next((l for l in sys.stdin if "scene bench {" in l), None)
    if line is None:
        sys.exit("no 'scene bench {...}' line in the input")
    fig = json.loads(re.search(r"scene bench (\{.*\})", line).group(1))
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data.json")
    data = json.load(open(path)) if os.path.exists(path) else {"runs": []}
    data["budget"] = fig["budget"]
    data["runs"].append({
        "step": a.step,
        "date": datetime.date.today().isoformat(),
        "source": a.source,
        "throttle": fig["throttle"],
        "canvas_px": fig["canvas"]["px"],
        "frame_ms": fig["frameMs"],
        "raster_ms": fig["rasterMs"],
        "draw_calls": fig["drawCalls"],
        "triangles": fig["triangles"],
    })
    with open(path, "w") as f:
        json.dump(data, f, indent=2)
        f.write("\n")


if __name__ == "__main__":
    main()
