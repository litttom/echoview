import type { PartMesh, Vec3 } from '../../core';
const todo = (): never => {
  throw new Error('not implemented');
};
export function box(_c: Vec3, _s: Vec3): PartMesh { return todo(); }
export function octahedron(_c: Vec3, _r: number): PartMesh { return todo(); }
export function ellipsoid(_c: Vec3, _r: Vec3, _seg?: number, _rings?: number): PartMesh { return todo(); }
export function tube(_c: Vec3, _ro: number, _ri: number, _h: number, _seg?: number): PartMesh { return todo(); }
export function inverted(_m: PartMesh): PartMesh { return todo(); }
export function combine(..._m: PartMesh[]): PartMesh { return todo(); }
