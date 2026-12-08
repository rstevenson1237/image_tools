// A6 accept (docs/BREADTH3D.md §6.7) on the bench: every 3D bench asset passes its mesh checks after decimation
// (`mesh-closed` included), has every level of detail under its budget with the samples reused, and round-trips as
// arrays both ways (`arraysToGlb(generateModelArrays(r))` is `generateModel(r).glb`; `glbToArrays(glb)` is the same arrays);
// the model is built from the recipe's `scene(ctx)` with no sprite drawn when the scene has a real size.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { arraysToGlb, generateModel, generateModelArrays, glbToArrays, transferList } from 'artgen-generate/model.ts';
import { modelScene } from 'artgen-core/generate';
import { openAsset } from './asset.ts';
import { BENCH_ROOT } from './bench.ts';
import { recipeOf } from './mesh.ts';

/** The 3D bench assets: static, rigged, articulated and a kit. */
const ASSETS = ['pipeline/isochest', 'p6/car', 'p6/house', 'p6/imp', 'p6/skeleton', 'p6/isohero-toon', 'p6/isospider-toon', 'r7/rigged-hero', 'a4/tank', 'a4/apc', 'a4/wolf', 'a4/bat', 'a4/snake', 'a4/hall', 'a4/oak', 'a4/cask', 'a4/crypt-kit', 'a5/post'];

const load = async (id: string) => {
  const at = join(BENCH_ROOT, id), a = openAsset(at), n = Math.max(...readdirSync(at).map(f => /^base\.v(\d+)\.js$/.exec(f)?.[1]).filter(Boolean).map(Number));
  return { a, recipe: await recipeOf(a, `base.v${n}`) };
};

describe('every 3D bench asset (A6 accept 3 to 5)', () => {
  for (const id of ASSETS) test(id, async () => {
    const { a, recipe } = await load(id), m = generateModel(recipe, a.dir);
    // 3: decimated, the mesh checks hold (the imp's sprite is taller than its brief, a flag on both)
    for (const c of m.checks.filter(c => c.id.startsWith('mesh-') || c.id.startsWith('uv-') || c.id === 'texel-density')) expect(c.status, `${c.id}: ${c.detail}`).not.toBe('fail');
    expect(m.checks.find(c => c.id === 'mesh-closed')!.status).toBe('pass');
    // 4: every level under its budget
    for (const l of m.info.lods) expect(l.triangles, JSON.stringify(m.info.lods)).toBeLessThanOrEqual(l.budget);
    // 5: the arrays, both ways
    const arrays = generateModelArrays(recipe, a.dir), back = arraysToGlb(arrays);
    expect(Buffer.from(back).equals(Buffer.from(m.glb))).toBe(true);
    expect(glbToArrays(m.glb)).toEqual(arrays);
    expect(arrays.info).toEqual(m.info);
    // every typed array in a buffer of its own
    const views = [...arrays.meshes.flatMap(x => [x.position, x.normal, x.tangent, x.uv, x.index, x.joints, x.weights, x.sway]), ...arrays.textures.flatMap(t => [t.color, t.normal, t.roughMetal]), ...arrays.clips.flatMap(c => [c.times, ...c.tracks.map(t => t.values)])].filter(Boolean);
    expect(transferList(arrays).length).toBe(views.length + (arrays.skin ? 1 : 0) + arrays.extra.length);
    for (const v of views) expect(v!.byteOffset === 0 && v!.byteLength === v!.buffer.byteLength).toBe(true);
  }, 60_000);
});

test('the kit is far under its old triangle count (A6 step 2; the crate is in artgen-scene)', async () => {
  const { a, recipe } = await load('a4/crypt-kit'), m = generateModel(recipe, a.dir);
  // 7,684 before decimation
  expect(m.info.lods[0].triangles).toBeLessThan(4000);
}, 60_000);

test('a scene with a real size is built from `scene(ctx)`, with no sprite drawn (A6 step 3)', async () => {
  const { a, recipe } = await load('a4/cask');
  let drawn = 0;
  const counted = { ...recipe.module, render: (ctx: unknown) => { drawn++; return recipe.module.render!(ctx as never); } };
  const { scene } = modelScene(counted, a.dir, a.brief, {}, { form: 'static' });
  expect(drawn).toBe(0);
  expect(scene.unit).toBeGreaterThan(0);
  // a scene without `unit` takes its size from the drawing, so it is drawn (the tank's metres per unit come from the sprite)
  const tank = await load('a4/tank');
  drawn = 0;
  modelScene({ ...tank.recipe.module, render: (ctx: unknown) => { drawn++; return tank.recipe.module.render!(ctx as never); } }, tank.a.dir, tank.a.brief, {}, { form: 'articulated' });
  expect(drawn).toBe(1);
});
