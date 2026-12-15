# src/slice/geometry: slice geometry core (S1)

Pure TypeScript, built only on `src/core`. A scan plane through closed part
meshes gives labelled 2D polygons in sector coordinates (`PlanePoint`:
`lateral` along the index marker, `depth` along the beam, mm, apex at 0,0).
This is the tested reference slicer (plan §4 decision 3); B3 may render
differently but must agree with it.

| Function | Gives |
|---|---|
| `sliceMesh(mesh, plane, { epsMm? })` | `{ polygons, openChains }` for one mesh |
| `sliceParts(parts, plane, { epsMm? })` | `{ plane, regions, warnings }`: one `SliceRegion` per cut part (id, label, colour, kind, polygons, label `anchor`), in `drawOrder` |
| `pickRegion(slice, point)` | the region drawn on top at a plane point |
| `pointInPolygon`, `pointInRing`, `ringArea` | helpers on the polygons |
| `box`, `octahedron`, `ellipsoid`, `tube`, `inverted`, `combine` | closed test solids (pass `checkMesh`) |

Conventions:

- **Orientation.** Outer rings are counter-clockwise in (lateral, depth)
  axes (positive shoelace area), holes clockwise.
- **Degenerate cuts.** A vertex within `epsMm` (default 1e-7 mm) of the plane
  counts as on the plane's `normal` side. Cuts through vertices and edges are
  exact and leave no slivers or repeated points; a plane only touching a
  solid (vertex, edge) gives nothing; a plane lying on a face gives that face
  or nothing, depending on which side the solid is.
- **Holes and nesting.** Inside one mesh, a ring inside an odd number of
  others is a hole of the smallest ring around it (a hollow shell gives a
  ring; an island inside the hole is its own polygon). Across parts, nesting
  is by `inside` and painting order: a cavity is its own region drawn over
  its wall, and the wall's label anchor avoids it.
- **Not clipped** to the sector: use `isInSector` or clip when drawing.
- **Open meshes** do not throw: unclosed cut chains are left out and counted
  (`openChains`); `sliceParts` names the part in `warnings`.

Debug page: `debug/` (see its README).
