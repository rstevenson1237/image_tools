// Recipes and models for games (docs/GENERATE.md §5.4, A2): `export --recipes` writes a bundle the generation library reads
// and that validates against `artgen schema recipes` (accept 1); a recipe loaded from the bundle gives the bytes of
// `artgen rig` and `artgen mesh` (accept 2); a module that imports is refused with its line (accept 3); `--models` writes a
// model per 3D asset and lists it in assets.ts (accept 4); exporting twice writes identical files (accept 5).
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';
import { applyFinish, RECIPES_SCHEMA, renderAsset, validateJson, type AssetModule, type FinishModule } from 'artgen-core';
import { generateModel, requestKey } from 'artgen-generate';
import { openAsset, renderVersion } from './asset.ts';
import { strip } from './bench.ts';
import { meshExport, rigExport } from './mesh.ts';
import { foldFinish, importLines, siteUrl, type RecipeBundle } from './recipes.ts';
import { exportPacks, projectStatus } from './w2.ts';
import { runCli } from './ops/cli.ts';
import { MAP_OPS } from './ops/maps.ts';
import type { Project } from './project.ts';

const EXAMPLES = fileURLToPath(new URL('../../../examples/', import.meta.url));
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');

/** A scratch copy of an example game (its art, public assets and source; not the installed tools). */
function copyOf(name: string): Project {
  const root = join(mkdtempSync(join(tmpdir(), `artgen-recipes-${name}-`)), name);
  for (const d of ['art', 'public', 'src']) cpSync(join(EXAMPLES, name, d), join(root, d), { recursive: true });
  return { root, art: join(root, 'art') };
}

/** Every file under the given folders and files, by project-relative path, with its hash. */
function snapshot(root: string, paths: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (f: string) => {
    if (!existsSync(f)) return;
    if (statSync(f).isDirectory()) { for (const x of readdirSync(f).sort()) walk(join(f, x)); return; }
    out[relative(root, f).split('\\').join('/')] = sha(readFileSync(f));
  };
  for (const p of paths) walk(join(root, p));
  return out;
}

const bundleOf = (p: Project) => JSON.parse(readFileSync(join(p.root, 'public/assets/recipes/recipes.json'), 'utf8')) as RecipeBundle;
const load = async <T>(p: Project, rel: string) => (await import(`${pathToFileURL(join(p.root, 'public/assets/recipes', rel)).href}?t=${Date.now()}`)) as T;

describe('imports in recipe modules', () => {
  test('import statements, re-exports and dynamic imports are found; comments and import.meta are not', () => {
    const src = [
      '// import x from "./y.js" in a comment', 'import * as prev from \'./finish.v1.js\';', 'export const meta = {};', '/* import a',
      'from b */ const u = import.meta.url;', 'export { a } from \'./a.js\';', 'const m = await import(\'./m.js\');', 'import\'./side.js\';',
    ].join('\n');
    expect(importLines(src).map(x => x.line)).toEqual([2, 6, 7, 8]);
    expect(importLines('export function render(ctx) { return ctx.lib.important(1); }')).toEqual([]);
  });

  test('a recipe module that imports is refused, naming the file and the line (accept 3)', async () => {
    const p = copyOf('billboard-crawler'), file = join(p.art, 'assets/character/warden/base.v3.js');
    const lines = readFileSync(file, 'utf8').split('\n').length;
    writeFileSync(join(p.art, 'assets/character/warden/helper.js'), 'export const helper = 1;\n');
    appendFileSync(file, '\nimport { helper } from \'./helper.js\';\n');
    await expect(exportPacks(p, { recipes: true, includeDrafts: true })).rejects.toThrow(`art/assets/character/warden/base.v3.js:${lines + 1}: a recipe module may not import`);
    // nothing was written: the bundle is the one the game had
    expect(readFileSync(join(p.root, 'public/assets/recipes/recipes.json'), 'utf8')).toBe(readFileSync(join(EXAMPLES, 'billboard-crawler/public/assets/recipes/recipes.json'), 'utf8'));
  }, 120_000);

  test('a finish that replays the finish before it is folded in: no import, and the same pixels as the final', async () => {
    const p = copyOf('billboard-crawler'), a = openAsset(join(p.art, 'assets/tile/linoleum'));
    const folded = foldFinish(p, a, 'finish.v2');
    expect(importLines(folded)).toEqual([]);
    expect(folded).toContain('const prev = (() => {');
    await exportPacks(p, { recipes: true });
    const e = bundleOf(p).recipes.linoleum, base = await load<AssetModule>(p, e.module), fin = await load<FinishModule>(p, e.finish!);
    const mine = applyFinish(renderAsset(base, { dir: a.dir, brief: a.brief }), fin, a.dir).render;
    expect(strip(mine).hash()).toBe((await renderVersion(a, 'finish.v2')).strip.hash());
  }, 120_000);
});

