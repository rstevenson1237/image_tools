/**
 * Stage keys and stage checks (docs/STAGES.md §4, §5.3): what each stage of a version produced, as a short digest, and
 * the shape checks beside the conformance gate. The stages are views of the render, not files: the silhouette, the
 * colours, the anchors. A revision that redraws the decoration but keeps the silhouette keeps the same `shape` key.
 */
import type { Direction } from 'artgen-scene/direction.ts';
import { normHex } from 'artgen-primitives/lib/color.ts';
import { drawText, GLYPH_H, textWidth } from 'artgen-primitives/lib/font.ts';
import { Grid } from 'artgen-primitives/lib/grid.ts';
import type { StageId, StageKeys } from 'artgen-workflow/stages.ts';
import type { Check } from 'artgen-workflow/check.ts';
import { mirrorFacing, type Cell, type RenderResult } from '../render.ts';
import type { BriefEntry } from '../w2/briefs.ts';
import { briefContract } from '../w2/contract.ts';
import { defaultPlaceholder, groundY, isStanding, placeholderChecks, type Placeholder } from '../w2/placeholder.ts';

export interface StageCheck extends Check { stage: StageId }
export interface StageReport { keys: StageKeys; checks: StageCheck[] }

/** Digest of a canonical byte string: the hash `Grid.hash()` uses (cyrb53), its first 8 hex digits. */
class Digest {
  private h1 = 0xdeadbeef; private h2 = 0x41c6ce57;
  private byte(c: number): void { this.h1 = Math.imul(this.h1 ^ c, 2654435761); this.h2 = Math.imul(this.h2 ^ c, 1597334677); }
  str(s: string): this {
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); this.byte(c & 255); if (c > 255) this.byte(c >> 8); }
    this.byte(10);
    return this;
  }
  bytes(b: Uint8Array): this { for (let i = 0; i < b.length; i++) this.byte(b[i]); return this; }
  hex(): string {
    let { h1, h2 } = this;
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0').slice(0, 8);
  }
}

/** JSON with object keys sorted, so a digest does not depend on the order a file was written in. */
export function canonicalJson(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canonicalJson).join(',')}]`;
  if (x && typeof x === 'object') return `{${Object.entries(x as Record<string, unknown>).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  return JSON.stringify(x) ?? 'null';
}

const N4: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** The colours the outer line may have: the outline colour, and for `selout` the darkest step of every ramp; none when there is no line. */
function lineColours(dir: Direction): Set<string> {
  const line = new Set<string>();
  if (dir.line.outer !== 'none') {
    line.add(normHex(dir.palette.outline));
    if (dir.line.outer === 'selout') for (const r of Object.values(dir.palette.ramps)) if (r.length) line.add(normHex(r[r.length - 1]));
  }
  return line;
}

/**
 * The silhouette of one cell: opaque pixels (alpha 255; translucent shadows and glows are not shape), minus the
 * direction's outer line. The outer line is 1 px drawn outside the fill (`post.outline`, `post.selout`), so when
 * `line.outer` is not `none`, an opaque pixel that touches a non-opaque one (4-neighbours, inside the frame) and whose
 * colour is a line colour (the outline colour, or for `selout` also the darkest step of any ramp) is removed. A
 * palette-only or line-only restyle therefore keeps the mask. One byte per pixel, 1 = shape.
 */
export function shapeMask(g: Grid, dir: Direction): Uint8Array {
  const line = lineColours(dir);
  const { w, h } = g, m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (g.alpha(x, y) !== 255) continue;
    if (line.size && N4.some(([dx, dy]) => g.inb(x + dx, y + dy) && g.alpha(x + dx, y + dy) !== 255) && line.has(g.get(x, y)!)) continue;
    m[y * w + x] = 1;
  }
  return m;
}

const cellId = (c: Pick<Cell, 'state' | 'facing' | 'frame'>) => `${c.state}/${c.facing}/${c.frame}`;
const r2 = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

/**
 * The keys of a version's stages (§4.2). `placeholder`: the effective placeholder (the file, else the brief defaults);
 * `rotate`: the brief's rotate mode (R6d). Stages that do not apply to the render have no key.
 */
