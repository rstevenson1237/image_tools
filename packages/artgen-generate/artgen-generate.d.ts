/**
 * artgen-generate (docs/GENERATE.md in the artgen repo): artgen's recipes generated in a game while a level loads.
 * `generateModel` returns the bytes of the `.glb` that `artgen mesh` or `artgen rig` writes; `generateSprites` a pack of
 * one asset; `requestKey` the cache key of a request. Plain functions that return when done: run them in a worker. The
 * module has no imports and does no file or network access; the caller loads each recipe module with `import()`.
 *
 * These declarations are written by hand, because the module is a bundle: the types of the art direction, the brief and
 * the recipe module are kept loose here (artgen's own packages hold their full form). The sprite types come from
 * `artgen-runtime`, which loads what `generateSprites` returns.
 */
import type { AtlasImage, PackManifest } from 'artgen-runtime';

/** The artgen release this file belongs to. */
export declare const VERSION: string;
/** Rises when, and only when, the bytes produced for an unchanged request can change. */
export declare const GENERATION: number;

/** The locked art direction (`art/direction.json`), as the recipe bundle carries it in full. */
export interface Direction { id: string; version: number; [field: string]: unknown }

/** An asset's brief, as the recipe bundle carries it. */
export interface BriefEntry { id: string; kind: string; states?: string[]; height?: number; [field: string]: unknown }

/** A recipe module (`base.vN.js`): it draws with `ctx.lib` and imports nothing. */
export interface AssetModule {
  meta?: Record<string, unknown>;
  params?: Record<string, unknown>;
  render(ctx: any): unknown;
  anchors?(ctx: any): unknown;
  /** The cell's 3D-mode scene without drawing it: a model is generated from it when present. */
  scene?(ctx: any): unknown;
}

/** A finish module: changes a sprite's pixels after the base draws it. */
export interface FinishModule { base?: string; finish(grid: any, ctx: any): unknown; [field: string]: unknown }

export type ModelForm = 'static' | 'rigged' | 'articulated' | 'kit';
export type MeshMode = 'auto' | 'smooth' | 'faceted';
export type MeshLook = 'pbr' | 'baked';

/** A check on a generated model. */
export interface Check { id: string; status: 'pass' | 'fail' | 'flag' | 'skip'; detail: string }

/** The approval of a counted set of variants (`artgen sweep`, then `artgen approve`). Without it only variant 0 with no overrides may be generated. */
export interface VariantApproval {
  variants: number;
  open: Record<string, { min: number; max: number } | unknown[]>;
  sourceHash: string;
  direction: number;
  swept: number;
}

/** One recipe as the bundle lists it. */
export interface RecipeEntry {
  id: string;
  kind: string;
  brief: BriefEntry;
  module: string;
  finish?: string;
  version: string;
  sourceHash: string;
  status: 'approved' | 'final' | 'draft';
  can: ('model' | 'rigged' | 'articulated' | 'kit' | 'sprites')[];
  params: Record<string, unknown>;
  vary?: VariantApproval;
  model?: {
    height: number; bounds: [number, number, number, number, number, number];
    clips: Record<string, ModelClip>; lods: number[];
    /** Articulated models: each joint, as `ModelResult.info.parts`. */
    parts?: ModelPart[];
    /** Game data (A5): as `ModelResult.info.game`, with how it scales with an open parameter (the brief's `vary.scales`). */
    game?: ModelGame & { scales?: Record<string, ('collision' | 'speed')[]> };
  };
  /** Kits (A4d): the dimensions and the pieces, as `ModelResult.info.kit`, so a level builder can plan a level without generating. */
  kit?: ModelKit;
}

/** One recipe as the bundle lists it, with its module loaded by the caller. */
export interface LoadedRecipe { entry: RecipeEntry; module: AssetModule; finish?: FinishModule }

/** What to generate. Every field is optional. */
export interface GenerateRequest {
  /** 0 is the recipe's defaults. A number above 0 samples every declared parameter from that number. */
  variant?: number;
  /** Fixed values for named parameters. These win over the variant's sampled values. */
  params?: Record<string, unknown>;
  /** Seed for noise the recipe draws from `ctx.rng`, and for texture grain. Default 1. */
  seed?: number;
}

