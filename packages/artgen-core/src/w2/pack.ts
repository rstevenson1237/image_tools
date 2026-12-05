/**
 * Export (SPEC §5.4, §12.1, D16): MaxRects atlas packer, `pack.json` (artgen's own manifest), Aseprite-compatible
 * JSON (array form, one per atlas) and the generated `assets.ts` with typed ids. Pure: the CLI renders the frames
 * and writes the files.
 */
import type { Cell, RenderResult } from '../render.ts';
import { Grid } from 'artgen-primitives/lib/grid.ts';
import { fitNormalMap } from 'artgen-primitives/lib/normals.ts';
import type { Direction, Size, View } from 'artgen-scene/direction.ts';
import type { BriefEntry } from './briefs.ts';

/**
 * Playback of one state. `frames` counts logical frames (the animation contract); `durations` (ms per logical frame)
 * is present only when the brief sets it and overrides `fps`; `sub` (P6c) is the number of display-only smoothing
 * sub-frames per logical frame — the asset's `frames` entries then index displayed frames (logical × sub + sub-frame).
 */
export interface PackStateDef { frames: number; fps: number; loop: boolean; durations?: number[]; sub?: number }

export interface Rect { x: number; y: number; w: number; h: number }
export interface Placed extends Rect { id: number; bin: number }

/** MaxRects bin packer (best short side fit, free-rect split + prune). Returns placements over one or more bins. */
export function packRects(sizes: { w: number; h: number }[], opts: { maxSize?: number; padding?: number } = {}): { placed: Placed[]; bins: Size[] } {
  const max = opts.maxSize ?? 2048, pad = opts.padding ?? 1;
  const order = sizes.map((s, id) => ({ ...s, id })).sort((a, b) => b.h - a.h || b.w - a.w || a.id - b.id);
  for (const s of order) if (s.w > max || s.h > max) throw new Error(`frame ${s.w}x${s.h} is larger than the max atlas size ${max}`);
  const tryPack = (items: typeof order, W: number, H: number) => {
    let free: Rect[] = [{ x: 0, y: 0, w: W + pad, h: H + pad }];
    const out: Placed[] = [], rest: typeof order = [];
    for (const it of items) {
      const w = it.w + pad, h = it.h + pad;
      let best: Rect | null = null, bs = Infinity, bl = Infinity;
      for (const f of free) if (f.w >= w && f.h >= h) {
        const s = Math.min(f.w - w, f.h - h), l = Math.max(f.w - w, f.h - h);
        if (s < bs || (s === bs && l < bl)) { best = f; bs = s; bl = l; }
      }
      if (!best) { rest.push(it); continue; }
      const r = { x: best.x, y: best.y, w, h };
      out.push({ id: it.id, bin: 0, x: r.x, y: r.y, w: it.w, h: it.h });
      const next: Rect[] = [];
      for (const f of free) {
        if (r.x >= f.x + f.w || r.x + r.w <= f.x || r.y >= f.y + f.h || r.y + r.h <= f.y) { next.push(f); continue; }
        if (r.x > f.x) next.push({ x: f.x, y: f.y, w: r.x - f.x, h: f.h });
        if (r.x + r.w < f.x + f.w) next.push({ x: r.x + r.w, y: f.y, w: f.x + f.w - r.x - r.w, h: f.h });
        if (r.y > f.y) next.push({ x: f.x, y: f.y, w: f.w, h: r.y - f.y });
        if (r.y + r.h < f.y + f.h) next.push({ x: f.x, y: r.y + r.h, w: f.w, h: f.y + f.h - r.y - r.h });
      }
      free = next.filter((a, i) => !next.some((b, j) => j !== i && a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h && (j < i || a.w !== b.w || a.h !== b.h || a.x !== b.x || a.y !== b.y)));
    }
    return { out, rest };
  };
  const placed: Placed[] = [], bins: Size[] = [];
  let todo = order;
  while (todo.length) {
    const area = todo.reduce((n, s) => n + (s.w + pad) * (s.h + pad), 0);
    let done = false;
    // smallest power-of-two atlas (square, or twice as wide) that takes everything left; else fill a max-size bin
    for (let side = 16; side <= max && !done; side *= 2) for (const [W, H] of [[side, side / 2], [side, side]] as Size[]) {
      if (W * H < area || H < 1) continue;
      const r = tryPack(todo, W, H);
      if (!r.rest.length) { const b = bins.length; placed.push(...r.out.map(p => ({ ...p, bin: b }))); bins.push(fitBin(r.out, W, H)); todo = []; done = true; break; }
    }
    if (done) break;
    const r = tryPack(todo, max, max), b = bins.length;
    if (!r.out.length) throw new Error('packRects: nothing fits');
    placed.push(...r.out.map(p => ({ ...p, bin: b }))); bins.push([max, max]); todo = r.rest;
  }
  return { placed: placed.sort((a, b) => a.id - b.id), bins };
}

