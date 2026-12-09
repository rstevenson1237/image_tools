/**
 * Asset module contract (SPEC §6.2) and the render loop over states × facings × frames.
 * Every render gets the direction through `ctx.dir`; `ctx.lib` hands out engine pieces pre-bound to it.
 */
import { attach, cloth, head as formHead, HEAD_PRESETS, loft, membrane, neck, type AttachmentKind, type AttachOptions } from 'artgen-scene/t2/form.ts';
import { composeLayers, layerPlan, tierAnchors, type LayerName, type LayeredModule } from './layers.ts';
import { dirContext, kindPalette, pxPerMetre, resolveSize, type DirContext, type Direction, type Size, type View } from 'artgen-scene/direction.ts';
import * as blitLib from 'artgen-primitives/lib/blit.ts';
import { Grid } from 'artgen-primitives/lib/grid.ts';
import { fitNormalMap, flipNormalMap } from 'artgen-primitives/lib/normals.ts';
import { flipMaskX } from 'artgen-primitives/raster.ts';
import * as iso from 'artgen-primitives/lib/iso.ts';
import * as palette from 'artgen-primitives/lib/palette.ts';
import * as post from 'artgen-primitives/lib/post.ts';
import { rotsprite, rotateMask, rotateNormals, rotatePoint } from 'artgen-primitives/lib/rotsprite.ts';
import { Scene, R, mirrorSpec, type SceneOptions } from 'artgen-primitives/lib/prim.ts';
import { rng } from 'artgen-primitives/lib/rng.ts';
import { doc, rasterizeSvg, svgToGrid, type SvgToGridOptions } from 'artgen-primitives/lib/svg.ts';
import { Voxels, face } from 'artgen-primitives/lib/voxel.ts';
import { resolveParams } from 'artgen-scene/t2/params.ts';
import { autotile, autotileCount, autotileMask, type AutotileOptions } from 'artgen-scene/tex/autotile.ts';
import { isoBlockTile, isoFloorTile, type IsoBlockOptions } from 'artgen-scene/tex/iso.ts';
import { lsystem, lsystemSpecs, turtle } from 'artgen-scene/tex/lsystem.ts';
import { material, type MaterialOptions } from 'artgen-scene/tex/materials.ts';
import { pGradient, pValue, pWorley } from 'artgen-primitives/lib/noise.ts';
import { wfc } from 'artgen-scene/tex/wfc.ts';
import { Proc } from 'artgen-scene/t2/proc.ts';
import { sky, type SkyOptions } from 'artgen-scene/views/fp.ts';
import { blend, cellTiming, ease, pingpong, rig, solveTwoBone, spring, sweep, track } from 'artgen-scene/anim/anim.ts';
import { BODY_PLAN, bodyRig, PROPORTIONS, RIG_PLANS, type BodyRigOptions, type RigPlan } from 'artgen-scene/anim/rigs.ts';
import { bodyRig3d, type BodyRig3DOptions } from 'artgen-scene/anim/rig3d.ts';
import { parts3d, type JointClip, type JointDef, type Rigid } from 'artgen-scene/anim/parts3d.ts';
import { rigidSpec } from 'artgen-scene/t2/rigid.ts';
import { KIT_DEFAULT, KIT_ORIGINS, KIT_PIECES, kitFromBrief, kitPieceNames } from 'artgen-scene/anim/kit3d.ts';
import { colorRun, flame, paletteCycle, particles, preset, PRESET_NAMES, simulate, drawParticles, type Emitter, type FlameOptions, type PresetOptions } from 'artgen-scene/fx/particles.ts';
import { Scene2D, type Scene2DOptions } from 'artgen-scene/t2/scene.ts';
import { Scene3D, type Scene3DOptions, type Spec3 } from 'artgen-scene/t2/scene3d.ts';
import { meshCell } from 'artgen-scene/mesh/build.ts';
import { decodeVox } from 'artgen-scene/voxel/vox.ts';