/** Mesh settings. Each defaults to the brief's `mesh` block, then to artgen's default for the asset kind. */
export interface ModelOptions {
  budget?: number;
  mode?: MeshMode;
  texels?: number;
  look?: MeshLook;
  lods?: number;
  keys?: number;
  form?: ModelForm;
  cell?: string;
  scale?: number;
  /** Development only: a request beyond the variant approval warns on the console instead of throwing. A release build must not set it. */
  unreviewed?: boolean;
}

/** A joint of an articulated model, as its `.glb` lists it in `extras.artgen.parts`. */
export interface ModelPart {
  name: string; parent: string | null; kind: 'fixed' | 'yaw' | 'pitch' | 'roll' | 'spin' | 'hinge' | 'slide';
  /** The axis a positive value turns about (right-handed) or slides along, in glTF's frame. */
  axis: [number, number, number];
  /** Degrees (metres for `slide`); null when unlimited. */
  limits: [number, number] | null;
  /** spin: the wheel's radius in metres. */
  radius: number | null;
  /** Metres, from the model's origin. */
  pivot: [number, number, number];
}

/** A kit's dimensions (metres) and pieces, as its `.glb` lists them in `extras.artgen.kit` (A4d). */
export interface ModelKit {
  cell: number; height: number; wall: number; floor: number;
  pieces: {
    /** `wall`, `wall_2`, …: the piece's root node. */
    name: string;
    kind: 'floor' | 'ceiling' | 'wall' | 'post' | 'doorway' | 'door' | 'doorway-double' | 'door-double' | 'arch' | 'portcullis' | 'stairs-down' | 'stairs-up';
    variant: number;
    /** Where the piece's origin sits, in words. */
    origin: string;
    /** A door's leaves (a portcullis's gate): joints under the piece, pivots in metres from its origin. */
    leaves: ModelPart[];
  }[];
}

/** A clip of a model (A5 adds `speed` and `events`). */
export interface ModelClip {
  duration: number; loop: boolean;
  /** Locomotion clips: the ground speed, metres a second, at which the feet do not slide at 1×. */
  speed?: number;
  /** Named moments (`hit`, `footL`, `fire`, `open`), seconds from the clip's start. */
  events?: Record<string, number>;
}

/** A collision shape in metres, in glTF's frame (y up). */
export type ModelCollision =
  | { shape: 'capsule'; radius: number; height: number; centre: [number, number, number] }
  | { shape: 'box'; size: [number, number, number]; centre: [number, number, number] }
  | { shape: 'cylinder'; radius: number; height: number; centre: [number, number, number] }
  | { shape: 'hull'; points: [number, number, number][] }
  | { shape: 'none' };

/** Game data in a model (A5). The view side may read it; the simulation reads it only through the content build. */
export interface ModelGame {
  collision: ModelCollision;
  /** Each socket and the bone or part node it hangs under (null: the root); in the file, an empty node `socket_<name>`. */
  sockets: { name: string; parent: string | null }[];
  /** Kits: each piece's boxes about its origin (a leaf's, with `part`, about its hinge node). */
  pieces?: Record<string, (ModelCollision & { part?: string })[]>;
}

export interface ModelResult {
  /** The bytes `artgen mesh` or `artgen rig` would write for the same request. */
  glb: Uint8Array;
  /** `static`, `rigged` (a skinned mesh), `articulated` (rigid parts on pivots, A4a) or `kit` (modular pieces, A4d). */
  form: ModelForm;
  /** The same as `form === 'rigged'`. */
  rigged: boolean;
  /** The same data the file carries. Bounds are metres in glTF's frame (y up). */
  info: {
    metresPerUnit: number; height: number; bounds: [number, number, number, number, number, number];
    lods: { triangles: number; budget: number; distance: number }[];
    clips: Record<string, ModelClip>;
    /** Articulated models: each joint, in glTF's frame (pivot and radius in metres), parents first. */
    parts?: ModelPart[];
    /** Kits: the dimensions and the pieces. */
    kit?: ModelKit;
    /** Game data (A5): the collision shape and the sockets. */
    game: ModelGame;
  };
  checks: Check[];
  key: string;
  /** Milliseconds: the scene, meshing (`build`) and writing (`encode`), and the meshing steps within `build`. */
  ms: { scene: number; build: number; encode: number; field: number; contour: number; decimate: number; uv: number; bake: number; skin: number; clips: number };
}

