/**
 * Conformance gate (SPEC §4.3): does an asset follow its direction? Each check passes, fails, flags
 * (reported, never blocking) or is skipped when its inputs are missing. Plus artlab hygiene metrics.
 */
import { kindPalette, type Direction, type Size } from 'artgen-scene/direction.ts';
import { luma, normHex, parseColor } from 'artgen-primitives/lib/color.ts';
import type { Grid } from 'artgen-primitives/lib/grid.ts';
import { isShadowPixel, measure, type Metrics } from './metrics.ts';
import { animChecks, type AnimInput } from './anim.ts';
import type { RenderResult } from '../render.ts';
import { borderContrast, periodicPatch, repetitionIssues, repetitionMetric, seamMetric } from './tiles.ts';

import type { Check, CheckStatus } from 'artgen-workflow/check.ts';

export type { Check, CheckStatus };
export interface ConformanceReport { pass: boolean; checks: Check[]; metrics: Metrics }

export interface ConformanceInput {
  /** Frames of one asset (any states/facings). */
  frames: Grid[];
  dir: Direction;
  kind?: string;
  /** Expected frame size (resolved from the brief). */
  size?: Size;
  /** Asset source text, for the R11 lint. */
  source?: string;
  /** T2+ scene lint messages (`RenderResult.lint`): R4/R11 violations fail, the rest flag. */
  lint?: string[];
  /** Named shapes thinner than `detail.minFeaturePx` at 1x (`RenderResult.small`): they flag (docs/LAYERS.md §3). */
  small?: string[];
  /**
   * Real-world height (brief `height`, metres) and the direction's world scale: the drawn body is checked against it.
   * `frames` are the cells it is measured on (`standFrames`: the first state of the first facing — what the roster
   * measures too); default the first frame.
   */
  height?: { metres: number; pxPerMetre: number; frames?: Grid[]; /** Brief `view` (fp billboards scale with the corridor). */ view?: string; /** Brief `body`: low bodies are seen by their footprint. */ body?: string };
  /** Approved anchors of the same kind. */
  anchors?: Grid[];
  symAxis?: 'x' | 'y' | 'none';
  thresholds?: Partial<Thresholds>;
  /** Tiles: the repeat is the design (bricks, panels, carpet motif) — skip the seam and repetition flags. */
  periodic?: boolean;
  /** Autotile sets: seam and repetition are judged on the fully surrounded tile (the last of the set), not tile 0. */
  autotile?: 'wang16' | 'blob47';
  /** States with their frames (P6c, `animInput(render)`): frame QA, attack QA and the effects' solid-fill check. */
  anim?: AnimInput;
  /** A blockout (docs/STAGES.md §14): flat pieces with no outline or shading by design, so `line` and `light` skip. */
  blockout?: boolean;
}

export interface Thresholds {
  /** Min share of silhouette-edge pixels in the outline colour when `line.outer` is dark (selout: darkest ramp steps). */
  lineMin: number;
  /** Max share for `line.outer: none`. */
  lineNoneMax: number;
  /** Lit edges may be at most this much darker (luma) than shaded edges. */
  lightTolerance: number;
  /** 3×3 checkerboard windows tolerated when `dither: none`. */
  ditherMax: number;
  /** Max histogram distance (0–1) to the nearest anchor before flagging. */
  anchorMax: number;
  /** Max relative difference between the drawn body height and the brief's real-world height before flagging. */
  heightTolerance: number;
  /**
   * Upright characters and creatures (`FIGURE_KINDS`, not in first person, not a low `body`): a larger difference fails
   * the gate. Projects set it from `review.heightFail`; unset (benchmarks, probes), the height only flags.
   */
  heightFail?: number;
  /** Tiles: max colour step across the wrap edges, relative to the interior's. */
  seamMax: number;
  /** Tiles: max luma difference between the tile's rim and its inside (a dark grout ring draws the grid). */
  borderMax: number;
}
const DEFAULT_THRESHOLDS: Thresholds = { lineMin: 0.85, lineNoneMax: 0.15, lightTolerance: 4, ditherMax: 2, anchorMax: 0.6, heightTolerance: 0.2, seamMax: 1.8, borderMax: 25 };