export interface Brief {
  id: string;
  kind: string;
  view?: View;
  /** Direction scale key or [w, h]. */
  size?: string | Size;
  states?: string[];
  directions?: 1 | 2 | 4 | 8 | 16;
  /** Per state: frame count, playback rate, loop, and optional per-frame durations in ms (hold a contact frame longer). */
  /**
   * Per state: logical frame count, playback rate, loop, optional per-frame durations in ms (hold a contact frame
   * longer) and `sub`: display-only smoothing sub-frames per logical frame (P6c). The animation contract (R13) counts
   * logical frames; the render has `frames × sub` cells and the runtime maps them.
   */
  anims?: Record<string, { frames: number; fps?: number; loop?: boolean; durations?: number[]; sub?: number }>;
  variants?: number;
  notes?: string;
  /** Real-world height in metres (rev 9): the drawn body should be `height × pxPerMetre(dir)` px tall (conformance `height`). */
  height?: number;
  /**
   * Body plan of a character or creature (0.10.0): picks the starting rig (`creature-quadruped`, `-serpent`, `-flyer`,
   * `-large`; `humanoid` = the walker). Low bodies (quadruped, serpent, flyer) only flag the height check.
   */
  body?: 'humanoid' | 'quadruped' | 'serpent' | 'flyer' | 'large';
  /** Effects: the drawable thing the effect is (`ice lance`, `ring of fire`), not a description of an effect (rev 9). */
  object?: string;
  /** Tilesets (P6b): frames of the first state are the autotile set in canonical order (16 Wang edges or 47 blob). */
  autotile?: 'wang16' | 'blob47';
  /** Effects (P6c): `add` draws the asset with additive blending in the runtime (fire, glows, muzzle flashes). */
  blend?: 'normal' | 'add';
  /** First-person textures (P6d): which surface of the corridor the texture is (default wall; layers are skies). */
  surface?: 'wall' | 'floor' | 'ceiling' | 'sky';
  /**
   * Rotated sprites (R6d): `rotsprite` renders only the `rotateFrom` facing and makes every other facing by rotating it
   * (vehicles, ships, turrets, projectiles). Needs `directions` > 1; no facing is mirrored.
   */
  rotate?: 'rotsprite';
  /** The facing a rotated asset's module draws (default `e`). */
  rotateFrom?: string;
}

export type Anchors = Record<string, [number, number]>;

export interface AssetModule {
  meta?: { brief?: string; pass?: string; notes?: string; /** Render west-side facings as mirrored east ones (default true). */ mirror?: boolean; /** Base.v1 only: drawn as the blockout (docs/STAGES.md §14). */ blockout?: boolean };
  /** Fixed values and/or a param schema (`{ type: 'range' | 'toggle' | 'choice' | 'swap', … }`) sampled per variant. */
  params?: Record<string, unknown>;
  /** Draw one cell. A layered module (docs/LAYERS.md) exports `layers` (and an optional `layout`) instead. */
  render?(ctx: RenderContext): Grid;
  layers?: Partial<Record<LayerName, (ctx: RenderContext, target: any, layout: any) => unknown>>;
  layout?(ctx: RenderContext): unknown;
  anchors?(ctx: RenderContext): Anchors;
  /**
   * The cell's 3D-mode scene without drawing it (A6): what `render` builds before it draws. A model is generated from
   * it when present and the scene has a real size (`scene3d({ unit })`), so the sprite is not drawn only to be thrown away.
   */
  scene?(ctx: RenderContext): unknown;
}

export interface RenderContext {
  dir: DirContext;
  brief: Brief;
  size: Size;
  seed: number;
  /** 0 = defaults; n > 0 = a seeded variant of the param schema. */
  variant: number;
  params: Record<string, unknown>;
  state: string;
  facing: string;
  frame: number;
  /** frame / frames in [0, 1) over displayed frames (sub-frames included). */
  t: number;
  /** Logical frame (what the animation contract counts) and smoothing sub-frame within it (P6c; 0 without `sub`). */
  logical: number;
  sub: number;
  /** Start of this frame in ms into the state, and the state's length in ms (fps or per-frame durations). */
  ms: number;
  duration: number;
  rng: () => number;
  lib: Lib;
  /** Restricted palette for this asset: the named ramps (default: those allowed for the kind) plus the outline. */
  palette(names?: string[]): string[];
  /** Record an intermediate grid (`--stages`, R8). */
  stage(name: string, g: Grid): void;
}

export type Lib = ReturnType<typeof makeLib>;

/** A body rig a cell built (R6b): its plan and rig-space bone lengths, px. */
export interface RigReport { plan: string; set?: string; lengths: Record<string, number> }