export interface SpritesOptions {
  normals?: boolean;
  /** Development only: a request beyond the variant approval warns on the console instead of throwing. A release build must not set it. */
  unreviewed?: boolean;
}

export interface SpritesResult {
  /** A pack holding this one asset, as `createPack` in `artgen-runtime` takes it. */
  manifest: PackManifest;
  atlases: AtlasImage[];
  normals?: AtlasImage[];
  key: string;
}

/** A mesh node of a model as arrays: a level of detail, a part or a piece. */
export interface ArrayMesh {
  node: string; parent: string | null; lod: number;
  /** Index into `ModelArrays.textures`. */
  texture: number;
  position: Float32Array; normal: Float32Array; tangent: Float32Array; uv: Float32Array;
  joints?: Uint8Array; weights?: Float32Array; sway?: Float32Array;
  index: Uint16Array | Uint32Array;
}
export interface ArrayNode { name: string; parent: string | null; translation: [number, number, number]; rotation: [number, number, number, number] }
/** One material's textures as raw RGBA, width × height × 4 bytes each. */
export interface ArrayTextures { width: number; height: number; color: Uint8Array; normal: Uint8Array; roughMetal: Uint8Array }
export interface ArrayClip { name: string; duration: number; times: Float32Array; tracks: { node: string; path: 'rotation' | 'translation'; values: Float32Array }[] }
export type ViewSource =
  | { mesh: number; attribute: 'position' | 'normal' | 'tangent' | 'uv' | 'joints' | 'weights' | 'sway' | 'index' }
  | { texture: number; map: 'color' | 'normal' | 'roughMetal' }
  | { clip: number; times: true } | { clip: number; track: number } | { skin: true } | { extra: number };

/** A model as arrays a worker can transfer: every typed array in a buffer of its own (see `transferList`). */
export interface ModelArrays {
  form: ModelForm;
  meshes: ArrayMesh[];
  /** Every node of the file, parents first. */
  nodes: ArrayNode[];
  textures: ArrayTextures[];
  clips: ArrayClip[];
  /** A rigged model's skin. */
  skin?: { joints: string[]; inverseBindMatrices: Float32Array };
  info: ModelResult['info'];
  /** For `arraysToGlb`: the file's glTF JSON and where each buffer view's bytes are. */
  gltf: { json: unknown; views: ViewSource[] };
  extra: Uint8Array[];
}

/**
 * Generate a model. Refused (an error naming the asset, the request and the limit) unless the request is variant 0 with no
 * overrides, or inside the entry's `vary` approval: variants 1 to `variants`, overrides of `open` parameters only.
 */
export declare function generateModel(recipe: LoadedRecipe, direction: Direction, request?: GenerateRequest, options?: ModelOptions): ModelResult;
/** Generate sprites: one asset's pack. Refused as `generateModel` is beyond the variant approval. */
export declare function generateSprites(recipe: LoadedRecipe, direction: Direction, request?: GenerateRequest, options?: SpritesOptions): SpritesResult;
/** The cache key for a request. Needs only the bundle's data, not the loaded module. */
export declare function requestKey(entry: RecipeEntry, directionHash: string, what: 'model' | 'sprites', request?: GenerateRequest, options?: object): string;
/** The hash of an art direction, as a recipe bundle records it. */
export declare function directionHash(direction: Direction): string;
/** Generate a model as arrays, with no PNG encoding: for display. Refused as `generateModel` is. */
export declare function generateModelArrays(recipe: LoadedRecipe, direction: Direction, request?: GenerateRequest, options?: ModelOptions): ModelArrays;
/** The arrays of `.glb` bytes the library wrote: for a cache hit, read in the worker. */
export declare function glbToArrays(glb: Uint8Array): ModelArrays;
/** The `.glb` bytes for arrays: the same bytes `generateModel` returns for the same request. */
export declare function arraysToGlb(arrays: ModelArrays): Uint8Array;
/** Every buffer the arrays hold, once each: the transfer list for `postMessage`. */
export declare function transferList(arrays: ModelArrays): ArrayBuffer[];
