// Form primitives and attachments (docs/FORM.md): smooth union, loft, neck, membrane, cloth, head presets, attach.
import { describe, expect, test } from 'vitest';
import { parseDirection, type Direction } from 'artgen-scene/direction.ts';
import { Mask } from 'artgen-primitives/geom.ts';
import { ATTACHMENTS, attach, cloth, head, HEAD_PRESETS, loft, membrane, neck } from 'artgen-scene/t2/form.ts';
import type { Spec } from 'artgen-scene/t2/scene.ts';
import { renderAsset, type AssetModule } from './render.ts';
import type { BriefEntry } from './w2/briefs.ts';

const RAMPS = { cloth: ['#f0d0d0', '#c08080', '#804040'], skin: ['#f0e0c0', '#c0a070', '#806040'], metal: ['#e0e0f0', '#9090a0', '#505060'], wood: ['#d0a060', '#a07030', '#604010'], leather: ['#c09070', '#906040', '#503020'], accent: ['#f0f080', '#c0c040', '#808020'], glow: ['#ffffc0', '#ffc040', '#c06000'] };
const dir: Direction = parseDirection({
  id: 't', version: 1, status: 'locked', camera: { view: 'iso', light: [-1, -1, 1], directions: 8 }, scale: { character: [32, 32] },
  palette: { ramps: RAMPS, outline: '#101018' }, line: { outer: 'none', inner: 'none', weight: 1 },
});
const brief: BriefEntry = { id: 'a', kind: 'character', size: [32, 32] };
/** The 1x pixels a set of specs covers. */
const cover = (...specs: Spec[]) => {
  const m: AssetModule = { render: ctx => { const s = ctx.lib.t2.scene(...ctx.size); s.add(...specs.map(x => ({ mat: 'cloth', ...x }))); return s.render(); } };
  const g = renderAsset(m, { dir, brief }).cells[0].grid, out = new Set<string>();
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.get(x, y)) out.add(`${x},${y}`);
  return out;
};
const rowWidth = (px: Set<string>, y: number) => [...px].filter(k => +k.split(',')[1] === y).length;

describe('Mask.erode and close', () => {
  test('close fills a gap narrower than 2r and keeps everything that was there', () => {
    const m = new Mask(20, 10, 1);
    for (let y = 2; y < 8; y++) { for (let x = 2; x < 8; x++) m.d[y * 20 + x] = 1; for (let x = 10; x < 16; x++) m.d[y * 20 + x] = 1; }
    const c = m.close(2);
    expect(c.has(8, 5) && c.has(9, 5)).toBe(true);
    for (let i = 0; i < m.d.length; i++) if (m.d[i]) expect(c.d[i]).toBe(1);
    expect(m.erode(1).count()).toBeLessThan(m.count());
  });
});

describe('form primitives', () => {
  test('smooth union fills the crease where two shapes meet, and nothing far from it', () => {
    const shapes: Spec[] = [{ type: 'circle', cx: 11, cy: 16, r: 5 }, { type: 'circle', cx: 20, cy: 16, r: 5 }];
    const u = cover({ type: 'union', shapes }), sm = cover({ type: 'smooth', r: 2, shapes });
    expect(sm.size).toBeGreaterThan(u.size);
    for (const k of u) expect(sm.has(k)).toBe(true);
    const added = [...sm].filter(k => !u.has(k)).map(k => +k.split(',')[0]);
    expect(added.length).toBeGreaterThan(0);
    for (const x of added) { expect(x).toBeGreaterThanOrEqual(12); expect(x).toBeLessThanOrEqual(19); } // only at the waist between them
  });
  test('loft is as wide as each section, smoothly between; it needs two sections', () => {
    const px = cover(loft([{ y: 6, w: 8 }, { y: 14, w: 16 }, { y: 26, w: 10 }], { cx: 16 }));
    expect(Math.abs(rowWidth(px, 14) - 16)).toBeLessThanOrEqual(2);
    expect(rowWidth(px, 8)).toBeLessThan(rowWidth(px, 14)); expect(rowWidth(px, 24)).toBeLessThan(rowWidth(px, 14));
    expect(() => loft([{ y: 1, w: 2 }])).toThrow(/two sections/);
  });
  test('neck widens toward the chest', () => {
    const px = cover(neck([16, 6], [16, 16], { w: 4 }));
    expect(rowWidth(px, 15)).toBeGreaterThan(rowWidth(px, 8));
  });
  test('membrane scallops the trailing edge by sag', () => {
    const tips: [number, number][] = [[4, 4], [8, 20], [20, 28]];
    const flat = cover(membrane([28, 6], tips, { sag: 0 })), deep = cover(membrane([28, 6], tips, { sag: 0.5 }));
    expect(deep.size).toBeLessThan(flat.size);
    expect(() => membrane([0, 0], [[1, 1]])).toThrow(/two bone tips/);
  });
  test('cloth hangs from its two points, flares and sways', () => {
    const still = cover(cloth([12, 6], [20, 6], 20)), swung = cover(cloth([12, 6], [20, 6], 20, { sway: 4 }));
    expect(rowWidth(still, 24)).toBeGreaterThan(rowWidth(still, 8));
    const mean = (px: Set<string>, y: number) => { const xs = [...px].filter(k => +k.split(',')[1] === y).map(k => +k.split(',')[0]); return xs.reduce((a, b) => a + b, 0) / xs.length; };
    expect(mean(swung, 24) - mean(still, 24)).toBeGreaterThan(2);
  });
  test('every head preset draws; beast has a snout toward sx; an unknown preset throws', () => {
    for (const p of HEAD_PRESETS) expect(cover(head(p, 16, 6, 12)).size).toBeGreaterThan(40);
    const r = cover(head('beast', 16, 6, 12, { sx: 1 })), l = cover(head('beast', 16, 6, 12, { sx: -1 }));
    expect(r.has('22,14')).toBe(true); expect(l.has('22,14')).toBe(false); expect(l.has('9,14')).toBe(true);
    expect(() => head('square' as never, 0, 0, 4)).toThrow(/preset/);
  });
});

describe('attachments', () => {
  test('every kind draws on its anchor, as a named group with an underlay', () => {
    for (const k of ATTACHMENTS) {
      const sp = attach(k, [16, 16]);
      expect(sp).toMatchObject({ type: 'group', name: k, underlay: true });
      expect(cover(sp).size).toBeGreaterThan(3);
    }
    expect(() => attach('lute' as never, [0, 0])).toThrow(/kind must be one of/);
  });
  test('a blade points along its angle and scales with the body; behind sets z', () => {
    const up = cover(attach('blade', [16, 20], { angle: 0 })), right = cover(attach('blade', [8, 16], { angle: 90 }));
    expect(up.has('16,7')).toBe(true); expect(right.has('21,16')).toBe(true);
    expect(cover(attach('blade', [16, 28], { size: 15 })).size).toBeLessThan(cover(attach('blade', [16, 28], { size: 30 })).size);
    expect(attach('shield', [16, 16], { behind: true }).z).toBe(-5); expect(attach('shield', [16, 16]).z).toBeUndefined();
  });
  test('ctx.lib.form and ctx.lib.attach are the same builders', () => {
    const m: AssetModule = { render: ctx => { const s = ctx.lib.t2.scene(...ctx.size); s.add({ ...ctx.lib.form.loft([{ y: 4, w: 6 }, { y: 28, w: 12 }], { cx: 16 }), mat: 'cloth' }, ctx.lib.attach('staff', [16, 16])); return s.render(); } };
    expect(renderAsset(m, { dir, brief }).lint).toEqual([]);
  });
});