/** Engine pieces bound to a direction: colours, light, bands and line style come from `dir`. */
export function makeLib(dir: DirContext, kind?: string, stage?: (name: string, g: Grid) => void, seed = 1, onScene?: (s: { lint(): string[] }) => void, onRig?: (r: RigReport) => void, blockout = false) {
  const rampList = Object.values(dir.pal);
  /** Outer-line pass per `line.outer` (none in a blockout: the outline comes with the drawing, docs/STAGES.md §14). */
  const line = (g: Grid): Grid =>
    dir.line.outer === 'none' || blockout ? g : dir.line.outer === 'selout' ? post.selout(g, rampList, dir.outline) : post.outline(g, dir.outline);
  const sceneOpts: SceneOptions = { light: dir.camera.light, bands: dir.shading.bands, outlineColor: dir.outline, shadowColor: dir.shadow, applyLine: line };
  return {
    Grid,
    /** Pixels per metre of world height (rev 9): a brief's `height` × this is how tall the body is drawn. Read when asked (a direction without a character scale has none). */
    get pxPerMetre(): number { return pxPerMetre(dir); },
    /**
     * A4b: the side of a mesh grid cell (model units) a triangle budget gives a model `extent` units across, about: a part
     * thinner than a cell can vanish from the mesh (`part-lost`), so make thin parts (a wing membrane) 1.5 cells thick.
     */
    meshCell: (budget: number, extent: number): number => meshCell(budget, extent),
    line,
    post: {
      ...post,
      outline: (g: Grid, color = dir.outline, diag = false) => post.outline(g, color, diag),
      dropShadow: (g: Grid, dx: number, dy: number, color = dir.shadow) => post.dropShadow(g, dx, dy, color),
      quantize: (g: Grid, pal = kindPalette(dir, kind), opts: Parameters<typeof post.quantize>[2] = { dither: dir.shading.dither }) => post.quantize(g, pal, opts),
      selout: (g: Grid) => post.selout(g, rampList, dir.outline),
    },
    prim: {
      Scene, R, mirrorSpec,
      scene: (w: number, h: number, opts: SceneOptions = {}) => new Scene(w, h, { ...sceneOpts, ...opts }),
    },
    blit: {
      ...blitLib,
      shadeSide: (g: Grid, darker: Record<string, string>) => blitLib.shadeSide(g, { light: dir.camera.light, outline: dir.outline, darker }),
    },
    svg: {
      doc, rasterize: rasterizeSvg,
      /** T3 path; `outline: true` applies the direction's line style, `pal` defaults to the kind palette. */
      toGrid(svg: string, w: number, h: number, opts: Omit<SvgToGridOptions, 'outline'> & { outline?: boolean | string } = {}) {
        const { outline, ...rest } = opts;
        let g = svgToGrid(svg, w, h, {
          ss: dir.pipeline.raster.ss, pal: kindPalette(dir, kind), shadowColor: dir.shadow, stage, ...rest,
          outline: typeof outline === 'string' ? outline : false, shadow: null,
        });
        if (outline === true) { g = line(g); stage?.('outline', g); }
        if (rest.shadow) { g = post.dropShadow(g, rest.shadow[0], rest.shadow[1], dir.shadow); stage?.('shadow', g); }
        return g;
      },
    },
    iso: { ...iso, groundShadow: (g: Grid, cx: number, cy: number, rx: number) => iso.groundShadow(g, cx, cy, rx, dir.shadow) },
    voxel: { Voxels, face, model: (opts: { k?: number } = {}) => new Voxels({ ...opts, outlineColor: dir.outline, shadowColor: dir.shadow, applyLine: line }) },
    /** T2+ (S1): 2D scenes and 3D mode, bound to the direction. */
    t2: {
      scene: (w: number, h: number, opts: Scene2DOptions = {}) => {
        const s = new Scene2D(w, h, { dir, palette: kindPalette(dir, kind), line }, { stage, ...opts, ...(blockout && { blockout: true, outline: false, shadow: null, groundShadow: null }) });
        onScene?.(s);
        return s;
      },
      scene3d: (opts: Scene3DOptions = {}) => {
        const s = new Scene3D(dir, opts), render = s.render.bind(s), slices = s.slices.bind(s);
        s.render = (w, h, o, l = line) => render(w, h, o, l);
        s.slices = (w, h, o = {}) => slices(w, h, { line, ...o });
        onScene?.(s);
        return s;
      },
      /**
       * A spec moved by any rigid transform (A4a): an equivalent `sdf` spec (a group keeps its children's materials; a slab
       * stays a slab). `m` is `pose.matrix(joint)` of a `rigs.parts3d` pose; `k` is the scene's, for imported cells.
       */
      rigidSpec: (spec: Spec3, m: Rigid, k?: number) => rigidSpec(spec, m, k),
      /** A MagicaVoxel `.vox` held as base64 in the asset's source (`artgen convert` and `extrude` write these): add it with `addVox`. */
      vox: (base64: string) => decodeVox(Uint8Array.from(atob(base64), c => c.charCodeAt(0))),
    },
    /**
     * Textures and tiles (P6b): material recipes on the direction's ramps (seamless, with normal maps), autotile
     * transitions, iso floor / block tiles, WFC layouts, L-system growth.
     */
    tex: {
      material: (name: string, o: Omit<MaterialOptions, 'w' | 'h'> & { size: [number, number] } ) => material(name, dir, { ...o, w: o.size[0], h: o.size[1], seed: o.seed ?? seed }).grid,
      materialResult: (name: string, o: MaterialOptions) => material(name, dir, { seed, ...o }),
      autotile: (layout: 'wang16' | 'blob47', index: number, o: AutotileOptions) => autotile(dir, layout, index, o),
      autotileMask, autotileCount,
      isoFloor: isoFloorTile,
      isoBlock: (tw: number, o: IsoBlockOptions, th?: number) => isoBlockTile(dir, tw, o, th),
      wfc, lsystem, turtle, lsystemSpecs,
      /** Sky panorama (P6d): ramp bands, clouds, stars, a distant ridge; seamless across x. */
      sky: (o: SkyOptions) => sky(dir, { seed, ...o }),
      noise: { value: pValue, gradient: pGradient, worley: pWorley },
    },
    /**
     * Form primitives (Phase 3, docs/FORM.md): specs for `scene.add` — `loft` (a body through width sections), `neck`
     * (blended into the chest), `membrane` (a scalloped wing web between bone tips), `cloth` (hangs from two points;
     * flare, sway), `head(preset)` (round, long, beast). `smooth` is also a scene spec type: `{ type: 'smooth', r, shapes }`.
     */
    form: { loft, neck, membrane, cloth, head: formHead, presets: HEAD_PRESETS },
    /**
     * Attachments (Phase 3): `attach(kind, rig.anchors(pose).hand, { size, angle, sx, behind })` — blade, staff, shield,
     * pouch, quiver, plume, hat, head — on a rig anchor, so it follows facings and animation; it may extend the outline.
     */
    attach: (kind: AttachmentKind, at: [number, number], o?: AttachOptions) => attach(kind, at, o),
    /** Animation (P6c): keyframe tracks over t, the pose rig with 2-bone IK, spring chains, swept paths for trails. */
    anim: { ease, track, blend, pingpong, rig, solveTwoBone, spring, sweep },
    /**
     * Shared body rigs (R6b): `body('biped', ctx, { height })` is a skeleton with clips, foot IK and the facing's projection;
     * its bone lengths are reported to the render, and the `rig-lengths` stage check fails a template whose limbs change length
     * between cells. `bodyPlan` maps `brief.body` to a plan, `proportions` are the preset bone lengths.
     */
    rigs: {
      plans: RIG_PLANS, bodyPlan: BODY_PLAN, proportions: PROPORTIONS,
      body: (plan: RigPlan | 'large', ctx: Pick<BodyRigOptions, 'size' | 'facing'> & Partial<BodyRigOptions>, o: Partial<BodyRigOptions> = {}) => {
        const r = bodyRig(plan, { ...ctx, ...o });
        onRig?.({ plan: r.plan, set: r.set, lengths: r.lengths });
        return r;
      },
      /**
       * The same skeletons in 3D (R7b): `body3d('biped', { height })` in a 3D-mode model's units and frame; build the parts along
       * `rig.pose(ctx.state, ctx.t)` with `bone` on each and pass the pose to `t2.scene3d({ k, pose })`: `artgen rig` skins the
       * mesh of the bind pose (idle, t = 0) to these bones and exports the clips.
       */
      body3d: (plan: RigPlan | 'large', o: BodyRig3DOptions) => {
        const r = bodyRig3d(plan, o);
        onRig?.({ plan: r.plan, set: r.set, lengths: r.lengths });
        return r;
      },
      /**
       * Rigid parts on pivots (A4a): `parts3d(joints, { clips })` for a tank's turret and wheels, a chest's lid, a door. Build
       * the parts in the bind pose with `bone` naming each one's joint, move them with `pose.move(spec)` for the state, and
       * pass the pose to `t2.scene3d({ k, parts: pose })`: `artgen mesh` meshes each part of the bind pose on its own and
       * exports a node per joint, with a clip per state that has one.
       */
      parts3d: (joints: JointDef[], o: { clips?: Record<string, JointClip> } = {}) => parts3d(joints, o),
    },
    /**
     * Kits of modular pieces (A4d, docs/BREADTH3D.md §4.7): `layout(ctx.brief.kit, { unit, k, origin, leaves, clips })` is
     * the kit's layout (each piece a fixed joint at the origin `origin(piece, i)` gives it, each door's leaf a moving
     * joint); build every piece in one `t2.scene3d({ k, kit: layout })`, each spec naming its piece (or leaf) in `bone`.
     * The layout refuses a cell that is not a whole number of voxels. `pieces(block)` lists the pieces with their
     * variants (`wall`, `wall_2`, …); `PIECES` is the fixed list, `DEFAULT` the block a brief without one gets, `ORIGINS`
     * where each kind's origin sits. Template fp/kit.
     */
    kit: { PIECES: KIT_PIECES, DEFAULT: KIT_DEFAULT, ORIGINS: KIT_ORIGINS, pieces: kitPieceNames, layout: kitFromBrief },
    /**
     * Effects (P6c): particle emitters and presets drawn on the direction's effect colours (outer line from the
     * direction), palette cycling. `particles(layers, { w, h, t, duration })`; `preset(name, { w, h, duration })`.
     */
    fx: {
      presets: PRESET_NAMES,
      preset: (name: string, o: PresetOptions, override?: Partial<Emitter>) => preset(name, o, override),
      particles: (layers: Emitter[], o: { w: number; h: number; t: number; duration: number; seed?: number; line?: boolean }) =>
        particles(dir, { ...o, layers, seed: o.seed ?? seed, line: o.line === false ? false : line }),
      simulate: (layers: Emitter[], o: { w: number; h: number; t: number; duration: number; seed?: number }) => simulate(dir, { ...o, layers, seed: o.seed ?? seed }),
      draw: drawParticles,
      colors: (names?: string[]) => colorRun(dir, names),
      cycle: (g: Grid, colors: string[], shift: number) => paletteCycle(dir, g, colors, shift),
      /** Flame body: a noise-licked teardrop banded hot core → cool rim, seamless over t (no outline: add particles, then `line`). */
      flame: (o: Omit<FlameOptions, 'seed'> & { seed?: number }) => flame(dir, { seed, ...o }),
      /** The direction's outer line (after compositing flame + particles). */
      line,
    },
    /** Procedural pass (S2) over a T2+ scene or a finished grid. */
    // a blockout runs no procedural layer (noise, rim, AO, shadows): flat pieces only
    proc: (source: Scene2D | Grid) => { const p = new Proc(source, { dir, seed, line }, stage); if (blockout) p.plan = () => []; return p; },
    /** RotSprite (R6d): a copy of `g` turned `deg` degrees clockwise about `o.pivot` (default the centre); `o.size` makes a larger frame. Colours stay the input's. */
    rotsprite: (g: Grid, deg: number, o?: { pivot?: [number, number]; size?: [number, number] }) => rotsprite(g, deg, o),
    palette,
    rng,
  };
}

