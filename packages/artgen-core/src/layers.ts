/**
 * Layered asset modules (December 2026, Phase 2; docs/LAYERS.md). Instead of one `render`, a module exports named
 * layers and the engine composes them in a fixed order, so a revision can name the one layer it changes.
 *
 *   export const layout = ctx => ({ … });          // optional: geometry shared by the layers and anchors()
 *   export const layers = {
 *     body(ctx, s, L) { s.add(…) },                // shape layers add specs to one scene, in this order
 *     clothing(ctx, s, L) { … }, gear(ctx, s, L) { … }, face(ctx, s, L) { … }, decoration(ctx, s, L) { … },
 *     colour(ctx, p, L) { return p.add('materialNoise', { … }) },   // finish layers take and return the proc chain
 *     outline(ctx, p, L) { … }, lighting(ctx, p, L) { return p.add('groundShadow', {}) },
 *   };
 *
 * A shape layer's specs are drawn above every earlier layer's: layer i adds `z = i + (spec.z ?? 0)`, so a spec can
 * still go behind an earlier layer (`z: -3` from gear puts a blade behind the body). The size tier: sprites of 40 px or
 * less skip the face and decoration layers (eyes, mouths and trim did not read at that size in the megadungeon review);
 * a brief's `detailLayers: true | false` overrides it.
 */
import type { Grid } from 'artgen-primitives/lib/grid.ts';

export const MODULE_LAYERS = ['body', 'clothing', 'gear', 'face', 'decoration', 'colour', 'outline', 'lighting'] as const;
export type LayerName = (typeof MODULE_LAYERS)[number];
export const SHAPE_LAYERS: readonly LayerName[] = MODULE_LAYERS.slice(0, 5);
export const FINISH_LAYERS: readonly LayerName[] = MODULE_LAYERS.slice(5);
/** Layers left out of small sprites (the size tier). */
export const DETAIL_LAYERS: readonly LayerName[] = ['face', 'decoration'];
/** Sprites whose larger side is at most this many pixels skip `DETAIL_LAYERS`. */
export const DETAIL_TIER_MAX_PX = 40;

/** The anchors the character finish paints the face at: dropped with the face layer, or the finish would put the face back. */
export const FACE_ANCHORS = ['eye', 'eye2', 'mouth'] as const;

export const isLayerName = (s: unknown): s is LayerName => (MODULE_LAYERS as readonly string[]).includes(s as string);

/** Whether the detail layers draw at this size (the brief's `detailLayers` wins). */
export function detailLayersOn(size: readonly number[], detailLayers?: boolean): boolean {
  return detailLayers ?? Math.max(...size) > DETAIL_TIER_MAX_PX;
}

type Fn = (ctx: any, target: any, layout: unknown) => unknown;
export interface LayeredModule { layers: Partial<Record<LayerName, Fn>>; layout?: (ctx: any) => unknown }

/** The layers a module has, which of them draw at this size, and which the size tier skips. */
export function layerPlan(mod: LayeredModule, size: readonly number[], detailLayers?: boolean): { ran: LayerName[]; skipped: LayerName[] } {
  const on = detailLayersOn(size, detailLayers), have = MODULE_LAYERS.filter(n => typeof mod.layers[n] === 'function');
  return { ran: have.filter(n => on || !DETAIL_LAYERS.includes(n)), skipped: have.filter(n => !on && DETAIL_LAYERS.includes(n)) };
}

/** A cell's anchors with the face anchors taken out when the size tier skipped the face layer. */
export function tierAnchors<A extends Record<string, unknown>>(anchors: A | undefined, skipped: readonly LayerName[]): A | undefined {
  if (!anchors || !skipped.includes('face')) return anchors;
  return Object.fromEntries(Object.entries(anchors).filter(([k]) => !(FACE_ANCHORS as readonly string[]).includes(k))) as A;
}

/** Unknown layer names are an error: a typo would silently drop a layer. */
export function checkLayers(mod: LayeredModule): void {
  const bad = Object.keys(mod.layers).filter(k => !isLayerName(k));
  if (bad.length) throw new Error(`unknown layer${bad.length > 1 ? 's' : ''} ${bad.join(', ')}: layers are ${MODULE_LAYERS.join(', ')}`);
}

/** The `render` of a layered module: shape layers into one scene, then the finish layers over its proc chain. */
export function composeLayers(mod: LayeredModule): (ctx: any) => Grid {
  checkLayers(mod);
  return ctx => {
    const L = mod.layout?.(ctx), s = ctx.lib.t2.scene(...ctx.size), { ran } = layerPlan(mod, ctx.size, ctx.brief?.detailLayers);
    SHAPE_LAYERS.forEach((n, i) => {
      if (!ran.includes(n)) return;
      const add = (...specs: { z?: number }[]) => { s.add(...specs.map(sp => ({ ...sp, z: i + (sp.z ?? 0) }))); return view; };
      const view: unknown = new Proxy(s, { get: (t, k) => (k === 'add' ? add : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
      mod.layers[n]!(ctx, view, L);
    });
    let p = ctx.lib.proc(s);
    for (const n of FINISH_LAYERS) if (ran.includes(n)) p = (mod.layers[n]!(ctx, p, L) as typeof p) ?? p;
    return p.render();
  };
}

/** Which layers (and the shared layout) differ between two layered modules, by their source text. */
export function changedLayers(a: Partial<LayeredModule>, b: Partial<LayeredModule>): (LayerName | 'layout')[] {
  const src = (f: unknown) => (typeof f === 'function' ? f.toString() : '');
  const out: (LayerName | 'layout')[] = [];
  if (src(a.layout) !== src(b.layout)) out.push('layout');
  for (const n of MODULE_LAYERS) if (src(a.layers?.[n]) !== src(b.layers?.[n])) out.push(n);
  return out;
}
