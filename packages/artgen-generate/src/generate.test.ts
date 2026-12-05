// The generation library (docs/GENERATE.md §4, A1): the released bundle is one plain module under its size budget (accept 2),
// it generates in Node exactly what the sources do, the same request twice gives the same bytes, and a sprite pack loads
// through the runtime (accept 6). Accept 3 (the command line's bytes) is in artgen-cli's generate.test.ts; accept 5 (a
// browser worker) is `npm run accept:generate`.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, test } from 'vitest';
import { createPack, type RuntimeAdapter } from 'artgen-runtime';
import { BUDGET, bundle } from '../build.mjs';
import * as source from './index.ts';
import { benchRecipe } from './testkit.ts';

let built: { all: { file: string; bytes: number }; models: { file: string; bytes: number } };
let lib: typeof source;
beforeAll(async () => {
  built = await bundle(mkdtempSync(join(tmpdir(), 'artgen-generate-')), '9.9.9');
  lib = await import(pathToFileURL(built.all.file).href);
}, 60_000);

describe('the bundle', () => {
  test('one ES module: no import, no require, no node: built-in, no yaml, no page objects; under the size budget', () => {
    for (const b of [built.all, built.models]) {
      const text = readFileSync(b.file, 'utf8');
      expect(text, b.file).not.toMatch(/(?:^|[;}\n])\s*import\s*[\w{*"'`]|\bimport\s*\(|import\.meta/);
      expect(text, b.file).not.toMatch(/\brequire\s*\(/);
      expect(text, b.file).not.toMatch(/["'`]node:/);
      expect(text, b.file).not.toMatch(/\byaml\b/i);
      expect(text, b.file).not.toMatch(/\b(?:window|document)\s*\./);
      expect(text, b.file).toMatch(/export\s*\{[^}]*\}\s*;?\s*$/);
    }
    expect(built.models.bytes).toBeLessThanOrEqual(BUDGET.models);
    expect(built.all.bytes).toBeLessThanOrEqual(BUDGET.all);
    console.log(`artgen-generate: ${(built.all.bytes / 1024).toFixed(1)} KB, model path ${(built.models.bytes / 1024).toFixed(1)} KB`);
  });

  test('it exports the calls, the array helpers (A6) and the two constants', () => {
    expect(Object.keys(lib).sort()).toEqual(['GENERATION', 'VERSION', 'arraysToGlb', 'directionHash', 'generateModel', 'generateModelArrays', 'generateSprites', 'glbToArrays', 'requestKey', 'transferList']);
    expect(lib.VERSION).toBe('9.9.9');
    expect(lib.GENERATION).toBe(source.GENERATION);
  });
});

describe('generateModel', () => {
  test('the bundle gives the bytes the sources give, twice; the key is requestKey\'s; info is the file\'s', async () => {
    const { recipe, dir } = await benchRecipe('pipeline/isochest');
    const a = lib.generateModel(recipe, dir), b = lib.generateModel(recipe, dir), s = source.generateModel(recipe, dir);
    expect(Buffer.from(a.glb).equals(Buffer.from(b.glb))).toBe(true);
    expect(Buffer.from(a.glb).equals(Buffer.from(s.glb))).toBe(true);
    expect(a.key).toBe(source.requestKey(recipe.entry, source.directionHash(dir), 'model'));
    expect(a.rigged).toBe(false);
    expect(a.checks.filter(c => c.status === 'fail')).toEqual([]);
    // A5: a static model has three levels of detail by default
    expect(a.info.lods).toHaveLength(3);
    expect(a.info.game.collision.shape).not.toBe('none');
    expect(a.info.bounds[1]).toBeCloseTo(0, 2);
    expect(a.info.height).toBeCloseTo(a.info.bounds[4], 2);
    expect(Object.keys(a.ms)).toEqual(['scene', 'build', 'encode', 'field', 'contour', 'decimate', 'uv', 'bake', 'skin', 'clips']);
  }, 60_000);

  test('variants and overrides are other requests: other keys, and other models where the recipe declares parameters', async () => {
    const { recipe, dir } = await benchRecipe('pipeline/isochest'), hex = (r: { glb: Uint8Array }) => Buffer.from(r.glb).toString('base64');
    recipe.entry.vary = { variants: 3, open: { width: { min: 6, max: 8 }, straps: [2, 3] }, sourceHash: recipe.entry.sourceHash, direction: dir.version, swept: 3 };
    const runs = [{}, { variant: 1 }, { variant: 2 }, { variant: 3 }, { params: { width: 8, straps: 3 } }].map(q => lib.generateModel(recipe, dir, q));
    expect(new Set(runs.map(r => r.key)).size).toBe(5);
    expect(new Set(runs.map(hex)).size).toBeGreaterThanOrEqual(3);
    expect(hex(runs[4])).not.toBe(hex(runs[0]));
    expect(lib.generateModel(recipe, dir, { seed: 2 }).key).not.toBe(runs[0].key);
  }, 60_000);

  test('a recipe with no 3D-mode scene is refused, naming it', async () => {
    const { recipe, dir } = await benchRecipe('p6/brick-wall');
    expect(() => lib.generateModel(recipe, dir)).toThrow(/brick-wall: renders no 3D-mode scene/);
    const prop = await benchRecipe('pipeline/isochest');
    expect(() => lib.generateModel(prop.recipe, prop.dir, {}, { form: 'rigged' })).toThrow(/isochest: not a rigged model/);
  }, 60_000);
});

interface Rec { frame?: { x: number; y: number }; tex?: unknown }
const adapter: RuntimeAdapter<{ atlas: number }, Rec, Rec[]> = {
  id: 'record', loadTexture: a => ({ atlas: a.index }), createNode: tex => ({ tex }), setFrame(n, f) { n.frame = { x: f.x, y: f.y }; n.tex = f.tex; },
  setAnchor() {}, setPosition() {}, setBlend() {}, attach(p, n) { p.push(n); }, dispose() {},
};

describe('generateSprites', () => {
  test('a finished bench character as a pack of one asset that createPack loads, every cell a frame', async () => {
    const { recipe, dir } = await benchRecipe('p6/skeleton', { finish: true }), t0 = performance.now();
    const r = lib.generateSprites(recipe, dir), ms = performance.now() - t0;
    const a = r.manifest.assets.skeleton;
    expect(a.facings).toHaveLength(8);
    expect(Object.keys(a.states)).toEqual(['idle', 'walk']);
    expect(r.atlases.map(x => x.name)).toEqual(r.manifest.atlases);
    const pack = await createPack(r.manifest, r.atlases, adapter, r.normals), sprite = pack.sprite('skeleton');
    expect(sprite.node.frame).toBeDefined();
    expect(r.key).toBe(source.requestKey(recipe.entry, source.directionHash(dir), 'sprites'));
    console.log(`generateSprites p6/skeleton (8 facings, idle + walk, finished): ${ms.toFixed(0)} ms, ${a.frames.length} frames, ${r.atlases.length} atlas(es)`);
    // without normals asked, there are none
    const plain = lib.generateSprites(recipe, dir, {}, { normals: false });
    expect(plain.normals).toBeUndefined();
    expect(plain.manifest.normals).toBeUndefined();
    expect(plain.atlases.map(x => Buffer.from(x.data).toString('base64'))).toEqual(r.atlases.map(x => Buffer.from(x.data).toString('base64')));
  }, 60_000);
});
