/**
 * `generateModel` (docs/GENERATE.md §4.2): a recipe to the bytes of the `.glb` that `artgen mesh` (a static or an
 * articulated model) or `artgen rig` (a rigged one) writes for it. The command line calls `modelBuild` here, so the two cannot drift apart.
 */
import { clipSpecs, meshSettings, modelScene, type Direction } from 'artgen-core/generate';
import { metresPerUnit } from 'artgen-scene/direction.ts';
import { buildMesh, type MeshResult } from 'artgen-scene/mesh/build.ts';
import { meshChecks } from 'artgen-scene/mesh/checks.ts';
import { meshGlb, readGlb } from 'artgen-scene/mesh/gltf.ts';
import { buildRigged, riggedChecks, riggedGlb, type RiggedModel } from 'artgen-scene/mesh/rigged.ts';
import { articulatedChecks, articulatedGlb, buildArticulated, type ArticulatedModel } from 'artgen-scene/mesh/articulated.ts';
import { kitChecks } from 'artgen-scene/mesh/kit.ts';
import type { Scene3D, V3 } from 'artgen-scene/t2/scene3d.ts';
import { FLYER_SPEED } from 'artgen-scene/anim/rigs.ts';
import { KIT_ROOT } from 'artgen-scene/anim/kit3d.ts';
import {
  articulatedClipGame, boxFit, capsuleFit, cylinderFit, glPoints, trunkFit, hullFit, pieceBoxes, propFit, riggedClipGame, riggedCollision, rootCollision, socketNodes, withEventOverrides,
  type ClipGame, type Collision, type GameData, type GameOverrides, type PieceCollision, type SocketNode,
} from 'artgen-scene/mesh/game.ts';
import { directionHash, modelDefaults, requestKey } from './key.ts';
import type { GenerateRequest, LoadedRecipe, ModelOptions, ModelResult } from './types.ts';
import { enforce } from './vary.ts';
import { now } from './version.ts';

/** A model and what it was built from: the result, and for the command line the scene, the first level and the rigged or articulated model. */
export interface ModelBuild { result: ModelResult; scene: Scene3D; cell: string; mesh: MeshResult; rigged?: RiggedModel; articulated?: ArticulatedModel }

/**
 * Generate a model: the `.glb` bytes, what they carry, the checks and the cache key. Takes from 40 ms to about a second.
 * A request beyond the entry's variant approval is refused (§6.4), unless `options.unreviewed`.
 */
export function generateModel(recipe: LoadedRecipe, direction: Direction, request: GenerateRequest = {}, options: ModelOptions = {}): ModelResult {
  enforce(recipe.entry, direction, request, options.unreviewed);
  return modelBuild(recipe, direction, request, options).result;
}

/**
 * `generateModel`, keeping what the command line also writes (the turntable, the clip strip). `label` names the recipe in
 * errors. It does not enforce the variant approval: the command line's `mesh`, `rig` and `sweep` work on recipes before
 * anyone approved them.
 */
