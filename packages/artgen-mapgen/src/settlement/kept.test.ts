// #67: `settlement gen` lays its town round buildings already placed (kept: origin other than gen).
import { describe, expect, it } from 'vitest';
import * as S from './index.ts';

// a city like the report's: 139 × 221 cells at 10 ft, eight buildings placed by the consumer's tables, scattered off the middle
const placed: [number, number, number, number][] = [[30, 40, 6, 5], [52, 62, 5, 4], [40, 150, 7, 5], [95, 170, 5, 5], [100, 45, 6, 4], [70, 100, 6, 6], [25, 110, 5, 4], [110, 120, 5, 5]];
const city = (seed: number, at = placed) => S.newSettlement('A-a', 'city', {
  cols: 139, rows: 221, seed, scale: { perCell: 10, unit: 'ft' },
  gen: { buildings: 80, density: 0.6, streets: 'grid', wall: 'none', water: 'none', trees: 0, fields: 0, market: true, castle: false, interiors: false },
  buildings: at.map(([x, y, w, h], i) => ({ id: `A-${i + 1}`, kind: 'house', shape: 'rect', x, y, w, h, origin: 'tables' })),
});

describe('#67 gen keeps clear of the buildings it keeps', () => {
  it.each([3, 4, 5])('no road runs across a kept building (seed %i), and every kept building is kept', seed => {
    const out = S.generateSettlement(city(seed));
    for (let i = 0; i < placed.length; i++) expect(out.buildings.some(b => b.id === `A-${i + 1}` && b.origin === 'tables')).toBe(true);
    expect(S.lintSettlement(out).filter(f => /stands across roads/.test(f.message))).toEqual([]);
  });

  it('the town is laid out round them: its centre (the market) among them, not over them', () => {
    // all in the top half of the sheet, well off its middle
    const top = placed.map(([x, y, w, h]) => [x, 10 + y * 0.4, w, h] as [number, number, number, number]);
    const out = S.generateSettlement(city(3, top)), market = out.areas.find(a => a.kind === 'market' && a.origin === 'gen')!;
    const xs = market.points.filter((_, i) => i % 2 === 0), ys = market.points.filter((_, i) => i % 2 === 1);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const mid = [top.reduce((a, p) => a + p[0] + p[2] / 2, 0) / top.length, top.reduce((a, p) => a + p[1] + p[3] / 2, 0) / top.length];
    expect(Math.hypot(cx - mid[0], cy - mid[1])).toBeLessThan(15);
    for (const [x, y, w, h] of top) expect(Math.max(...xs) < x || Math.min(...xs) > x + w || Math.max(...ys) < y || Math.min(...ys) > y + h).toBe(true);
  });
});
