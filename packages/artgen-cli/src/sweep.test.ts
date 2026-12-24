// Reviewed variants (docs/GENERATE.md §6.5, A3): a brief's `vary` block validates and `brief add --vary` writes one
// (accept 1); `artgen sweep` on a prop with two parameters generates every variant and its sheet shows the extremes
// (accept 2); a recipe built to fail a check at one variant makes the sweep exit 1 and name it (accept 3); `artgen approve`
// refuses after the recipe changes, until the sweep is run again (accept 4); the approval reaches the bundle, where the
// generation library enforces it (accept 5 is the table test in artgen-generate's vary.test.ts).
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { decodePNG, parseBriefs, parseLedger, resolveParams, validateBrief, type AssetModule } from 'artgen-core';
import { generateModel } from 'artgen-generate';
import { main } from './cli.ts';
import type { RecipeBundle } from './recipes.ts';
import { probeValues, sweepVariants } from './sweep.ts';

const EXAMPLES = fileURLToPath(new URL('../../../examples/', import.meta.url));

const run = async (...args: string[]) => {
  const out: string[] = [], log = vi.spyOn(console, 'log').mockImplementation((...a) => { out.push(a.join(' ')); });
  try { return { code: await main(args), out: out.join('\n') }; } finally { log.mockRestore(); }
};
afterEach(() => vi.restoreAllMocks());

/** A scratch copy of iso-dungeon (its art, public assets and source). */
function isoDungeon(): string {
  const root = join(mkdtempSync(join(tmpdir(), 'artgen-sweep-')), 'iso-dungeon');
  for (const d of ['art', 'public', 'src']) cpSync(join(EXAMPLES, 'iso-dungeon', d), join(root, d), { recursive: true });
  return root;
}

/** Give the barrel brief (bulge, a range, and hoops, a choice) a vary block in art/briefs.yaml. */
function varyBarrel(root: string, block = '  vary:\n    variants: 64\n    open:\n      bulge: { min: 0.05, max: 0.2 }\n') {
  const f = join(root, 'art/briefs.yaml'), text = readFileSync(f, 'utf8');
  writeFileSync(f, text.replace('  notes: old oak barrel with iron hoops\n', `  notes: old oak barrel with iron hoops\n${block}`));
}

const ledger = (root: string) => parseLedger(readFileSync(join(root, 'art/ledger.jsonl'), 'utf8'));

describe('a brief\'s vary block (accept 1)', () => {
  test('validates: variants a whole number from 1, open ranges or lists, nothing else', () => {
    const b = (vary: unknown) => validateBrief({ id: 'barrel', kind: 'prop', vary });
    expect(b({ variants: 64 })).toEqual([]);
    expect(b({ variants: 64, open: { height: { min: 0.8, max: 1.2 }, lid: [true, false] } })).toEqual([]);
    expect(b({ variants: 0 })).toEqual(['brief barrel: vary.variants must be a whole number of variants a game may use (at least 1)']);
    expect(b({ variants: 2.5 })[0]).toMatch(/vary.variants must be a whole number/);
    expect(b({ variants: 4, count: 3 })).toEqual(['brief barrel: vary takes variants, open and scales']);
    expect(b({ variants: 4, open: { lid: [] } })).toEqual(['brief barrel: vary.open.lid must list at least one value']);
    expect(b({ variants: 4, open: { height: { min: 1.2, max: 0.8 } } })).toEqual(['brief barrel: vary.open.height: min is greater than max']);
    expect(b({ variants: 4, open: { height: { min: 'a', max: 1 } } })[0]).toMatch(/vary.open.height must be \{ min, max \}/);
    expect(b({ variants: 4, open: [1] })[0]).toMatch(/vary.open must map parameter names/);
  });

  test('brief add --vary 64 --open writes one to art/briefs.yaml', async () => {
    const root = isoDungeon(), R = ['--root', root];
    const r = await run('brief', 'add', 'cask', '--kind', 'prop', '--vary', '64', '--open', 'height=0.8..1.2,lid=true|false,wood=oak|pine', ...R);
    expect(r.code).toBe(0);
    const cask = parseBriefs(readFileSync(join(root, 'art/briefs.yaml'), 'utf8')).briefs.find(x => x.id === 'cask')!;
    expect(cask.vary).toEqual({ variants: 64, open: { height: { min: 0.8, max: 1.2 }, lid: [true, false], wood: ['oak', 'pine'] } });
    await run('brief', 'add', 'keg', '--kind', 'prop', '--vary', '8', ...R);
    expect(parseBriefs(readFileSync(join(root, 'art/briefs.yaml'), 'utf8')).briefs.find(x => x.id === 'keg')!.vary).toEqual({ variants: 8 });
    await expect(run('brief', 'add', 'tun', '--kind', 'prop', '--open', 'height=1..2', ...R)).rejects.toThrow(/--open needs --vary/);
    await expect(run('brief', 'add', 'tun', '--kind', 'prop', '--vary', '0', ...R)).rejects.toThrow(/vary.variants must be a whole number/);
  }, 60_000);
});

