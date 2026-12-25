// Kits (A4d, docs/BREADTH3D.md §4.7 and §4.9 accept 7 and 9): the bench crypt kit exports `crypt-kit.kit.glb` with every
// listed piece as a root node at its own origin, its seams passing; a kit with one doorway built thinner fails
// `kit-seams`; a baked kit and a cell that is not a whole number of voxels are refused; `generateModel` gives the command
// line's bytes and key.
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { glbAccessor, kitCellIssue, kitPieceNames, KIT_DEFAULT, RECIPES_SCHEMA, validateBrief, validateJson } from 'artgen-core';
import { directionHash, generateModel, requestKey } from 'artgen-generate';
import { loadNodes } from './glb.testkit.ts';
import { openAsset, versionsIn } from './asset.ts';
import { BENCH_ROOT } from './bench.ts';
import { main } from './cli.ts';
import { meshExport, recipeOf } from './mesh.ts';

const run = async (...args: string[]) => {
  const out: string[] = [], log = vi.spyOn(console, 'log').mockImplementation((...a) => { out.push(a.join(' ')); });
  const err = vi.spyOn(console, 'error').mockImplementation((...a) => { out.push(a.join(' ')); });
  try { return { code: await main(args), out: out.join('\n') }; } finally { log.mockRestore(); err.mockRestore(); }
};
afterEach(() => vi.restoreAllMocks());
const KIT = join(BENCH_ROOT, 'a4', 'crypt-kit'), BAD = join(BENCH_ROOT, 'a4', 'crypt-kit-bad');
const MODELS = JSON.parse(readFileSync(join(BENCH_ROOT, 'models.json'), 'utf8')) as { kit: Record<string, string> };
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