describe.each(['swamp-topdown', 'iso-dungeon', 'billboard-crawler'])('export --recipes in %s', name => {
  test('the bundle validates against artgen schema recipes and lists every approved asset (accept 1); the committed bundle is current', async () => {
    const p = copyOf(name), committed = JSON.parse(readFileSync(join(EXAMPLES, name, 'public/assets/recipes/recipes.json'), 'utf8')) as RecipeBundle;
    const r = await exportPacks(p, { recipes: true, generator: committed.generator });
    const bundle = bundleOf(p);
    expect(validateJson(RECIPES_SCHEMA, bundle)).toEqual([]);
    const approved = (await projectStatus(p)).filter(x => x.status === 'approved' || x.status === 'exported').map(x => x.id);
    expect(Object.keys(bundle.recipes)).toEqual(approved);
    expect(r.packs).toEqual([]);
    for (const e of Object.values(bundle.recipes)) {
      expect(e.status).toBe('approved');
      expect(e.module).toBe(`modules/${e.id}.${e.sourceHash.slice(0, 8)}.js`);
      for (const m of [e.module, e.finish].filter((x): x is string => !!x)) expect(importLines(readFileSync(join(p.root, 'public/assets/recipes', m), 'utf8')), m).toEqual([]);
    }
    // accept 2: every recipe with a model, loaded from the bundle, gives the bytes artgen mesh or artgen rig writes for its version
    const out = mkdtempSync(join(tmpdir(), `artgen-recipes-${name}-cli-`));
    for (const e of Object.values(bundle.recipes).filter(x => x.can.includes('model'))) {
      const g = generateModel({ entry: e, module: await load<AssetModule>(p, e.module) }, bundle.direction), a = openAsset(join(p.art, 'assets', e.kind, e.id));
      const cli = g.rigged ? await rigExport(a, { version: e.version, out }) : await meshExport(a, { version: e.version, out });
      expect(sha(g.glb), `${e.id}: the bundle's model against artgen ${g.rigged ? 'rig' : 'mesh'}`).toBe(sha(readFileSync(cli.glb)));
      expect(e.model).toEqual({ height: g.info.height, bounds: g.info.bounds, clips: g.info.clips, lods: g.info.lods.map(l => l.distance), game: g.info.game });
    }
    if (name === 'iso-dungeon') expect(Object.values(bundle.recipes).filter(x => x.can.includes('model')).map(x => x.id)).toEqual(['chest', 'barrel', 'pillar', 'brazier', 'rubble', 'urn']);
    // what the example game has committed is what the export writes now
    const files = ['public/assets/recipes', 'src/art/recipes.ts'];
    expect(snapshot(join(EXAMPLES, name), files)).toEqual(snapshot(p.root, files));
  }, 180_000);
});