export function stageKeys(r: RenderResult, dir: Direction, o: { placeholder?: Placeholder; rotate?: string } = {}): StageKeys {
  const keys: StageKeys = {};
  if (o.placeholder) keys.placeholder = new Digest().str(canonicalJson(o.placeholder)).hex();
  const shape = new Digest().str(r.size.join('x')), look = new Digest(), anim = new Digest(), light = new Digest();
  let lit = false;
  for (const c of r.cells) {
    shape.str(cellId(c)).bytes(shapeMask(c.grid, dir));
    look.str(c.grid.hash());
    anim.str(cellId(c));
    for (const [k, [x, y]] of Object.entries(c.anchors ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) anim.str(`${k}=${r2(x)},${r2(y)}`);
    if (c.normal) { lit = true; light.str(c.normal.hash()); } else light.str('-');
  }
  keys.shape = shape.hex();
  keys.size = sizeKey(r, dir);
  const rig = rigKey(r);
  if (rig) keys.rig = rig;
  keys.decorate = look.hex();
  const decal = decalKey(r);
  if (decal) keys.decal = decal;
  if (lit) keys.lighting = light.str(dir.camera.light.map(r2).join(',')).hex();
  const rotate = o.rotate ?? r.brief.rotate;
  if (rotate) keys.rotation = new Digest().str(`${r.facings.join(',')}|${rotate}|${r.brief.rotateFrom ?? 'e'}`).hex();
  keys.animation = anim.str(canonicalJson({ ...briefContract(r.brief as BriefEntry, dir), anchors: [] })).hex();
  return keys;
}

// ---- the size stage (the blockout gate, docs/STAGES.md §14)

/** A detached piece counts when it has at least this share of the largest piece's pixels (a held blade's tip does not). */
export const PIECE_MIN_SHARE = 0.1;

/** Sizes (pixel counts) of the 8-connected pieces of a mask, largest first. */
export function maskPieces(m: Uint8Array, w: number, h: number): number[] {
  const seen = new Uint8Array(w * h), st: number[] = [], out: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || !m[i]) continue;
    let n = 0; seen[i] = 1; st.push(i);
    while (st.length) {
      const j = st.pop()!, x = j % w, y = (j - x) / w; n++;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, k = ny * w + nx;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && !seen[k] && m[k]) { seen[k] = 1; st.push(k); }
      }
    }
    out.push(n);
  }
  return out.sort((a, b) => b - a);
}

/** Pieces that count (`PIECE_MIN_SHARE` of the largest or more). */
export const bigPieces = (sizes: number[]): number => sizes.filter(s => s >= sizes[0] * PIECE_MIN_SHARE).length;

/** What the size gate approves, per drawn facing of the stand frame: height, width, lowest row and pieces of the silhouette; and the rig's bone lengths. */
export interface SizeMeasures { facings: Record<string, { h: number; w: number; low: number; pieces: number }>; rig?: { plan: string; lengths: Record<string, number> } }

function standCells(r: RenderResult): Cell[] {
  const st = r.cells.filter(c => c.state === r.states[0] && c.frame === 0 && !c.mirrored && !c.rotated);
  return st.length ? st : r.cells.slice(0, 1);
}

export function sizeMeasures(r: RenderResult, dir: Direction): SizeMeasures {
  const [w, h] = r.size, facings: SizeMeasures['facings'] = {};
  for (const c of standCells(r)) {
    const m = shapeMask(c.grid, dir);
    let x0 = w, x1 = -1, y0 = h, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    facings[c.facing] = x1 < 0 ? { h: 0, w: 0, low: -1, pieces: 0 } : { h: y1 - y0 + 1, w: x1 - x0 + 1, low: y1, pieces: bigPieces(maskPieces(m, w, h)) };
  }
  const g = r.rigs && Object.values(r.rigs)[0]?.[0];
  return { facings, ...(g && { rig: { plan: g.plan, lengths: Object.fromEntries(Object.keys(g.lengths).sort().map(b => [b, Math.round(g.lengths[b])])) } }) };
}

/**
 * The size key: the measures written out (not a digest), so the gate can compare an approved key with a later one
 * within a tolerance (`sizeMatches`). `s1;se:24x14@31p1;ne:23x14@31p1;rig=quadruped:arm_up=5,…`.
 */
export function sizeKey(r: RenderResult, dir: Direction): string {
  const m = sizeMeasures(r, dir);
  const f = Object.entries(m.facings).map(([k, v]) => `${k}:${v.h}x${v.w}@${v.low}p${v.pieces}`);
  return ['s1', ...f, ...(m.rig ? [`rig=${m.rig.plan}:${Object.entries(m.rig.lengths).map(([b, n]) => `${b}=${n}`).join(',')}`] : [])].join(';');
}

