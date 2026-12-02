/**
 * The types of the generation library's calls (docs/GENERATE.md §4.2). A recipe comes in as its bundle entry (§5.2,
 * written by `artgen export --recipes` from A2) and its module, loaded by the caller.
 */
import type { AssetModule, BriefEntry, FinishModule, ModelForm } from 'artgen-core/generate';
import type { MeshLook } from 'artgen-scene/mesh/bake.ts';
import type { MeshMode } from 'artgen-scene/mesh/build.ts';
import type { MeshCheck } from 'artgen-scene/mesh/checks.ts';
import type { ParamSpec } from 'artgen-scene/t2/params.ts';
import type { AtlasImage, PackManifest } from 'artgen-runtime';

export type { AssetModule, BriefEntry, FinishModule, ModelForm, PackManifest, MeshCheck, MeshLook, MeshMode, ParamSpec, AtlasImage };

/** A check on a generated model: the mesh checks of `artgen mesh`, or the rigged checks of `artgen rig`. */
export type Check = MeshCheck;

/** The approval of a counted set of variants (§6.3), as `artgen approve` records it and the bundle carries it. */
export interface VariantApproval {
  variants: number;
  open: Record<string, { min: number; max: number } | unknown[]>;
  /** The approval lapses when the recipe changes… */
  sourceHash: string;
  /** …and when the direction's version changes. */
  direction: number;
  /** How many variants the sweep generated. */
  swept: number;
}

/** One recipe as the bundle lists it (§5.2). */
export interface RecipeEntry {
  id: string;
  kind: string;
  brief: BriefEntry;
  /** Path of the module, relative to `recipes.json`. */
  module: string;
  finish?: string;
  /** For example `base.v3`. */
  version: string;
  /** Over the module and the finish. */
  sourceHash: string;
  status: 'approved' | 'final' | 'draft';
  /** What the recipe makes. A game ignores values it does not know. */
  can: ('model' | 'rigged' | 'articulated' | 'kit' | 'sprites')[];
  /** The declared parameters and their ranges. */
  params: Record<string, ParamSpec>;
  vary?: VariantApproval;
  /** For variant 0, so a game can know sizes and clip lengths without generating. Present when `can` has a model. */
  model?: {
    height: number; bounds: [number, number, number, number, number, number];
    clips: Record<string, { duration: number; loop: boolean }>; lods: number[];
  };
  /** A kit (A4d): its dimensions in metres and its pieces, so a level builder can plan a level without generating. */
  kit?: KitEntry;
}

/** A joint of an articulated model as the file and `info.parts` list it (glTF's frame: metres, y up). */
export interface PartInfo {
  name: string; parent: string | null; kind: 'fixed' | 'yaw' | 'pitch' | 'roll' | 'spin' | 'hinge' | 'slide';
  /** A unit vector: turning the joint's node by the value about it, right-handed, in degrees. */
  axis: [number, number, number];
  /** Metres from the model's origin. */
  pivot: [number, number, number];
  /** Degrees (metres for a slide). */
  limits?: [number, number];
  /** A wheel's radius, metres. */
  radius?: number;
}

/** A kit's dimensions (metres) and pieces, as `extras.artgen.kit` and the bundle carry them. */
export interface KitEntry {
  cell: number; height: number; wall: number; floor: number;
  /** Each piece: its kind (from the fixed list), its variant (1 for the first), how its origin sits, and its moving leaves (pivots from the piece's origin). */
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
  /** Triangles at most (of the first level, for a rigged model). */
  budget?: number;
  mode?: MeshMode;
  /** Texels per model unit. */
  texels?: number;
  look?: MeshLook;
  /** Rigged models: levels of detail (default 3). */
  lods?: number;
  /** Rigged models: samples per clip (default 16). */
  keys?: number;
  /**
   * `static`, `rigged`, `articulated` or `kit`. Default: the bind cell's form when its scene is built along a body rig's
   * pose (rigged), in a parts pose (articulated) or as a kit, else static.
   */
  form?: ModelForm;
  /** With no `form`: mesh a rigged recipe as one static model (as `artgen mesh` does); the other forms keep theirs. */
  rigid?: boolean;
  /** Static models: the cell whose scene is meshed (`state/facing/frame`, default the brief's first cell). */
  cell?: string;
  /** Metres per model unit (default from the direction's scale, as the scene was drawn). */
  scale?: number;
  /** Development only: a request beyond the variant approval (§6.4) warns on the console instead of throwing. Not part of the key. */
  unreviewed?: boolean;
}

export interface ModelResult {
  /** The bytes `artgen mesh` or `artgen rig` would write for the same request. */
  glb: Uint8Array;
  /** What kind of model it is (A4). */
  form: ModelForm;
  /** `form === 'rigged'`. */
  rigged: boolean;
  /** The same data the file carries, so the caller need not parse the file to read it. Bounds are metres in glTF's frame (y up). */
  info: {
    metresPerUnit: number; height: number; bounds: [number, number, number, number, number, number];
    lods: { triangles: number; budget: number; distance: number }[];
    clips: Record<string, { duration: number; loop: boolean }>;
    /** An articulated model's joints (A4a). */
    parts?: PartInfo[];
    /** A kit's dimensions and pieces (A4d). */
    kit?: KitEntry;
  };
  checks: Check[];
  key: string;
  /** Milliseconds: drawing the recipe's scene, meshing it, and writing the `.glb`. */
  ms: { scene: number; build: number; encode: number };
}

export interface SpritesResult {
  /** A pack holding this one asset, as `createPack` in `artgen-runtime` takes it. */
  manifest: PackManifest;
  atlases: AtlasImage[];
  normals?: AtlasImage[];
  key: string;
}

export interface SpritesOptions {
  /** Normal-map atlases when the recipe draws normals (default true). */
  normals?: boolean;
  /** Development only: a request beyond the variant approval (§6.4) warns on the console instead of throwing. Not part of the key. */
  unreviewed?: boolean;
}
