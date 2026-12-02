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
}

/** A finish module: changes a sprite's pixels after the base draws it. */
export interface FinishModule { base?: string; finish(grid: any, ctx: any): unknown; [field: string]: unknown }

/** A static mesh, a skinned mesh on a body rig, rigid parts on pivots, or a kit of modular pieces. */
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
  /** What the recipe makes. Ignore values you do not know. */
  can: ('model' | 'rigged' | 'articulated' | 'kit' | 'sprites')[];
  params: Record<string, unknown>;
  vary?: VariantApproval;
  model?: {
    height: number; bounds: [number, number, number, number, number, number];
    clips: Record<string, { duration: number; loop: boolean }>; lods: number[];
  };
  /** A kit: its dimensions in metres and its pieces, so a level can be planned without generating. */
  kit?: KitEntry;
}

/** A joint of an articulated model (glTF's frame: metres, y up). Turning its node by the value about `axis` (right-handed, degrees) is the recipe's turn. */
export interface PartInfo {
  name: string; parent: string | null; kind: 'fixed' | 'yaw' | 'pitch' | 'roll' | 'spin' | 'hinge' | 'slide';
  axis: [number, number, number];
  /** Metres from the model's origin. */
  pivot: [number, number, number];
  /** Degrees (metres for a slide). */
  limits?: [number, number];
  /** A wheel's radius, metres. */
  radius?: number;
}

/** A kit's dimensions (metres) and pieces. */
export interface KitEntry {
  cell: number; height: number; wall: number; floor: number;
  pieces: { name: string; kind: string; variant: number; origin: string; leaves?: PartInfo[] }[];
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
  /** With no `form`: mesh a rigged recipe as one static model; the other forms keep theirs. */
  rigid?: boolean;
  cell?: string;
  scale?: number;
  /** Development only: a request beyond the variant approval warns on the console instead of throwing. A release build must not set it. */
  unreviewed?: boolean;
}

export interface ModelResult {
  /** The bytes `artgen mesh` or `artgen rig` would write for the same request. */
  glb: Uint8Array;
  form: ModelForm;
  /** `form === 'rigged'`. */
  rigged: boolean;
  /** The same data the file carries. Bounds are metres in glTF's frame (y up). */
  info: {
    metresPerUnit: number; height: number; bounds: [number, number, number, number, number, number];
    lods: { triangles: number; budget: number; distance: number }[];
    clips: Record<string, { duration: number; loop: boolean }>;
    /** An articulated model's joints. */
    parts?: PartInfo[];
    /** A kit's dimensions and pieces. */
    kit?: KitEntry;
  };
  checks: Check[];
  key: string;
  ms: { scene: number; build: number; encode: number };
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
