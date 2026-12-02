/**
 * From a recipe to the input of a 3D model (docs/GENERATE.md §4.6, A1): the 3D-mode scene a recipe builds, the clip of
 * each state, and the mesh settings of a brief. These were steps of `artgen mesh` and `artgen rig` on the command line;
 * they live here so that the generation library (`artgen-generate`) and the command line take the same steps. Pure and
 * browser-safe: the recipe module is passed in, and nothing is read or written.
 */
import type { Direction } from 'artgen-scene/direction.ts';
import { Scene3D } from 'artgen-scene/t2/scene3d.ts';
import { meshBudget, type MeshMode } from 'artgen-scene/mesh/build.ts';
import type { MeshLook } from 'artgen-scene/mesh/bake.ts';
import type { ClipSpec } from 'artgen-scene/mesh/rigged.ts';
import { FACINGS, renderAsset, type AssetModule } from './render.ts';
import { stateDefs } from './w2/pack.ts';
import type { BriefEntry } from './w2/briefs.ts';

/**
 * What a model is built from a recipe as: one static mesh, a mesh skinned to the bones of a body rig, rigid parts on
 * pivots (A4a), or a kit of modular pieces (A4d).
 */
export type ModelForm = 'static' | 'rigged' | 'articulated' | 'kit';

export interface ModelSceneRequest {
  /** 0 is the recipe's defaults; above 0 samples every declared parameter from that number. */
  variant?: number;
  /** Fixed values for named parameters, over the variant's. */
  params?: Record<string, unknown>;
  /** The seed of `ctx.rng` (default 1). */
  seed?: number;
}

export interface ModelSceneOptions {
  /**
   * `rigged`: the bind cell (idle, one facing, frame 0) must build its scene along a body rig's pose, as `artgen rig`
   * asks. `articulated` and `kit`: the bind cell's scene must carry a parts pose (A4a) or a kit (A4d). `static`: the
   * scene of one cell, as `artgen mesh` meshes it. Default: the bind cell's form when its scene carries a pose, parts
   * or a kit, else static.
   */
  form?: ModelForm;
  /** With no `form`: a rigged recipe is meshed as one static model (what `artgen mesh` does), the other forms as theirs. */
  rigid?: boolean;
  /** Static models: the cell whose scene is meshed (`state/facing/frame`, default the first cell of the brief). */
  cell?: string;
  /** How errors name the recipe (default the brief's id; the command line adds the version). */
  label?: string;
}

export interface ModelScene { scene: Scene3D; form: ModelForm; cell: string }

/** The brief `artgen rig` draws the bind pose with: idle only, one facing, not rotated. */
export const bindBrief = (brief: BriefEntry): BriefEntry => ({ ...brief, states: ['idle'], directions: 1, rotate: undefined, anims: brief.anims?.idle ? { idle: brief.anims.idle } : undefined });

/** The first cell of a brief, as a full render orders them. */
export function firstCell(brief: BriefEntry): string {
  const states = brief.states?.length ? brief.states : ['idle'], facings = FACINGS[brief.directions ?? 1];
  if (!facings) throw new Error(`brief ${brief.id}: directions must be 1, 4, 8 or 16`);
  return `${states[0]}/${facings[0]}/0`;
}

/**
 * The 3D-mode scene a recipe builds for a model. Only the one cell the model comes from is drawn (its picture is thrown
 * away), with the same context a full render gives that cell, so the scene is the one `artgen mesh` and `artgen rig`
 * have always meshed.
 */
export function modelScene(module: AssetModule, dir: Direction, brief: BriefEntry, request: ModelSceneRequest = {}, o: ModelSceneOptions = {}): ModelScene {
  const label = o.label ?? brief.id, draw = { dir, seed: request.seed ?? 1, variant: request.variant ?? 0, params: request.params ?? {} };
  if (o.form !== 'static') {
    let scene: Scene3D | undefined;
    const bind = bindBrief(brief), cell = firstCell(bind), formOf = (sc: Scene3D): ModelForm | undefined => (sc.kit ? 'kit' : sc.parts ? 'articulated' : sc.pose ? 'rigged' : undefined);
    const draw1 = () => renderAsset(module, { ...draw, brief: bind, cells: [cell], onScene: (key, sc) => { if (key === cell && sc instanceof Scene3D && formOf(sc) && !scene) scene = sc; } });
    // `artgen mesh` asks without a form: a recipe that cannot draw the bind cell is meshed from its first cell, as before
    if (o.rigid && !o.form) { try { draw1(); } catch { scene = undefined; } } else draw1();
    const found = scene && formOf(scene);
    if (scene && found && (!o.form || o.form === found) && !(o.rigid && found === 'rigged')) return { scene, form: found, cell };
    if (o.form === 'rigged') throw new Error(`${label}: not a rigged model — build the 3D-mode scene along a body rig's pose (ctx.lib.t2.scene3d({ k, pose }) with ctx.lib.rigs.body3d; template fp/character-rigged)`);
    if (o.form === 'articulated') throw new Error(`${label}: not an articulated model — build the 3D-mode scene in a parts pose (ctx.lib.t2.scene3d({ k, parts }) with ctx.lib.rigs.parts3d; template fp/prop or fp/vehicle)`);
    if (o.form === 'kit') throw new Error(`${label}: not a kit — build the pieces with ctx.lib.kit (template fp/kit)`);
  }
  const cell = o.cell ?? firstCell(brief), scenes = new Map<string, Scene3D>();
  renderAsset(module, { ...draw, brief, cells: [cell], onScene: (key, sc) => { if (sc instanceof Scene3D && !scenes.has(key)) scenes.set(key, sc); } });
  const scene = scenes.get(cell);
  if (!scene) throw new Error(`${label}: ${scenes.size ? `no 3D scene for cell ${cell} (have ${[...scenes.keys()].join(', ')})` : 'renders no 3D-mode scene (ctx.lib.t2.scene3d)'}`);
  return { scene, form: 'static', cell };
}

/**
 * The clip of each of the brief's states, as long as the sprite's animation. A still sprite (one frame) has no length of
 * its own: its clip (a breath, a hover) takes two seconds.
 */
export function clipSpecs(brief: BriefEntry, dir: Direction): ClipSpec[] {
  const states = brief.states?.length ? brief.states : ['idle'];
  const defs = stateDefs(brief, dir, Object.fromEntries(states.map(s => [s, brief.anims?.[s]?.frames ?? 1])));
  return states.map(state => {
    const d = defs[state], ms = d.frames === 1 && !d.durations ? 2000 : d.durations ? d.durations.reduce((x, y) => x + y, 0) : (d.frames * 1000) / d.fps;
    return { state, duration: Math.round(ms) / 1000, loop: d.loop };
  });
}

export interface MeshSettings { budget?: number; mode?: MeshMode; texels?: number; look?: MeshLook }

/** The settings given, over the brief's `mesh` block, over artgen's defaults (the kind's triangle budget). */
export const meshSettings = (brief: BriefEntry, o: MeshSettings = {}): Required<MeshSettings> => ({
  budget: o.budget ?? brief.mesh?.budget ?? meshBudget(brief.kind), mode: o.mode ?? brief.mesh?.mode ?? 'auto',
  texels: o.texels ?? brief.mesh?.texels ?? 4, look: o.look ?? brief.mesh?.look ?? 'pbr',
});
