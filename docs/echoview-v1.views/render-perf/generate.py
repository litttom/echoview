"""Regenerate data.json for the 'render-perf' view from the throttled scene
benchmarks: tests/scene/bench.spec.ts prints `scene bench {json}` (3D scene in
the main view) and, from B3 on, tests/slice/echo.spec.ts prints
`echo bench {json}` (echo image in the main view, scene in the inset; both
redrawn for every pose). A run records the echo line when there is one, the
scene line otherwise. Feed it the benchmark's output, e.g. a CI log:
    gh run view <run-id> --log | python3 docs/echoview-v1.views/render-perf/generate.py --step B2 --source "CI run <run-id>"
or a local run: npx playwright test tests/scene tests/slice | python3 ...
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
    lines = sys.stdin.read().splitlines()
    pick = lambda tag: next((json.loads(m.group(1)) for l in lines if (m := re.search(tag + r" (\{.*\})", l))), None)
    scene, echo = pick("scene bench"), pick("echo bench")
    if scene is None and echo is None:
        sys.exit("no 'scene bench {...}' or 'echo bench {...}' line in the input")
    fig = echo or scene
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data.json")
    data = json.load(open(path)) if os.path.exists(path) else {"runs": []}
    data["budget"] = fig["budget"]
    run = {
        "step": a.step,
        "date": datetime.date.today().isoformat(),
        "source": a.source,
        "main_view": "echo" if echo else "scene",
        "throttle": fig["throttle"],
        "canvas_px": fig["canvas"]["px"],
        "frame_ms": fig["frameMs"],
        "raster_ms": scene["rasterMs"] if scene else None,
        "draw_calls": fig["drawCalls"],
        "triangles": fig["triangles"],
    }
    if echo:
        run.update({
            "echo_only_frame_ms": echo["echoOnlyFrameMs"],
            "echo_paint_readback_ms": echo["echoPaintWithReadbackMs"],
            "slices_during_sweep": echo["slicesDuringSweep"],
            "frames": echo["frames"],
            "long_tasks": {k: len(v) for k, v in echo["longTasksMs"].items()},
        })
    data["runs"].append(run)
    with open(path, "w") as f:
        json.dump(data, f, indent=2)
        f.write("\n")


if __name__ == "__main__":
    main()
