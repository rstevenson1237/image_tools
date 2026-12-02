/**
 * Kits (A4d, docs/BREADTH3D.md §4.7): every modular piece of a dungeon style in one model. A kit is an articulation whose
 * root holds nothing: each piece is a fixed joint at its own origin, and a door's leaf (a portcullis's gate) is a moving
 * joint under its piece. The recipe builds every piece in one scene, side by side, each spec naming its piece (or leaf)
 * with `bone`; `artgen mesh` meshes them into one atlas and writes each piece as a root node of `<id>.kit.glb`.
 *
 *   dims      metres, from the brief's `kit` block: cell (a grid cell), height (a wall), wall (its thickness), floor (the slab)
 *   origins   by piece kind (the level builder places each piece by them): a floor at its cell's centre with its top at
 *             y = 0; a wall, doorway or arch at its edge's midpoint on the ground, spanning x across the cell, its room side
 *             toward +z; a post at its grid corner; stairs as a floor, going one storey down (or up) toward −z
 */
import { parts3d, type Articulation, type JointClip, type JointDef, type PartsPose } from './parts3d.ts';
import type { V3 } from '../t2/scene3d.ts';

/** The fixed list of piece kinds. Doorway names follow `artgen-mapgen`'s door kinds. */
export const KIT_PIECES = ['floor', 'ceiling', 'wall', 'post', 'doorway', 'door', 'doorway-double', 'door-double', 'arch', 'portcullis', 'stairs-down', 'stairs-up'] as const;
export type KitPieceKind = (typeof KIT_PIECES)[number];

/** How each kind's origin sits (written into the file for the level builder). */
export const KIT_ORIGINS: Record<KitPieceKind, string> = {
  floor: 'cell centre, top of the floor at y = 0',
  ceiling: 'cell centre at y = height, facing down',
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
  /** Extra versions of a piece, for variety: `{ floor: 3 }` makes floor, floor.2 and floor.3. */
  variants?: Partial<Record<KitPieceKind, number>>;
}

/** The kit a `kind: kit` brief without a `kit` block gets: a 2 m cell, 3 m walls, every standard piece. */
export const KIT_DEFAULT: KitBrief = {
  cell: 2, height: 3, wall: 0.4, floor: 0.2,
  pieces: ['floor', 'wall', 'post', 'doorway', 'door', 'doorway-double', 'door-double', 'arch', 'stairs-down', 'ceiling'],
};

export interface KitPiece {
  /** `wall`, `wall.2`, … */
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
  /** The bind pose (every leaf closed): pass it as the scene's `kit`. */
  pose: PartsPose;
}

/** The pieces a brief lists, with their variants, in order: `wall`, `wall.2`, `wall.3`, `post`, … */
export function kitPieceNames(b: Pick<KitBrief, 'pieces' | 'variants'>): { name: string; kind: KitPieceKind; variant: number }[] {
  return b.pieces.flatMap(kind => Array.from({ length: Math.max(1, b.variants?.[kind] ?? 1) }, (_, i) => ({ name: i ? `${kind}.${i + 1}` : kind, kind, variant: i + 1 })));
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