export function parseSizeKey(key: string): SizeMeasures | undefined {
  const parts = key.split(';');
  if (parts[0] !== 's1') return undefined;
  const out: SizeMeasures = { facings: {} };
  for (const p of parts.slice(1)) {
    if (p.startsWith('rig=')) {
      const [plan, ls = ''] = p.slice(4).split(':');
      out.rig = { plan, lengths: Object.fromEntries(ls.split(',').filter(Boolean).map(x => { const [b, n] = x.split('='); return [b, +n]; })) };
      continue;
    }
    const m = p.match(/^([a-z]+):(\d+)x(\d+)@(-?\d+)p(\d+)$/);
    if (!m) return undefined;
    out.facings[m[1]] = { h: +m[2], w: +m[3], low: +m[4], pieces: +m[5] };
  }
  return out;
}

/**
 * Does `key` still hold what the user approved in `approved`? Same facings and pieces, the same rig plan with every bone
 * within 1 px, the lowest row within 1 px, the height within 10 % (at least 2 px) and the width within 25 % (at least
 * 3 px: held gear and a cloak widen a figure without changing its size). A non-size key compares as text.
 */
export function sizeMatches(approved: string, key: string): boolean {
  const a = parseSizeKey(approved), b = parseSizeKey(key);
  if (!a || !b) return approved === key;
  const fa = Object.keys(a.facings), fb = Object.keys(b.facings);
  if (fa.length !== fb.length || fa.some(f => !b.facings[f])) return false;
  for (const f of fa) {
    const x = a.facings[f], y = b.facings[f];
    if (x.pieces !== y.pieces || Math.abs(x.low - y.low) > 1) return false;
    if (Math.abs(x.h - y.h) > Math.max(2, 0.1 * x.h) || Math.abs(x.w - y.w) > Math.max(3, 0.25 * x.w)) return false;
  }
  if (!a.rig !== !b.rig) return false;
  if (a.rig && b.rig) {
    if (a.rig.plan !== b.rig.plan) return false;
    const bones = new Set([...Object.keys(a.rig.lengths), ...Object.keys(b.rig.lengths)]);
    for (const k of bones) if (Math.abs((a.rig.lengths[k] ?? -99) - (b.rig.lengths[k] ?? 99)) > 1) return false;
  }
  return true;
}

/** The rig stage key (§4.2): plan, bone names and rig-space lengths (0.01 px) of every distinct rig the cells report, in render order; absent when no cell is rigged. */
function rigKey(r: RenderResult): string | undefined {
  if (!r.rigs) return undefined;
  const seen = new Set<string>(), d = new Digest();
  for (const c of r.cells) for (const g of r.rigs[cellId(c)] ?? []) {
    const s = `${g.plan}|${Object.keys(g.lengths).sort().map(b => `${b}=${r2(g.lengths[b])}`).join(',')}`;
    if (!seen.has(s)) { seen.add(s); d.str(s); }
  }
  return seen.size ? d.hex() : undefined;
}

/** The decal stage key (§4.2): each cell's decal masks by name, names sorted; absent when no cell has a decal. */
function decalKey(r: RenderResult): string | undefined {
  const d = new Digest();
  let any = false;
  for (const c of r.cells) {
    d.str(cellId(c));
    for (const k of Object.keys(c.decals ?? {}).sort()) { any = true; d.str(k).bytes(c.decals![k]); }
  }
  return any ? d.hex() : undefined;
}

// ---- decal check (§7.1)

/**
 * `decal-inside`: per decal and cell, a shape with no pixels in the frame is skipped; a decal with none on its part
 * fails ("decal emblem landed on nothing in s/0"); one with under half of its pixels on the part flags (mostly off it).
 * Assets without decals have no `decal-inside` entry, so their stage report stays as it was.
 */
export function decalChecks(r: RenderResult): StageCheck[] {
  const c = (status: Check['status'], detail: string): StageCheck => ({ id: 'decal-inside', status, detail, stage: 'decal' });
  const nothing: string[] = [], mostly: string[] = [];
  let n = 0, seen = false;
  for (const cell of r.cells) for (const [name, { inside, total }] of Object.entries(cell.decalStats ?? {})) {
    seen = true;
    if (!total) continue;
    n++;
    if (!inside) nothing.push(`decal ${name} landed on nothing in ${cellId(cell)}`);
    else if (inside / total < 0.5) mostly.push(`decal ${name} is mostly off its part in ${cellId(cell)} (${inside} of ${total} px)`);
  }
  if (!seen) return [];
  const list = (a: string[]) => `${a.slice(0, 3).join('; ')}${a.length > 3 ? `; +${a.length - 3} more` : ''}`;
  if (nothing.length) return [c('fail', list(nothing))];
  if (mostly.length) return [c('flag', list(mostly))];
  return [c(n ? 'pass' : 'skip', n ? `${n} decal placement${n > 1 ? 's' : ''} land on their part` : 'no decal has pixels inside the frame')];
}

