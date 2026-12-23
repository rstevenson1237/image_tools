// What an underlay draws (`layers`), and the check of buildings against its water (#110).
import { describe, expect, test } from 'vitest';
import { newDungeon, renderDungeonSvg, validateDungeon } from '../dungeon/index.ts';
import { generateMap, newMap, paintedTerrain } from '../map/index.ts';
import { checkSource } from '../workflow.ts';
import { lintSettlement, newSettlement, renderSettlementSvg, validateSettlement, type SettlementSpec } from './index.ts';

const map = newMap('coast', 'regional', { cols: 24, rows: 24, seed: 2, gen: { ...newMap('c', 'regional').gen, sea: 0.4, rivers: 2 }, edits: [{ op: 'road', points: [2, 2, 22, 22] }] }), field = generateMap(map);
const WET = [...Array(24 * 24).keys()].map(n => [(n % 24) + 0.5, Math.floor(n / 24) + 0.5]).find(([x, y]) => [-1, 0, 1].every(a => [-1, 0, 1].every(b => ['water', 'deep'].includes(paintedTerrain(field)(Math.min(24, Math.max(0, x + a / 2)), Math.min(24, Math.max(0, y + b / 2)))))))!;
const house = (id: string, x: number, y: number) => ({ id, kind: 'house' as const, shape: 'rect' as const, x, y, w: 6, h: 5 });
/** A village sheet a tenth of a map unit wide, its middle at a point of the map. */
const sheet = (at: number[], over: Partial<SettlementSpec> = {}) => newSettlement('v', 'village', { cols: 100, rows: 100, seed: 1, underlay: { map: 'coast.json', origin: [at[0] - 0.05, at[1] - 0.05], scale: 0.001 }, buildings: [house('a', 20, 20), house('b', 60, 60)], ...over });

describe('underlay.layers', () => {
  const under = { map: 'coast.json', origin: [0, 0] as [number, number], scale: 0.24 };
  test('leaves out what is set false, under a settlement and a dungeon', () => {
    for (const layers of [undefined, { rivers: false }, { roads: false, contours: false }]) {
      const drawn = ['rivers', 'roads', 'contours'].filter(l => (layers as Record<string, boolean> | undefined)?.[l] !== false);
      const u = { ...under, ...(layers && { layers }) };
      for (const svg of [renderSettlementSvg(newSettlement('v', 'village', { cols: 100, rows: 100, seed: 1, underlay: u }), { ppu: 8, underlay: { map, field } }), renderDungeonSvg(newDungeon('d', { cols: 100, rows: 100, underlay: u }), { ppu: 8, underlay: { map, field } })]) {
        expect(['rivers', 'roads', 'contours'].filter(l => svg.includes(`id="u-${l}"`))).toEqual(drawn);
        expect(svg).toContain('id="u-terrain"');
      }
    }
  });
  test('is checked', () => {
    const bad = { ...under, layers: { river: false, roads: 'no' } } as never;
    for (const e of [validateSettlement({ ...newSettlement('v', 'village', { seed: 1 }), underlay: bad }), validateDungeon({ ...newDungeon('d', {}), underlay: bad })]) {
      expect(e).toContain('underlay.layers.river: not a layer (terrain, rivers, roads, contours)');
      expect(e).toContain('underlay.layers.roads: true or false');
    }
  });
});

describe('a building on the map\'s water', () => {
  const wet = (s: SettlementSpec) => lintSettlement(s, undefined, { map, field }).filter(f => /water of the map/.test(f.message)).map(f => f.path);
  test('is a warning, whole village or one house', () => {
    expect(wet(sheet(WET))).toEqual(['buildings[0]', 'buildings[1]']);
    expect(lintSettlement(sheet(WET)).filter(f => /water/.test(f.message))).toEqual([]);
  });
  test('is not one on land, off the map, or where the terrain is not drawn', () => {
    const f = paintedTerrain(field), dry = [...Array(24 * 24).keys()].map(n => [(n % 24) + 0.5, Math.floor(n / 24) + 0.5]).find(([x, y]) => !['water', 'deep'].includes(f(x, y)) && field.rivers.every(r => r.pts.every((_, i) => i % 2 || Math.hypot(r.pts[i] - x, r.pts[i + 1] - y) > 1)))!;
    expect(wet(sheet(dry))).toEqual([]);
    expect(wet(sheet([-5, -5]))).toEqual([]);
    const s = sheet(WET);
    expect(wet({ ...s, underlay: { ...s.underlay!, layers: { terrain: false, rivers: false } } })).toEqual([]);
  });
  test('is flagged for a review too, where the map can be read', () => {
    const text = JSON.stringify(sheet(WET)), flags = (read?: (p: string) => string | undefined) => checkSource('settlement', text, { exists: () => true, read }).filter(c => /water of the map/.test(c.detail));
    expect(flags(p => (p === 'coast.json' ? JSON.stringify(map) : undefined))).toHaveLength(2);
    expect(flags()).toEqual([]);
    expect(flags(() => 'not json')).toEqual([]);
  });
});