/** Height of the opaque body in px (alpha 255: ground shadows and glows are translucent); 0 when empty. */
export function bodyHeight(g: Grid): number {
  let top = -1, bottom = -1;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.alpha(x, y) === 255) { if (top < 0) top = y; bottom = y; break; }
  return top < 0 ? 0 : bottom - top + 1;
}

/**
 * Drawn height of a figure in px: the tallest opaque body over `frames`. Conformance and the roster both measure it
 * this way, on `standFrames`, so the gate and the lineup never disagree about the same sprite.
 */
export const drawnHeight = (frames: Grid[]): number => Math.max(0, ...frames.map(bodyHeight));

/** The cells a figure's height is measured on: every frame of the first state in the first facing. */
export function standFrames(r: Pick<RenderResult, 'cells' | 'states' | 'facings'>): Grid[] {
  const cs = r.cells.filter(c => c.state === r.states[0] && c.facing === r.facings[0]);
  return (cs.length ? cs : r.cells.slice(0, 1)).map(c => c.grid);
}

/** Kinds drawn to the world scale whose height error fails the gate (others only flag it). */
export const FIGURE_KINDS = new Set(['character', 'creature']);
/** Bodies whose drawn height is not their standing height (seen along their length or in flight): height only flags. */
export const LOW_BODIES = new Set(['quadruped', 'serpent', 'flyer']);

const N4: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Kinds that repeat edge to edge: conformance wraps their borders. */
export const TILE_KINDS = new Set(['tile', 'tileset', 'texture']);
/** Kinds that repeat left to right only (P6a parallax layers): conformance wraps x; they are scenery, not lit figures. */
export const LAYER_KINDS = new Set(['layer']);
/** Kinds that emit light: the light-direction check doesn't apply. */
export const EMISSIVE_KINDS = new Set(['effect']);