describe('billboard-crawler: models from the bundle and at build time', () => {
  test('the rigged warden, a draft, loaded from a bundle with drafts gives the bytes of artgen rig (accept 2)', async () => {
    const p = copyOf('billboard-crawler');
    await exportPacks(p, { recipes: true, includeDrafts: true });
    const bundle = bundleOf(p), e = bundle.recipes.warden;
    expect(validateJson(RECIPES_SCHEMA, bundle)).toEqual([]);
    expect(e).toMatchObject({ status: 'draft', version: 'base.v3', can: ['model', 'rigged', 'sprites'] });
    // the hamper (A5) is a static model, also a draft
    expect(bundle.recipes.hamper).toMatchObject({ status: 'draft', can: ['model', 'sprites'] });
    expect(Object.values(bundle.recipes).filter(x => !['warden', 'hamper', 'ward-kit'].includes(x.id)).every(x => x.model === undefined && x.can.join() === 'sprites')).toBe(true);
    const g = generateModel({ entry: e, module: await load<AssetModule>(p, e.module) }, bundle.direction);
    const cli = await rigExport(openAsset(join(p.art, 'assets/character/warden')), { out: mkdtempSync(join(tmpdir(), 'artgen-recipes-rig-')) });
    expect(sha(g.glb)).toBe(sha(readFileSync(cli.glb)));
    expect(g.rigged).toBe(true);
    expect(e.model).toEqual({ height: g.info.height, bounds: g.info.bounds, clips: g.info.clips, lods: g.info.lods.map(l => l.distance), game: g.info.game });
    expect(e.model!.clips).toMatchObject({ idle: { duration: 2, loop: true }, walk: { duration: 0.5, loop: true }, attack: { duration: 0.5, loop: false }, hurt: { duration: 0.25, loop: false } });
    // A5: the walk's ground speed, the attack's hit and the capsule (the warden predates the template's sockets)
    expect(e.model!.clips.walk.speed).toBeGreaterThan(0);
    expect(e.model!.clips.attack.events!.hit).toBeGreaterThan(0);
    expect(e.model!.game!.collision.shape).toBe('capsule');
    expect(g.key).toBe(requestKey(e, bundle.directionHash, 'model'));
  }, 300_000);

  test('--models writes the warden as artgen rig does, lists it in assets.ts beside the packs on disk, and leaves the packs alone (accept 4)', async () => {
    const p = copyOf('billboard-crawler'), packs = snapshot(p.root, ['public/assets/main']);
    const before = readFileSync(join(EXAMPLES, 'billboard-crawler/src/art/assets.ts'), 'utf8');
    const r = await exportPacks(p, { models: true });
    expect(r.models!.models.map(m => [m.id, m.file, m.rigged])).toEqual([['warden', 'public/assets/models/warden.rigged.glb', true], ['hamper', 'public/assets/models/hamper.mesh.glb', false], ['ward-kit', 'public/assets/models/ward-kit.kit.glb', false]]);
    const cli = await rigExport(openAsset(join(p.art, 'assets/character/warden')), { out: mkdtempSync(join(tmpdir(), 'artgen-recipes-rig-')) });
    expect(sha(readFileSync(join(p.root, 'public/assets/models/warden.rigged.glb')))).toBe(sha(readFileSync(cli.glb)));
    expect(snapshot(p.root, ['public/assets/main'])).toEqual(packs);
    const ts = readFileSync(join(p.root, 'src/art/assets.ts'), 'utf8');
    expect(ts).toContain('export const Models = {');
    expect(ts).toContain('warden: { id: "warden", url: `${base}assets/models/warden.rigged.glb`, rigged: true, clips: {"idle":{"duration":2,"loop":true}');
    // the committed assets.ts is this one: Packs and Assets from the pack on disk, and the models
    expect(ts).toBe(before);
    expect(before.slice(0, before.indexOf('\n// The models'))).toContain('export const Packs = {');
    // a later export of the packs alone keeps the models listed
    await exportPacks(p, { packs: ['main'], generator: 'artgen 0.11.0' });
    expect(readFileSync(join(p.root, 'src/art/assets.ts'), 'utf8')).toContain('export const Models = {');
  }, 300_000);

  test('exporting the recipes and models twice writes identical files (accept 5)', async () => {
    const p = copyOf('billboard-crawler'), files = ['public/assets/recipes', 'public/assets/models', 'src/art/recipes.ts', 'src/art/assets.ts'];
    await exportPacks(p, { recipes: true, models: true, includeDrafts: true, generator: 'artgen test' });
    const first = snapshot(p.root, files);
    await exportPacks(p, { recipes: true, models: true, includeDrafts: true, generator: 'artgen test' });
    expect(snapshot(p.root, files)).toEqual(first);
    // the drafts are gone from a bundle of approved assets alone, and so are their module files
    const r = await exportPacks(p, { recipes: true, generator: 'artgen test' });
    expect(r.recipes!.removed.some(f => /modules\/warden\.[0-9a-f]{8}\.js$/.test(f))).toBe(true);
    expect(bundleOf(p).recipes.warden).toBeUndefined();
  }, 300_000);
});

describe('artgen schema recipes', () => {
  test('prints the schema, and the schema finds faults in a bundle', async () => {
    const lines: string[] = [], io = { log: (s: string) => { lines.push(s); }, ctx: () => ({}) as never };
    expect(await runCli(MAP_OPS, ['schema', 'recipes'], io)).toBe(0);
    expect(JSON.parse(lines.join('\n'))).toEqual(RECIPES_SCHEMA);
    const good = JSON.parse(readFileSync(join(EXAMPLES, 'iso-dungeon/public/assets/recipes/recipes.json'), 'utf8')) as RecipeBundle;
    expect(validateJson(RECIPES_SCHEMA, good)).toEqual([]);
    const id = Object.keys(good.recipes)[0], bad = structuredClone(good) as unknown as Record<string, any>;
    bad.format = 2; bad.recipes[id].status = 'maybe'; bad.recipes[id].extra = 1; delete bad.recipes[id].sourceHash; bad.recipes[id].params.x = { type: 'range', min: 0 };
    const faults = validateJson(RECIPES_SCHEMA, bad);
    expect(faults).toHaveLength(5);
    expect(faults.slice(0, 3)).toEqual(['$.format: must be 1', `$.recipes.${id}: sourceHash is required`, `$.recipes.${id}.status: must be one of "approved", "final", "draft"`]);
    expect(faults[3]).toMatch(new RegExp(`^\\$\\.recipes\\.${id}\\.params\\.x: matches none of the 4 forms \\(\\$\\.recipes\\.${id}\\.params\\.x: max is required;`));
    expect(faults[4]).toBe(`$.recipes.${id}: extra is not a key here`);
  });

  test('addresses: under public/ from the site root, elsewhere as given', () => {
    expect(siteUrl('public/assets/models', 'w.glb')).toBe('/assets/models/w.glb');
    expect(siteUrl('./public', 'recipes.json')).toBe('/recipes.json');
    expect(siteUrl('static/models', 'w.glb')).toBe('static/models/w.glb');
  });
});
