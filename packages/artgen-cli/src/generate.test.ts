// The generation library against the command line (docs/GENERATE.md §4.7, A1): for every 3D-mode bench asset,
// `generateModel` returns exactly the bytes `artgen mesh` or `artgen rig` writes (accept 3), and those bytes are the ones
// the command line wrote before A1 (`bench/models.json`, so no existing output changed). `generateSprites` gives the frames
// `artgen export` packs for the asset alone (accept 6).
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { buildPack, readGlb } from 'artgen-core';
import { directionHash, generateModel, generateSprites, requestKey } from 'artgen-generate';
import { finalHash, loadBase, openAsset, renderVersion, versionsIn } from './asset.ts';
import { BENCH_ROOT } from './bench.ts';
import { meshExport, recipeOf, rigExport } from './mesh.ts';

const MODELS = JSON.parse(readFileSync(join(BENCH_ROOT, 'models.json'), 'utf8')) as { mesh: Record<string, string>; rig: Record<string, string> };
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const latestBase = (a: ReturnType<typeof openAsset>) => versionsIn(a).filter(v => v.startsWith('base.')).pop()!;

describe('generateModel gives the command line\'s bytes', () => {
  test('artgen mesh: every 3D-mode bench asset, as a static model', async () => {
    const out = mkdtempSync(join(tmpdir(), 'artgen-gen-mesh-'));
    for (const [id, hash] of Object.entries(MODELS.mesh)) {
      const a = openAsset(join(BENCH_ROOT, id)), cli = await meshExport(a, { out }), file = new Uint8Array(readFileSync(cli.glb));
      expect(sha(file), `${id}: artgen mesh`).toBe(hash);
      const g = generateModel(await recipeOf(a, latestBase(a)), a.dir, {}, { form: 'static' });
      expect(sha(g.glb), `${id}: generateModel`).toBe(hash);
      expect(g.info.height).toBe(cli.height);
      expect(g.checks).toEqual(cli.checks);
    }
  }, 300_000);

  test('artgen rig: the rigged bench biped; and with no form asked, the library makes each asset what the command line would', async () => {
    const out = mkdtempSync(join(tmpdir(), 'artgen-gen-rig-'));
    for (const [id, hash] of Object.entries(MODELS.rig)) {
      const a = openAsset(join(BENCH_ROOT, id)), cli = await rigExport(a, { out });
      expect(sha(new Uint8Array(readFileSync(cli.glb))), `${id}: artgen rig`).toBe(hash);
      const recipe = await recipeOf(a, latestBase(a)), g = generateModel(recipe, a.dir), again = generateModel(recipe, a.dir);
      expect(g.rigged).toBe(true);
      expect(sha(g.glb), `${id}: generateModel`).toBe(hash);
      expect(sha(again.glb)).toBe(hash);
      // A5: each clip also carries its measured speed and events, as the file does
      expect(g.info.clips).toMatchObject(Object.fromEntries(cli.states.map(s => [s.state, { duration: s.duration, loop: s.loop }])));
      expect(g.info.clips.walk.speed).toBe(readGlb(g.glb).json.extras.artgen.clips.walk.speed);
      expect(g.info.lods.map(l => [l.triangles, l.budget])).toEqual(cli.lods.map(l => [l.triangles, l.budget]));
      expect(g.info.lods.map(l => l.distance)).toEqual(readGlb(g.glb).json.extras.artgen.lods.map((l: { distance: number }) => l.distance));
      expect(g.key).toBe(requestKey(recipe.entry, directionHash(a.dir), 'model'));
    }
    // a static bench prop asked for nothing is static
    const prop = openAsset(join(BENCH_ROOT, 'pipeline/isochest'));
    expect(sha(generateModel(await recipeOf(prop, latestBase(prop)), prop.dir).glb)).toBe(MODELS.mesh['pipeline/isochest']);
  }, 300_000);
});

describe('generateSprites gives the frames artgen export packs', () => {
  test('the finished bench skeleton: the same frames, states, facings and anchors as the export of that asset alone', async () => {
    const a = openAsset(join(BENCH_ROOT, 'p6/skeleton')), fin = versionsIn(a).filter(v => v.startsWith('finish.')).pop()!;
    // what `artgen export` does for one approved asset (w2.ts exportPacks): render the final version, pack it
    const r = await renderVersion(a, fin), exp = buildPack('main', a.dir, [{ brief: a.brief, view: a.brief.view ?? a.dir.camera.view, renders: [r.render], version: fin, sourceHash: finalHash(a, fin) }]);
    const recipe = await recipeOf(a, r.base!), finish = await import(`${join(a.path, `${fin}.js`)}?generate-test`);
    const gen = generateSprites({ ...recipe, finish }, a.dir);
    const e = exp.manifest.assets.skeleton, g = gen.manifest.assets.skeleton;
    expect(g.states).toEqual(e.states);
    expect(g.facings).toEqual(e.facings);
    expect(g.anchors).toEqual(e.anchors);
    expect(g.frames).toHaveLength(e.frames.length);
    const pixels = (atlases: { width: number; data: Uint8ClampedArray }[], [bin, x, y, w, h]: number[]) => {
      const out: number[] = [], img = atlases[bin];
      for (let j = 0; j < h; j++) out.push(...img.data.subarray(((y + j) * img.width + x) * 4, ((y + j) * img.width + x + w) * 4));
      return sha(new Uint8Array(out));
    };
    const expAtlases = exp.atlases.map(x => ({ width: x.w, data: x.d }));
    g.frames.forEach((f, i) => {
      expect(f.slice(5), `frame ${i}`).toEqual(e.frames[i].slice(5));
      expect(pixels(gen.atlases, f as number[]), `frame ${i}`).toBe(pixels(expAtlases, e.frames[i] as number[]));
    });
    expect((await loadBase(a, r.base!)).source).toBe(readFileSync(join(a.path, `${r.base}.js`), 'utf8'));
  }, 120_000);
});