/** Keep power-of-two sides but drop empty halves. */
function fitBin(out: Placed[], W: number, H: number): Size {
  const uw = Math.max(1, ...out.map(p => p.x + p.w)), uh = Math.max(1, ...out.map(p => p.y + p.h));
  let w = W, h = H;
  while (w / 2 >= uw && w > 16) w /= 2;
  while (h / 2 >= uh && h > 16) h /= 2;
  return [w, h];
}

/** One asset ready to pack: its render(s) per variant and brief. */
export interface PackInput {
  brief: BriefEntry;
  view: View;
  /** Render per param variant (index 0 = defaults). */
  renders: RenderResult[];
  /** Version exported (`finish.v2`) and its source hash, recorded in the manifest. */
  version: string;
  sourceHash: string;
  draft?: boolean;
  /** Exported from the placeholder (`export --placeholders`): `version` is `placeholder`, `sourceHash` the placeholder key. */
  placeholder?: boolean;
}

export interface PackAsset {
  kind: string;
  view: View;
  size: Size;
  anchor: [number, number];
  directions: number;
  facings: string[];
  states: Record<string, PackStateDef>;
  /** [atlas, x, y, w, h, facing index, state, frame, variant] */
  frames: [number, number, number, number, number, number, string, number, number][];
  /**
   * Named points per frame (the asset module's `anchors`: hand, head, weapon tip…), in frame pixels, one entry per
   * `frames` entry (null where that frame doesn't have the anchor). Effects and held props attach here, so they stay
   * in the hand when the animation is redrawn. Absent when the asset exports no anchors.
   */
  anchors?: Record<string, ([number, number] | null)[]>;
  variants: string[];
  swaps?: Record<string, Record<string, string>>;
  version: string;
  sourceHash: string;
  tile?: number;
  /** Autotile layout of a tileset's frames (P6b): frame i of the first state is canonical tile i. */
  autotile?: 'wang16' | 'blob47';
  /** The asset has a real normal map (P6a): its frames in the `normals` atlases carry lighting normals. */
  normals?: true;
  /** Effects (P6c): `add` = draw with additive blending (the runtime calls the adapter's `setBlend`). */
  blend?: 'add';
  draft?: true;
  /** A stand-in exported before the asset has art (`export --placeholders`); the real export replaces it. */
  placeholder?: true;
}

export interface PackManifest {
  format: 1;
  pack: string;
  generator: string;
  direction: { id: string; version: number };
  /** Runtime version the pack is exported for (`artgen-runtime`'s RUNTIME_VERSION); a runtime with another major refuses it. */
  runtime: string | null;
  atlases: string[];
  /**
   * Normal-map atlases (P6a), same layout as `atlases` (`<pack>-0.n.png`): RGB = normal, OpenGL convention. Present when
   * any asset in the pack has normals; assets without one get viewer-facing normals there.
   */
  normals?: string[];
  assets: Record<string, PackAsset>;
  /** Assets exported before approval (`--include-drafts`, D10): `loadPack` warns on the console when it loads them. */
  drafts?: string[];
  /** Assets exported from their placeholder (`export --placeholders`), sorted; no console message: a placeholder is intended. */
  placeholders?: string[];
}

const TILE_KINDS = new Set(['tile', 'tileset', 'texture']);
/** Parallax layers (P6a): wrap left to right; `tile` gives the runtime their repeat width. */
const LAYER_KINDS = new Set(['layer']);
const LOOPING = /^(idle|walk|run|fly|swim|loop|burn|glow|flicker)/;

/** Default export anchor: the frame centre for top-down and tiles, bottom centre (feet) otherwise. */
export function defaultAnchor(b: BriefEntry, view: View, size: Size): [number, number] {
  if (b.anchor) return b.anchor;
  return view === 'topdown' || TILE_KINDS.has(b.kind) || b.kind === 'effect' ? [size[0] >> 1, size[1] >> 1] : [size[0] >> 1, size[1] - 1];
}

/**
 * Exported playback per state: brief `anims` over the defaults (effects at the direction's fps, others at 8; idle-like
 * states loop). `frames` are logical frame counts per state.
 */
