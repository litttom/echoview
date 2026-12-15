"""Regenerate data.json for the 'architecture' view: EchoView's modules and
their dependencies, each marked as built (its folder exists in the repo) or
planned. Run from the repo root:
    python3 docs/echoview-v1.views/architecture/generate.py
Later steps add or adjust MODULES/EDGES when they change the structure."""
import json
import os

# id, label, path, note, layer, steps
MODULES = [
    ("core", "src/core", "src/core", "frame, probe pose, scan plane, screen, part schema", 0, ["C0"]),
    ("anatomy", "Anatomy", "src/anatomy", "stylised heart + chest, named closed meshes", 1, ["A1"]),
    ("slice", "Slice geometry", "src/slice/geometry", "plane + meshes -> labelled 2D polygons", 1, ["S1"]),
    ("presets", "View presets", "src/views", "standard TTE views as probe poses", 2, ["A2"]),
    ("scene", "3D scene", "src/scene", "chest, heart, probe, scan-plane fan", 2, ["B2"]),
    ("echo", "Echo renderer", "src/slice/view.ts", "slice -> stylised echo image (canvas, worker)", 2, ["B3"]),
    ("controls", "Probe controls", "src/controls", "rotate, tilt, slide; readouts", 2, ["B4"]),
    ("quiz", "Quiz", "src/quiz", "built from preset + label data", 2, ["Q1"]),
    ("app", "App shell", "src/app", "toggle rows, main view + inset, controls panel, gesture map; M1 joins them: 12-preset View row, one pose for 3D + echo, tap-to-highlight in both, shared labels/colour", 3, ["B1", "M1"]),
    ("deploy", "GitHub Pages", ".github/workflows", "/ = main, /preview/ = preview branch; CI on every push", 4, ["B1"]),
]
EDGES = [
    ("core", "anatomy"), ("core", "slice"), ("core", "scene"), ("core", "controls"),
    ("anatomy", "presets"), ("slice", "presets"), ("anatomy", "scene"), ("slice", "echo"), ("anatomy", "echo"),
    ("presets", "controls"),
    ("presets", "quiz"), ("core", "app"),
    ("scene", "app"), ("echo", "app"), ("controls", "app"), ("presets", "app"), ("quiz", "app"),
    ("app", "deploy"),
]


def main() -> None:
    here = os.path.dirname(os.path.abspath(__file__))
    root = os.path.abspath(os.path.join(here, "..", "..", ".."))
    nodes = []
    built = set()
    for mid, label, path, note, layer, steps in MODULES:
        exists = os.path.exists(os.path.join(root, path))
        if exists:
            built.add(mid)
        node = {
            "id": mid,
            "label": label,
            "note": f"{note} · {path}" if exists else f"planned ({', '.join(steps)}) · {path}",
            "layer": layer,
            "steps": steps,
        }
        if exists:
            node["change"] = "added"
        else:
            node["color"] = "muted"
        nodes.append(node)
    edges = []
    for a, b in EDGES:
        e = {"from": a, "to": b}
        if a in built and b in built:
            e["change"] = "added"
        edges.append(e)
    out = {"nodes": nodes, "edges": edges, "built": sorted(built), "total": len(MODULES)}
    with open(os.path.join(here, "data.json"), "w") as f:
        json.dump(out, f, indent=1)
        f.write("\n")
    print(f"{len(built)}/{len(MODULES)} modules built: {', '.join(sorted(built))}")


if __name__ == "__main__":
    main()
