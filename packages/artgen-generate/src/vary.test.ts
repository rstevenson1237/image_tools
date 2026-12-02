// What the library enforces (docs/GENERATE.md §6.4, A3 accept 5): a test per row of the table, for generateModel and
// generateSprites, with and without the entry's variant approval; a lapsed approval counts as none; `unreviewed` turns a
// refusal into a console warning and leaves the key alone.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { generateModel, generateSprites, requestKey, directionHash, type GenerateRequest, type LoadedRecipe } from './index.ts';
import { benchRecipe } from './testkit.ts';
import { allowedValue, refusal } from './vary.ts';
import type { Direction } from 'artgen-core/generate';

const approved = (r: LoadedRecipe, dir: Direction): LoadedRecipe => ({
  ...r, entry: { ...r.entry, vary: { variants: 64, open: { width: { min: 6, max: 8 }, straps: [2, 3] }, sourceHash: r.entry.sourceHash, direction: dir.version, swept: 64 } },
});

afterEach(() => { vi.restoreAllMocks(); });

// Each row: the request, then whether it is allowed without `vary` and with it (the table in §6.4).
const ROWS: { row: string; request: GenerateRequest; without: boolean; with: boolean; says?: RegExp }[] = [
  { row: 'variant 0, no overrides', request: {}, without: true, with: true },
  { row: 'variant 1 to variants', request: { variant: 64 }, without: false, with: true, says: /only variant 0 may be generated, because it has no variant approval/ },
  { row: 'a variant above variants', request: { variant: 65 }, without: false, with: false, says: /variant 65 is beyond the 64 approved \(1 to 64\)/ },
  { row: 'an override of an open parameter, inside its allowed values', request: { variant: 3, params: { width: 6.5, straps: 3 } }, without: false, with: true, says: /no parameter may be set|only variant 0/ },
  { row: 'an override of an open parameter, outside its allowed values', request: { params: { width: 9 } }, without: false, with: false, says: /width = 9 is outside its allowed values \(6 to 8\)/ },
  { row: 'any other override', request: { params: { heap: false } }, without: false, with: false, says: /heap is not an open parameter \(open: width, straps\)/ },
];

describe('the table in §6.4', async () => {
  const { recipe, dir } = await benchRecipe('pipeline/isochest'), vary = approved(recipe, dir);
  for (const r of ROWS) {
    test(`${r.row}: ${r.without ? 'allowed' : 'refused'} without vary, ${r.with ? 'allowed' : 'refused'} with it`, () => {
      for (const [entry, ok] of [[recipe.entry, r.without], [vary.entry, r.with]] as const) {
        const why = refusal(entry, dir, r.request);
        if (ok) expect(why).toBeUndefined();
        else {
          expect(why).toMatch(new RegExp(`^isochest: ${JSON.stringify({ variant: r.request.variant ?? 0, ...(r.request.params && { params: r.request.params }) }).replace(/[{}[\]().*+?^$|\\]/g, '\\$&')} refused: `));
          if (entry === vary.entry && r.says) expect(why).toMatch(r.says);
        }
      }
    });
  }

  test('generateModel and generateSprites throw the refusal; allowed requests generate', () => {
    for (const r of ROWS) {
      for (const [rec, ok] of [[recipe, r.without], [vary, r.with]] as const) {
        if (ok) continue;
        expect(() => generateModel(rec, dir, r.request)).toThrow(refusal(rec.entry, dir, r.request)!);
        expect(() => generateSprites(rec, dir, r.request)).toThrow(refusal(rec.entry, dir, r.request)!);
      }
    }
    expect(generateModel(vary, dir, { variant: 64 }).checks.filter(c => c.status === 'fail')).toEqual([]);
    expect(generateModel(vary, dir, { variant: 3, params: { width: 6.5, straps: 3 } }).glb.length).toBeGreaterThan(0);
    expect(generateSprites(vary, dir, { variant: 2, params: { straps: 2 } }).manifest.assets.isochest).toBeDefined();
  }, 60_000);

  test('a variant that is not a whole number from 0 is refused', () => {
    expect(refusal(vary.entry, dir, { variant: 1.5 })).toMatch(/a variant is a whole number from 0/);
    expect(refusal(vary.entry, dir, { variant: -1 })).toMatch(/a variant is a whole number from 0/);
  });

  test('an approval lapses when the recipe or the direction version changes, and then counts as none', () => {
    const moved = { ...vary.entry, sourceHash: '0123456789abcdef' };
    expect(refusal(moved, dir, { variant: 1 })).toMatch(/its variant approval has lapsed \(the recipe changed since/);
    expect(refusal(moved, dir, {})).toBeUndefined();
    expect(refusal(vary.entry, { version: dir.version + 1 }, { variant: 1 })).toMatch(new RegExp(`direction v${dir.version} became v${dir.version + 1} since`));
  });

  test('unreviewed turns a refusal into a console warning, and is not part of the key', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const m = generateModel(recipe, dir, { variant: 2 }, { unreviewed: true });
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^artgen-generate: unreviewed: isochest: \{"variant":2\} refused: /));
    expect(m.key).toBe(requestKey(recipe.entry, directionHash(dir), 'model', { variant: 2 }));
    expect(m.key).toBe(generateModel(vary, dir, { variant: 2 }).key);
    generateSprites(recipe, dir, { params: { heap: false } }, { unreviewed: true, normals: false });
    expect(warn).toHaveBeenCalledTimes(2);
  }, 60_000);

  test('allowed values: a range is inclusive and numeric, a list compares by value', () => {
    expect(allowedValue({ min: 0.8, max: 1.2 }, 0.8)).toBe(true);
    expect(allowedValue({ min: 0.8, max: 1.2 }, 1.2)).toBe(true);
    expect(allowedValue({ min: 0.8, max: 1.2 }, '1')).toBe(false);
    expect(allowedValue({ min: 0.8, max: 1.2 }, Number.NaN)).toBe(false);
    expect(allowedValue([true, false], false)).toBe(true);
    expect(allowedValue([[1, 2]], [1, 2])).toBe(true);
    expect(allowedValue(['oak'], 'pine')).toBe(false);
  });
});