/**
 * Facings by `directions`. `2` (#81) is two drawn facings for engine-rig figures in iso and three-quarter games: the
 * front and back three-quarter views on the east side, `se` and `ne`. The runtime shows the other two (`sw`, `nw`) by
 * mirroring them (`chooseFacing`), so nothing is drawn that the game cannot show.
 */
export const FACINGS: Record<number, string[]> = {
  1: ['s'],
  2: ['se', 'ne'],
  4: ['s', 'w', 'n', 'e'],
  8: ['s', 'sw', 'w', 'nw', 'n', 'ne', 'e', 'se'],
  16: ['s', 'ssw', 'sw', 'wsw', 'w', 'wnw', 'nw', 'nnw', 'n', 'nne', 'ne', 'ene', 'e', 'ese', 'se', 'sse'],
};

/** Screen angle of each compass facing in degrees, clockwise (y down): `e` = 0, `s` = 90, as the runtime's `facingAngle`. */
export const FACING_DEG: Record<string, number> = Object.fromEntries(
  ['e', 'ese', 'se', 'sse', 's', 'ssw', 'sw', 'wsw', 'w', 'wnw', 'nw', 'nnw', 'n', 'nne', 'ne', 'ene'].map((f, i) => [f, i * 22.5]));

/** East-west mirror of a facing name (`sw` ↔ `se`; `n`/`s` unchanged). */
export const mirrorFacing = (f: string): string => f.replace(/[we]/g, c => (c === 'w' ? 'e' : 'w'));