describe('what a sweep generates', () => {
  test('every variant up to 256, a spread of 256 above (or all with --all); each open parameter\'s lowest, middle and highest', () => {
    expect(sweepVariants(3)).toEqual([1, 2, 3]);
    expect(sweepVariants(256)).toHaveLength(256);
    const big = sweepVariants(1000);
    expect(big).toHaveLength(256);
    expect([big[0], big[255]]).toEqual([1, 1000]);
    expect(sweepVariants(1000, true)).toHaveLength(1000);
    expect(probeValues({ min: 0.8, max: 1.2 })).toEqual([0.8, 1, 1.2]);
    expect(probeValues([true, false])).toEqual([true, false]);
    expect(probeValues(['a', 'b', 'c', 'd'])).toEqual(['a', 'b', 'd']);
    expect(probeValues({ min: 2, max: 2 })).toEqual([2]);
  });
});

describe('artgen sweep and approve on iso-dungeon\'s barrel (two parameters: bulge and hoops)', () => {
  test('the sweep generates every variant and the open parameter\'s extremes, its sheet shows the extremes (accept 2); approve records the set and export writes it', async () => {
    const root = isoDungeon(), R = ['--root', root];
    varyBarrel(root);
    const r = await run('sweep', 'barrel', '--json', ...R), res = JSON.parse(r.out);
    expect(r.code).toBe(0);
    expect(res).toMatchObject({ asset: 'barrel', version: 'finish.v2', base: 'base.v3', variants: 64, swept: 64, sampled: false, model: true, pass: true, failures: [] });
    expect(res.runs).toBe(64 + 3 * 4); // bulge's lowest, middle and highest on four of the variants
    // the sheet shows the variants with the least and the greatest bulge, and the open parameter's extremes
    const schema = { bulge: { type: 'range', min: 0.05, max: 0.2 }, hoops: { type: 'choice', options: [2, 3] } };
    const bulges = Array.from({ length: 64 }, (_, i) => resolveParams(schema, i + 1).bulge as number);
    const least = bulges.indexOf(Math.min(...bulges)) + 1, most = bulges.indexOf(Math.max(...bulges)) + 1;
    expect(res.shown).toEqual(expect.arrayContaining([expect.stringMatching(new RegExp(`^v${least} \\(bulge `)), expect.stringMatching(new RegExp(`^v${most} \\(bulge `)), expect.stringMatching(/^v1 bulge=0.05/), expect.stringMatching(/^v1 bulge=0.2/)]));
    expect(res.shown).toHaveLength(16);
    // some variants' lids are cut off by the top of the frame: flagged, and the sweep still passes (#117)
    expect(res.edges.length).toBeGreaterThan(0);
    expect(res.edges.length).toBeLessThan(res.runs);
    expect(res.edges[0].edge).toMatch(/^idle\/s\/0 meets the top edge/);
    const sheet = decodePNG(readFileSync(join(root, 'art/sheets/sweep-barrel.png')));
    expect(sheet.w).toBeGreaterThan(200);
    const sw = ledger(root).filter(e => e.type === 'sweep').pop()!;
    expect(sw).toMatchObject({ asset: 'barrel', version: 'finish.v2', passed: true, swept: 64, variants: 64, sheet: 'sheets/sweep-barrel.png', direction: { version: 2 } });

    // the barrel is already approved: approve records its variants only
    const a = await run('approve', 'barrel', '--note', 'all 64 look like barrels', ...R);
    expect(a.out).toMatch(/^variants 1–64 of barrel finish.v2 approved, open: bulge \(swept 64\)/);
    const vary = ledger(root).filter(e => e.type === 'vary').pop()!;
    expect(vary).toMatchObject({ asset: 'barrel', variants: 64, open: { bulge: { min: 0.05, max: 0.2 } }, sourceHash: sw.sourceHash, swept: 64, by: 'user', note: 'all 64 look like barrels' });
    expect(existsSync(join(root, 'art/sheets/approved/barrel-finish.v2-variants.png'))).toBe(true);

    // the bundle carries the approval, for the hash the entry carries; the library generates inside it and refuses beyond it
    expect((await run('export', '--recipes', ...R)).code).toBe(0);
    const bundle = JSON.parse(readFileSync(join(root, 'public/assets/recipes/recipes.json'), 'utf8')) as RecipeBundle, e = bundle.recipes.barrel;
    expect(e.vary).toEqual({ variants: 64, open: { bulge: { min: 0.05, max: 0.2 } }, sourceHash: e.sourceHash, direction: bundle.direction.version, swept: 64 });
    expect(bundle.recipes.chest.vary).toBeUndefined();
    const module = await import(pathToFileURL(join(root, 'public/assets/recipes', e.module)).href) as AssetModule;
    expect(generateModel({ entry: e, module }, bundle.direction, { variant: 64, params: { bulge: 0.2 } }).checks.filter(c => c.status === 'fail')).toEqual([]);
    expect(() => generateModel({ entry: e, module }, bundle.direction, { variant: 65 })).toThrow(/barrel: \{"variant":65\} refused: variant 65 is beyond the 64 approved/);
    expect(() => generateModel({ entry: e, module }, bundle.direction, { params: { hoops: 2 } })).toThrow(/hoops is not an open parameter \(open: bulge\)/);
  }, 300_000);

  test('approve refuses after the recipe changes, until the sweep is run again (accept 4); the old approval lapses from the bundle', async () => {
    const root = isoDungeon(), R = ['--root', root];
    varyBarrel(root, '  vary:\n    variants: 8\n');
    await expect(run('approve', 'barrel', ...R)).rejects.toThrow(/barrel: no sweep of its variants yet — run artgen sweep barrel/);
    expect((await run('sweep', 'barrel', ...R)).code).toBe(0);
    expect((await run('approve', 'barrel', ...R)).code).toBe(0);
    await run('export', '--recipes', ...R);
    const before = JSON.parse(readFileSync(join(root, 'public/assets/recipes/recipes.json'), 'utf8')) as RecipeBundle;
    expect(before.recipes.barrel.vary?.variants).toBe(8);

    // the recipe changes: the base the final binds gets an edit
    appendFileSync(join(root, 'art/assets/prop/barrel/base.v3.js'), '\n// a later edit\n');
    await expect(run('approve', 'barrel', ...R)).rejects.toThrow(/barrel: the recipe or its brief changed since the last sweep \(of finish.v2\) — run artgen sweep barrel again/);
    await run('export', '--recipes', '--include-drafts', ...R);
    const lapsed = JSON.parse(readFileSync(join(root, 'public/assets/recipes/recipes.json'), 'utf8')) as RecipeBundle;
    expect(lapsed.recipes.barrel.sourceHash).not.toBe(before.recipes.barrel.sourceHash);
    expect(lapsed.recipes.barrel.vary).toBeUndefined();

    // so does a change to the brief's vary block itself
    expect((await run('sweep', 'barrel', ...R)).code).toBe(0);
    const f = join(root, 'art/briefs.yaml');
    writeFileSync(f, readFileSync(f, 'utf8').replace('    variants: 8\n', '    variants: 16\n'));
    await expect(run('approve', 'barrel', ...R)).rejects.toThrow(/changed since the last sweep/);

    // swept again, the approval goes through: the asset's final changed, so it is approved again, and its variants with it
    expect((await run('sweep', 'barrel', ...R)).code).toBe(0);
    const a = await run('approve', 'barrel', '--note', 'fine', ...R);
    expect(a.out).toMatch(/^approved barrel finish.v2 \(direction v2\)\nvariants 1–16 of barrel finish.v2 approved \(swept 16\)/);
    expect(ledger(root).slice(-2).map(e => e.type)).toEqual(['approve', 'vary']);
  }, 300_000);
});