export function stateDefs(b: BriefEntry, dir: Direction, frames: Record<string, number>): Record<string, PackStateDef> {
  const out: Record<string, PackStateDef> = {};
  for (const [s, n] of Object.entries(frames)) {
    const a = b.anims?.[s], sub = Math.max(1, Math.floor(a?.sub ?? 1));
    out[s] = {
      frames: n, fps: a?.fps ?? (b.kind === 'effect' ? dir.effects.fps : 8), loop: a?.loop ?? (b.kind !== 'effect' && (n === 1 || LOOPING.test(s))),
      ...(a?.durations?.length === n && { durations: [...a.durations] }), ...(sub > 1 && { sub }),
    };
  }
  return out;
}

/** Duration of every logical frame of a state in ms (the explicit list, else 1000 / fps each). */
export const frameDurations = (st: PackStateDef): number[] => st.durations ?? Array.from({ length: st.frames }, () => Math.round(1000 / st.fps));

/** Duration of every displayed frame (sub-frames split their logical frame's time, rounded so they sum to it). */
export function displayDurations(st: PackStateDef): number[] {
  const k = st.sub ?? 1;
  return frameDurations(st).flatMap(d => Array.from({ length: k }, (_, i) => Math.round(((i + 1) * d) / k) - Math.round((i * d) / k)));
}

/** Ramp-to-ramp swaps → hex maps over the direction palette. */
export function swapMaps(dir: Direction, swaps: Record<string, Record<string, string>> = {}): Record<string, Record<string, string>> {
  const R = dir.palette.ramps, M = dir.palette.materials, ramp = (n: string) => R[n] ?? R[M[n]];
  const out: Record<string, Record<string, string>> = {};
  for (const [name, m] of Object.entries(swaps)) {
    const map: Record<string, string> = {};
    for (const [from, to] of Object.entries(m)) {
      const a = ramp(from), b = ramp(to);
      if (!a || !b) throw new Error(`swap ${name}: unknown ramp ${!a ? from : to}`);
      a.forEach((c, i) => { map[c] = b[Math.min(i, b.length - 1)]; });
    }
    out[name] = map;
  }
  return out;
}

export interface BuiltPack { manifest: PackManifest; atlases: Grid[]; aseprite: unknown[]; /** Normal-map atlases, when the manifest lists `normals`. */ normals?: Grid[] }

