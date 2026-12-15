# Slice debug page (S1, throwaway)

Any pose's slice as flat coloured polygons, on the screen convention from
`src/core` (apex top, index-marker side right, 90°/160 mm sector).

```bash
npx vite debug
```

(Vite comes in through vitest until B1 declares it as a devDependency.)

- **Source:** "Test solids" (`demo-parts.ts`) works without the heart model;
  "Heart model" loads `src/anatomy/index.ts` once A1 lands and uses its first
  export that is an array of parts, or a zero-argument function returning one.
  `validateParts` problems and open-mesh warnings are listed under the slice.
- **Pose:** apex x/y/z (patient LPS, mm), beam azimuth/elevation (0/0 =
  straight posterior), marker rotation (`poseFromAngles`). The pose is kept
  in the URL hash, so a link reproduces a slice.
- Hover a region to see which part it is. Faint colour = outside the sector.
