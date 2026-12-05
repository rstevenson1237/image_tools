// A4c accept (docs/BREADTH3D.md §4.4–4.6, §4.8, §4.9 items 5, 6, 9, 10): the vehicle, building, plant and 3D prop
// templates as they come, each a bench asset (`bench/a4/apc`, `hall`, `oak`, `cask`) whose model `generateModel` gives
// with the bytes `artgen mesh` writes (hashes in models.json). The building fills its footprint in every build stage;
// the tree has a `_SWAY` weight on every vertex, 0 at the ground and rising with height, and its 16 variants pass the
// sweep. The new kinds and blocks validate, and each kind starts from its template.
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { readGlb, validateBrief } from 'artgen-core';
import { accessor } from 'artgen-scene/mesh/gltf.ts';
import { directionHash, generateModel, requestKey } from 'artgen-generate';
import { openAsset } from './asset.ts';
import { BENCH_ROOT } from './bench.ts';
import { meshExport, recipeOf } from './mesh.ts';
import { sweepAsset } from './sweep.ts';
import { templateFor } from './w2.ts';

const MODELS = JSON.parse(readFileSync(join(BENCH_ROOT, 'models.json'), 'utf8')) as { mesh: Record<string, string>; parts: Record<string, string> };
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const bad = (c: { status: string }) => c.status === 'fail' || c.status === 'flag';
const tmp = (p: string) => mkdtempSync(join(tmpdir(), `artgen-${p}-`));

