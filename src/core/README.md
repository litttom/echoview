# src/core: shared contracts

Import everything from `src/core` (the index), never define a frame, pose or
plane maths elsewhere (plan §4 decision 1). Pure TypeScript, no Three.js.

| Contract | Convention |
|---|---|
| Patient frame | DICOM **LPS**, right-handed, **mm**: +x patient left, +y posterior, +z superior. Origin: midline, anterior skin over the sternum, at the xiphisternal junction. `AXES.left` … `AXES.inferior`. |
| Three.js | `patientToThree` / `threeToPatient`, or `PATIENT_TO_THREE_MATRIX` on a group: X = left, Y = superior (up), Z = anterior (towards a viewer facing the patient). 1 Three unit = 1 mm (`MM_PER_THREE_UNIT`). |
| `ProbePose` | `position` (skin contact = sector apex), unit `beam` (into the body), unit `marker` (⊥ beam, index-marker side). Build with `makePose` or `poseFromAngles(position, beam, rotationDeg)`: 0° = marker towards the head, + = clockwise looking along the beam (beam posterior: +90 = patient left, −60 = right shoulder). |
| Manoeuvres | `rotatePose` (about the beam, + clockwise looking along it), `tiltPose` (fan out of plane about the marker, + beam towards the normal), `rockPose` (in plane, + beam towards the marker side). Apex fixed. |
| Scan plane | `planeFromPose`: origin = apex, `lateral` = marker, `depth` = beam, `normal` = lateral × depth. Plane points are `{ lateral, depth }` mm. `patientToPlane`, `planeToPatient`, `signedDistanceToPlane`. |
| Sector | `DEFAULT_SECTOR` = 90°, 160 mm. `isInSector`, `sectorOutline` (apex + arc from the non-marker edge to the marker edge, for the 3D fan). |
| Screen | `sectorScreenLayout(viewport, sector)` → apex at top centre, largest scale that fits. `planeToScreen` / `screenToPlane`: depth downwards, **marker side on screen right**. CSS px, y down. |
| Parts | `Part` = `id`, `label`, `colour` (#rrggbb), `kind` (`tissue` / `blood` / `fluid`), optional `inside` (parent id: a cavity inside its wall), `mesh` (closed, consistently wound, outward-facing triangles, shared corners share an index). `validateParts`, `checkMesh`, `meshVolume`, `drawOrder` (containers first). |
| Heart state | `HeartState` = `cardiac` and `breathing` clocks (0..1, wrap round) + `conditions` (parameters as data, `withConditions`). `REST_STATE` = normal, end-diastole, end-expiration: presets, landmarks and the view quiz belong to it. `loopStates` samples both clocks for a loop. |
