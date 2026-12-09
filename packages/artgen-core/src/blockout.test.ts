// The scripted blockout (docs/STAGES.md §14): a module with meta.blockout draws flat, one colour per piece, with no
// outline or procedural layers, and the same shapes (so the same size) as the full drawing.
import { describe, expect, test } from 'vitest';
import { parseDirection, type Direction } from 'artgen-scene/direction.ts';
import { renderAsset, type AssetModule } from './render.ts';
import type { BriefEntry } from './w2/briefs.ts';

const RAMPS = { cloth: ['#f0d0d0', '#c08080', '#804040'], skin: ['#f0e0c0', '#c0a070', '#806040'] };
const dir: Direction = parseDirection({
  id: 't', version: 1, status: 'locked', camera: { view: 'iso', light: [-1, -1, 1], directions: 1 }, scale: { character: [32, 32] },
  palette: { ramps: RAMPS, outline: '#101018' }, line: { outer: 'dark', inner: 'none', weight: 1 },
});
const brief: BriefEntry = { id: 'a', kind: 'character', size: [32, 32] };
const mod = (blockout?: boolean): AssetModule => ({
  meta: { ...(blockout && { blockout }) },
  render: ctx => {
    const s = ctx.lib.t2.scene(...ctx.size);
    s.add({ type: 'ellipse', name: 'body', cx: 16, cy: 18, rx: 8, ry: 10, mat: RAMPS.cloth, shade: 'sphere' });
    s.add({ type: 'circle', name: 'head', cx: 16, cy: 7, r: 4, mat: RAMPS.cloth, shade: 'sphere' });
    return ctx.lib.proc(s).add('groundShadow', {}).render();
  },
});
const colours = (m: AssetModule, o: { blockout?: boolean } = {}) => {
  const g = renderAsset(m, { dir, brief, ...o }).cells[0].grid, out = new Set<string>();
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.alpha(x, y)) out.add(g.get(x, y)!);
  return out;
};

describe('the blockout', () => {
  test('flat pieces in colours of their own, no outline, shadow or shading', () => {
    const c = colours(mod(true));
    expect(c.has('#101018')).toBe(false); // no outline
    expect(c.size).toBe(2); // body and head, one colour each
    expect(renderAsset(mod(true), { dir, brief }).blockout).toBe(true);
    expect(colours(mod()).has('#101018')).toBe(true); // the full drawing keeps its outline
  });
  test('the render option overrides meta (the CLI turns it off for every version but base.v1)', () => {
    expect(colours(mod(true), { blockout: false }).has('#101018')).toBe(true);
    expect(colours(mod(), { blockout: true }).has('#101018')).toBe(false);
  });
});
