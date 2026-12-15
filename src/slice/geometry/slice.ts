import type { Part, PartMesh, PlanePoint, ScanPlane, TissueKind } from '../../core';

export interface SlicePolygon {
  readonly outer: PlanePoint[];
  readonly holes: PlanePoint[][];
}
export interface MeshSlice {
  readonly polygons: SlicePolygon[];
  readonly openChains: number;
}
export interface SliceRegion {
  readonly partId: string;
  readonly label: string;
  readonly colour: string;
  readonly kind: TissueKind;
  readonly polygons: SlicePolygon[];
  readonly anchor: PlanePoint;
}
export interface Slice {
  readonly plane: ScanPlane;
  readonly regions: SliceRegion[];
  readonly warnings: string[];
}
const todo = (): never => {
  throw new Error('not implemented');
};
export function sliceMesh(_m: PartMesh, _plane: ScanPlane): MeshSlice {
  return todo();
}
export function sliceParts(_parts: readonly Part[], _plane: ScanPlane): Slice {
  return todo();
}
export function pointInPolygon(_p: PlanePoint, _poly: SlicePolygon): boolean {
  return todo();
}
export function pickRegion(_s: Slice, _p: PlanePoint): SliceRegion | undefined {
  return todo();
}