// ---- rig check (§6.2)

/** The most a bone's rig-space length may differ between cells, px. */
export const RIG_LENGTH_TOL = 0.5;

/**
 * `rig-lengths`: for each rig (the n-th body rig a cell builds) and bone, the largest minus the smallest length over all cells
 * is at most 0.5 px. A template that recomputes its proportions per frame or facing makes limbs stretch between cells; this
 * names the bone, the two lengths and the cells. Assets with no rig have no `rig-lengths` entry (the design says `skip`; a skip row would change every recorded stage report).
 */
export function rigChecks(r: RenderResult): StageCheck[] {
  const c = (status: Check['status'], detail: string): StageCheck => ({ id: 'rig-lengths', status, detail, stage: 'rig' });
  if (!r.rigs) return []; // no rig, no check: an unrigged asset's stage report stays as it was
  const lo = new Map<string, [number, string]>(), hi = new Map<string, [number, string]>();
  let n = 0;
  for (const cell of r.cells) for (const [i, g] of (r.rigs[cellId(cell)] ?? []).entries()) for (const [b, v] of Object.entries(g.lengths)) {
    const k = `${i}:${g.plan}:${b}`, id = cellId(cell);
    if (!lo.has(k) || v < lo.get(k)![0]) lo.set(k, [v, id]);
    if (!hi.has(k) || v > hi.get(k)![0]) hi.set(k, [v, id]);
    n++;
  }
  const bad = [...lo.keys()].map(k => ({ k, d: hi.get(k)![0] - lo.get(k)![0] })).filter(x => x.d > RIG_LENGTH_TOL).sort((a, b) => b.d - a.d);
  if (!bad.length) return [c('pass', `${lo.size} bone lengths the same in every cell (within ${RIG_LENGTH_TOL} px)`)];
  const w = bad[0].k.split(':'), [a, ia] = lo.get(bad[0].k)!, [b, ib] = hi.get(bad[0].k)!;
  return [c('fail', `${w[1]} bone ${w[2]} is ${r2(a)} px in ${ia} and ${r2(b)} px in ${ib}${bad.length > 1 ? ` (and ${bad.length - 1} more bone${bad.length > 2 ? 's' : ''})` : ''}: build the rig once per cell from fixed proportions`)];
}

// ---- rotation checks (§8.2)

/** Most of the source's opaque pixels a turn may push out of the frame (fail above), and the area change that flags. */
export const ROTATION_CLIP_MAX = 0.02;
export const ROTATION_AREA_MAX = 0.1;

const countOpaque = (g: Grid): number => { let n = 0; for (let i = 3; i < g.d.length; i += 4) if (g.d[i]) n++; return n; };
/** 8-connected pieces of non-transparent pixels. */
function pieceCount(g: Grid): number {
  const { w, h } = g, seen = new Uint8Array(w * h), st: number[] = [];
  let n = 0;
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || !g.d[i * 4 + 3]) continue;
    n++; seen[i] = 1; st.push(i);
    while (st.length) {
      const j = st.pop()!, x = j % w, y = (j - x) / w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, k = ny * w + nx;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && !seen[k] && g.d[k * 4 + 3]) { seen[k] = 1; st.push(k); }
      }
    }
  }
  return n;
}
/** Opaque pixels of `g` whose centre lands outside the frame when turned `deg` about the frame centre. */
function lostToEdge(g: Grid, deg: number): number {
  const rad = (deg * Math.PI) / 180, c = Math.cos(rad), s = Math.sin(rad), px = (g.w - 1) / 2, py = (g.h - 1) / 2, e = 1e-9;
  let n = 0;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    if (!g.d[(y * g.w + x) * 4 + 3]) continue;
    const dx = x - px, dy = y - py, u = px + c * dx - s * dy, v = py + s * dx + c * dy;
    if (u < -0.5 + e || v < -0.5 + e || u > g.w - 0.5 - e || v > g.h - 0.5 - e) n++;
  }
  return n;
}