export interface Cell {
  state: string;
  facing: string;
  frame: number;
  grid: Grid;
  /** Rendered as the flipped east-side facing. */
  mirrored: boolean;
  /** Sub-frame smoothing (P6c): the logical frame this displayed frame belongs to and its index within it. */
  logical?: number;
  sub?: number;
  anchors?: Anchors;
  /** Normal map (P6a): from the renderer's normals (2D shading, voxel raster), fitted to the cell's pixels. */
  normal?: Grid;
  /** Decal masks by layer name (R6c, `decal` proc layer): one byte per pixel, 1 = the decal shows; flipped with a mirrored cell. */
  decals?: Record<string, Uint8Array>;
  /** Per decal: shape pixels in the frame and those that landed on the target part (the `decal-inside` check). */
  decalStats?: Record<string, { inside: number; total: number }>;
  /** Made by RotSprite (R6d) from the `from` facing, turned `deg` degrees clockwise; absent on the drawn facing and on every cell of an unrotated asset. */
  rotated?: { from: string; deg: number };
}

export interface RenderOptions {
  dir: Direction;
  brief: Brief;
  seed?: number;
  /** Param-schema variant (0 = defaults). */
  variant?: number;
  params?: Record<string, unknown>;
  /** Collect stage dumps per cell, keyed `state/facing/frame/<n>-<stage>`. */
  stages?: Map<string, Grid>;
  /** Called with every T2+ scene a cell's render built (2D and 3D), keyed `state/facing/frame` — voxel exports use it. */
  onScene?: (cell: string, scene: unknown) => void;
  /**
   * Only these cells (`state/facing/frame`), the rest left out of the result: the generation library draws just the cell
   * a model is built from (docs/GENERATE.md §4.6). Each cell is drawn exactly as in a full render.
   */
  cells?: string[];
  /**
   * Call the module's `scene` in place of `render` where it has one and the scene has a real size (`unit`; A6): `onScene`
   * gets the scene, and the cell's grid is blank. A scene without `unit` is drawn as usual, since its size comes from the drawing.
   */
  sceneOnly?: boolean;
  /**
   * Draw the module as a blockout (docs/STAGES.md §14): flat pieces, no outline, shading or procedural layers. Default:
   * the module's `meta.blockout`. The CLI passes `false` for every version but base.v1, so a copied flag does nothing.
   */
  blockout?: boolean;
}

