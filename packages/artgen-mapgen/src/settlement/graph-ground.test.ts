// What a layout keeps where the graph says: buildings outside the wall (#111), and everything on the footprint (#112).
import { describe, expect, test } from 'vitest';
import { inPolygon } from '../dungeon/layout.ts';
import { nearestOnLine } from '../dungeon/geom.ts';
import { layoutSettlementGraph, type SettlementGraph } from './graph.ts';
import { layoutSettlement } from './layout.ts';
import { lintSettlement } from './lint.ts';
import { OAKFORD } from './__fixtures__/graphs.ts';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const closed = (p: number[]) => [...p, p[0], p[1]];
/** Points every quarter cell along a line of x,y pairs. */
function points(p: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i + 3 < p.length; i += 2) { const L = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]), n = Math.max(1, Math.ceil(L * 4)); for (let k = 0; k <= n; k++) out.push([p[i] + (p[i + 2] - p[i]) * k / n, p[i + 1] + (p[i + 3] - p[i + 1]) * k / n]); }
  return out;
}

describe('#111 a building outside the wall', () => {
  /** The cells between the boatyard and the wall's face, below 0 when the wall's ring holds any of it. */
  const clear = (g: SettlementGraph) => {
    const { spec, report } = layoutSettlementGraph(g), l = layoutSettlement(spec), yard = l.buildings.find(b => b.building.id === 'boatyard')!, w = l.walls[0];
    const edge = points(closed(yard.outline)), within = edge.some(([x, y]) => inPolygon(w.pts, x, y));
    return { report, gap: within ? -1 : Math.min(...edge.map(([x, y]) => nearestOnLine(closed(w.pts), x, y).d)) - w.thickness / 2, findings: lintSettlement(spec, l).filter(f => /across walls/.test(f.message)) };
  };
  test('stands beyond it by its gap, free or fixed in place', () => {
    const fixed = structuredClone(OAKFORD);
    fixed.buildings.find(b => b.id === 'boatyard')!.at = { x: -22, y: 2 };
    fixed.buildings.find(b => b.id === 'hall')!.at = { x: 0, y: 0 };
    for (const g of [OAKFORD, fixed]) for (const seed of SEEDS) {
      const { gap, report, findings } = clear({ ...structuredClone(g), seed });
      expect(gap, `seed ${seed}`).toBeGreaterThan(2.8);
      expect(report.faults.filter(f => /wall/.test(f))).toEqual([]);
      expect(findings).toEqual([]);
    }
  }, 90000);
  test('is a fault, and a warning of check, where it cannot', () => {
    const g = structuredClone(OAKFORD);
    // held against the hall: the wall cannot pass between them
    g.buildings.find(b => b.id === 'hall')!.at = { x: 0, y: 0 };
    g.buildings.find(b => b.id === 'boatyard')!.at = { x: -11, y: 0 };
    const { report, findings } = clear({ ...g, tries: 1 });
    expect(report.faults).toContain('boatyard stands across the wall');
    expect(findings).toMatchObject([{ severity: 'warning', message: 'boatyard stands across walls[0]' }]);
  }, 30000);
  test('is told apart when the wall goes round it', () => {
    const g: SettlementGraph = { buildings: [{ id: 'a', w: 4, h: 4, at: { x: -20, y: 0 } }, { id: 'b', w: 4, h: 4, at: { x: 20, y: 0 } }, { id: 'c', w: 4, h: 4, at: { x: 0, y: -20 } }, { id: 'd', w: 4, h: 4, at: { x: 0, y: 20 } }, { id: 'mill', w: 4, h: 4, at: { x: 0, y: 0 }, outside: true }], wall: { kind: 'stone' } };
    expect(layoutSettlementGraph(g).report.faults).toEqual(['mill stands inside the wall, though it is `outside`']);
    g.buildings[4].at = { x: 0, y: 30 };
    expect(layoutSettlementGraph(g).report.faults[0]).toMatch(/^mill is [\d.]+ cells from the wall, against its gap of 3$/);
  });
  test('a wall that goes round a street\'s lots leaves it outside too', () => {
    const g = structuredClone(OAKFORD);
    g.streets![0].fill = { kind: 'cottage', share: 0.9 };
    for (const seed of [1, 2, 3]) expect(layoutSettlementGraph({ ...g, seed, tries: 2 }).report.faults.filter(f => /boatyard/.test(f)), `seed ${seed}`).toEqual([]);
  }, 60000);
});