/**
 * The checks of a rotated asset (`brief.rotate`, stage `rotation`), each cell made by RotSprite against the cell it was
 * turned from. `rotation-clip`: opaque pixels pushed out of the frame, over 2 % of the source's → fail (make the frame
 * larger). `rotation-area`: the opaque count more than 10 % from the source's → flag. `rotation-pieces`: more 8-connected
 * pieces than the source → flag (a thin part broke apart). The worst cell is named. Assets that are not rotated have no
 * entries, so their stage report stays as it was.
 */
export function rotationChecks(r: RenderResult): StageCheck[] {
  if (!r.brief.rotate) return [];
  const src = new Map<string, Cell>(r.cells.filter(c => !c.rotated).map(c => [`${c.state}/${c.facing}/${c.frame}`, c]));
  let clip = { v: 0, id: '' }, area = { v: 0, id: '' }, pieces = { v: 0, id: '', from: 0 }, n = 0, empty = 0;
  for (const c of r.cells) {
    const from = c.rotated && src.get(`${c.state}/${c.rotated.from}/${c.frame}`);
    if (!from || !c.rotated) continue;
    const a = countOpaque(from.grid);
    if (!a) { empty++; continue; }
    n++;
    const lost = lostToEdge(from.grid, c.rotated.deg) / a, change = Math.abs(countOpaque(c.grid) - a) / a, p = pieceCount(c.grid), p0 = pieceCount(from.grid);
    if (lost > clip.v) clip = { v: lost, id: cellId(c) };
    if (change > area.v) area = { v: change, id: cellId(c) };
    if (p - p0 > pieces.v) pieces = { v: p - p0, id: cellId(c), from: p0 };
  }
  const mk = (id: string, status: Check['status'], detail: string): StageCheck => ({ id, status, detail, stage: 'rotation' });
  const pc = (v: number) => `${(v * 100).toFixed(1)} %`;
  if (!n) return ['rotation-clip', 'rotation-area', 'rotation-pieces'].map(id => mk(id, 'skip', empty ? 'the drawn facing is empty' : 'no rotated facing'));
  return [
    clip.v > ROTATION_CLIP_MAX
      ? mk('rotation-clip', 'fail', `${pc(clip.v)} of the drawn facing's pixels leave the frame in ${clip.id} (limit ${pc(ROTATION_CLIP_MAX)}): make the frame larger or draw the part nearer the centre`)
      : mk('rotation-clip', 'pass', `at most ${pc(clip.v)} of the pixels leave the frame (limit ${pc(ROTATION_CLIP_MAX)})`),
    area.v > ROTATION_AREA_MAX
      ? mk('rotation-area', 'flag', `the opaque area of ${area.id} is ${pc(area.v)} from the drawn facing's (limit ${pc(ROTATION_AREA_MAX)})`)
      : mk('rotation-area', 'pass', `the opaque area stays within ${pc(area.v)} of the drawn facing's`),
    pieces.v > 0
      ? mk('rotation-pieces', 'flag', `${pieces.id} has ${pieces.v} more piece${pieces.v > 1 ? 's' : ''} than the drawn facing (${pieces.from}): a thin part broke apart`)
      : mk('rotation-pieces', 'pass', 'no rotated facing has more pieces than the drawn one'),
  ];
}

// ---- frame edge (#117)

/** Kinds that may reach the frame's border: those that repeat or fill it, and effects, which fade out over it. */
const REACHES_EDGE = new Set(['tile', 'tileset', 'texture', 'layer', 'effect']);

/**
 * `frame-edge`: drawing on the frame's top, left or right border that is not its outer line, so the sprite was probably cut off there
 * (shapes past the frame are clipped without a message). It only flags, since a shape may end exactly at the border. An outer line on
 * the border is a complete shape, and the bottom row is where figures stand and view models run on. An asset clear of the border has
 * no entry, so its stage report stays as it was.
 */
export function frameEdgeChecks(r: RenderResult, dir: Direction): StageCheck[] {
  if (REACHES_EDGE.has(r.brief.kind)) return [];
  const line = r.blockout ? new Set<string>() : lineColours(dir); // a blockout has no line yet
  const hits: { id: string; side: string; px: number }[] = [];
  for (const c of r.cells) {
    const g = c.grid, px: Record<string, number> = { top: 0, left: 0, right: 0 };
    const cut = (x: number, y: number) => g.alpha(x, y) === 255 && !line.has(g.get(x, y)!);
    for (let x = 0; x < g.w; x++) if (cut(x, 0)) px.top++;
    for (let y = 0; y < g.h - 1; y++) { if (cut(0, y)) px.left++; if (cut(g.w - 1, y)) px.right++; }
    const sides = Object.keys(px).filter(k => px[k]).sort((a, b) => px[b] - px[a]);
    if (sides.length) hits.push({ id: cellId(c), side: sides.join(' and '), px: sides.reduce((n, k) => n + px[k], 0) });
  }
  if (!hits.length) return [];
  const worst = [...hits].sort((a, b) => b.px - a.px), more = hits.length - 3;
  return [{
    id: 'frame-edge', status: 'flag', stage: 'shape',
    detail: `${worst.slice(0, 3).map(x => `${x.id} meets the ${x.side} edge${x.side.includes(' ') ? 's' : ''} (${x.px} px)`).join('; ')}${more > 0 ? `; +${more} more` : ''}: probably cut off there, so draw it smaller or nearer the centre, or make the frame larger`,
  }];
}

