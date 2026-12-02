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
  can: ('model' | 'rigged' | 'articulated' | 'kit' | 'sprites')[];
  /** The declared parameters and their ranges. */
  params: Record<string, ParamSpec>;
  vary?: VariantApproval;
  /** For variant 0, so a game can know sizes and clip lengths without generating. Present when `can` has a model. */
  model?: {
    height: number; bounds: [number, number, number, number, number, number];
    clips: Record<string, { duration: number; loop: boolean }>; lods: number[];
    /** Articulated models: each joint, as `ModelResult.info.parts`. */
    parts?: ModelPart[];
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
  /** Triangles at most (of the first level, for a rigged model). */
  budget?: number;
  mode?: MeshMode;
  /** Texels per model unit. */
  texels?: number;
  look?: MeshLook;
  /** Rigged and articulated models: levels of detail (default 3). */
  lods?: number;
  /** Rigged and articulated models: samples per clip (default 16). */
  keys?: number;
  /** `static`, `rigged` or `articulated`. Default: rigged when the recipe's bind cell builds its scene along a body rig's pose, articulated when it builds it in a joint pose. */
  form?: ModelForm;
  /** Static models: the cell whose scene is meshed (`state/facing/frame`, default the brief's first cell). */
  cell?: string;
  /** Metres per model unit (default from the direction's scale, as the scene was drawn). */
  scale?: number;
  /** Development only: a request beyond the variant approval (§6.4) warns on the console instead of throwing. Not part of the key. */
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

export interface ModelResult {
  /** The bytes `artgen mesh` or `artgen rig` would write for the same request. */
  glb: Uint8Array;
  /** `static`, `rigged` (a skinned mesh), `articulated` (rigid parts on pivots, A4a) or `kit` (modular pieces, A4d). */
  form: ModelForm;
  /** The same as `form === 'rigged'`. */
  rigged: boolean;
  /** The same data the file carries, so the caller need not parse the file to read it. Bounds are metres in glTF's frame (y up). */
  info: {
    metresPerUnit: number; height: number; bounds: [number, number, number, number, number, number];
    lods: { triangles: number; budget: number; distance: number }[];
    clips: Record<string, { duration: number; loop: boolean }>;
    /** Articulated models: each joint, in glTF's frame (pivot and radius in metres), parents first. */
    parts?: ModelPart[];
    /** Kits: the dimensions and the pieces. */
    kit?: ModelKit;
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