/** Source lint (R11): hex/rgb colour literals are forbidden in asset source. Returns offending `line: text`. */
export function lintSource(src: string): string[] {
  const out: string[] = [], re = /(#[0-9a-fA-F]{8}|#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})(?![0-9a-zA-Z_-])|\brgba?\s*\(/;
  src.split('\n').forEach((l, i) => {
    const code = l.replace(/\/\/.*$/, '');
    if (re.test(code)) out.push(`${i + 1}: ${l.trim().slice(0, 80)}`);
  });
  return out;
}

/** Count 3×3 windows that form a perfect two-colour checkerboard (ordered-dither signature). */
export function checkerWindows(g: Grid): number {
  let n = 0;
  for (let y = 0; y + 2 < g.h; y++) for (let x = 0; x + 2 < g.w; x++) {
    const a = g.get(x, y), b = g.get(x + 1, y);
    if (!a || !b || a === b) continue;
    let ok = true;
    for (let j = 0; j < 3 && ok; j++) for (let i = 0; i < 3 && ok; i++) if (g.get(x + i, y + j) !== ((i + j) % 2 ? b : a)) ok = false;
    if (ok) n++;
  }
  return n;
}

/** Normalised colour-histogram distance (0 = same colour mix, 1 = disjoint). */
export function histogramDistance(a: Grid, b: Grid): number {
  const hist = (g: Grid) => {
    const m = new Map<string, number>();
    let n = 0;
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { const c = g.get(x, y); if (c && g.alpha(x, y) === 255) { m.set(c, (m.get(c) ?? 0) + 1); n++; } }
    for (const [k, v] of m) m.set(k, v / (n || 1));
    return m;
  };
  const ha = hist(a), hb = hist(b);
  let d = 0;
  for (const k of new Set([...ha.keys(), ...hb.keys()])) d += Math.abs((ha.get(k) ?? 0) - (hb.get(k) ?? 0));
  return d / 2;
}

export function conformance(input: ConformanceInput): ConformanceReport {
  const { frames, dir, kind, size, source, anchors = [], symAxis = 'x' } = input;
  const th = { ...DEFAULT_THRESHOLDS, ...input.thresholds };
  const checks: Check[] = [], add = (id: string, status: CheckStatus, detail: string) => checks.push({ id, status, detail });
  const shadowRGBA = [...parseColor(dir.palette.shadow.color).slice(0, 3), Math.round(dir.palette.shadow.alpha * 255)];
  const shadowStr = `rgba(${shadowRGBA.slice(0, 3).join(',')},${dir.palette.shadow.alpha})`;
  const allowed = new Set(kindPalette(dir, kind)), outline = normHex(dir.palette.outline);
  // tiles repeat, so their frame border wraps around instead of being a silhouette edge
  const wraps = !!kind && TILE_KINDS.has(kind), wrapsX = wraps || (!!kind && LAYER_KINDS.has(kind));
  // view-models (P6d) sit on the bottom edge of the screen: they continue below the frame, so that border is no edge
  const offBottom = kind === 'viewmodel';
  const opaque = (g: Grid, x: number, y: number) => {
    if (offBottom && y >= g.h) y = g.h - 1;
    if (wrapsX) x = ((x % g.w) + g.w) % g.w;
    if (wraps) y = ((y % g.h) + g.h) % g.h;
    else if (wrapsX) y = Math.max(0, Math.min(g.h - 1, y)); // a layer's scenery runs on past its top and bottom
    if (!g.inb(x, y)) return false;
    const i = (y * g.w + x) * 4;
    return g.d[i + 3] > 0 && !isShadowPixel(g.d, i, shadowRGBA);
  };

  // palette: 0 off-palette pixels, colour count within perKindMax
  const colors = new Set<string>();
  let off = 0, partial = 0;
  for (const g of frames) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    if (!opaque(g, x, y)) continue;
    const c = g.get(x, y)!;
    colors.add(c);
    if (!allowed.has(c)) off++;
    if (g.alpha(x, y) < 255) partial++;
  }
  const max = kind ? dir.palette.perKindMax[kind] : undefined;
  if (off) add('palette', 'fail', `${off} off-palette pixels`);
  else if (max && colors.size > max) add('palette', 'fail', `${colors.size} colours > perKindMax.${kind} ${max}`);
  else add('palette', 'pass', `${colors.size} colours, all in ${kind && dir.palette.perKind[kind] ? `${kind} ramps` : 'direction ramps'}`);

  // scale
  if (!size) add('scale', 'skip', 'no expected size');
  else {
    const bad = frames.filter(g => g.w !== size[0] || g.h !== size[1]);
    add('scale', bad.length ? 'fail' : 'pass', bad.length ? `${bad.length} frames not ${size.join('x')}` : `${size.join('x')}`);
  }

  // aa: no partial alpha except the shadow colour
  add('aa', partial ? 'fail' : 'pass', partial ? `${partial} partial-alpha pixels` : 'no partial alpha');

  // line: silhouette edge pixels (next to transparent or shadow) in the outline colour / selout ramp ends
  const darkest = new Set(Object.values(dir.palette.ramps).map(r => normHex(r[r.length - 1])));
  let edge = 0, inked = 0;
  // tiles are judged as laid: a staggered iso diamond's corners are its neighbours (P6b), so it has no silhouette
  const laid = wraps ? frames.map(g => periodicPatch(g) ?? g) : frames;
  for (const g of laid) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    if (!opaque(g, x, y) || !N4.some(([dx, dy]) => !opaque(g, x + dx, y + dy))) continue;
    edge++;
    const c = g.get(x, y)!;
    if (c === outline || (dir.line.outer === 'selout' && darkest.has(c))) inked++;
  }
  const share = edge ? inked / edge : 0, pctS = `${(100 * share).toFixed(1)}% of ${edge} edge px`;
  if (input.blockout) add('line', 'skip', 'blockout: the outline comes with the drawing');
  else if (!edge) add('line', 'skip', wraps ? `${kind}: no silhouette once laid` : 'empty frames');
  else if (dir.line.outer === 'none') add('line', share <= th.lineNoneMax ? 'pass' : 'fail', `outline-coloured edge ${pctS} (want none)`);
  else add('line', share >= th.lineMin ? 'pass' : 'fail', `${dir.line.outer} edge ${pctS} (min ${100 * th.lineMin}%)`);

  // light: edges facing the light are not darker than edges facing away (sign test)
  // the line itself (outline colour, or selout's darkest ramp steps on the silhouette) is not lit or shaded surface
  const lx = Math.sign(dir.camera.light[0]), ly = Math.sign(dir.camera.light[1]);
  const isLine = (g: Grid, x: number, y: number) => {
    const c = g.get(x, y);
    if (c === outline) return true;
    return dir.line.outer === 'selout' && !!c && darkest.has(c) && N4.some(([dx, dy]) => !opaque(g, x + dx, y + dy));
  };
  let litSum = 0, litN = 0, shSum = 0, shN = 0;
  for (const g of frames) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    if (!opaque(g, x, y)) continue;
    if (isLine(g, x, y)) continue;
    const exposed = (dx: number, dy: number) => !opaque(g, x + dx, y + dy) || isLine(g, x + dx, y + dy);
    const lit = (!!lx && exposed(lx, 0)) || (!!ly && exposed(0, ly)), away = (!!lx && exposed(-lx, 0)) || (!!ly && exposed(0, -ly));
    if (lit === away) continue;
    const i = (y * g.w + x) * 4, L = luma(g.d[i], g.d[i + 1], g.d[i + 2]);
    if (lit) { litSum += L; litN++; } else { shSum += L; shN++; }
  }
  if (input.blockout) add('light', 'skip', 'blockout: flat pieces, no shading');
  else if (kind && EMISSIVE_KINDS.has(kind)) add('light', 'skip', `${kind}: emissive, no light direction`);
  else if (wraps) add('light', 'skip', `${kind}: ground plane, no silhouette lighting`);
  else if (wrapsX) add('light', 'skip', `${kind}: scenery layer, lit by its own depth`);
  else if (litN < 4 || shN < 4) add('light', 'skip', 'too few lit/shaded edge pixels');
  else {
    const dl = litSum / litN - shSum / shN;
    add('light', dl >= -th.lightTolerance ? 'pass' : 'fail', `lit − shaded edge luma ${dl.toFixed(1)}`);
  }

  // dither
  const checker = frames.reduce((n, g) => n + checkerWindows(g), 0);
  if (dir.shading.dither === 'none') add('dither', checker <= th.ditherMax ? 'pass' : 'fail', `${checker} checkerboard windows`);
  else add('dither', 'pass', `dither ${dir.shading.dither} allowed (${checker} windows)`);

  // source lint (R11)
  if (source === undefined) add('source', 'skip', 'no source');
  else {
    const hits = lintSource(source);
    add('source', hits.length ? 'fail' : 'pass', hits.length ? `colour literals: ${hits.slice(0, 3).join(' | ')}` : 'no colour literals');
  }

  // T2+ scene lint
  if (input.lint === undefined) add('lint', 'skip', 'no scene lint');
  else {
    const hard = input.lint.filter(m => /\((R4|R11)\)/.test(m));
    add('lint', hard.length ? 'fail' : input.lint.length ? 'flag' : 'pass', input.lint.length ? input.lint.slice(0, 3).join(' | ') : 'clean');
  }

  // features too thin to read at 1x (Phase 2): the direction's detail.minFeaturePx, until now only printed
  if (input.small !== undefined) {
    const n = input.dir.detail.minFeaturePx, xs = input.small;
    add('min-feature', xs.length ? 'flag' : 'pass', xs.length ? `${xs.length} shape${xs.length > 1 ? 's' : ''} under ${n} px at 1x (they will not read; drop or enlarge them): ${xs.slice(0, 4).join(', ')}${xs.length > 4 ? ', …' : ''}` : `every named shape is at least ${n} px`);
  }

  // real-world height (rev 9; 0.10.0: upright figures fail past `heightFail` when the project sets it, the rest flag)
  if (!input.height) add('height', 'skip', 'no real-world height in the brief');
  else if (kind && (TILE_KINDS.has(kind) || LAYER_KINDS.has(kind))) add('height', 'skip', `${kind}: ground plane or scenery`);
  else {
    const want = input.height.metres * input.height.pxPerMetre, got = drawnHeight(input.height.frames ?? frames.slice(0, 1)), dev = (got - want) / want;
    const h = input.height, fits = !size || want <= size[1];
    const figure = th.heightFail !== undefined && !!kind && FIGURE_KINDS.has(kind) && h.view !== 'fp' && !LOW_BODIES.has(h.body ?? ''), limit = figure ? th.heightFail! : th.heightTolerance;
    add('height', Math.abs(dev) <= limit ? 'pass' : figure ? 'fail' : 'flag',
      `${got} px drawn, ${want.toFixed(1)} px expected for ${input.height.metres} m (${dev >= 0 ? '+' : ''}${Math.round(dev * 100)} %, limit ±${Math.round(limit * 100)} %)${fits ? '' : `; the ${size![1]} px frame is too short for it`}`);
  }

  // tiles (P6b): seams across the wrap and visible repetition when tiled (flags; `periodic` designs skip them)
  if (kind && TILE_KINDS.has(kind)) {
    const patch = periodicPatch(input.autotile ? frames[(input.autotile === 'blob47' ? 47 : 16) - 1] ?? frames[0] : frames[0]);
    if (!patch) { add('seam', 'skip', 'not a full-bleed or staggered iso tile'); add('repetition', 'skip', 'not a full-bleed or staggered iso tile'); }
    else if (input.periodic) { add('seam', 'skip', 'periodic design'); add('repetition', 'skip', 'periodic design'); }
    else {
      const tile = input.autotile ? frames[(input.autotile === 'blob47' ? 47 : 16) - 1] ?? frames[0] : frames[0], rim = borderContrast(tile);
      const sm = seamMetric(patch), rm = repetitionMetric(patch), why = repetitionIssues(rm);
      if (rim > th.borderMax) why.push(`the tile's border draws the grid (its rim ${rim} luma off the inside)`);
      add('seam', sm.ratio <= th.seamMax ? 'pass' : 'flag', `wrap-edge step ${sm.ratio}× the interior's`);
      add('repetition', why.length ? 'flag' : 'pass', why.length ? why.join('; ') : `lowStd ${rm.lowStd}, ${rm.markBlobs} marks (weight ${rm.marks})`);
    }
  }

  // animation (P6c): frame QA, attack QA, solid fill (flags)
  if (input.anim) checks.push(...animChecks(input.anim, dir, kind));

  // anchor similarity (flag only)
  if (!anchors.length) add('anchors', 'skip', 'no anchors for this kind');
  else {
    const dmin = Math.min(...frames.flatMap(f => anchors.map(a => histogramDistance(f, a))));
    add('anchors', dmin <= th.anchorMax ? 'pass' : 'flag', `nearest anchor histogram distance ${dmin.toFixed(2)}`);
  }

  const metrics = measure(frames[0], { symAxis, palette: [...allowed], shadow: shadowStr });
  return { pass: checks.every(c => c.status !== 'fail'), checks, metrics };
}
