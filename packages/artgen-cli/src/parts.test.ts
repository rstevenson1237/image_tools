// A4a accept 2 (docs/BREADTH3D.md §4.9): the bench tank (`bench/a4/tank`) exports tank.parts.glb; loaded as a glTF
// viewer would, turning the turret node by 90° moves the barrel tip by the chord it should, to 1e-4 m. The library gives
// the same bytes (accept 9), and its sprites move with the same joints.
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { readGlb } from 'artgen-core';
import { accessor } from 'artgen-scene/mesh/gltf.ts';
import { directionHash, generateModel, requestKey } from 'artgen-generate';
import { openAsset, renderVersion } from './asset.ts';
import { BENCH_ROOT } from './bench.ts';
import { meshExport, recipeOf } from './mesh.ts';

const MODELS = JSON.parse(readFileSync(join(BENCH_ROOT, 'models.json'), 'utf8')) as { parts: Record<string, string> };
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
type V3 = [number, number, number];

/** Each node's world matrix (column-major), composed from TRS down the tree, with some nodes' rotation replaced. */
function worlds(json: any, rot: Record<string, number[]> = {}): number[][] {
  const out: number[][] = [];
  const local = (n: any) => {
    const [x, y, z, w] = rot[n.name] ?? n.rotation ?? [0, 0, 0, 1], t = n.translation ?? [0, 0, 0];
    return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, t[0], t[1], t[2], 1];
  };
  const mul = (A: number[], B: number[]) => { const r = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) r[c * 4 + i] += A[k * 4 + i] * B[c * 4 + k]; return r; };
  const visit = (i: number, up: number[]) => { out[i] = mul(up, local(json.nodes[i])); for (const c of json.nodes[i].children ?? []) visit(c, out[i]); };
  for (const r of json.scenes[0].nodes) visit(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  return out;
}
const at = (M: number[], p: ArrayLike<number>): V3 => [0, 1, 2].map(r => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]) as V3;

describe('the bench tank (A4a)', () => {
  const a = openAsset(join(BENCH_ROOT, 'a4/tank'));

  test('artgen mesh writes tank.parts.glb; generateModel gives the same bytes, as an articulated model', async () => {
    const out = mkdtempSync(join(tmpdir(), 'artgen-parts-')), cli = await meshExport(a, { out });
    expect(cli.glb).toMatch(/tank\.parts\.glb$/);
    expect(cli.form).toBe('articulated');
    expect(cli.parts!.map(p => p.name)).toEqual(['hull', 'turret', 'barrel', 'wheel-fl', 'wheel-fr', 'wheel-bl', 'wheel-br']);
    expect(cli.checks.filter(c => c.status === 'fail' || c.status === 'flag')).toEqual([]);
    const file = new Uint8Array(readFileSync(cli.glb));
    expect(sha(file)).toBe(MODELS.parts['a4/tank']);
    const recipe = await recipeOf(a, 'base.v1'), g = generateModel(recipe, a.dir);
    expect(g.form).toBe('articulated');
    expect(g.rigged).toBe(false);
    expect(sha(g.glb)).toBe(MODELS.parts['a4/tank']);
    expect(g.checks).toEqual(cli.checks);
    expect(g.info.parts!.map(p => p.kind)).toEqual(['fixed', 'yaw', 'pitch', 'spin', 'spin', 'spin', 'spin']);
    expect(Object.keys(g.info.clips)).toEqual(['idle', 'attack', 'move']);
    expect(g.key).toBe(requestKey(recipe.entry, directionHash(a.dir), 'model'));
    // the box is the model's, about its origin: the ground at 0 (within the contour's half a voxel), as tall as it says
    expect(Math.abs(g.info.bounds[1])).toBeLessThan(0.5 * g.info.metresPerUnit / 2);
    expect(g.info.bounds[4] - g.info.bounds[1]).toBeCloseTo(g.info.height, 2);
  }, 120_000);

  test('turning the turret node by 90° moves the barrel tip by the chord, to 1e-4 m', async () => {
    const g = generateModel(await recipeOf(a, 'base.v1'), a.dir), { json, bin } = readGlb(g.glb), glb = { json, bin };
    const bi = json.nodes.findIndex((n: any) => n.name === 'barrel_LOD0'), pos = accessor(glb, json.meshes[json.nodes[bi].mesh].primitives[0].attributes.POSITION);
    const W0 = worlds(json), point = (W: number[][], v: number) => at(W[bi], pos.data.subarray(v * 3, v * 3 + 3));
    let tip = 0;
    for (let v = 1; v < pos.count; v++) if (point(W0, v)[2] > point(W0, tip)[2]) tip = v;
    const turret = json.extras.artgen.parts.find((p: any) => p.name === 'turret'), h = Math.SQRT1_2;
    const W1 = worlds(json, { turret: [turret.axis[0] * h, turret.axis[1] * h, turret.axis[2] * h, h] });
    const p0 = point(W0, tip), p1 = point(W1, tip), r = Math.hypot(p0[0] - turret.pivot[0], p0[2] - turret.pivot[2]);
    expect(r).toBeGreaterThan(1);
    expect(Math.abs(Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]) - 2 * r * Math.sin(Math.PI / 4))).toBeLessThan(1e-4);
    // a positive yaw: forward (glTF +z) turns to the model's −x
    expect(p1[0] - turret.pivot[0]).toBeCloseTo(-(p0[2] - turret.pivot[2]), 4);
  }, 120_000);

  test('the sprites move with the same joints: an attack frame lifts the barrel, a move frame turns the wheels', async () => {
    const r = await renderVersion(a, 'base.v1'), cells = r.render.cells;
    const frame = (k: string) => { const [st, f, n] = k.split('/'); return cells.find(c => c.state === st && c.facing === f && c.frame === Number(n))!.grid; };
    expect(frame('attack/s/1').d).not.toEqual(frame('idle/s/0').d);
    // the wheels' outer faces show from the side: their bolts go round
    expect(frame('move/w/1').d).not.toEqual(frame('move/w/0').d);
  }, 120_000);
});