// ---- shape checks (§5.3)

/**
 * Compactness 4π·area / perimeter² of the shape (perimeter = pixel edges that touch a non-shape pixel or the frame
 * edge). Pixel edges make a disc 0.62 and a square 0.79; a blob has no waist, limb or head to read. Calibrated on the
 * stand frames of the 25 non-tile approved example finals and 6 bench assets that are not full-frame tiles: 0.05–0.66 (a barrel is
 * the highest), median 0.37. The threshold sits above the highest of them, so it flags solid squares and fat rounded boxes,
 * not figures; tiles and layers fill their frame on purpose and skip the check.
 */
export const SHAPE_READ_MAX = 0.7;

export function compactness(m: Uint8Array, w: number, h: number): number {
  let area = 0, perim = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!m[y * w + x]) continue;
    area++;
    for (const [dx, dy] of N4) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h || !m[ny * w + nx]) perim++; }
  }
  return perim ? (4 * Math.PI * area) / (perim * perim) : 0;
}

/** Rows (top, bottom) the shape covers, or null when empty. */
function rows(m: Uint8Array, w: number, h: number): [number, number] | null {
  let top = -1, bottom = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x]) { if (top < 0) top = y; bottom = y; break; }
  return top < 0 ? null : [top, bottom];
}

function iou(a: Uint8Array, b: Uint8Array): number {
  let i = 0, u = 0;
  for (let k = 0; k < a.length; k++) { if (a[k] && b[k]) i++; if (a[k] || b[k]) u++; }
  return u ? i / u : 1;
}

