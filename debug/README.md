# Slice debug page

Any pose's slice as flat coloured polygons, on the screen convention from
`src/core` (apex top, index-marker side right, 90°/160 mm sector). A
developer tool: it is not part of the built site. The views reference
(`docs/views-reference.md`) links each standard view to its slice here.

```bash
npx vite debug
```

- **Source:** "Heart model" is the app's model (`src/anatomy`); "Test solids"
  (`demo-parts.ts`) are simple shapes for checking the slicer on its own.
  `validateParts` problems and open-mesh warnings are listed under the slice.
- **Pose:** apex x/y/z (patient LPS, mm), beam azimuth/elevation (0/0 =
  straight posterior), marker rotation (`poseFromAngles`). The source and pose
  are kept in the URL hash, so a link reproduces a slice.
- Hover a region to see which part it is. Faint colour = outside the sector.
- `npm run check` lints and type-checks this folder (`debug/tsconfig.json`)
  and tests `demo-parts.ts` and `view-state.ts`.