describe('#112 the footprint', () => {
  const bank = (footprint: number[], hall: { x: number; y: number }): SettlementGraph => ({ ...structuredClone(OAKFORD), buildings: OAKFORD.buildings.filter(b => b.id !== 'boatyard').map(b => (b.id === 'hall' ? { ...b, at: hall } : { ...b })), footprint });
  const NARROW = [0, 0, 34, 0, 26, 30, 34, 64, 0, 64];
  /** How far (cells) a file's streets and wall, at their width, and its buildings run off a footprint given in the graph's frame. */
  const off = (g: SettlementGraph) => {
    const { spec, report } = layoutSettlementGraph(g), l = layoutSettlement(spec), f = (g.footprint as number[]).map((v, i) => v + report.origin[i % 2]);
    /** Both sides of a line, `half` out from it. */
    const sides = (p: number[], half: number) => { const out: [number, number][] = []; for (let i = 0; i + 3 < p.length; i += 2) { const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], L = Math.hypot(dx, dy) || 1; for (const s of [1, -1]) out.push(...points(p.slice(i, i + 4)).map(([x, y]): [number, number] => [x - s * dy / L * half, y + s * dx / L * half])); } return out; };
    const far = (p: number[], half: number) => Math.max(0, ...sides(p, half).map(([x, y]) => (inPolygon(f, x, y) ? 0 : nearestOnLine(closed(f), x, y).d)));
    return { report, wall: far(closed(l.walls[0].pts), l.walls[0].thickness / 2), high: far(spec.roads.find(r => r.id === 'high')!.points, 1.5), of: (id: string) => far(closed([...(l.buildings.find(b => b.building.id === id)?.outline ?? spec.areas.find(a => a.id === id)!.points)]), 0) };
  };
  test('with room on it, everything stays on: buildings, street and wall', () => {
    for (const seed of SEEDS) {
      const r = off({ ...bank([0, 0, 52, 0, 46, 40, 52, 80, 0, 80], { x: 14, y: 36 }), seed, tries: 2 });
      expect(r.report.faults.filter(f => /footprint/.test(f)), `seed ${seed}`).toEqual([]);
      expect(Math.max(r.wall, r.high)).toBeLessThan(0.3);
    }
  }, 60000);
  test('with too little, faults names each thing that leaves it, and nothing that does not', () => {
    for (const seed of SEEDS) {
      const r = off({ ...bank(NARROW, { x: 10, y: 26 }), seed, tries: 1 }), told = r.report.faults.filter(f => /footprint/.test(f)).map(f => f.replace(/ leaves the footprint by [\d.]+ cells$/, ''));
      const things: [string, number][] = [['the wall', r.wall], ['street high', r.high], ...OAKFORD.buildings.filter(b => !b.outside).map((b): [string, number] => [b.id, r.of(b.id)])];
      // (the file's places are rounded to a tenth of a cell)
      for (const [name, d] of things) { if (d > 0.3) expect(told, `seed ${seed}`).toContain(name); if (d < 0.01) expect(told, `seed ${seed}`).not.toContain(name); }
      expect(r.wall, `seed ${seed}`).toBeLessThan(3);
    }
  }, 60000);
  test('a building fixed off it is named, and a fill leaves the lots off it empty', () => {
    const g: SettlementGraph = { buildings: [{ id: 'a', w: 4, h: 4, at: { x: 38, y: 10 } }, { id: 'b', w: 4, h: 4 }], streets: [{ id: 's', past: ['b'], fill: { share: 1 } }], footprint: 40 };
    const { spec, report } = layoutSettlementGraph(g);
    expect(report.faults).toContain('a leaves the footprint by 2 cells');
    for (const b of layoutSettlement(spec).buildings) if (b.building.id !== 'a') for (let i = 0; i < b.outline.length; i++) { const v = b.outline[i] - report.origin[i % 2]; expect(v).toBeGreaterThan(-0.2); expect(v).toBeLessThan(40.2); }
  });
});