/** Shape checks of a render (§5.3): measured on the stand frames (the first state of the first facing) unless said otherwise. */
export function shapeChecks(r: RenderResult, dir: Direction, o: { brief: BriefEntry; placeholder?: Placeholder }): StageCheck[] {
  const [w, h] = r.size, c = (id: string, status: Check['status'], detail: string): StageCheck => ({ id, status, detail, stage: 'shape' });
  const masks = new Map<Cell, Uint8Array>(r.cells.map(x => [x, shapeMask(x.grid, dir)]));
  const out: StageCheck[] = [];
  const empty = r.cells.filter(x => !masks.get(x)!.some(Boolean));
  out.push(empty.length ? c('shape-empty', 'fail', `${empty.length} cell${empty.length > 1 ? 's' : ''} with no shape: ${empty.slice(0, 3).map(cellId).join(', ')}`) : c('shape-empty', 'pass', 'every cell has a shape'));
  const stand = r.cells.filter(x => x.state === r.states[0] && x.facing === r.facings[0]), cells0 = stand.length ? stand : r.cells.slice(0, 1);
  const ph = o.placeholder ?? safeDefault(o.brief, dir);
  // pivot and box measure a figure standing on its pivot: bottom-anchored views only (top-down anchors are the frame centre)
  const standing = isStanding(o.brief) && !!ph && ph.pivot[1] >= h * 0.6, flyer = o.brief.body === 'flyer', firm = !!o.placeholder || !!o.brief.height;
  if (!standing) {
    out.push(c('shape-pivot', 'skip', isStanding(o.brief) ? 'the pivot is the frame centre (top-down)' : 'not a standing kind'), c('shape-box', 'skip', isStanding(o.brief) ? 'the pivot is the frame centre (top-down)' : 'not a standing kind'));
  } else {
    const ground = groundY(ph!.pivot, r.size), spans = cells0.map(x => rows(masks.get(x)!, w, h)).filter((x): x is [number, number] => !!x);
    if (!spans.length) out.push(c('shape-pivot', 'skip', 'no shape'), c('shape-box', 'skip', 'no shape'));
    else {
      const low = Math.max(...spans.map(s => s[1])), d = Math.abs(low - ground);
      out.push(flyer ? c('shape-pivot', 'skip', 'flyers hover above the pivot')
        // fails only against a placeholder file (a pivot the user saw): 5 approved example finals stand 3+ px above the default anchor row
        : c('shape-pivot', d > 2 && o.placeholder ? 'fail' : d >= 2 ? 'flag' : 'pass', `lowest shape row ${low}, pivot row ${ground}${d > 2 && !o.placeholder ? ' (default pivot: write placeholder.json to make this firm)' : ''}`));
      const hs = Math.max(...spans.map(s => s[1] - s[0] + 1)), hb = ph!.body.h, dev = Math.abs(hs - hb) / hb;
      // against the brief's height or a placeholder the user saw the shape may fail; against the default guess (0.88 of the frame) it only flags
      out.push(c('shape-box', dev > 0.3 ? (firm ? 'fail' : 'flag') : dev > 0.15 ? 'flag' : 'pass', `shape ${hs} px tall, placeholder body ${hb} px (${dev >= 0.005 ? `${hs >= hb ? '+' : '-'}${Math.round(dev * 100)}%` : 'same'})`));
    }
  }
  const comp = cells0.map(x => compactness(masks.get(x)!, w, h)).filter(v => v > 0);
  out.push(!comp.length || FILLS.has(o.brief.kind) ? c('shape-read', 'skip', FILLS.has(o.brief.kind) ? 'fills its frame on purpose' : 'no shape')
    : c('shape-read', Math.max(...comp) > SHAPE_READ_MAX ? 'flag' : 'pass', `compactness ${Math.max(...comp).toFixed(2)} (a blob reads above ${SHAPE_READ_MAX})`));
  // a part cut loose from the body (the gate caught a leg detached in 8 of 40 cells of one approved shape): fail
  if (FILLS.has(o.brief.kind) || o.brief.kind === 'effect') out.push(c('shape-connected', 'skip', o.brief.kind === 'effect' ? 'effects are often in pieces' : 'fills its frame on purpose'));
  else {
    const allow = Math.max(1, Math.floor(o.brief.pieces ?? 1));
    const loose = r.cells.filter(x => !x.mirrored).map(x => ({ x, n: bigPieces(maskPieces(masks.get(x)!, w, h)) })).filter(p => p.n > allow);
    out.push(loose.length
      ? c('shape-connected', 'fail', `${loose.length} cell${loose.length > 1 ? 's' : ''} in ${Math.max(...loose.map(p => p.n))} pieces (allowed ${allow}): ${loose.slice(0, 3).map(p => cellId(p.x)).join(', ')} — join the part to the body, or set the brief's pieces`)
      : c('shape-connected', 'pass', allow > 1 ? `at most ${allow} pieces, as the brief allows` : 'one piece in every cell'));
  }
  if (r.facings.length < 2) out.push(c('shape-facings', 'skip', 'one facing'));
  else {
    const first = new Map<string, Uint8Array>();
    for (const x of r.cells) if (x.state === r.states[0] && x.frame === 0 && !first.has(x.facing)) first.set(x.facing, masks.get(x)!);
    const same: string[] = [];
    for (const [i, a] of r.facings.entries()) for (const b of r.facings.slice(i + 1)) {
      const ma = first.get(a), mb = first.get(b);
      if (!ma || !mb || mirrorFacing(a) === b) continue;
      if (iou(ma, mb) >= 0.97 && ma.some(Boolean)) same.push(`${a}/${b}`);
    }
    out.push(same.length ? c('shape-facings', 'flag', `${same.slice(0, 4).join(', ')}${same.length > 4 ? ` +${same.length - 4}` : ''}: not mirrors, yet the silhouettes match (they read the same)`) : c('shape-facings', 'pass', 'every facing has its own silhouette'));
  }
  return out;
}

const FILLS = new Set(['tile', 'tileset', 'texture', 'layer']);

function safeDefault(brief: BriefEntry, dir: Direction): Placeholder | undefined {
  try { return defaultPlaceholder(brief, dir); } catch { return undefined; }
}

/** Keys and checks of a render. Placeholder checks run when a placeholder is given (the file); the shape checks measure against it, else the defaults. */
export function stageReport(r: RenderResult, dir: Direction, o: { brief: BriefEntry; placeholder?: Placeholder; rotate?: string }): StageReport {
  const ph = o.placeholder ?? safeDefault(o.brief, dir);
  return {
    keys: stageKeys(r, dir, { placeholder: ph, rotate: o.rotate }),
    checks: [...(o.placeholder ? placeholderChecks(o.placeholder, o.brief, dir) : []), ...shapeChecks(r, dir, { brief: o.brief, placeholder: ph }), ...rigChecks(r), ...decalChecks(r), ...rotationChecks(r), ...frameEdgeChecks(r, dir)],
  };
}