/** Pack assets into atlases + manifest. Identical frames (same pixels) are stored once. */
export function buildPack(pack: string, dir: Direction, inputs: PackInput[], opts: { generator?: string; runtime?: string; maxSize?: number; padding?: number } = {}): BuiltPack {
  const uniq: Grid[] = [], uniqN: (Grid | undefined)[] = [], byHash = new Map<string, number>();
  const refs: { asset: string; cell: Cell; variant: number; img: number; fi: number; si: string }[] = [];
  const withNormals = inputs.some(i => i.renders.some(r => r.cells.some(c => c.normal)));
  for (const inp of inputs) inp.renders.forEach((r, variant) => {
    for (const cell of r.cells) {
      // frames with the same pixels but different normals (a mirrored facing) are different frames
      const h = cell.grid.hash() + (withNormals && cell.normal ? cell.normal.hash() : '');
      let img = byHash.get(h);
      if (img === undefined) { img = uniq.length; uniq.push(cell.grid); uniqN.push(cell.normal); byHash.set(h, img); }
      refs.push({ asset: inp.brief.id, cell, variant, img, fi: r.facings.indexOf(cell.facing), si: cell.state });
    }
  });
  const { placed, bins } = packRects(uniq.map(g => ({ w: g.w, h: g.h })), opts);
  const atlases = bins.map(([w, h]) => new Grid(w, h));
  placed.forEach(p => atlases[p.bin].blit(uniq[p.id], p.x, p.y));
  const names = atlases.map((_, i) => `${pack}-${i}.png`);
  let normals: Grid[] | undefined;
  if (withNormals) {
    normals = bins.map(([w, h]) => new Grid(w, h));
    placed.forEach(p => normals![p.bin].blit(fitNormalMap(uniq[p.id], uniqN[p.id]), p.x, p.y));
  }
  const assets: Record<string, PackAsset> = {};
  for (const inp of inputs) {
    const b = inp.brief, r = inp.renders[0], mine = refs.filter(x => x.asset === b.id);
    const states = stateDefs(b, dir, Object.fromEntries(r.states.map(s => [s, r.frames[s] / Math.max(1, Math.floor(b.anims?.[s]?.sub ?? 1))])));
    const names = [...new Set(mine.flatMap(x => Object.keys(x.cell.anchors ?? {})))].sort();
    const anchors = names.length ? Object.fromEntries(names.map(n => [n, mine.map(x => {
      const a = x.cell.anchors?.[n];
      return a ? [Math.round(a[0]), Math.round(a[1])] as [number, number] : null;
    })])) : undefined;
    const swaps = b.swaps && Object.keys(b.swaps).length ? swapMaps(dir, b.swaps) : undefined;
    assets[b.id] = {
      kind: b.kind, view: inp.view, size: r.size, anchor: defaultAnchor(b, inp.view, r.size), directions: r.facings.length, facings: r.facings, states,
      frames: mine.map(x => { const p = placed[x.img]; return [p.bin, p.x, p.y, p.w, p.h, x.fi, x.si, x.cell.frame, x.variant]; }),
      ...(anchors && { anchors }),
      variants: ['base', ...inp.renders.slice(1).map((_, i) => `v${i + 1}`), ...Object.keys(swaps ?? {})],
      ...(swaps && { swaps }), version: inp.version, sourceHash: inp.sourceHash,
      ...((TILE_KINDS.has(b.kind) || LAYER_KINDS.has(b.kind)) && { tile: r.size[0] }), ...(b.autotile && { autotile: b.autotile }), ...(inp.renders.some(x => x.cells.some(c => c.normal)) && { normals: true as const }),
      ...(b.blend === 'add' && { blend: 'add' as const }),
      ...(inp.draft && { draft: true as const }), ...(inp.placeholder && { placeholder: true as const }),
    };
  }
  const drafts = inputs.filter(i => i.draft).map(i => i.brief.id), placeholders = inputs.filter(i => i.placeholder).map(i => i.brief.id).sort();
  const manifest: PackManifest = {
    format: 1, pack, generator: opts.generator ?? 'artgen', direction: { id: dir.id, version: dir.version }, runtime: opts.runtime ?? null, atlases: names,
    ...(normals && { normals: names.map(n => n.replace(/\.png$/, '.n.png')) }), assets,
    ...(drafts.length && { drafts }), ...(placeholders.length && { placeholders }),
  };
  const aseprite = atlases.map((g, bin) => asepriteJson(manifest, bin, g, names[bin]));
  return { manifest, atlases, aseprite, ...(normals && { normals }) };
}

/** Aseprite-compatible sprite sheet JSON (array form) for one atlas: frames named `asset/state/facing/frame[#variant]`, tags per strip. */
export function asepriteJson(m: PackManifest, bin: number, g: Grid, image: string) {
  const frames: unknown[] = [], tags: { name: string; from: number; to: number; direction: 'forward' }[] = [];
  for (const [id, a] of Object.entries(m.assets)) {
    let tag: { name: string; from: number; to: number; direction: 'forward' } | undefined;
    for (const [at, x, y, w, h, fi, state, frame, variant] of a.frames) {
      if (at !== bin) continue;
      const strip = `${id}/${state}/${a.facings[fi]}${variant ? `#${a.variants[variant]}` : ''}`;
      if (!tag || tag.name !== strip) { tag = { name: strip, from: frames.length, to: frames.length, direction: 'forward' }; tags.push(tag); } else tag.to = frames.length;
      frames.push({
        filename: `${id}/${state}/${a.facings[fi]}/${frame}${variant ? `#${a.variants[variant]}` : ''}`, frame: { x, y, w, h }, rotated: false, trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w, h }, sourceSize: { w, h }, duration: displayDurations(a.states[state])[frame] ?? Math.round(1000 / a.states[state].fps),
      });
    }
  }
  return { frames, meta: { app: 'artgen', version: m.generator, image, format: 'RGBA8888', size: { w: g.w, h: g.h }, scale: '1', frameTags: tags } };
}

const ident = (s: string) => (/^[A-Za-z_$][\w$]*$/.test(s) ? s : JSON.stringify(s));

/**
 * `assets.ts`: typed asset ids, states and facings per asset, and the pack manifest paths (W3 reads these). Site-root
 * paths (packs under `public/`) are prefixed with the bundler's base URL (Vite's `BASE_URL`, else `/`), so a game
 * served from a sub-path such as GitHub Pages' `/<repo>/` finds its packs.
 */
