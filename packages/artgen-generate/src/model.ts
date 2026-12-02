/**
 * `generateModel` (docs/GENERATE.md §4.2): a recipe to the bytes of the `.glb` that `artgen mesh` (a static model) or
 * `artgen rig` (a rigged one) writes for it. The command line calls `modelBuild` here, so the two cannot drift apart.
 */
import { clipSpecs, meshSettings, modelScene, type Direction } from 'artgen-core/generate';
import { metresPerUnit } from 'artgen-scene/direction.ts';
import { buildMesh, type MeshResult } from 'artgen-scene/mesh/build.ts';
import { meshChecks } from 'artgen-scene/mesh/checks.ts';
import { meshGlb, readGlb } from 'artgen-scene/mesh/gltf.ts';
import { buildRigged, riggedChecks, riggedGlb, type RiggedModel } from 'artgen-scene/mesh/rigged.ts';
import { articulatedChecks, articulatedGlb, articulatedOrigin, buildArticulated, type ArticulatedModel } from 'artgen-scene/mesh/articulated.ts';
import { kitChecks } from 'artgen-scene/mesh/kit.ts';
import { sceneField } from 'artgen-scene/mesh/field.ts';
import type { Scene3D } from 'artgen-scene/t2/scene3d.ts';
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
  const { scene, form, cell } = modelScene(recipe.module, direction, brief, request, { form: options.form, cell: options.cell, label, rigid: options.rigid });
  const t1 = now(), set = meshSettings(brief, options), mpu = options.scale ?? metresPerUnit(scene, direction), seed = request.seed ?? 1;
  let glb: Uint8Array, checks: ModelResult['checks'], mesh: MeshResult, rigged: RiggedModel | undefined, articulated: ArticulatedModel | undefined, t2: number;
  if (form === 'articulated' || form === 'kit') {
    const d = modelDefaults(brief, options);
    articulated = buildArticulated(scene, { ...set, seed, lods: d.lods, keys: d.keys, clips: clipSpecs(brief, direction) });
    mesh = articulated.lods[0].result;
    t2 = now();
    glb = articulatedGlb(articulated, { name: id, metresPerUnit: mpu, kit: scene.kit });
    const bones = sceneField(scene).solids.map(x => x.bone);
    checks = articulatedChecks(articulated, { budget: set.budget, metresPerUnit: mpu, height: form === 'kit' ? undefined : brief.height, bones });
    if (scene.kit) checks.push(...kitChecks(articulated, scene.kit, { look: set.look, brief: brief.kit }));
  } else if (form === 'rigged') {
    const d = modelDefaults(brief, options);
    rigged = buildRigged(scene, { ...set, seed, lods: d.lods, keys: d.keys, clips: clipSpecs(brief, direction) });
    mesh = rigged.lods[0].result;
    t2 = now();
    glb = riggedGlb(rigged, { name: id, metresPerUnit: mpu });
    checks = riggedChecks(rigged, { budget: set.budget, metresPerUnit: mpu, height: brief.height });
  } else {
    mesh = buildMesh(scene, { ...set, seed });
    t2 = now();
    glb = meshGlb(mesh, { name: id, metresPerUnit: mpu });
    checks = meshChecks(mesh.mesh, { budget: set.budget, atlas: mesh.atlas, texels: mesh.texels, metresPerUnit: mpu, height: brief.height });
  }
  const t3 = now(), json = readGlb(glb).json, art = json.extras.artgen, levels = !!(rigged || articulated);
  let bounds: ModelResult['info']['bounds'];
  if (articulated) {
    // the parts' meshes sit about their pivots: the model's box, from the first level in glTF's frame about its origin
    const O = scene.kit ? [0, 0, 0] : articulatedOrigin(articulated), b = mesh.bounds, r = (v: number) => Math.round(v * 1e6) / 1e6;
    bounds = [(b[0] - O[0]) * mpu, (b[2] - O[2]) * mpu, (b[1] - O[1]) * mpu, (b[3] - O[0]) * mpu, (b[5] - O[2]) * mpu, (b[4] - O[1]) * mpu].map(r) as ModelResult['info']['bounds'];
  } else {
    const pos = json.accessors[json.meshes[0].primitives[0].attributes.POSITION];
    bounds = [...pos.min, ...pos.max] as ModelResult['info']['bounds'];
  }
  const info: ModelResult['info'] = {
    metresPerUnit: mpu, height: Math.round((mesh.bounds[5] - mesh.bounds[2]) * mpu * 1000) / 1000, bounds,
    lods: levels ? art.lods.map((l: { triangles: number; budget: number; distance: number }) => ({ triangles: l.triangles, budget: l.budget, distance: l.distance })) : [{ triangles: art.triangles, budget: art.budget, distance: 0 }],
    clips: levels ? Object.fromEntries(Object.entries(art.clips as Record<string, { duration: number; loop: boolean }>).map(([k, c]) => [k, { duration: c.duration, loop: c.loop }])) : {},
    ...(articulated && { parts: art.parts }), ...(scene.kit && { kit: art.kit }),
  };
  const key = requestKey(recipe.entry, directionHash(direction), 'model', request, options);
  const ms = (a: number, b: number) => Math.round((b - a) * 10) / 10;
  return { result: { glb, form, rigged: !!rigged, info, checks, key, ms: { scene: ms(t0, t1), build: ms(t1, t2), encode: ms(t2, t3) } }, scene, cell, mesh, rigged, articulated };
}