/** `shape-read:flag` for every failing or flagged check (the score entry's `stageChecks`). */
export const stageCheckLabels = (checks: StageCheck[]): string[] => checks.filter(x => x.status === 'fail' || x.status === 'flag').map(x => `${x.id}:${x.status}`);

/** Key of a placeholder (§4.2): the digest of its canonical JSON. */
export const placeholderKey = (ph: Placeholder): string => new Digest().str(canonicalJson(ph)).hex();

// ---- the shape sheet (§5.3)

const SHAPE_BG = '#c8c8c8', SHAPE_INK = '#23232b', GUIDE = '#e0407a', SHEET_BG = '#16161c', SHEET_FG = '#dddddd';

/**
 * The shape sheet of a render: for the first state, each drawn facing's shape in one flat dark colour on the light review
 * background, at 1× and at 3× (with the placeholder body box and pivot as 1 px guides in the accent colour), and the stage
 * checks as text under it. Far smaller than the full review sheet: no colour, no earlier versions, no context panels.
 */
export function shapeSheet(r: RenderResult, dir: Direction, o: { title: string; placeholder?: Placeholder; checks: StageCheck[]; maxEdge?: number }): Grid {
  const [w, h] = r.size, PAD = 12, TXT = 2, LAB = GLYPH_H * TXT + 6, K = 3, maxW = Math.min(o.maxEdge ?? 1568, 960);
  const drawn = r.facings.filter(f => r.cells.some(c => c.state === r.states[0] && c.facing === f && c.frame === 0 && !c.mirrored));
  const cells = drawn.map(f => r.cells.find(c => c.state === r.states[0] && c.facing === f && c.frame === 0)!);
  const maskGrid = (c: Cell): Grid => {
    const m = shapeMask(c.grid, dir), g = new Grid(w, h);
    g.fill(0, 0, w, h, SHAPE_BG);
    for (let i = 0; i < m.length; i++) if (m[i]) g.set(i % w, (i / w) | 0, SHAPE_INK);
    return g;
  };
  const colW = w + PAD + w * K + PAD * 2, perRow = Math.max(1, Math.floor((maxW - PAD) / colW)), nRows = Math.ceil(cells.length / perRow), rowH = LAB + h * K + PAD;
  const lines = o.checks.map(c => `${c.id} ${c.status.toUpperCase()} ${c.detail}`);
  const W = Math.max(PAD * 2 + textWidth(o.title, TXT), PAD + Math.min(perRow, cells.length) * colW, ...lines.map(l => Math.min(PAD * 2 + textWidth(l, TXT), maxW)));
  const H = PAD + LAB + nRows * rowH + (lines.length ? lines.length * LAB + PAD : 0);
  const g = new Grid(W, H).fill(0, 0, W, H, SHEET_BG);
  drawText(g, PAD, PAD, o.title, '#ffffff', TXT);
  cells.forEach((c, i) => {
    const x = PAD + (i % perRow) * colW, top = PAD + LAB + Math.floor(i / perRow) * rowH, y = top + LAB, base = maskGrid(c), big = base.scale(K);
    if (o.placeholder) {
      const b = o.placeholder.body, [px, py] = o.placeholder.pivot;
      for (let t = 0; t < b.w * K; t++) { big.set(b.x * K + t, b.y * K, GUIDE); big.set(b.x * K + t, (b.y + b.h) * K - 1, GUIDE); }
      for (let t = 0; t < b.h * K; t++) { big.set(b.x * K, b.y * K + t, GUIDE); big.set((b.x + b.w) * K - 1, b.y * K + t, GUIDE); }
      for (let t = -4; t <= 4; t++) { big.set(px * K + 1 + t, py * K + 1, GUIDE); big.set(px * K + 1, py * K + 1 + t, GUIDE); }
    }
    drawText(g, x, top, `${r.states[0]}/${c.facing}`, SHEET_FG, TXT);
    g.blit(base, x, y); g.blit(big, x + w + PAD, y);
  });
  let ty = PAD + LAB + nRows * rowH;
  for (const [i, l] of lines.entries()) { drawText(g, PAD, ty + 2, l, o.checks[i].status === 'fail' ? '#ff6b6b' : o.checks[i].status === 'flag' ? '#ffc857' : SHEET_FG, TXT); ty += LAB; }
  return g;
}
