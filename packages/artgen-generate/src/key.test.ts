// The cache key (docs/GENERATE.md §4.4, A1 accept 4): the algorithm is FNV-1a 64 over eight parts, and a stored table of
// requests and keys must not change. A change here is a change of every cached result: it needs a rise of GENERATION.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import type { Direction } from 'artgen-core/generate';
import { directionHash, fnv1a64, requestKey, sortedJson } from './key.ts';
import { benchRecipe, BENCH } from './testkit.ts';
import type { GenerateRequest, ModelOptions, RecipeEntry, SpritesOptions } from './types.ts';
import { GENERATION } from './version.ts';

const TABLE = fileURLToPath(new URL('./keys.json', import.meta.url));

/** A fixed entry: the key reads its source hash, and its brief for the option defaults. */
const entry = (brief: Partial<RecipeEntry['brief']> = {}): RecipeEntry => ({
  id: 'barrel', kind: 'prop', brief: { id: 'barrel', kind: 'prop', ...brief } as RecipeEntry['brief'], module: 'modules/barrel.0123abcd.js', version: 'base.v3',
  sourceHash: '0123abcd4567ef89', status: 'approved', can: ['model', 'sprites'], params: {},
});
const D = 'fedcba9876543210';

/** The table: each row a request, and the key it must keep. */
const ROWS: { name: string; entry: RecipeEntry; what: 'model' | 'sprites'; request?: GenerateRequest; options?: ModelOptions | SpritesOptions }[] = [
  { name: 'model, all defaults', entry: entry(), what: 'model' },
  { name: 'model, defaults written out', entry: entry(), what: 'model', request: { variant: 0, seed: 1, params: {} }, options: { budget: 1500, mode: 'auto', texels: 4, look: 'pbr', lods: 3, keys: 16 } },
  { name: 'model, variant 7', entry: entry(), what: 'model', request: { variant: 7 } },
  { name: 'model, variant 64, seed 9', entry: entry(), what: 'model', request: { variant: 64, seed: 9 } },
  { name: 'model, params in one order', entry: entry(), what: 'model', request: { params: { height: 1.2, lid: true } } },
  { name: 'model, params in the other', entry: entry(), what: 'model', request: { params: { lid: true, height: 1.2 } } },
  { name: 'model, budget 900 faceted', entry: entry(), what: 'model', options: { budget: 900, mode: 'faceted' } },
  { name: 'model, brief mesh block', entry: entry({ mesh: { budget: 900, mode: 'faceted' } }), what: 'model' },
  { name: 'model, rigged character', entry: entry({ kind: 'character', mesh: { lods: 2, keys: 8 } }), what: 'model', options: { form: 'rigged' } },
  { name: 'model, static cell and scale', entry: entry(), what: 'model', options: { form: 'static', cell: 'open/s/0', scale: 0.05 } },
  { name: 'sprites, all defaults', entry: entry(), what: 'sprites' },
  { name: 'sprites, no normals, variant 3', entry: entry(), what: 'sprites', request: { variant: 3 }, options: { normals: false } },
];

const keys = () => Object.fromEntries(ROWS.map(r => [r.name, requestKey(r.entry, D, r.what, r.request, r.options)]));

describe('requestKey', () => {
  test('FNV-1a 64 is the published algorithm', () => {
    expect(fnv1a64('')).toBe('cbf29ce484222325');
    expect(fnv1a64('a')).toBe('af63dc4c8601ec8c');
    expect(fnv1a64('foobar')).toBe('85944171f73967e8');
  });

  test('the stored table of requests and keys does not change', () => {
    if (process.env.ARTGEN_WRITE_KEYS) writeFileSync(TABLE, JSON.stringify({ generation: GENERATION, directionHash: D, keys: keys() }, null, 2) + '\n');
    const t = JSON.parse(readFileSync(TABLE, 'utf8'));
    expect(t.generation).toBe(GENERATION);
    expect(keys()).toEqual(t.keys);
  });

  test('a key is 16 hex digits; writing out the defaults, or reordering params, keeps it; any part that decides the bytes changes it', () => {
    const k = keys();
    for (const v of Object.values(k)) expect(v).toMatch(/^[0-9a-f]{16}$/);
    expect(k['model, defaults written out']).toBe(k['model, all defaults']);
    expect(k['model, params in the other']).toBe(k['model, params in one order']);
    expect(k['model, brief mesh block']).toBe(k['model, budget 900 faceted']);
    const base = requestKey(entry(), D, 'model');
    expect(new Set([
      base, requestKey(entry(), D, 'sprites'), requestKey({ ...entry(), sourceHash: '0123abcd4567ef8a' }, D, 'model'), requestKey(entry(), '0' + D.slice(1), 'model'),
      requestKey(entry(), D, 'model', { variant: 1 }), requestKey(entry(), D, 'model', { seed: 2 }), requestKey(entry(), D, 'model', { params: { lid: false } }),
      requestKey(entry(), D, 'model', {}, { texels: 8 }),
    ]).size).toBe(8);
  });

  test('a direction hashes the same whatever the order of its keys', async () => {
    const { dir } = await benchRecipe('pipeline/isochest'), shuffled = JSON.parse(sortedJson(dir)) as Direction;
    expect(directionHash(shuffled)).toBe(directionHash(dir));
    expect(directionHash(dir)).toMatch(/^[0-9a-f]{16}$/);
    expect(directionHash({ ...dir, version: dir.version + 1 })).not.toBe(directionHash(dir));
    expect(BENCH).toMatch(/bench$/);
  });
});