describe('the bench crypt kit', () => {
  test('artgen mesh writes crypt-kit.kit.glb: every listed piece a root node, one material, every check passing', async () => {
    const out = mkdtempSync(join(tmpdir(), 'artgen-kit-')), { code, out: text } = await run('mesh', KIT, '--out', out);
    expect(code, text).toBe(0);
    expect(text).not.toMatch(/FAIL|flag/);
    expect(text).toMatch(/pass kit-seams +\d+ joining pairs meet/);
    const bytes = new Uint8Array(readFileSync(join(out, 'crypt-kit.kit.glb'))), { g, scene, animations } = loadNodes(bytes);
    // the bytes are pinned, as every bench model's are
    expect(sha(bytes)).toBe(MODELS.kit['a4/crypt-kit']);
    const brief = JSON.parse(readFileSync(join(KIT, 'brief.json'), 'utf8')), names = kitPieceNames(brief.kit).map(p => p.name);
    expect(names).toEqual(['floor', 'floor_2', 'floor_3', 'wall', 'wall_2', 'wall_3', 'post', 'doorway', 'door', 'doorway-double', 'door-double', 'arch', 'stairs-down', 'ceiling']);
    // each piece is a root node at the origin, its meshes (and a door's leaf) under it
    expect(scene.children.map(o => o.name)).toEqual(names);
    for (const o of scene.children) { expect(o.position.toArray()).toEqual([0, 0, 0]); expect(o.children.length).toBeGreaterThan(0); }
    const door = scene.children.find(o => o.name === 'door')!;
    expect(door.children.map(o => o.name)).toContain('door_leaf');
    // all levels share one material each: the whole kit is one texture set
    expect(g.json.materials).toHaveLength(g.json.extras.artgen.lods.length);
    const kit = g.json.extras.artgen.kit;
    expect(g.json.extras.artgen.form).toBe('kit');
    expect(kit).toMatchObject({ cell: 2, height: 3, wall: 0.4, floor: 0.2 });
    expect(kit.pieces.find((p: any) => p.name === 'wall_2')).toMatchObject({ kind: 'wall', variant: 2 });
    expect(kit.pieces.find((p: any) => p.name === 'door').leaves[0]).toMatchObject({ name: 'door_leaf', kind: 'hinge', limits: [0, 100] });
    expect(animations.map((a: { name: string }) => a.name)).toEqual(['idle', 'open']);
    // the pieces are at true size: a wall spans the cell (2 m) across x and stands 3 m tall, its thickness about z = 0
    const wall = scene.children.find(o => o.name === 'wall')!.children.find(o => o.name === 'wall_LOD0')!, acc = g.json.accessors[g.json.meshes[wall.userData.mesh].primitives[0].attributes.POSITION];
    expect(acc.min[0]).toBeCloseTo(-1, 1); expect(acc.max[0]).toBeCloseTo(1, 1);
    expect(acc.min[1]).toBeCloseTo(0, 1); expect(acc.max[1]).toBeCloseTo(3, 1);
    expect(acc.min[2]).toBeCloseTo(-0.2, 1); expect(acc.max[2]).toBeCloseTo(0.2, 1);
    // every joining piece ends exactly on the cell's edge as written, so two set a cell apart leave no gap (issue #121)
    expect(text).toMatch(/pass kit-edges +32 ends lie exactly on the cell's edge/);
    const extent = (name: string) => { const a = g.json.accessors[g.json.meshes.find((m: any) => m.name === `${name}_LOD0`).primitives[0].attributes.POSITION]; return { min: a.min as number[], max: a.max as number[] }; };
    for (const n of names.filter(n => !/^(post|door|door-double)$/.test(n))) {
      const e = extent(n), axes = /^(floor|ceiling|stairs)/.test(n) ? [0, 2] : [0];
      expect(axes.map(a => [e.min[a], e.max[a]]), n).toEqual(axes.map(() => [-1, 1]));
    }
    // a post's core stands 3 to 8 mm proud of the walls beside it, on all four sides
    const face = Math.max(...names.filter(n => /^(wall|arch|doorway)/.test(n)).map(n => extent(n).max[2]));
    const P = glbAccessor(g, g.json.meshes.find((m: any) => m.name === 'post_LOD0').primitives[0].attributes.POSITION).data;
    for (const a of [0, 2]) for (const side of [-1, 1]) {
      const core = [...P].filter((v, i) => i % 3 === a && v * side > 0.19 && v * side < 0.25).map(v => v * side - face);
      expect(core.length).toBeGreaterThan(0);
      expect(Math.min(...core)).toBeGreaterThan(0.003);
      expect(Math.max(...core)).toBeLessThan(0.008);
    }
  }, 180_000);

  test('kit-edges fails on a wall that stops 1 cm short of the cell, which kit-seams lets through', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'artgen-kit-short-')), file = join(dir, 'base.v1.js');
    cpSync(BAD, dir, { recursive: true });
    const b = JSON.parse(readFileSync(join(dir, 'brief.json'), 'utf8')), src = readFileSync(file, 'utf8'), short = src.replace('ox, oy, oz + H / 2, C / 2, T / 2, H / 2)', 'ox, oy, oz + H / 2, C / 2 - 0.1, T / 2, H / 2)');
    expect(short).not.toBe(src);
    writeFileSync(file, short);
    writeFileSync(join(dir, 'brief.json'), JSON.stringify({ ...b, direction: join(BAD, b.direction) }));
    const { out } = await run('mesh', dir, '--out', join(dir, 'out'));
    expect(out).toMatch(/FAIL kit-edges +wall at -x: 10 mm off the cell's edge/);
    expect(out).not.toMatch(/FAIL kit-seams.*wall\|wall/);
  }, 180_000);

  test('kit-seams fails on a kit whose doorway is built with a thinner wall', async () => {
    const out = mkdtempSync(join(tmpdir(), 'artgen-kit-bad-')), { out: text } = await run('mesh', BAD, '--out', out);
    expect(text).toMatch(/FAIL kit-seams +wall\|doorway: outlines differ by 1 voxels/);
  }, 180_000);

  test('generateModel gives the command line\'s bytes, form and key for a kit', async () => {
    const a = openAsset(BAD), out = mkdtempSync(join(tmpdir(), 'artgen-kit-gen-')), cli = await meshExport(a, { out });
    expect(cli.form).toBe('kit');
    const recipe = await recipeOf(a, versionsIn(a).filter(v => v.startsWith('base.')).pop()!), g = generateModel(recipe, a.dir);
    expect(g.form).toBe('kit');
    expect(Buffer.from(g.glb).equals(readFileSync(join(out, 'crypt-kit-bad.kit.glb')))).toBe(true);
    expect(g.key).toBe(requestKey(recipe.entry, directionHash(a.dir), 'model'));
    expect(g.info.kit!.pieces.map(p => p.name)).toEqual(['floor', 'wall', 'post', 'doorway', 'door']);
    expect(g.checks.find(c => c.id === 'kit-seams')!.status).toBe('fail');
    // the recipe bundle's entry for a kit (can, model and kit) fits the bundle's schema
    const entry = { ...recipe.entry, can: ['model', 'kit', 'sprites'], model: { height: g.info.height, bounds: g.info.bounds, clips: g.info.clips, lods: g.info.lods.map(l => l.distance) }, kit: g.info.kit };
    const bundle = { format: 1, generator: 'artgen test', generation: 1, direction: { id: 'd', version: 1, palette: {} }, directionHash: '0123456789abcdef', recipes: { [entry.id]: entry } };
    expect(validateJson(RECIPES_SCHEMA, bundle).filter(e => !/format|generation/.test(e))).toEqual([]);
  }, 180_000);
});

