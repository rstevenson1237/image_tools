/**
 * Kits (A4d, docs/BREADTH3D.md §4.7): every modular piece of a dungeon style in one model. A kit is an articulation whose
 * root holds nothing: each piece is a fixed joint at its own origin, and a door's leaf (a portcullis's gate) is a moving
 * joint under its piece. The recipe builds every piece in one scene, side by side, each spec naming its piece (or leaf)
 * with `bone`; `artgen mesh` meshes them into one atlas and writes each piece as a root node of `<id>.kit.glb`.
 *
 *   dims      metres, from the brief's `kit` block: cell (a grid cell), height (a wall), wall (its thickness), floor (the slab)
 *   origins   by piece kind (the level builder places each piece by them): a floor at its cell's centre with its top at
 *             y = 0 (a ceiling at the same point, hung at the wall's height); a wall, doorway or arch at its edge's
 *             midpoint on the ground, spanning x across the cell, its room side toward +z; a post at its grid corner;
 *             stairs as a floor, going one storey down (or up) toward −z
 */
import { parts3d, type Articulation, type JointClip, type JointDef, type PartsPose } from './parts3d.ts';
import type { V3 } from './rig3d.ts';

/** The fixed list of piece kinds. Doorway names follow `artgen-mapgen`'s door kinds. */
export const KIT_PIECES = ['floor', 'ceiling', 'wall', 'post', 'doorway', 'door', 'doorway-double', 'door-double', 'arch', 'portcullis', 'stairs-down', 'stairs-up'] as const;
export type KitPieceKind = (typeof KIT_PIECES)[number];

/** How each kind's origin sits (written into the file for the level builder). */
export const KIT_ORIGINS: Record<KitPieceKind, string> = {
  floor: 'cell centre, top of the floor at y = 0',
  ceiling: 'cell centre at y = 0 (as floor); the slab hangs with its underside at y = height, facing down',
  wall: 'edge midpoint at y = 0, spanning x across the cell, thickness centred on z = 0, room side +z',
  post: 'grid corner at y = 0',
  doorway: 'as wall, with an opening',
  door: 'as wall; the leaf turns on a hinge at the opening\'s edge',
  'doorway-double': 'as wall, with a double opening',
  'door-double': 'as wall; two leaves on hinges at the opening\'s edges',
  arch: 'as wall, with an opening and no door',
  portcullis: 'as doorway; the gate slides up',
  'stairs-down': 'as floor, descending one storey toward -z',
  'stairs-up': 'as floor, rising one storey toward -z',
};

/** A brief's `kit` block. */
export interface KitBrief {
  /** Metres per grid cell. */
  cell: number;
  /** Wall height, metres. */
  height: number;
  /** Wall thickness, metres. */
  wall: number;
  /** Floor slab thickness, metres. */
  floor: number;
  pieces: KitPieceKind[];
  /** Extra versions of a piece, for variety: `{ floor: 3 }` makes floor, floor_2 and floor_3. */
  variants?: Partial<Record<KitPieceKind, number>>;
}

/** The kit a `kind: kit` brief without a `kit` block gets: a 2 m cell, 3 m walls, every standard piece. */
export const KIT_DEFAULT: KitBrief = {
  cell: 2, height: 3, wall: 0.4, floor: 0.2,
  pieces: ['floor', 'wall', 'post', 'doorway', 'door', 'doorway-double', 'door-double', 'arch', 'stairs-down', 'ceiling'],
};

export interface KitPiece {
  /** `wall`, `wall_2`, … (no dots: glTF loaders strip them from node names) */
  name: string;
  kind: KitPieceKind;
  /** 1 for the first version. */
  variant: number;
  /** The piece's origin in model units (where the recipe built it). */
  origin: V3;
  /** Moving leaves under the piece (a door's hinge, a portcullis's gate): joints whose parent is the piece. */
  leaves: JointDef[];
}

export interface KitLayout {
  dims: { cell: number; height: number; wall: number; floor: number };
  /** Metres per model unit: the kit is built at a fixed scale, not the sprite's. */
  unit: number;
  pieces: KitPiece[];
  articulation: Articulation;
  /** The bind pose (every leaf closed): the scene built with this layout as its `kit` is meshed in it. */
  pose: PartsPose;
}

/** The pieces a brief lists, with their variants, in order: `wall`, `wall_2`, `wall_3`, `post`, … */
export function kitPieceNames(b: Pick<KitBrief, 'pieces' | 'variants'>): { name: string; kind: KitPieceKind; variant: number }[] {
  return b.pieces.flatMap(kind => Array.from({ length: Math.max(1, b.variants?.[kind] ?? 1) }, (_, i) => ({ name: i ? `${kind}_${i + 1}` : kind, kind, variant: i + 1 })));
}

