// Layered modules (docs/LAYERS.md): composition order, z within it, the size tier, changed layers, and min-feature.
import { describe, expect, test } from 'vitest';
import { parseDirection, type Direction } from 'artgen-scene/direction.ts';
import { renderAsset, type AssetModule } from './render.ts';
import { changedLayers, detailLayersOn, layerPlan } from './layers.ts';
import { conformance } from './qa/conformance.ts';
import type { BriefEntry } from './w2/briefs.ts';

const RAMPS = { cloth: ['#f0d0d0', '#c08080', '#804040'], skin: ['#f0e0c0', '#c0a070', '#806040'], metal: ['#e0e0f0', '#9090a0', '#505060'] };
const dir: Direction = parseDirection({
  id: 't', version: 1, status: 'locked', camera: { view: 'iso', light: [-1, -1, 1], directions: 8 }, scale: { character: [32, 32] },
  palette: { ramps: RAMPS, outline: '#101018' }, line: { outer: 'none', inner: 'none', weight: 1 },
});
const brief = (b: Partial<BriefEntry> = {}): BriefEntry => ({ id: 'a', kind: 'character', size: [32, 32], ...b });
const px = (m: AssetModule, b = brief()) => renderAsset(m, { dir, brief: b });
const at = (m: AssetModule, x: number, y: number, b?: BriefEntry) => px(m, b).cells[0].grid.get(x, y);

const flat = (mat: string, x: number, y: number, w: number, h: number, extra = {}): any => ({ type: 'rect', x, y, w, h, mat: RAMPS[mat as keyof typeof RAMPS], shade: 'flat', band: 1, ...extra });
const layered = (o: { gearZ?: number; face?: boolean } = {}): AssetModule => ({
  layout: () => ({ cx: 16 }),
  layers: {
    body: (_c, s) => { s.add(flat('cloth', 8, 4, 16, 26, { name: 'torso' })); },
    gear: (_c, s) => { s.add(flat('metal', 4, 10, 24, 4, { name: 'blade', ...(o.gearZ !== undefined && { z: o.gearZ }) })); },
    ...(o.face !== false && { face: (_c: unknown, s: { add(x: unknown): void }) => { s.add(flat('skin', 14, 6, 4, 4, { name: 'eyes' })); } }),
    colour: (_c, p) => p,
  },
});

describe('layered modules', () => {
  test('shape layers draw in order: a later layer covers an earlier one; a spec z moves it behind', () => {
    expect(at(layered(), 16, 11)).toBe(RAMPS.metal[1]);
    expect(at(layered({ gearZ: -3 }), 16, 11)).toBe(RAMPS.cloth[1]); // gear behind the body
    expect(at(layered({ gearZ: -3 }), 5, 11)).toBe(RAMPS.metal[1]); // still drawn where nothing covers it
  });
  test('the size tier: 40 px and less skip face and decoration; the brief overrides it either way', () => {
    expect(detailLayersOn([32, 32])).toBe(false); expect(detailLayersOn([40, 24])).toBe(false); expect(detailLayersOn([48, 48])).toBe(true);
    expect(detailLayersOn([32, 32], true)).toBe(true); expect(detailLayersOn([64, 64], false)).toBe(false);
    expect(at(layered(), 15, 7)).toBe(RAMPS.cloth[1]); // no eyes at 32 px
    expect(at(layered(), 15, 7, brief({ detailLayers: true }))).toBe(RAMPS.skin[1]);
    const r = px(layered());
    expect(r.layers).toEqual({ ran: ['body', 'gear', 'colour'], skipped: ['face'] });
    expect(layerPlan(layered() as never, [48, 48]).skipped).toEqual([]);
  });
  test('the skipped face layer takes the face anchors with it, so the finish cannot paint the face back', () => {
    const m = { ...layered(), anchors: () => ({ eye: [14, 7], eye2: [17, 7], mouth: [15, 9], hand: [4, 12] }) } as AssetModule;
    expect(Object.keys(px(m).cells[0].anchors!)).toEqual(['hand']);
    expect(Object.keys(px(m, brief({ detailLayers: true })).cells[0].anchors!)).toEqual(['eye', 'eye2', 'mouth', 'hand']);
    expect(Object.keys(px(m, brief({ size: [48, 48] })).cells[0].anchors!)).toContain('eye');
  });
  test('a module needs render or layers, and a misspelt layer is an error', () => {
    expect(() => px({} as AssetModule)).toThrow(/neither render nor layers/);
    expect(() => px({ layers: { bodyy: () => {} } } as never)).toThrow(/unknown layer bodyy/);
  });
  test('changedLayers names the layers whose source differs, and the layout', () => {
    expect(changedLayers(layered() as never, layered() as never)).toEqual([]);
    const other = { ...layered(), layers: { ...layered().layers, gear: (_c: unknown, s: { add(x: unknown): void }) => { s.add(flat('metal', 4, 12, 24, 4)); } } };
    expect(changedLayers(layered() as never, other as never)).toEqual(['gear']);
    expect(changedLayers(layered() as never, { ...layered(), layout: () => ({ cx: 15 }) } as never)).toEqual(['layout']);
  });
});

describe('min-feature (detail.minFeaturePx)', () => {
  test('named shapes thinner than the minimum at 1x flag, once per name, the thinnest copy', () => {
    const m: AssetModule = { render: ctx => { const s = ctx.lib.t2.scene(...ctx.size); s.add(flat('cloth', 8, 4, 16, 26, { name: 'torso' }), flat('skin', 12, 6, 1, 2, { name: 'eye' }), flat('skin', 18, 6, 1, 1, { name: 'eye' })); return s.render(); } };
    const r = px(m);
    expect(r.small).toEqual(['eye 1×1 px']);
    const rep = conformance({ frames: [r.cells[0].grid], dir, kind: 'character', small: r.small });
    expect(rep.checks.find(c => c.id === 'min-feature')).toMatchObject({ status: 'flag' });
    expect(conformance({ frames: [r.cells[0].grid], dir, kind: 'character', small: [] }).checks.find(c => c.id === 'min-feature')).toMatchObject({ status: 'pass' });
    expect(conformance({ frames: [r.cells[0].grid], dir, kind: 'character' }).checks.find(c => c.id === 'min-feature')).toBeUndefined();
  });
});