export function modelBuild(recipe: LoadedRecipe, direction: Direction, request: GenerateRequest = {}, options: ModelOptions = {}, label?: string): ModelBuild {
  const brief = recipe.entry.brief, id = recipe.entry.id, t0 = now();
  const { scene, form, cell } = modelScene(recipe.module, direction, brief, request, { form: options.form, cell: options.cell, label });
  const t1 = now(), set = meshSettings(brief, options), mpu = options.scale ?? metresPerUnit(scene, direction), seed = request.seed ?? 1;
  let glb: Uint8Array, checks: ModelResult['checks'], mesh: MeshResult, rigged: RiggedModel | undefined, articulated: ArticulatedModel | undefined, t2: number;
  let game: GameData, clipGame: Record<string, ClipGame> = {}, problems: string[] = [];
  if (form === 'articulated' || form === 'kit') {
    const d = modelDefaults(brief, options);
    articulated = buildArticulated(scene, { ...set, seed, lods: d.lods, keys: d.keys, clips: clipSpecs(brief, direction) });
    mesh = articulated.lods[0].result;
    t2 = now();
    // a kit (A4d): each piece a root node at its own origin, and the kit checks (seams, cell, pieces, look)
    const g = articulatedGame(scene, articulated, brief, mpu);
    game = g.game; clipGame = g.clips ?? {}; problems = g.unknown;
    glb = articulatedGlb(articulated, { name: id, metresPerUnit: mpu, kit: scene.kit, game: g.game, clipGame: g.clips, sockets: g.sockets });
    checks = articulatedChecks(articulated, { budget: set.budget, metresPerUnit: mpu, height: scene.kit ? undefined : brief.height });
    if (scene.kit) checks.push(...kitChecks(articulated, scene.kit, { look: set.look, brief: brief.kit }));
  } else if (form === 'rigged') {
    const d = modelDefaults(brief, options);
    rigged = buildRigged(scene, { ...set, seed, lods: d.lods, keys: d.keys, clips: clipSpecs(brief, direction) });
    mesh = rigged.lods[0].result;
    t2 = now();
    const g = riggedGame(scene, rigged, brief, mpu);
    game = g.game; clipGame = g.clips ?? {}; problems = g.unknown;
    glb = riggedGlb(rigged, { name: id, metresPerUnit: mpu, game: g.game, clipGame: g.clips, sockets: g.sockets });
    checks = riggedChecks(rigged, { budget: set.budget, metresPerUnit: mpu, height: brief.height });
  } else {
    // levels of detail (A5): each a quarter of the previous budget at half the texel density, never below 60 triangles
    const d = modelDefaults(brief, options), levels: { result: MeshResult; budget: number }[] = [];
    for (let i = 0; i < Math.max(1, Math.min(4, d.lods)); i++) {
      const b = Math.max(MIN_LOD, Math.floor(set.budget / 4 ** i));
      if (i && b >= levels[i - 1].budget) break;
      levels.push({ result: buildMesh(scene, { ...set, seed, budget: b, texels: Math.max(0.5, set.texels / 2 ** i) }), budget: b });
    }
    mesh = levels[0].result;
    t2 = now();
    const g = staticGame(scene, levels.map(l => l.result), brief, mpu);
    game = g.game; problems = g.unknown;
    glb = meshGlb(mesh, { name: id, metresPerUnit: mpu, levels, game: g.game, sockets: g.sockets });
    checks = meshChecks(mesh.mesh, { budget: set.budget, atlas: mesh.atlas, texels: mesh.texels, metresPerUnit: mpu, height: brief.height });
  }
  // sockets naming a bone or part the model has not
  checks.push({ id: 'game-sockets', status: problems.length ? 'fail' : 'pass', detail: problems.length ? `sockets on bones or parts the model has not: ${problems.join(', ')}` : `${game.sockets.length} sockets` });
  const t3 = now(), json = readGlb(glb).json, art = json.extras.artgen, levels = rigged || articulated;
  // an articulated model's meshes sit at their pivots: its box comes from the first level, in glTF's frame about its origin
  const bounds = articulated
    ? ((b, [cx, cy]) => [(b[0] - cx) * mpu, b[2] * mpu, (b[1] - cy) * mpu, (b[3] - cx) * mpu, b[5] * mpu, (b[4] - cy) * mpu].map(v => Math.fround(v)))(mesh.bounds, scene.kit ? [0, 0] : articulated.origin)
    : (pos => [...pos.min, ...pos.max])(json.accessors[json.meshes[0].primitives[0].attributes.POSITION]);
  const info: ModelResult['info'] = {
    metresPerUnit: mpu, height: Math.round((mesh.bounds[5] - mesh.bounds[2]) * mpu * 1000) / 1000,
    bounds: bounds as ModelResult['info']['bounds'],
    lods: art.lods ? art.lods.map((l: { triangles: number; budget: number; distance: number }) => ({ triangles: l.triangles, budget: l.budget, distance: l.distance })) : [{ triangles: art.triangles, budget: art.budget, distance: 0 }],
    clips: levels ? Object.fromEntries(Object.entries(art.clips as Record<string, { duration: number; loop: boolean }>).map(([k, c]) => [k, { duration: c.duration, loop: c.loop, ...clipGame[k] }])) : {},
    game,
    ...(art.parts && { parts: art.parts }), ...(art.kit && { kit: art.kit }),
  };
  const key = requestKey(recipe.entry, directionHash(direction), 'model', request, options);
  const ms = (a: number, b: number) => Math.round((b - a) * 10) / 10;
  return { result: { glb, form, rigged: form === 'rigged', info, checks, key, ms: { scene: ms(t0, t1), build: ms(t1, t2), encode: ms(t2, t3) } }, scene, cell, mesh, rigged, articulated };
}

/** The smallest budget a level of detail gets. */
const MIN_LOD = 60;

type GameOut = { game: GameData; sockets: SocketNode[]; unknown: string[]; clips?: Record<string, ClipGame> };

/** A brief's `game` block. */
const overrides = (brief: LoadedRecipe['entry']['brief']): GameOverrides => ((brief as { game?: GameOverrides }).game ?? {});

/** The shape a brief asks for in place of the fitted one, fitted to the same points. */
function shapeOf(kind: GameOverrides['collision'], pts: V3[], fitted: Collision): Collision {
  if (!kind || kind === fitted.shape) return fitted;
  return { box: boxFit, cylinder: cylinderFit, capsule: (p: V3[]) => capsuleFit(p), hull: (p: V3[]) => hullFit(p), none: () => ({ shape: 'none' }) as Collision }[kind](pts);
}