/** The kinds whose ends join on the cell's edge, and the axes of the model frame they join along (x across the cell, y its depth). */
const ENDS: Partial<Record<KitPieceKind, readonly (0 | 1)[]>> = {
  floor: [0, 1], ceiling: [0, 1], 'stairs-down': [0, 1], 'stairs-up': [0, 1],
  wall: [0], doorway: [0], 'doorway-double': [0], arch: [0], portcullis: [0],
};

/** A plane a piece's end lies in: `axis` of the model frame, at `at` model units, the outside toward `side`. */
export interface KitEnd { axis: 0 | 1; at: number; side: 1 | -1 }

/** The cell-edge planes a piece's ends lie in (none for a post or a door, which join nothing). */
export function kitEnds(kit: Pick<KitLayout, 'dims' | 'unit'>, p: Pick<KitPiece, 'kind' | 'origin'>): KitEnd[] {
  const half = kit.dims.cell / kit.unit / 2;
  return (ENDS[p.kind] ?? []).flatMap(axis => ([-1, 1] as const).map(side => ({ axis, at: p.origin[axis] + side * half, side })));
}

/** The name of a kit's root joint, which holds no geometry. */
export const KIT_ROOT = 'kit';

/**
 * A kit's layout: each piece a fixed joint at its origin under an empty root, each leaf a joint under its piece. `clips`
 * open the leaves (an `open` state turns every door's hinge).
 */
export function kitLayout(dims: KitLayout['dims'], unit: number, pieces: KitPiece[], o: { clips?: Record<string, JointClip> } = {}): KitLayout {
  if (!(unit > 0)) throw new Error('kit: metres per model unit must be positive');
  const joints: JointDef[] = [{ name: KIT_ROOT, pivot: [0, 0, 0], kind: 'fixed' }];
  for (const p of pieces) {
    joints.push({ name: p.name, parent: KIT_ROOT, pivot: p.origin, kind: 'fixed' });
    for (const l of p.leaves) joints.push({ ...l, parent: p.name });
  }
  const articulation = parts3d(joints, o);
  return { dims, unit, pieces, articulation, pose: articulation.bind() };
}

/**
 * `ctx.lib.kit.layout`: a kit's layout from its brief block (or `KIT_DEFAULT`), at `unit` metres a model unit and `k`
 * voxels a unit. `origin(piece, i)` places each piece in the model (side by side), `leaves(piece)` gives its moving leaves.
 * A cell that is not a whole number of voxels is refused, naming a `k` or a `cell` that would be.
 */
export function kitFromBrief(b: KitBrief | undefined, o: { unit: number; k: number; origin: (p: { name: string; kind: KitPieceKind; variant: number }, i: number) => V3; leaves?: (p: { name: string; kind: KitPieceKind; variant: number }) => JointDef[]; clips?: Record<string, JointClip> }): KitLayout {
  const kb = b ?? KIT_DEFAULT, issue = kitCellIssue(kb.cell, o.unit, o.k);
  if (issue) throw new Error(issue);
  const pieces = kitPieceNames(kb).map((p, i) => ({ ...p, origin: o.origin(p, i), leaves: o.leaves?.(p) ?? [] }));
  return kitLayout({ cell: kb.cell, height: kb.height, wall: kb.wall, floor: kb.floor }, o.unit, pieces, { clips: o.clips });
}

/** The smallest whole number of voxels per model unit at or above `k` that makes `cellUnits × k` whole (up to 64). */
export function kitVoxelFix(cellUnits: number, k: number): number | undefined {
  for (let kk = Math.max(1, Math.ceil(k)); kk <= 64; kk++) if (Math.abs(cellUnits * kk - Math.round(cellUnits * kk)) < 1e-6) return kk;
  return undefined;
}

/**
 * Whether a kit's cell is a whole number of voxels (docs/BREADTH3D.md §4.7.5 rule 2); the error names the nearest cells
 * that would be, and a `k` that would be.
 */
export function kitCellIssue(cell: number, unit: number, k: number): string | undefined {
  const units = cell / unit, voxels = units * k;
  if (Math.abs(voxels - Math.round(voxels)) < 1e-6) return undefined;
  const m = (v: number) => Math.round((v / k) * unit * 1e4) / 1e4, cells = [...new Set([m(Math.floor(voxels)), m(Math.ceil(voxels))])], kk = kitVoxelFix(units, k);
  return `kit: a cell of ${cell} m is ${Math.round(voxels * 1000) / 1000} voxels at k = ${k} (${unit} m a model unit), not a whole number: ` +
    `use a cell of ${cells.join(' m or ')} m${kk ? `, or k = ${kk}` : ''}`;
}