describe('kit briefs', () => {
  const brief = (o: Record<string, unknown>) => ({ id: 'k', kind: 'kit', size: [96, 72], ...o });
  test('a kit brief validates; a baked look, an unknown piece or a wall as thick as a cell is refused', () => {
    expect(validateBrief(brief({ kit: KIT_DEFAULT }))).toEqual([]);
    expect(validateBrief(brief({}))).toEqual([]);
    expect(validateBrief(brief({ mesh: { look: 'baked' } })).join('\n')).toMatch(/a kit must use the pbr look/);
    expect(validateBrief(brief({ kit: { ...KIT_DEFAULT, pieces: ['floor', 'tower'] } })).join('\n')).toMatch(/"tower" not in the fixed list/);
    expect(validateBrief(brief({ kit: { ...KIT_DEFAULT, wall: 2 } })).join('\n')).toMatch(/kit.wall must be thinner than a cell/);
    expect(validateBrief({ id: 'c', kind: 'prop', size: [32, 32], kit: KIT_DEFAULT }).join('\n')).toMatch(/kit/);
  });

  test('a cell that is not a whole number of voxels is refused, naming a cell and a k that would be', async () => {
    expect(kitCellIssue(2, 0.1, 2)).toBeUndefined();
    expect(kitCellIssue(2.03, 0.1, 2)).toBe('kit: a cell of 2.03 m is 40.6 voxels at k = 2 (0.1 m a model unit), not a whole number: use a cell of 2 m or 2.05 m, or k = 10');
    // through the command line: the template refuses the brief when it builds the kit
    const dir = mkdtempSync(join(tmpdir(), 'artgen-kit-cell-'));
    cpSync(BAD, dir, { recursive: true });
    const b = JSON.parse(readFileSync(join(dir, 'brief.json'), 'utf8'));
    writeFileSync(join(dir, 'brief.json'), JSON.stringify({ ...b, kit: { ...b.kit, cell: 2.03 }, direction: join(BAD, b.direction) }));
    await expect(run('mesh', dir, '--out', join(dir, 'out'))).rejects.toThrow(/a cell of 2\.03 m is 40\.6 voxels .* use a cell of 2 m or 2\.05 m, or k = 10/);
  }, 60_000);
});
