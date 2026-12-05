// #67 (b) and (c): a street lined with unkeyed buildings round what is placed (`fill`), and streets that cross at a junction (`crosses`).
import { describe, expect, it } from 'vitest';
import * as S from './index.ts';
import type { SettlementGraph } from './graph.ts';

// a crossroads: four gates, a street between each opposite pair, a house on each street on either side of the middle
const crossroads = (crosses: boolean): SettlementGraph => ({
  id: 'x', kind: 'village', seed: 2,
  buildings: ['n1', 'n2', 'e1', 'e2'].map(id => ({ id, w: 4, h: 4 })),
  gates: [{ id: 'N', bearing: 0 }, { id: 'S', bearing: 180 }, { id: 'E', bearing: 90 }, { id: 'W', bearing: 270 }],
  streets: [
    { id: 'ns', from: { gate: 'N' }, to: { gate: 'S' }, past: ['n1', 'n2'] },
    { id: 'ew', from: { gate: 'W' }, to: { gate: 'E' }, past: ['e1', 'e2'], ...(crosses && { crosses: ['ns'] }) },
  ],
});

describe('#67 (c) streets that cross', () => {
  it('without `crosses`, a crossing is a fault; with it (on either street), it is a junction', () => {
    expect(S.layoutSettlementGraph(crossroads(false)).report.faults).toContain('streets ns and ew cross');
    const r = S.layoutSettlementGraph(crossroads(true)).report;
    expect(r.faults.filter(f => /cross/.test(f))).toEqual([]);
    expect(r.terms.cross ?? 0).toBe(0);
    const other = crossroads(false);
    other.streets![0].crosses = ['ew'];
    expect(S.layoutSettlementGraph(other).report.faults.filter(f => /cross/.test(f))).toEqual([]);
  });

  it('`crosses` names streets that exist, not itself', () => {
    const g = crossroads(true);
    g.streets![1].crosses = ['nope', 'ew'];
    expect(S.validateSettlementGraph(g)).toEqual(['streets[1].crosses[0]: no street "nope"', 'streets[1].crosses[1]: a street cannot cross itself']);
  });
});

describe('#67 (b) a street lined round what is placed', () => {
  // two places fixed 40 cells apart, the street between them lined with houses at 60% of its frontage
  const graph = (fill?: SettlementGraph['streets'] extends (infer T)[] | undefined ? T extends { fill?: infer F } ? F : never : never): SettlementGraph => ({
    id: 'f', kind: 'town', seed: 1, scale: { perCell: 5, unit: 'ft' },
    buildings: [{ id: 'A-1', kind: 'temple', w: 8, h: 10, at: { x: 0, y: 0 } }, { id: 'A-2', kind: 'inn', w: 8, h: 6, at: { x: 48, y: 2 } }],
    streets: [{ id: 'main', from: { building: 'A-1' }, to: { building: 'A-2' }, past: [], ...(fill && { fill }) }],
    wall: false,
  });

  it('lays unkeyed houses along both sides, facing it, clear of the fixed places and of each other, at no more than the share', () => {
    const { spec, report } = S.layoutSettlementGraph(graph({ kind: 'house', share: 0.6 }));
    const lots = spec.buildings.filter(b => /^main-f\d+$/.test(b.id));
    expect(lots.length).toBeGreaterThanOrEqual(4);
    for (const b of lots) expect(b).toMatchObject({ kind: 'house', number: false, origin: 'graph' });
    expect(report.streets.find(s => s.id === 'main')!.filled).toBe(lots.length);
    expect(report.faults).toEqual([]);
    // (a street that ends at a building runs up to it: that one is not the lots')
    expect(S.lintSettlement(spec).filter(f => /main-f\d+/.test(f.message))).toEqual([]);
    // the fixed places are where the graph put them, and kept
    expect(spec.buildings.filter(b => b.id === 'A-1' || b.id === 'A-2')).toHaveLength(2);
    // at most the share of the frontage, on its two sides
    const len = report.streets.find(s => s.id === 'main')!.length;
    expect(lots.reduce((a, b) => a + b.w, 0)).toBeLessThanOrEqual(0.6 * len * 2 + 1e-6);
    // the same graph lays the same lots
    expect(S.layoutSettlementGraph(graph({ kind: 'house', share: 0.6 })).spec.buildings).toEqual(spec.buildings);
  });

  it('one side, a size of its own; none without fill', () => {
    const one = S.layoutSettlementGraph(graph({ kind: 'cottage', share: 0.5, side: 'left', w: 3, h: 3 })).spec.buildings.filter(b => /-f\d+$/.test(b.id));
    expect(one.length).toBeGreaterThan(0);
    for (const b of one) expect([b.kind, b.w, b.h]).toEqual(['cottage', 3, 3]);
    expect(S.layoutSettlementGraph(graph()).spec.buildings.filter(b => /-f\d+$/.test(b.id))).toEqual([]);
  });

  it('a fill is checked', () => {
    const g = graph({ kind: 'castle' as never, share: 1.5, w: -1, side: 'up' as never });
    expect(S.validateSettlementGraph(g)).toEqual(['streets[0].fill.share: the share of its frontage, above 0 and at most 1', 'streets[0].fill.kind: a building kind', 'streets[0].fill.w: cells, above 0', 'streets[0].fill.side: left, right or both']);
  });
});