describe('a recipe that fails a check at one variant (accept 3)', () => {
  test('the sweep exits 1 and names the variant, its parameter values and the check; approve refuses', async () => {
    const at = join(mkdtempSync(join(tmpdir(), 'artgen-sweep-fail-')), 'crate');
    mkdirSync(at);
    writeFileSync(join(at, 'brief.json'), JSON.stringify({ id: 'crate', kind: 'prop', view: 'iso', size: 'prop', direction: 'benchmark', review: { scale: 4, iso: true, sym: 'none' }, vary: { variants: 24, open: { width: { min: 5, max: 8 } } }, game: { collision: 'none' } }));
    const marks = Array.from({ length: 32 }, (_, i) => i);
    writeFileSync(join(at, 'base.v1.js'), [
      'export const meta = { name: \'crate\' };',
      `export const params = { width: { type: 'range', min: 5, max: 8, step: 1, default: 6 }, mark: { type: 'choice', options: ${JSON.stringify(marks)}, default: 0 } };`,
      'export function render(ctx) {',
      '  const P = ctx.params, m = ctx.lib.t2.scene3d(), W = Math.round(P.width), bad = P.mark === 31;',
      '  m.add({ type: \'box\', name: \'body\', x: 0, y: 0, z: 0, w: bad ? 40 : W, d: 4, h: bad ? 30 : 3, mat: \'wood\' });',
      '  return m.render(32, 32, { ox: 13 - (W - 7), oy: 17 });',
      '}',
    ].join('\n'));
    // the one variant from 1 to 24 whose mark is 31: an oversized crate, which fails the sprite gate's line check
    const bad = Array.from({ length: 24 }, (_, i) => i + 1).filter(n => resolveParams({ mark: { type: 'choice', options: marks } }, n).mark === 31);
    expect(bad).toHaveLength(1);
    const r = await run('sweep', at, '--sample', '6');
    expect(r.code).toBe(1);
    expect(r.out).toMatch(new RegExp(`FAIL variant ${bad[0]} \\{"width":\\d+,"mark":31\\}: sprites line`));
    expect(r.out).toMatch(/: 1 fail$/m);
    expect(r.out).toContain(`v${bad[0]} FAIL`);
    expect(existsSync(join(at, 'out/crate-sweep.png'))).toBe(true);
    // a bench asset's sweep is not logged unless --ledger names a ledger; with one, approve's check reads it
    const { sweepHolds } = await import('./sweep.ts'), { openAsset } = await import('./asset.ts');
    const led = join(at, 'ledger.jsonl');
    expect((await run('sweep', at, '--ledger', led)).code).toBe(1);
    await expect(sweepHolds(openAsset(at, { ledger: led }))).rejects.toThrow(new RegExp(`crate: the last sweep failed \\(1 runs, e.g. variant ${bad[0]}\\)`));
  }, 120_000);
});