export interface RenderResult {
  brief: Brief;
  size: Size;
  states: string[];
  facings: string[];
  frames: Record<string, number>;
  cells: Cell[];
  /** T2+ scene lint over every cell (R4 strokes, R11 colours, R5 interpenetration, empty shapes), deduplicated. */
  lint: string[];
  /** Named shapes thinner than the direction's `detail.minFeaturePx` at 1x (`Scene2D.smallFeatures`), deduplicated. */
  small?: string[];
  /** A layered module's layers: those that drew, and those the size tier skipped (docs/LAYERS.md). */
  layers?: { ran: LayerName[]; skipped: LayerName[] };
  /** Body rigs per cell (R6b), keyed `state/facing/frame`, one entry per `lib.rigs.body` call; mirrored cells take their source's. Absent when no cell is rigged. */
  rigs?: Record<string, RigReport[]>;
  /** Drawn as the blockout (`meta.blockout` on base.v1, docs/STAGES.md §14). */
  blockout?: boolean;
}

/** Render one asset over every state × facing × frame of its brief. West-side facings mirror east ones (2D). */
export function renderAsset(mod: AssetModule, { dir, brief, seed = 1, variant = 0, params = {}, stages, onScene, cells: only, sceneOnly, blockout }: RenderOptions): RenderResult {
  const isBlockout = blockout ?? mod.meta?.blockout === true;
  const dc = dirContext(dir), size = resolveSize(dir, brief.size, brief.kind);
  const states = brief.states?.length ? brief.states : ['idle'];
  const facings = FACINGS[brief.directions ?? 1];
  if (!facings) throw new Error(`brief ${brief.id}: directions must be 1, 2, 4, 8 or 16`);
  const frames: Record<string, number> = {}, timing: Record<string, { n: number; sub: number; durations: number[] }> = {};
  for (const s of states) {
    const a = brief.anims?.[s], n = a?.frames ?? 1, sub = Math.max(1, Math.floor(a?.sub ?? 1));
    const fps = a?.fps ?? (brief.kind === 'effect' ? dir.effects.fps : 8);
    timing[s] = { n, sub, durations: a?.durations?.length === n ? a.durations : Array.from({ length: n }, () => Math.round(1000 / fps)) };
    frames[s] = n * sub;
  }
  // RotSprite (R6d): only `rotateFrom` is drawn, the other facings are turned copies of it, and nothing is mirrored
  if (brief.rotate !== undefined && brief.rotate !== 'rotsprite') throw new Error(`brief ${brief.id}: rotate must be rotsprite`);
  const from = brief.rotate ? brief.rotateFrom ?? 'e' : undefined;
  if (from && !facings.includes(from)) throw new Error(`brief ${brief.id}: rotateFrom ${from} is not one of its ${facings.length} facings (${facings.join(', ')})`);
  const mirror = mod.meta?.mirror !== false && !from, cells: Cell[] = [], cache = new Map<string, Cell>(), lint = new Set<string>(), rigs: Record<string, RigReport[]> = {};
  const allParams = resolveParams(mod.params, variant, params), small = new Set<string>();
  if (!mod.render && !mod.layers) throw new Error(`${brief.id}: the module exports neither render nor layers`);
  const draw = mod.render ? mod.render.bind(mod) : composeLayers(mod as LayeredModule);
  const layered = !mod.render && mod.layers ? layerPlan(mod as LayeredModule, size, (brief as { detailLayers?: boolean }).detailLayers) : undefined;

  const renderCell = (state: string, facing: string, frame: number): Cell => {
    const key = `${state}/${facing}/${frame}`;
    let n = 0;
    const stage = stages ? (name: string, g: Grid) => { stages.set(`${key}/${n++}-${name}`, g.clone()); } : undefined;
    const scenes: { lint(): string[]; smallFeatures?(minPx: number): string[] }[] = [], built: RigReport[] = [];
    const tm = timing[state], ct = cellTiming(frame, tm.n, tm.sub, tm.durations);
    const ctx: RenderContext = {
      dir: dc, brief, size, seed, variant, params: allParams, state, facing, frame, t: frame / frames[state], rng: rng(seed),
      logical: ct.logical, sub: ct.sub, ms: ct.ms, duration: ct.duration,
      lib: makeLib(dc, brief.kind, stage, seed, sc => scenes.push(sc), r => built.push(r), isBlockout),
      palette: names => (names ? palette.restrict(dc.pal, names, [dc.outline]) : kindPalette(dir, brief.kind)),
      stage: stage ?? (() => {}),
    };
    // a scene with a real size (`unit`) needs no drawing; one without takes its metres per unit from the sprite's scale
    if (sceneOnly && mod.scene) {
      const sc = mod.scene(ctx) as { unit?: number } | undefined;
      if (sc?.unit) { onScene?.(key, sc); return { state, facing, frame, grid: new Grid(size[0], size[1]), mirrored: false }; }
      scenes.length = 0;
    }
    const grid = draw(ctx);
    // the size tier's skipped face layer takes its anchors with it, so the finish does not paint the face back
    const anchors = layered ? tierAnchors(mod.anchors?.(ctx), layered.skipped) : mod.anchors?.(ctx);
    for (const sc of scenes) { for (const m of sc.lint()) lint.add(m); for (const m of sc.smallFeatures?.(dir.detail.minFeaturePx) ?? []) small.add(m); onScene?.(key, sc); }
    if (grid.w !== size[0] || grid.h !== size[1]) throw new Error(`${brief.id} ${key}: rendered ${grid.w}x${grid.h}, brief size is ${size.join('x')}`);
    // render and anchors both build the cell's rig: one report per distinct rig
    const seen = new Set<string>(), mine = built.filter(r => { const k = JSON.stringify(r); return !seen.has(k) && !!seen.add(k); });
    if (mine.length) rigs[key] = mine;
    return {
      state, facing, frame, grid, mirrored: false, anchors, ...(grid.normal && { normal: fitNormalMap(grid, grid.normal) }),
      ...(grid.decals && { decals: grid.decals, ...(grid.decalStats && { decalStats: grid.decalStats }) }),
      ...(tm.sub > 1 && { logical: ct.logical, sub: ct.sub }),
    };
  };

  /** The cell of `facing` made by turning the drawn one by `deg` (anchors about the frame centre, rounded; normals, decal masks and their stats with the pixels). */
  const rotateCell = (e: Cell, facing: string, deg: number): Cell => {
    const [w, h] = size, grid = rotsprite(e.grid, deg);
    const anchors = e.anchors && Object.fromEntries(Object.entries(e.anchors).map(([k, p]) => [k, rotatePoint(p, deg, w, h)]));
    const decals = e.decals && Object.fromEntries(Object.entries(e.decals).map(([k, m]) => [k, rotateMask(m, w, h, deg)]));
    // a turned mask can lose pixels to the frame edge: its stats shrink with it, so a decal turned out of the frame is skipped, not "landed on nothing"
    const decalStats = decals && e.decalStats && Object.fromEntries(Object.entries(e.decalStats).map(([k, st]) => {
      const was = e.decals![k].reduce((a, v) => a + v, 0), now = decals[k].reduce((a, v) => a + v, 0), f = was ? Math.min(1, now / was) : 1;
      return [k, { inside: Math.round(st.inside * f), total: Math.round(st.total * f) }];
    }));
    return {
      state: e.state, facing, frame: e.frame, grid, mirrored: false, anchors, ...(e.normal && { normal: fitNormalMap(grid, rotateNormals(e.normal, deg)) }),
      ...(decals && { decals, ...(decalStats && { decalStats }) }), ...(e.logical !== undefined && { logical: e.logical, sub: e.sub }), rotated: { from: from!, deg },
    };
  };

  const wanted = only && new Set(only);
  for (const state of states) for (const facing of facings) for (let frame = 0; frame < frames[state]; frame++) {
    if (wanted && !wanted.has(`${state}/${facing}/${frame}`)) continue;
    if (from && facing !== from) {
      const key = `${state}/${from}/${frame}`;
      let e = cache.get(key);
      if (!e) { e = renderCell(state, from, frame); cache.set(key, e); }
      if (rigs[key]) rigs[`${state}/${facing}/${frame}`] = rigs[key];
      cells.push(rotateCell(e, facing, (((FACING_DEG[facing] - FACING_DEG[from]) % 360) + 360) % 360));
      continue;
    }
    const src = mirrorFacing(facing);
    if (mirror && facing.includes('w') && facings.includes(src)) {
      const key = `${state}/${src}/${frame}`;
      let e = cache.get(key);
      if (!e) { e = renderCell(state, src, frame); cache.set(key, e); }
      if (rigs[key]) rigs[`${state}/${facing}/${frame}`] = rigs[key];
      const anchors = e.anchors && Object.fromEntries(Object.entries(e.anchors).map(([k, [x, y]]) => [k, [size[0] - 1 - x, y] as [number, number]]));
      cells.push({ state, facing, frame, grid: e.grid.flip('x'), mirrored: true, anchors, ...(e.normal && { normal: flipNormalMap(e.normal) }),
        ...(e.decals && { decals: Object.fromEntries(Object.entries(e.decals).map(([k, m]) => [k, flipMaskX(m, size[0])])), ...(e.decalStats && { decalStats: e.decalStats }) }), ...(e.logical !== undefined && { logical: e.logical, sub: e.sub }) });
    } else {
      const key = `${state}/${facing}/${frame}`;
      let c = cache.get(key);
      if (!c) { c = renderCell(state, facing, frame); cache.set(key, c); }
      cells.push(c);
    }
  }
  return { brief, size, states, facings, frames, cells, lint: [...lint], small: [...small], ...(layered && { layers: layered }), ...(Object.keys(rigs).length && { rigs }), ...(isBlockout && { blockout: true }) };
}

export interface SheetRect { state: string; facing: string; frame: number; x: number; y: number; w: number; h: number; mirrored: boolean }

/** Pack a render into one sheet: one row per state × facing, one column per frame. */
export function assembleSheet(r: RenderResult, gap = 0): { grid: Grid; rects: SheetRect[] } {
  const [w, h] = r.size, cols = Math.max(...Object.values(r.frames)), rows = r.states.length * r.facings.length;
  const grid = new Grid(cols * w + (cols - 1) * gap, rows * h + (rows - 1) * gap), rects: SheetRect[] = [];
  for (const c of r.cells) {
    const row = r.states.indexOf(c.state) * r.facings.length + r.facings.indexOf(c.facing);
    const x = c.frame * (w + gap), y = row * (h + gap);
    grid.blit(c.grid, x, y);
    rects.push({ state: c.state, facing: c.facing, frame: c.frame, x, y, w, h, mirrored: c.mirrored });
  }
  return { grid, rects };
}