describe('vehicles (A4c)', () => {
  test('the bench APC (wheels, twin barrels) is an articulated model: a node per joint, every check passing; the library gives the same bytes', async () => {
    const a = openAsset(join(BENCH_ROOT, 'a4/apc')), cli = await meshExport(a, { out: tmp('apc') });
    expect(cli.glb).toMatch(/apc\.parts\.glb$/);
    expect(cli.form).toBe('articulated');
    expect(cli.parts!.map(p => `${p.name}:${p.kind}`)).toEqual(['hull:fixed', 'turret:yaw', 'barrel-l:pitch', 'barrel-r:pitch', ...['l', 'r'].flatMap(s => [1, 2, 3].map(i => `wheel-${s}${i}:spin`))]);
    expect(cli.checks.filter(bad)).toEqual([]);
    const file = sha(new Uint8Array(readFileSync(cli.glb)));
    expect(file).toBe(MODELS.parts['a4/apc']);
    const recipe = await recipeOf(a, 'base.v1'), g = generateModel(recipe, a.dir);
    expect(g.form).toBe('articulated');
    expect(sha(g.glb)).toBe(file);
    expect(g.key).toBe(requestKey(recipe.entry, directionHash(a.dir), 'model'));
    // the barrels' limits and the wheels' radius are in the file, in metres
    const parts = readGlb(g.glb).json.extras.artgen.parts;
    expect(parts.find((p: any) => p.name === 'barrel-l').limits).toEqual([-5, 20]);
    expect(parts.find((p: any) => p.name === 'wheel-l1').radius).toBeGreaterThan(0.2);
  }, 180_000);

  test('parts: false makes the same vehicle one static mesh', async () => {
    const dir = tmp('apc-static');
    cpSync(join(BENCH_ROOT, 'a4/apc'), dir, { recursive: true });
    writeFileSync(join(dir, 'brief.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(dir, 'brief.json'), 'utf8')), parts: false }));
    const a = openAsset(dir, { direction: join(BENCH_ROOT, 'p6/direction.json') }), cli = await meshExport(a, { out: join(dir, 'out') });
    expect(cli.glb).toMatch(/apc\.mesh\.glb$/);
    expect(cli.form).toBeUndefined();
    expect(cli.checks.filter(c => c.status === 'fail')).toEqual([]);
  }, 180_000);
});

describe('buildings (A4c)', () => {
  test('the bench hall exports in all four stages, each filling its footprint (3 × 2 cells of 2 m) to a voxel', async () => {
    const a = openAsset(join(BENCH_ROOT, 'a4/hall')), cli = await meshExport(a, { out: tmp('hall') });
    expect(cli.glb).toMatch(/hall\.mesh\.glb$/);
    expect(cli.checks.filter(c => c.status === 'fail')).toEqual([]);
    expect(sha(new Uint8Array(readFileSync(cli.glb)))).toBe(MODELS.mesh['a4/hall']);
    const recipe = await recipeOf(a, 'base.v1'), voxel = 0.25, seen = new Set<string>(), tops: Record<string, number> = {};
    for (const stage of ['site', 'frame', 'done', 'ruin']) {
      // a stage is an open parameter: until the brief's vary block is approved, only an unreviewed request may set it
      expect(() => generateModel(recipe, a.dir, { params: { stage } })).toThrow();
      const g = generateModel(recipe, a.dir, { params: { stage } }, { unreviewed: true }), b = g.info.bounds;
      expect(g.form, stage).toBe('static');
      expect(g.info.metresPerUnit).toBe(0.5);
      expect(Math.abs(b[3] - b[0] - 6), `${stage} width`).toBeLessThan(voxel);
      expect(Math.abs(b[5] - b[2] - 4), `${stage} depth`).toBeLessThan(voxel);
      expect(Math.abs(b[1]), `${stage} ground`).toBeLessThan(voxel);
      expect(g.checks.filter(c => c.status === 'fail'), stage).toEqual([]);
      seen.add(sha(g.glb)); tops[stage] = b[4];
      if (stage === 'done') expect(sha(g.glb)).toBe(MODELS.mesh['a4/hall']);
    }
    expect(seen.size).toBe(4);
    expect(tops.site).toBeLessThan(tops.ruin);
    expect(tops.ruin).toBeLessThan(tops.frame);
    expect(tops.frame).toBeLessThan(tops.done);
  }, 300_000);
});

describe('plants (A4c)', () => {
  test('the bench tree has a _SWAY weight on every vertex: 0 at the ground, rising with height, the leaves moving most', async () => {
    const a = openAsset(join(BENCH_ROOT, 'a4/oak')), cli = await meshExport(a, { out: tmp('oak') });
    expect(cli.checks.filter(bad)).toEqual([]);
    const bytes = new Uint8Array(readFileSync(cli.glb));
    expect(sha(bytes)).toBe(MODELS.mesh['a4/oak']);
    expect(sha(generateModel(await recipeOf(a, 'base.v1'), a.dir).glb)).toBe(MODELS.mesh['a4/oak']);
    const glb = readGlb(bytes), prim = glb.json.meshes[0].primitives[0], pos = accessor(glb, prim.attributes.POSITION), sway = accessor(glb, prim.attributes._SWAY);
    expect(sway.count).toBe(pos.count);
    expect(sway.width).toBe(1);
    const ys = Array.from({ length: pos.count }, (_, i) => pos.data[i * 3 + 1]), top = Math.max(...ys);
    let low = 0, high = 0, lo = 0, hi = 0;
    for (let i = 0; i < pos.count; i++) {
      const w = sway.data[i], y = ys[i];
      expect(w).toBeGreaterThanOrEqual(0); expect(w).toBeLessThanOrEqual(1);
      // never above its height share (the stiffness is at most 1)
      expect(w).toBeLessThanOrEqual(Math.max(0, y / top) + 1e-6);
      if (y < 0.1) expect(w, 'at the root').toBeLessThan(0.01);
      if (y < top / 3) { low += w; lo++; } else if (y > (2 * top) / 3) { high += w; hi++; }
    }
    expect(high / hi).toBeGreaterThan(0.5);
    expect(low / lo).toBeLessThan(0.1);
  }, 180_000);

  test('variants 1 to 16 of the tree pass the sweep', async () => {
    const r = await sweepAsset(openAsset(join(BENCH_ROOT, 'a4/oak')), { sheet: join(tmp('oak-sweep'), 'sheet.png'), log: false });
    expect(r.swept).toBe(16);
    expect(r.failures).toEqual([]);
    expect(r.pass).toBe(true);
  }, 300_000);

  test('a rock has no sway: its mesh has no _SWAY attribute', async () => {
    const dir = tmp('rock');
    cpSync(join(BENCH_ROOT, 'a4/oak'), dir, { recursive: true });
    const { height: _h, vary: _v, ...brief } = JSON.parse(readFileSync(join(dir, 'brief.json'), 'utf8'));
    writeFileSync(join(dir, 'brief.json'), JSON.stringify({ ...brief, plant: { form: 'rock' } }));
    const a = openAsset(dir, { direction: join(BENCH_ROOT, 'p6/direction.json') }), g = generateModel(await recipeOf(a, 'base.v1'), a.dir);
    expect(readGlb(g.glb).json.meshes[0].primitives[0].attributes._SWAY).toBeUndefined();
  }, 180_000);
});

describe('3D props (A4c)', () => {
  test('the bench barrel from the prop template meshes at its height, every check passing', async () => {
    const a = openAsset(join(BENCH_ROOT, 'a4/cask')), cli = await meshExport(a, { out: tmp('cask') });
    expect(cli.checks.filter(bad)).toEqual([]);
    expect(cli.height).toBeCloseTo(0.9, 2);
    expect(sha(new Uint8Array(readFileSync(cli.glb)))).toBe(MODELS.mesh['a4/cask']);
  }, 180_000);
});

describe('the new kinds and blocks (A4c)', () => {
  const ok = (b: Record<string, unknown>) => validateBrief({ id: 'x', ...b });
  test('validate', () => {
    expect(ok({ kind: 'vehicle', vehicle: { drive: 'tracks', wheels: 6, turret: true, barrels: 1 }, parts: true })).toEqual([]);
    expect(ok({ kind: 'building', building: { footprint: [3, 2], cell: 2, storeys: 2, roof: 'hip', door: 'e' } })).toEqual([]);
    expect(ok({ kind: 'plant', plant: { form: 'grass' }, mesh: { budget: 200 } })).toEqual([]);
    expect(ok({ kind: 'vehicle', vehicle: { drive: 'legs', wheels: 12, barrels: 3 } }).join('\n')).toMatch(/drive must be.*\n.*wheels must be 2 to 8.*\n.*barrels must be 0, 1 or 2/);
    expect(ok({ kind: 'vehicle', vehicle: { turret: false, barrels: 1 } })).toEqual(['brief x: vehicle.barrels need a turret']);
    expect(ok({ kind: 'building' })).toEqual([]);
    expect(ok({ kind: 'building', building: { cell: 2 } })).toEqual(['brief x: building.footprint must be [w, d] grid cells (1 to 16 each)']);
    expect(ok({ kind: 'building', building: { footprint: [2.5, 2], roof: 'spire' } }).join('\n')).toMatch(/footprint must be \[w, d\].*\n.*roof must be gable, hip, flat, dome/);
    expect(ok({ kind: 'prop', plant: { form: 'tree' } })).toEqual(['brief x: plant applies to kind plant']);
    expect(ok({ kind: 'prop', parts: true })).toEqual(['brief x: parts applies to kind vehicle']);
  });

  test('each kind starts from its template under fp/, in any view', () => {
    const dir = openAsset(join(BENCH_ROOT, 'a4/apc')).dir;
    for (const kind of ['vehicle', 'building', 'plant']) for (const view of ['iso', 'topdown', 'fp']) expect(templateFor({ id: 'x', kind, view } as any, dir)).toMatchObject({ view: 'fp', kind });
    expect(templateFor({ id: 'x', kind: 'prop', view: 'fp' } as any, dir)).toMatchObject({ view: 'fp', kind: 'prop' });
  });
});