/** A static model's game data (§5.3): a building's box, a plant's cylinder, a prop's best of box, cylinder and hull; its sockets on the root. */
function staticGame(scene: Scene3D, levels: MeshResult[], brief: LoadedRecipe['entry']['brief'], s: number): GameOut {
  const r0 = levels[0], origin: [number, number] = [(r0.bounds[0] + r0.bounds[3]) / 2, (r0.bounds[1] + r0.bounds[4]) / 2], pts = glPoints(r0.mesh.positions, s, origin);
  const form = (brief as { plant?: { form?: string } }).plant?.form ?? 'tree';
  let fitted: Collision;
  if (brief.kind === 'building') fitted = boxFit(pts);
  else if (brief.kind === 'plant') {
    if (form === 'grass') fitted = { shape: 'none' };
    else if (form === 'tree') {
      const m = r0.mesh, trunk = m.parts.indexOf('trunk'), used = new Set<number>();
      for (let t = 0; t < m.indices.length / 3; t++) if (m.part[t] === trunk) for (let k = 0; k < 3; k++) used.add(m.indices[t * 3 + k]);
      fitted = trunkFit(used.size ? [...used].map(i => pts[i]) : pts, pts.reduce((a, p) => Math.max(a, p[1]), -Infinity));
    } else fitted = cylinderFit(pts);
  } else { const low = levels[levels.length - 1]; fitted = propFit(glPoints(low.mesh.positions, s, origin), low.mesh.indices); }
  // one mesh has no bones or parts to hang a socket under (a vehicle with parts: false): every socket is on the root
  const { nodes, unknown } = socketNodes(scene.sockets.map(({ bone: _, ...k }) => k), s, origin, () => null);
  return { game: { collision: shapeOf(overrides(brief).collision, pts, fitted), sockets: nodes.map(n => ({ name: n.name, parent: n.parent })) }, sockets: nodes, unknown };
}

/** A rigged model's game data: its shape in the bind pose, each clip's speed and events, its sockets on bones. */
function riggedGame(scene: Scene3D, m: RiggedModel, brief: LoadedRecipe['entry']['brief'], s: number): GameOut {
  const l0 = m.lods[0], fitted = riggedCollision({ rig: m.rig, mesh: l0.result.mesh, owner: l0.skin.owner, bones: m.skeleton.bones, metresPerUnit: s });
  const measured = Object.fromEntries(m.clips.map(c => [c.state, riggedClipGame(m.rig, c.state, c.duration, c.loop, s, { flyerSpeed: FLYER_SPEED })]));
  const clips = withEventOverrides(measured, Object.fromEntries(m.clips.map(c => [c.state, c.duration])), overrides(brief).events);
  const sk = m.skeleton, { nodes, unknown } = socketNodes(scene.sockets, s, [0, 0], b => { const i = sk.bones.indexOf(b); return i < 0 ? null : sk.bind[i].a; });
  const game = { collision: shapeOf(overrides(brief).collision, glPoints(l0.result.mesh.positions, s), fitted), sockets: nodes.map(n => ({ name: n.name, parent: n.parent })) };
  return { game, clips, sockets: nodes, unknown };
}

/** An articulated model's or a kit's game data: the root part's box (a kit: boxes per piece), each clip's events, its sockets on parts. */
function articulatedGame(scene: Scene3D, m: ArticulatedModel, brief: LoadedRecipe['entry']['brief'], s: number): GameOut {
  const l0 = m.lods[0], r = l0.result, joints = m.parts.joints, kit = scene.kit, origin: [number, number] = kit ? [0, 0] : m.origin, pts = glPoints(r.mesh.positions, s, origin);
  const G = (p: V3): V3 => [(p[0] - origin[0]) * s, p[2] * s, (p[1] - origin[1]) * s];
  const of = (ji: number) => { const used = new Set<number>(); for (let t = 0; t < r.mesh.indices.length / 3; t++) if (l0.joint[t] === ji) for (let k = 0; k < 3; k++) used.add(r.mesh.indices[t * 3 + k]); return [...used].map(i => pts[i]); };
  const about = (ps: V3[], at: V3) => ps.map(p => [p[0] - at[0], p[1] - at[1], p[2] - at[2]] as V3);
  let collision: Collision, pieces: Record<string, PieceCollision> | undefined;
  if (kit) {
    collision = { shape: 'none' }; pieces = {};
    joints.forEach((j, ji) => {
      if (j.parent !== KIT_ROOT) return;
      const at = G(j.pivot), boxes: PieceCollision = pieceBoxes(about(of(ji), at));
      joints.forEach((leaf, li) => { if (leaf.parent === j.name) { const b = boxFit(about(of(li), G(leaf.pivot))); if (b.shape !== 'none') boxes.push({ ...b, part: leaf.name }); } });
      pieces![j.name] = boxes;
    });
  } else {
    const root = joints.findIndex(j => j.parent === undefined);
    collision = shapeOf(overrides(brief).collision, of(root), rootCollision(pts, r.mesh.indices, l0.joint, root));
  }
  const measured = Object.fromEntries(m.clips.map(c => [c.state, articulatedClipGame(c.state, c.times, c.values, joints, s)]));
  const clips = withEventOverrides(measured, Object.fromEntries(m.clips.map(c => [c.state, c.duration])), overrides(brief).events);
  const { nodes, unknown } = socketNodes(scene.sockets, s, origin, b => joints.find(j => j.name === b)?.pivot ?? null);
  return { game: { collision, sockets: nodes.map(n => ({ name: n.name, parent: n.parent })), ...(pieces && { pieces }) }, clips, sockets: nodes, unknown };
}
