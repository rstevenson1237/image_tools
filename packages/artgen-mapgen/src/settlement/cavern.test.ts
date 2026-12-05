// #66: an underground settlement's cavern — a `cavern` wall, with solid rock beyond it.
import { describe, expect, it } from 'vitest';
import * as S from './index.ts';

const ring = [10, 4, 30, 6, 36, 20, 28, 34, 12, 32, 4, 18];
const town = (over: Partial<S.SWall> = {}) => S.newSettlement('cave', 'town', {
  cols: 40, rows: 40, grid: { show: true, size: 2, sub: false },
  walls: [{ kind: 'cavern', points: ring, closed: true, ...over }],
});
/** The `<g id="…">` of a layer, nested groups included. */
const layer = (svg: string, id: string) => {
  const start = svg.indexOf(`<g id="${id}"`);
  if (start < 0) return undefined;
  let depth = 0;
  for (const m of svg.slice(start).matchAll(/<g[\s>]|<\/g>/g)) { depth += m[0] === '</g>' ? -1 : 1; if (!depth) return svg.slice(start, start + m.index! + 4); }
  return undefined;
};

describe('#66 a cavern wall', () => {
  it('is a wall kind a file may use, and parses', () => {
    expect(S.WALL_KINDS).toContain('cavern');
    expect(S.validateSettlement(JSON.parse(JSON.stringify(town())))).toEqual([]);
  });

  it('closed, fills everything beyond it with solid rock, drawn over the grid', () => {
    const svg = S.renderSettlementSvg(town(), { ppu: 10 }), g = layer(svg, 'caverns')!;
    expect(g).toBeDefined();
    expect(layer(svg, 'walls')).toBeUndefined(); // a cavern is drawn in its own layer, not with the walls
    // the rock: the whole sheet less the ring, even-odd, in the cavern's colour
    expect(g).toMatch(/<path d="M-10 -10H\d+(\.\d)?V\d+(\.\d)?H-10Z[^"]+" fill="#8c8276" fill-rule="evenodd"\/>/);
    expect(svg.indexOf('<g id="caverns"')).toBeGreaterThan(svg.indexOf('<g id="grid"'));
  });

  it('has a rough edge: the drawn line strays from the wall\'s own, and is the same on every render', () => {
    const svg = S.renderSettlementSvg(town(), { ppu: 10 }), edge = [...layer(svg, 'caverns')!.matchAll(/<path d="(M[^"]+)" fill="none" stroke="[^"]+" stroke-width="[\d.]+" stroke-linejoin="round" stroke-linecap="round"\/>/g)].pop()![1];
    const pts = [...edge.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(m => [+m[1] / 10, +m[2] / 10]);
    expect(pts.length).toBeGreaterThan(ring.length); // resampled along the line
    const straight = (x: number, y: number) => { let best = Infinity; for (let i = 0; i < ring.length; i += 2) { const ax = ring[i], ay = ring[i + 1], bx = ring[(i + 2) % ring.length], by = ring[(i + 3) % ring.length], dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))); best = Math.min(best, Math.hypot(ax + t * dx - x, ay + t * dy - y)); } return best; };
    const off = pts.map(([x, y]) => straight(x, y));
    expect(Math.max(...off)).toBeGreaterThan(0.3);
    expect(Math.max(...off)).toBeLessThan(2);
    expect(S.renderSettlementSvg(town(), { ppu: 10 })).toBe(svg);
  });

  it('open, draws its edge with no rock fill', () => {
    const g = layer(S.renderSettlementSvg(town({ closed: false }), { ppu: 10 }), 'caverns')!;
    expect(g).not.toMatch(/fill-rule="evenodd"/);
    expect(g).toMatch(/stroke-linejoin="round"/);
  });
});
