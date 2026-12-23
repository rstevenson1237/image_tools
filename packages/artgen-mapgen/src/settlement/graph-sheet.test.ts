// The wider sheet of a layout (#113): water the solver keeps out of, open sights, beaches and several settlements.
import { describe, expect, test } from 'vitest';
import { inPolygon } from '../dungeon/layout.ts';
import { layoutSettlementGraph, validateSettlementGraph, type GraphBuilding, type GraphSettlement, type SettlementGraph } from './graph.ts';
import { inWater, layoutSettlement } from './layout.ts';
import { lintSettlement } from './lint.ts';
import { renderSettlementSvg } from './render.ts';

const houses = (pre: string, n: number): GraphBuilding[] => Array.from({ length: n }, (_, i) => ({ id: `${pre}${i + 1}`, w: 6, h: 5 }));
const around = (p: number[]): [number, number][] => { const out: [number, number][] = []; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; for (let k = 0; k < 20; k++) out.push([p[i] + (p[j] - p[i]) * k / 20, p[i + 1] + (p[j + 1] - p[i + 1]) * k / 20]); } return out; };

const RIVERSIDE: SettlementGraph = {
  buildings: [{ id: 'hall', kind: 'manor', w: 8, h: 8 }, { id: 'market', kind: 'market', w: 12, h: 9 }, ...houses('h', 6), { id: 'landing', kind: 'beach', w: 12, h: 6, outside: true }],
  gates: [{ id: 'north', bearing: 0 }, { id: 'south', bearing: 180 }],
  streets: [{ id: 'high', from: { gate: 'north' }, to: { gate: 'south' }, past: ['market', 'hall', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'] }],
  wall: { kind: 'palisade' },
  // across the middle of the graph's frame, where the village would otherwise stand
  water: [{ id: 'avon', kind: 'river', points: [-90, -10, -20, 4, 30, -6, 100, 8], width: 8 }],
  sees: [{ from: 'hall', to: 'landing' }],
};
const village = (id: string, bearing: number, x: number): GraphSettlement => ({
  id, at: { x, y: 0 }, buildings: [{ id: `${id}-hall`, kind: 'hall', w: 8, h: 6 }, ...houses(`${id}-h`, 5)], gates: [{ id: `${id}-gate`, bearing }],
  streets: [{ id: `${id}-street`, from: { gate: `${id}-gate` }, past: [`${id}-hall`, ...houses(`${id}-h`, 5).map(h => h.id)] }], wall: { kind: 'palisade' },
});
const FACING: SettlementGraph = {
  buildings: [{ id: 'ferry', w: 4, h: 4 }], settlements: [village('west', 90, -45), village('east', 270, 45)],
  streets: [{ id: 'crossing', kind: 'lane', from: { gate: 'west-gate' }, to: { gate: 'east-gate' }, past: [] }],
  water: [{ id: 'wye', kind: 'river', points: [-4, -80, 3, -20, -3, 20, 5, 80], width: 9 }], sees: [{ from: 'west-gate', to: 'east-gate' }],
};

describe('#113 water in the graph', () => {
  test('buildings and the wall keep out of it, and it is written to the file', () => {
    for (const seed of [1, 2, 4]) {
      const { spec, report } = layoutSettlementGraph({ ...structuredClone(RIVERSIDE), seed }), l = layoutSettlement(spec);
      expect(report.faults, `seed ${seed}`).toEqual([]);
      expect(spec.water).toMatchObject([{ id: 'avon', kind: 'river', width: 8, origin: 'graph' }]);
      for (const p of [...l.buildings.map(b => b.outline), ...spec.areas.map(a => a.points), l.walls[0].pts]) expect(around(p).some(([x, y]) => inWater(l.water, x, y))).toBe(false);
      // the river is on the sheet
      expect(Array.from({ length: spec.cols * spec.rows }, (_, n) => inWater(l.water, n % spec.cols, Math.floor(n / spec.cols))).some(Boolean)).toBe(true);
      expect(spec.areas.map(a => a.kind).sort()).toEqual(['beach', 'market']);
    }
  }, 60000);
  test('what is fixed in it is a fault: a building, and a wall', () => {
    const g: SettlementGraph = { buildings: [{ id: 'mill', w: 4, h: 4, at: { x: -2, y: -2 } }, { id: 'inn', w: 4, h: 4, at: { x: -2, y: 14 } }], wall: { kind: 'palisade' }, water: [{ kind: 'stream', points: [-40, 0, 40, 0], width: 2 }] };
    expect(layoutSettlementGraph(g).report.faults).toEqual(['mill stands in the stream', 'the wall runs into the stream']);
  });
  test('a street over it gets a bridge', () => {
    const g: SettlementGraph = { buildings: [{ id: 'a', w: 4, h: 4, at: { x: -20, y: 0 } }, { id: 'b', w: 4, h: 4, at: { x: 20, y: 0 } }], streets: [{ id: 's', past: [], from: { building: 'a' }, to: { building: 'b' } }], water: [{ kind: 'canal', points: [2, -40, 2, 40], width: 4 }] };
    const { spec, report } = layoutSettlementGraph(g);
    expect(report.faults).toEqual([]);
    expect(layoutSettlement(spec).bridges).toHaveLength(1);
  });
});

describe('#113 open sights', () => {
  const fixed = (id: string, x: number, y: number): GraphBuilding => ({ id, w: 4, h: 4, at: { x, y } });
  test('a building between two places is a fault that names it', () => {
    const g: SettlementGraph = { buildings: [fixed('watch-house', 0, 0), fixed('barn', 14, 0), { ...fixed('landing', 30, 0), kind: 'beach' }, { ...fixed('green', 22, 0), kind: 'yard' }], sees: [{ from: 'watch-house', to: 'landing' }] };
    expect(layoutSettlementGraph(g).report.faults).toEqual(['barn stands between watch-house and landing']);
  });
  test('the solver moves a free building out of it, and a fill leaves it open', () => {
    const g: SettlementGraph = { buildings: [fixed('watch-house', 0, 0), fixed('landing', 50, 0), { id: 'barn', w: 6, h: 5 }], ties: [{ a: 'watch-house', b: 'barn', distance: 20 }], sees: [{ from: 'watch-house', to: 'landing' }], streets: [{ id: 'row', past: [], from: { building: 'watch-house' }, to: { building: 'landing' }, fill: { share: 1, w: 4, h: 4 } }] };
    for (const seed of [1, 2, 3]) expect(layoutSettlementGraph({ ...g, streets: [], seed, tries: 1 }).report.faults, `seed ${seed}`).toEqual([]);
    const across: SettlementGraph = { ...g, buildings: [...g.buildings, fixed('n', 23, -30), fixed('s', 23, 30)], streets: [{ ...g.streets![0], from: { building: 'n' }, to: { building: 's' } }] };
    const { spec, report } = layoutSettlementGraph(across), y = 2 + report.origin[1], lots = layoutSettlement(spec).buildings.filter(b => /-f\d+$/.test(b.building.id));
    expect(lots.length).toBeGreaterThan(4);
    for (const b of lots) expect(b.outline.some((v, i) => i % 2 && v > y) && b.outline.some((v, i) => i % 2 && v < y)).toBe(false);
  }, 30000);
});

describe('#113 several settlements', () => {
  test('two villages face each other over a river, each in its wall, with a lane between their gates', () => {
    for (const seed of [1, 2]) {
      const { spec, report } = layoutSettlementGraph({ ...structuredClone(FACING), seed, tries: 1 }), l = layoutSettlement(spec);
      expect(report.faults, `seed ${seed}`).toEqual([]);
      expect(spec.walls.map(w => [w.id, w.gates!.length])).toEqual([['west-wall', 1], ['east-wall', 1]]);
      // each building in its own wall, the ferry house in neither
      for (const b of l.buildings) expect([0, 1].filter(k => inPolygon(l.walls[k].pts, b.cx, b.cy)), b.building.id).toEqual(b.building.id.startsWith('west') ? [0] : b.building.id.startsWith('east') ? [1] : []);
      const lane = spec.roads.find(r => r.id === 'crossing')!, ends = [lane.points.slice(0, 2), lane.points.slice(-2)];
      expect(ends).toEqual(spec.walls.map(w => w.gates![0].at));
      expect(spec.roads.filter(r => r.id!.endsWith('-road'))).toEqual([]);
      expect(l.bridges).toHaveLength(1);
      expect(lintSettlement(spec, l).filter(f => /across|water/.test(f.message))).toEqual([]);
    }
  }, 60000);
  test('without a place of its own, each finds ground clear of the other', () => {
    const g: SettlementGraph = { buildings: [], settlements: [village('west', 90, 0), village('east', 270, 0)].map(({ at: _, ...s }) => s) };
    const { report } = layoutSettlementGraph({ ...g, tries: 2 });
    expect(report.faults.filter(f => /wall|apart/.test(f))).toEqual([]);
  }, 30000);
  test('walls held into each other are a fault', () => {
    const at = (id: string, x: number): GraphSettlement => ({ id, buildings: [{ id: `${id}-1`, w: 6, h: 6, at: { x, y: 0 } }], wall: { kind: 'stone' } });
    expect(layoutSettlementGraph({ buildings: [], settlements: [at('a', 0), at('b', 9)] }).report.faults).toContain('the wall of a meets the wall of b');
  });
  test('errors are named at the entry as it was written', () => {
    const west = village('west', 90, 0), bad = { ...FACING, wall: { kind: 'stone' }, settlements: [west, { ...village('east', 270, 9), gates: [{ id: 'west-gate', bearing: 0 }] }] } as SettlementGraph;
    expect(validateSettlementGraph(bad)).toEqual(['wall: with settlements, each has its own (settlements[].wall)']);
    const e = validateSettlementGraph({ ...bad, wall: undefined, sees: [{ from: 'ferry', to: 'nowhere' }], water: [{ kind: 'lake', points: [0, 0, 1, 1] }] });
    expect(e).toContain('settlements[1].gates[0].id: west-gate is used twice');
    expect(e).toContain('settlements[1].streets[0].from.gate: no gate "east-gate"');
    expect(e).toContain('sees[0].to: no building or gate "nowhere"');
    expect(e).toContain('water[0].points: x,y pairs, three or more');
    expect(validateSettlementGraph({ settlements: [west] } as never)).toEqual([]);
  });
});

test('#113 a beach is drawn in both themes', () => {
  const { spec } = layoutSettlementGraph({ buildings: [{ id: 'sands', kind: 'beach', w: 10, h: 6 }, { id: 'hut', w: 4, h: 4 }] });
  for (const theme of ['color', 'bw'] as const) expect(renderSettlementSvg(spec, { theme })).toContain('url(#p-sand)');
});