describe('a variant taller than its frame (#117)', () => {
  test('the sweep passes, and flags that variant with its values, on the sheet too', async () => {
    const at = join(mkdtempSync(join(tmpdir(), 'artgen-sweep-edge-')), 'post');
    mkdirSync(at);
    writeFileSync(join(at, 'brief.json'), JSON.stringify({ id: 'post', kind: 'prop', view: 'iso', size: 'prop', direction: 'benchmark', review: { scale: 4, iso: true, sym: 'none' }, vary: { variants: 6, open: { height: [4, 40] } }, game: { collision: 'none' } }));
    writeFileSync(join(at, 'base.v1.js'), [
      'export const meta = { name: \'post\' };',
      'export const params = { height: { type: \'range\', min: 4, max: 8, step: 1, default: 6 } };',
      'export function render(ctx) {',
      '  const m = ctx.lib.t2.scene3d();',
      '  m.add({ type: \'box\', name: \'body\', x: 0, y: 0, z: 0, w: 5, d: 5, h: ctx.params.height, mat: \'wood\' });',
      '  return m.render(32, 32, { ox: 16, oy: 24 });',
      '}',
    ].join('\n'));
    const r = JSON.parse((await run('sweep', at, '--sample', '8', '--json')).out);
    expect(r.edges.length).toBeGreaterThan(0);
    expect(r.edges.map((e: any) => [e.params?.height, /^idle\/s\/0 meets the top /.test(e.edge)])).toEqual(r.edges.map(() => [40, true]));
    expect(r.failures.flatMap((f: any) => f.failures.map((x: any) => x.id))).not.toContain('frame-edge');
    expect(r.shown.some((s: string) => /height=40.* EDGE$/.test(s))).toBe(true);
    const text = (await run('sweep', at, '--sample', '8')).out;
    expect(text).toMatch(/EDGE \d+ of \d+ runs reach the edge of their frame/);
    expect(text).toMatch(/variant \d+ \{"height":40\} .*idle\/s\/0 meets the top edge/);
  }, 120_000);
});