export function assetsTs(packs: { manifest: PackManifest; url: string }[], models?: ModelsTsEntry[]): string {
  let out = '// Generated by `artgen export` — do not edit. Typed ids for the exported art packs.\n\n';
  const rooted = packs.some(p => p.url.startsWith('/')) || !!models?.some(m => m.url.startsWith('/'));
  if (rooted) out += "// The site base: Vite's BASE_URL when the game is served from a sub-path (e.g. GitHub Pages), else '/'.\n"
    + "const base: string = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';\n\n";
  const url = (u: string) => (u.startsWith('/') ? `\`\${base}${u.slice(1).replace(/[`\\$]/g, '\\$&')}\`` : JSON.stringify(u));
  out += `export const Packs = {\n${packs.map(p => `  ${ident(p.manifest.pack)}: ${url(p.url)},`).join('\n')}\n} as const;\n\n`;
  out += 'export const Assets = {\n';
  for (const { manifest: m } of packs) for (const [id, a] of Object.entries(m.assets))
    out += `  ${ident(id)}: { id: ${JSON.stringify(id)}, pack: ${JSON.stringify(m.pack)}, kind: ${JSON.stringify(a.kind)}, states: ${JSON.stringify(Object.keys(a.states))}, facings: ${JSON.stringify(a.facings)}, variants: ${JSON.stringify(a.variants)}, anchors: ${JSON.stringify(Object.keys(a.anchors ?? {}))} },\n`;
  out += '} as const;\n\nexport type AssetId = keyof typeof Assets;\nexport type StateOf<K extends AssetId> = (typeof Assets)[K][\'states\'][number];\nexport type VariantOf<K extends AssetId> = (typeof Assets)[K][\'variants\'][number];\nexport type AnchorOf<K extends AssetId> = (typeof Assets)[K][\'anchors\'][number];\n';
  if (models) {
    out += '\n// The models `artgen export --models` wrote (docs/GENERATE.md §5.3): variant 0 of each recipe that builds a 3D scene.\n';
    out += 'export const Models = {\n';
    for (const m of models) {
      // an articulated model (A4a) also says so, and lists its joints; the others' lines are as they were
      const parts = m.form === 'kit' ? `, form: "kit", kit: ${JSON.stringify(m.kit)}` : m.form ? `, form: ${JSON.stringify(m.form)}, parts: ${JSON.stringify(m.parts ?? [])}` : '';
      out += `  ${ident(m.id)}: { id: ${JSON.stringify(m.id)}, url: ${url(m.url)}, rigged: ${m.rigged}, clips: ${JSON.stringify(m.clips)}, height: ${m.height}, bounds: ${JSON.stringify(m.bounds)}, lods: ${JSON.stringify(m.lods)}${parts}${m.game ? `, game: ${JSON.stringify(m.game)}` : ''} },\n`;
    }
    out += '} as const;\n\nexport type ModelId = keyof typeof Models;\nexport type ClipOf<K extends ModelId> = keyof (typeof Models)[K][\'clips\'];\n';
  }
  return out;
}

/** A model as `assets.ts` lists it under `Models` (`artgen export --models`): its address and what a game reads without loading it. */
export interface ModelsTsEntry {
  id: string;
  /** The `.glb`'s address: site-root (`/assets/models/x.rigged.glb`) or relative. */
  url: string;
  rigged: boolean;
  /** Each clip's length and loop; A5 adds a locomotion clip's `speed` (metres a second) and named `events` (seconds). */
  clips: Record<string, { duration: number; loop: boolean; speed?: number; events?: Record<string, number> }>;
  /** Metres, from the ground. */
  height: number;
  /** Metres in glTF's frame (y up): min x, y, z, then max x, y, z. */
  bounds: [number, number, number, number, number, number];
  /** Each level of detail's switch distance in metres (one level, at 0, for a static model). */
  lods: number[];
  /** Articulated models (A4a) and kits (A4d) only: the form; an articulated model's joints as the `.glb` lists them (glTF's frame, metres). */
  form?: 'articulated' | 'kit';
  parts?: { name: string; parent: string | null; kind: string; axis: [number, number, number]; limits: [number, number] | null; radius: number | null; pivot: [number, number, number] }[];
  /** Kits only: the dimensions (metres) and each piece (its kind, variant, origin rule and leaves), as `extras.artgen.kit`. */
  kit?: { cell: number; height: number; wall: number; floor: number; pieces: { name: string; kind: string; variant: number; origin: string; leaves: unknown[] }[] };
  /** Game data (A5, docs/BREADTH3D.md §5): the collision shape (metres, glTF's frame), the sockets, and a kit's boxes per piece. */
  game?: { collision: { shape: string } & Record<string, unknown>; sockets: { name: string; parent: string | null }[]; pieces?: Record<string, unknown[]> };
}


