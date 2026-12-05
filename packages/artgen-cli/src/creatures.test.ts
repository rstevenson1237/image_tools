// A4b accept (docs/BREADTH3D.md §4.3): the rigged creature templates as they come. Each bench creature (a wolf, a bat, a
// snake: `bench/a4/*`) exports a skinned .glb with a clip per state and passes every rig check, the serpent's
// clip-lengths included; the library gives the same bytes (its hash is in models.json, checked by generate.test.ts too).
// A flyer meshed under too small a budget drops parts from the mesh, and `part-lost` fails it.
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { generateModel } from 'artgen-generate';
import { openAsset } from './asset.ts';
import { BENCH_ROOT } from './bench.ts';
import { recipeOf, rigExport } from './mesh.ts';

const MODELS = JSON.parse(readFileSync(join(BENCH_ROOT, 'models.json'), 'utf8')) as { rig: Record<string, string> };
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const CHECKS = ['skin-weights', 'skin-bound', 'skin-stretch', 'clip-lengths', 'part-lost', 'lod-budget'];

describe('the rigged bench creatures (A4b)', () => {
  for (const [id, plan, lods] of [['wolf', 'quadruped', 2], ['bat', 'flyer', 3], ['snake', 'serpent', 3]] as const) {
    test(`${id}: a skinned ${plan} with four clips, every check passing; generateModel gives the same bytes`, async () => {
      const a = openAsset(join(BENCH_ROOT, 'a4', id)), out = mkdtempSync(join(tmpdir(), `artgen-${id}-`)), cli = await rigExport(a, { out });
      expect(cli.plan).toBe(plan);
      expect(cli.states.map(s => s.state)).toEqual(['idle', 'walk', 'attack', 'hurt']);
      expect(cli.lods).toHaveLength(lods);
      for (const c of CHECKS) expect(cli.checks.find(x => x.id === c)?.status, `${id} ${c}: ${cli.checks.find(x => x.id === c)?.detail}`).toBe('pass');
      expect(cli.checks.filter(c => c.status === 'fail' || c.status === 'flag')).toEqual([]);
      const file = sha(new Uint8Array(readFileSync(cli.glb)));
      expect(file).toBe(MODELS.rig[`a4/${id}`]);
      const g = generateModel(await recipeOf(a, 'base.v1'), a.dir);
      expect(g.rigged).toBe(true);
      expect(sha(g.glb)).toBe(file);
      expect(g.checks).toEqual(cli.checks);
    }, 180_000);
  }

  test('a flyer meshed under too small a budget drops its head and tail: part-lost fails it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'artgen-bat-small-'));
    cpSync(join(BENCH_ROOT, 'a4/bat'), dir, { recursive: true });
    const brief = JSON.parse(readFileSync(join(dir, 'brief.json'), 'utf8'));
    writeFileSync(join(dir, 'brief.json'), JSON.stringify({ ...brief, mesh: { budget: 300 } }));
    const a = openAsset(dir, { direction: join(BENCH_ROOT, 'p6/direction.json') }), r = await rigExport(a, { out: join(dir, 'out') });
    const lost = r.checks.find(c => c.id === 'part-lost')!;
    expect(lost.status).toBe('fail');
    expect(lost.detail).toMatch(/^LOD0 lost head, tail;/);
  }, 180_000);
});
