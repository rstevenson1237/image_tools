/**
 * Asset directories and the pass pipeline on disk (PLAN P1b). An asset directory holds `brief.json`,
 * `base.v<N>.js` and `finish.v<M>.js` (+ `finish.v<M>.snapshot.json`); scores and reviews go to the nearest
 * `ledger.jsonl` up the tree. In a game repo the brief comes from `art/briefs.yaml` (P3, the entry whose id is the
 * directory name) over the directory's own `brief.json` (template review settings); bench and probe assets keep
 * the whole brief in `brief.json`. Budgets come from `art/artgen.config.json` (D19).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  applyFinish, animInput, onionSkin, fpRole, fpShots, assembleSheet, budgetFor, finishBaseOf, conformance, contactSheet, parseBriefs, finishSnapshot, finishStale, Grid, imageTokens, iso, parseDirection, parseLedger,
  parseVersion, passId, planPasses, pxPerMetre, renderAsset, resolveSize, reviewSheet, sourceHash, stackStrip, standFrames, parallaxStrip, TILE_KINDS, viewContext, autotileCount, autotileMap, autotileSheet,
  defaultPlaceholder, gatesFor, parsePlaceholder, placeholderKey, stageCheckLabels, stageReport,
  type AssetBudget, type AssetModule, type BriefEntry, type GateStage, type ConformanceReport, type FeedbackOpen, type Direction, type FinishModule, type LedgerEntry, type PassState, type PlanInput,
  type PatchRecord, type Placeholder, type RenderResult, type SheetDetail, type StageKeys, type StageReport,
  isVersionScore, changedLayers, type LayeredModule,
} from 'artgen-core';
import { BENCH_DIRECTIONS } from 'artgen-core/bench';
import { strip } from './bench.ts';
import { appendLedger, initNodeSvg, readGrid, writeGrid } from './node.ts';
import { findProject, isPlaceholderDirection, projectConfig, type Project } from './project.ts';
import { loadRefs } from './workflow.ts';
import { VERSION_LINE } from './version.ts';

export interface AssetBrief extends BriefEntry {
  /** Template the asset started from (`topdown/character`), recorded for analytics. */
  template?: string;
  /** Direction file (relative to the asset dir) or a bench direction name. Default: nearest direction.json. */
  direction?: string;
  review?: { scale?: number; bg?: string; iso?: boolean; sym?: 'x' | 'y' | 'none'; label?: string; /** tiles: the repeat is the design (bricks, panels) */ periodic?: boolean };
  /** Reference image shown on top of review sheets (e.g. the artlab final). */
  reference?: string;
  /** Score to beat. */
  target?: number;
}

export interface AssetDir {
  path: string;
  brief: AssetBrief;
  dir: Direction;
  ledgerPath: string;
  /** Game repo the asset belongs to (absent for bench assets outside a project). */
  project?: Project;
  /** Effective budget: revision passes (config per kind / tier, else the direction) and extra autonomous revisions. */
  budget?: AssetBudget;
}

export { budgetFor };

/** The brief for `id` in the project's `art/briefs.yaml`, if any (throws on an invalid file). */
/** `art/briefs.yaml` parsed once per text (opening each of 146 assets parsed the whole file again, #80). */
let briefsCache: { text: string; r: ReturnType<typeof parseBriefs> } | undefined;
export function parseBriefsText(text: string): ReturnType<typeof parseBriefs> {
  if (briefsCache?.text !== text) briefsCache = { text, r: parseBriefs(text) };
  return briefsCache.r;
}

export function projectBrief(p: Project, id: string): BriefEntry | undefined {
  const f = join(p.art, 'briefs.yaml');
  if (!existsSync(f)) return undefined;
  const r = parseBriefsText(readFileSync(f, 'utf8'));
  if (!r.ok) throw new Error(`art/briefs.yaml:\n  ${r.errors.join('\n  ')}`);
  const b = r.briefs.find(b => b.id === id);
  return b && structuredClone(b);
}

const CHARS_PER_TOKEN = 3.5;
export const codeTokens = (src: string): number => Math.ceil(src.length / CHARS_PER_TOKEN);

/** Tokens in lines that are new vs the previous version (approximate edit cost, artlab's measure). */
export function editTokens(prev: string | undefined, src: string): number {
  if (prev === undefined) return codeTokens(src);
  const pool = new Map<string, number>();
  for (const l of prev.split('\n')) pool.set(l, (pool.get(l) ?? 0) + 1);
  let added = '';
  for (const l of src.split('\n')) { const n = pool.get(l); if (n) pool.set(l, n - 1); else added += l + '\n'; }
  return codeTokens(added);
}

function findUp(start: string, name: string): string | null {
  for (let d = resolve(start); ; d = dirname(d)) {
    if (existsSync(join(d, name))) return join(d, name);
    if (dirname(d) === d) return null;
  }
}

export function openAsset(path: string, opts: { direction?: string; ledger?: string } = {}): AssetDir {
  const briefPath = join(path, 'brief.json'), project = findProject(path) ?? undefined;
  const local = existsSync(briefPath) ? (JSON.parse(readFileSync(briefPath, 'utf8')) as AssetBrief) : undefined;
  const id = local?.id ?? basename(resolve(path)), fromYaml = project ? projectBrief(project, id) : undefined;
  if (!local && !fromYaml) throw new Error(`${path}: no brief.json and no brief "${id}" in art/briefs.yaml`);
  const brief = { ...local, ...fromYaml, id } as AssetBrief;
  // --direction is relative to the working directory, brief.direction to the asset directory
  const dname = opts.direction ?? brief.direction;
  let dir: Direction;
  if (dname && BENCH_DIRECTIONS[dname]) dir = parseDirection(BENCH_DIRECTIONS[dname]);
  else {
    const file = opts.direction ? resolve(opts.direction) : dname ? resolve(path, dname) : findUp(path, 'direction.json');
    if (!file) throw new Error(`${path}: no direction (brief.direction, --direction or a direction.json up the tree)`);
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    if (isPlaceholderDirection(raw)) throw new Error(`${file} is not locked yet — lock one with \`artgen direction lock <candidate>\`, or pass --direction art/candidates/<name>.json`);
    dir = parseDirection(raw);
  }
  const ledgerPath = opts.ledger ?? findUp(path, 'ledger.jsonl') ?? join(dirname(resolve(path)), 'ledger.jsonl');
  const cfg = project ? projectConfig(project) : undefined;
  return { path, brief, dir, ledgerPath, ...(project && { project }), budget: budgetFor(cfg, brief, dir) };
}

/** Revision passes for an asset: its budget, else the direction's. */
export const revisionPasses = (a: AssetDir): number => a.budget?.revisionPasses ?? a.dir.pipeline.revisionPasses;

/** Feedback that opened versions, in ledger order: the user's (U stage) and the agent's from roster notes (`by: agent`). */
export const feedbackOf = (a: AssetDir): FeedbackOpen[] =>
  ledgerFor(a).filter(e => e.type === 'feedback' && (e.by === 'user' || e.by === 'agent') && typeof e.opens === 'string').map(e => ({
    route: e.route === 'finish' ? 'finish' : 'base', opens: e.opens as string, ...(e.by === 'agent' && { by: 'agent' as const, source: typeof e.source === 'string' ? e.source : 'agent' }),
    ...(typeof e.on === 'string' && { on: e.on }),
    ...(typeof e.note === 'string' && { note: e.note }), ...(Array.isArray(e.region) && { region: e.region as number[] }), ...(typeof e.cell === 'string' && { cell: e.cell }), ...(typeof e.layer === 'string' && { layer: e.layer }),
  }));

/** Ledger pass id of a version for this asset (feedback-aware: r, x, u, f). */
export const passOf = (a: AssetDir, version: string): string => passId(version, revisionPasses(a), a.project ? feedbackOf(a).filter(f => f.by !== 'agent').map(f => f.opens) : undefined);

export const versionsIn = (a: AssetDir): string[] =>
  (existsSync(a.path) ? readdirSync(a.path) : []).map(f => parseVersion(f)?.name).filter((v): v is string => !!v)
    .sort((x, y) => { const a1 = parseVersion(x)!, b1 = parseVersion(y)!; return a1.kind === b1.kind ? a1.n - b1.n : a1.kind === 'base' ? -1 : 1; });

/** `placeholder.json` beside the asset's sources (docs/STAGES.md §5.1). */
export const placeholderPath = (a: AssetDir): string => join(a.path, 'placeholder.json');

/** The placeholder file, parsed against the brief and direction; undefined when there is none. Throws on a bad file. */
export function readPlaceholder(a: AssetDir): Placeholder | undefined {
  const f = placeholderPath(a);
  return existsSync(f) ? parsePlaceholder(JSON.parse(readFileSync(f, 'utf8')), a.brief, a.dir) : undefined;
}

/** The placeholder in effect: the file, else the brief's defaults. */
export const effectivePlaceholder = (a: AssetDir): Placeholder => readPlaceholder(a) ?? defaultPlaceholder(a.brief, a.dir);

/** The stage gates of an asset: its brief's, else the project's `review.gates` for its kind. */
export const gatesOf = (a: AssetDir): GateStage[] => gatesFor(a.project ? projectConfig(a.project).review.gates : undefined, a.brief);

export const sourceOf = (a: AssetDir, version: string): string => readFileSync(join(a.path, `${version}.js`), 'utf8');

/**
 * The ledger parsed once per change of the file (size and mtime), with its lines grouped by asset. `status` on a project
 * of 146 assets read and parsed the whole ledger several times per asset and did not finish in two minutes (#80).
 */
let ledgerCache: { path: string; size: number; mtimeMs: number; byAsset: Map<string, LedgerEntry[]> } | undefined;
function ledgerByAsset(path: string): Map<string, LedgerEntry[]> {
  const p = resolve(path), st = statSync(p);
  if (ledgerCache && ledgerCache.path === p && ledgerCache.size === st.size && ledgerCache.mtimeMs === st.mtimeMs) return ledgerCache.byAsset;
  const byAsset = new Map<string, LedgerEntry[]>();
  for (const e of parseLedger(readFileSync(p, 'utf8'))) { const xs = byAsset.get(e.asset); if (xs) xs.push(e); else byAsset.set(e.asset, [e]); }
  ledgerCache = { path: p, size: st.size, mtimeMs: st.mtimeMs, byAsset };
  return byAsset;
}

/** The asset's ledger lines, in order (a fresh array each call; the entries are shared, so don't change them). */
export function ledgerFor(a: AssetDir): LedgerEntry[] {
  return existsSync(a.ledgerPath) ? [...(ledgerByAsset(a.ledgerPath).get(a.brief.id) ?? [])] : [];
}

/** Import an asset module; the URL carries a content hash so an edited file is never served from the module cache. */
async function load<T>(file: string): Promise<T> {
  return (await import(`${pathToFileURL(resolve(file)).href}?h=${sourceHash(readFileSync(file, 'utf8'))}`)) as T;
}

/** A base version's module and source (a fresh import whenever the file changes). */
export async function loadBase(a: AssetDir, version: string): Promise<{ module: AssetModule; source: string }> {
  const v = parseVersion(version);
  if (!v || v.kind !== 'base') throw new Error(`${a.brief.id}: ${version} is not a base version`);
  const file = join(a.path, `${v.name}.js`);
  if (!existsSync(file)) throw new Error(`${file} does not exist`);
  return { module: await load<AssetModule>(file), source: readFileSync(file, 'utf8') };
}

export interface VersionRender {
  version: string;
  render: RenderResult;
  /** Every cell side by side (hashed into the ledger; the `out/<version>.png` layout). */
  strip: Grid;
  /** Review layout: the strip for up to 8 cells, else one row per state × facing (mirrored facings left out). */
  grid: Grid;
  report: ConformanceReport;
  /** Stage keys and the shape and placeholder checks, beside the gate (docs/STAGES.md §4): they never change `report`. */
  stages: StageReport;
  source: string;
  /** finish versions: the base they are bound to, their patches and any stale patches. */
  base?: string;
  patches?: PatchRecord[];
  stale?: string[];
}

/** Render one version (a finish renders its bound base first), at a variant and with parameter overrides when given. */
export async function renderVersion(a: AssetDir, version: string, opts: { variant?: number; params?: Record<string, unknown>; stages?: Map<string, Grid>; onScene?: (cell: string, scene: unknown) => void } = {}): Promise<VersionRender> {
  await initNodeSvg();
  const v = parseVersion(version);
  if (!v) throw new Error(`bad version ${version}`);
  const file = join(a.path, `${v.name}.js`);
  if (!existsSync(file)) throw new Error(`${file} does not exist`);
  const source = readFileSync(file, 'utf8');
  let render: RenderResult, base: string | undefined, patches: PatchRecord[] | undefined, stale: string[] | undefined, src = source;
  // `meta.blockout` counts on base.v1 only, so a v2 copied from the blockout draws in full even if the flag stayed
  if (v.kind === 'base') render = renderAsset(await load<AssetModule>(file), { dir: a.dir, brief: a.brief, variant: opts.variant, params: opts.params, stages: opts.stages, onScene: opts.onScene, ...(v.name !== 'base.v1' && { blockout: false }) });
  else {
    const fin = await load<FinishModule>(file);
    base = fin.base;
    if (!parseVersion(base ?? '')) throw new Error(`${file}: export const base = 'base.vN' is required`);
    const baseRender = renderAsset(await load<AssetModule>(join(a.path, `${base}.js`)), { dir: a.dir, brief: a.brief, variant: opts.variant, params: opts.params, stages: opts.stages, onScene: opts.onScene, ...(base !== 'base.v1' && { blockout: false }) });
    const f = applyFinish(baseRender, fin, a.dir);
    render = f.render; patches = f.patches;
    const snap = join(a.path, `${v.name}.snapshot.json`);
    if (existsSync(snap) && !opts.variant && !opts.params) stale = finishStale(JSON.parse(readFileSync(snap, 'utf8')), patches);
    src = sourceOf(a, base) + '\n' + source;
  }
  const s = strip(render), grid = reviewGrid(render, a.dir);
  const report = conformance({
    frames: render.cells.map(c => c.grid), dir: a.dir, kind: a.brief.kind, size: resolveSize(a.dir, a.brief.size, a.brief.kind),
    source: src, symAxis: a.brief.review?.sym ?? 'x', lint: render.lint, small: render.small, blockout: render.blockout, periodic: a.brief.review?.periodic, autotile: a.brief.autotile,
    ...(a.brief.height && { height: { metres: a.brief.height, pxPerMetre: pxPerMetre(a.dir), frames: standFrames(render), view: a.brief.view ?? a.dir.camera.view, body: a.brief.body } }), anim: animInput(render),
    ...(a.project && { thresholds: { heightFail: projectConfig(a.project).review.heightFail } }),
  });
  let placeholder: Placeholder | undefined;
  try { placeholder = readPlaceholder(a); } catch { /* a bad placeholder.json is reported by `artgen placeholder` and `artgen stages` */ }
  const stages = stageReport(render, a.dir, { brief: a.brief, placeholder });
  return { version: v.name, render, strip: s, grid, report, stages, source, base, patches, stale };
}

/** Review context under a sprite: the iso floor (`review.iso`), else the view module's context (oblique room, side strip). */
export function contextFor(a: AssetDir, g: Grid): Grid | undefined {
  if (a.brief.review?.iso) return iso.isoFloor(g.w, g.h);
  const view = a.brief.view ?? a.dir.camera.view;
  if (a.brief.kind === 'layer') return undefined; // parallax layers are their own background
  return view === 'oblique' || view === 'side' ? viewContext(view, g.w, g.h, a.dir) : undefined;
}

/** The first facing's cells side by side (all states and frames). */
export function firstFacing(r: RenderResult): Grid {
  const f = r.facings[0];
  return strip({ ...r, cells: r.cells.filter(c => c.facing === f) });
}

/**
 * Review layout: the special layouts below, else the cells; animated figures and effects (P6c) get an onion-skin row
 * under it — each animated state of the first facing, every frame over faded copies of the two before it.
 */
export function reviewGrid(r: RenderResult, dir?: Direction): Grid {
  const g = withFp(layoutGrid(r), r, dir);
  const special = r.brief.kind === 'layer' || r.brief.view === 'stack' || !!r.brief.autotile || TILE_KINDS.has(r.brief.kind);
  const f = r.facings[0], moving = special ? [] : r.states.filter(s => r.frames[s] > 1);
  if (!moving.length) return g;
  const rows = moving.map(s => onionSkin(r.cells.filter(c => c.state === s && c.facing === f).sort((a, b) => a.frame - b.frame).map(c => c.grid)));
  const out = new Grid(Math.max(g.w, ...rows.map(x => x.w)), g.h + rows.reduce((n, x) => n + x.h + 2, 0));
  out.blit(g, 0, 0);
  let y = g.h + 2;
  for (const row of rows) { out.blit(row, 0, y); y += row.h + 2; }
  return out;
}

/**
 * First-person assets (P6d, view `fp`): corridor shots from the raycaster under the layout — textures on their surface,
 * billboards standing in the corridor (three facings), view-models over the bottom of the screen (one shot per state).
 */
function withFp(g: Grid, r: RenderResult, dir?: Direction): Grid {
  if (!dir || (r.brief.view ?? dir.camera.view) !== 'fp') return g;
  const f0 = r.facings[0], first = (s: string) => r.cells.find(c => c.state === s && c.facing === f0)!.grid;
  const role = fpRole(r.brief.kind, r.brief.surface);
  const frames = role === 'billboard'
    ? r.facings.filter(f => ['s', 'se', 'e', 'sw', 'n'].includes(f)).slice(0, 3).map(f => r.cells.find(c => c.state === r.states[0] && c.facing === f)!.grid)
    : role === 'viewmodel' ? r.states.map(s => { const cs = r.cells.filter(c => c.state === s && c.facing === f0); return cs[Math.min(1, cs.length - 1)].grid; })
    : [first(r.states[0])];
  const shots = fpShots(dir, r.brief.kind, frames, { surface: r.brief.surface });
  const row = new Grid(shots.reduce((n, x) => n + x.w + 2, -2), shots[0].h);
  let x = 0;
  for (const s of shots) { row.blit(s, x, 0); x += s.w + 2; }
  const out = new Grid(Math.max(g.w, row.w), g.h + 2 + row.h);
  out.blit(g, 0, 0); out.blit(row, 0, g.h + 2);
  return out;
}

/** Review layout for big sheets (8 facings × walk cycles): rows per state × unique facing, columns per frame. */
function layoutGrid(r: RenderResult): Grid {
  // parallax layers (P6a): the layers in a row, and under it the scene scrolled to three camera positions, back
  // layers (earlier states) moving slower
  if (r.brief.kind === 'layer' && r.states.length > 1) {
    const cells = r.states.map(s => r.cells.find(c => c.state === s)!), row = strip({ ...r, cells });
    const layers = cells.map((c, i) => ({ grid: c.grid, depth: (i + 1) / cells.length }));
    const scroll = parallaxStrip(layers, r.size[0], [0, Math.round(r.size[0] / 3), Math.round((2 * r.size[0]) / 3)]);
    const g = new Grid(Math.max(row.w, scroll.w), row.h + 2 + scroll.h);
    g.blit(row, 0, 0); g.blit(scroll, 0, row.h + 2);
    return g;
  }
  // sprite stacks (P6a): the slices in a row, and under it the stack as the runtime draws it at 8 angles
  if (r.brief.view === 'stack') {
    const slices = r.cells.filter(c => c.state === r.states[0] && c.facing === r.facings[0]).map(c => c.grid);
    const row = strip({ ...r, cells: r.cells.filter(c => c.state === r.states[0] && c.facing === r.facings[0]) }), turn = stackStrip(slices, 8, 1);
    const g = new Grid(Math.max(row.w, turn.w), row.h + 2 + turn.h);
    g.blit(row, 0, 0); g.blit(turn, 0, row.h + 2);
    return g;
  }
  // autotile sets (P6b): the set in canonical order, and beside it an island resolved by the runtime's rule from it
  if (r.brief.autotile && r.cells.length >= autotileCount(r.brief.autotile)) {
    const tiles = r.cells.filter(c => c.state === r.states[0] && c.facing === r.facings[0]).map(c => c.grid);
    const sheet = autotileSheet(tiles, 8), map = autotileMap(tiles, r.brief.autotile, undefined, 8);
    const g = new Grid(sheet.w + 4 + map.w, Math.max(sheet.h, map.h));
    g.blit(sheet, 0, 0); g.blit(map, sheet.w + 4, 0);
    return g;
  }
  // tiles are judged tiled: each cell repeated 3×3, so seams show
  if (['tile', 'tileset', 'texture'].includes(r.brief.kind) && r.cells.length <= 4) {
    const [w, h] = r.size, isoTile = r.brief.view === 'iso' || (r.brief as AssetBrief).review?.iso;
    if (isoTile) { // iso diamonds tile staggered: every other row shifted half a tile
      const W = w * 3 + (w >> 1), H = (h >> 1) * 6 + (h >> 1), g = new Grid((W + 1) * r.cells.length - 1, H);
      r.cells.forEach((c, k) => { for (let j = 0; j < 7; j++) for (let i = -1; i < 4; i++) g.over(c.grid, k * (W + 1) + i * w + (j % 2) * (w >> 1), j * (h >> 1) - (h >> 1)); });
      return g;
    }
    const g = new Grid((w * 3 + 1) * r.cells.length - 1, h * 3);
    r.cells.forEach((c, k) => { for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) g.blit(c.grid, k * (w * 3 + 1) + i * w, j * h); });
    return g;
  }
  if (r.cells.length <= 8) return strip(r);
  const facings = r.facings.filter(f => r.cells.some(c => c.facing === f && !c.mirrored));
  return assembleSheet({ ...r, facings, cells: r.cells.filter(c => facings.includes(c.facing)) }, 1).grid;
}

export function outDir(a: AssetDir): string { return join(a.path, 'out'); }

/** Write 1×, scaled and sheet PNGs for a version render. */
export function writeRender(a: AssetDir, r: VersionRender, out = outDir(a)): string[] {
  const sc = a.brief.review?.scale ?? 4, files = [join(out, `${r.version}.png`), join(out, `${r.version}@${sc}x.png`)];
  writeGrid(files[0], r.strip);
  writeGrid(files[1], r.strip.scale(sc));
  return files;
}

const rowLabel = (r: VersionRender, score?: number) =>
  `${r.version}${score !== undefined ? ` (${score})` : ''} | hyg ${r.report.metrics.hygiene} col ${r.report.metrics.colors} orph ${r.report.metrics.orphanPct}% | gate ${r.report.pass ? 'pass' : 'FAIL'}${r.stale?.length ? ' | FINISH-STALE' : ''}`;

/**
 * Review sheet (R7): reference (if any), the best-so-far and previous versions, then the version under review;
 * checker, scaled, in-context and silhouette panels. Records a `review` ledger line with the image-token estimate.
 * `blind` (rev 9): the version alone, labelled with the asset id only — no earlier versions, no scores, no pass — for
 * a fresh reviewer's blind re-score of a final (always full detail).
 * `detail` (0.10.0): `low` shows the first facing at 3× beside the previous version only — enough to steer an early
 * draft for about half the image tokens; `full` every facing and the best-so-far. Default: `review.sheetDetail[pass]`
 * in artgen.config.json (`r1: low`), else full.
 * `scene`: adds the sprite at game zoom on the direction background, a floor and beside a wall, where contrast
 * problems show that black review panels hide (a dark eel on a dark floor, a brown torso that reads as skin).
 */
/** A layered base's layers (docs/LAYERS.md): which drew, which the size tier skipped, which changed since `prev`. */
export interface LayerReport { ran: string[]; skipped: string[]; changed?: string[]; asked?: string; outOfScope?: string[] }

async function layerReport(a: AssetDir, version: string, prev: string | undefined, r: RenderResult): Promise<LayerReport | undefined> {
  if (!r.layers || parseVersion(version)?.kind !== 'base') return undefined;
  const out: LayerReport = { ran: r.layers.ran, skipped: r.layers.skipped };
  if (!prev || parseVersion(prev)?.kind !== 'base') return out;
  out.changed = changedLayers((await loadBase(a, prev)).module as Partial<LayeredModule>, (await loadBase(a, version)).module as Partial<LayeredModule>);
  const asked = feedbackOf(a).find(f => f.opens === version)?.layer;
  if (asked) { out.asked = asked; const extra = out.changed.filter(n => n !== asked); if (extra.length) out.outOfScope = extra; }
  return out;
}

export async function reviewVersion(a: AssetDir, version: string, o: { blind?: boolean; detail?: SheetDetail; scene?: boolean } = {}): Promise<{ path: string; tokens: number; render: VersionRender; /** References skipped (missing, not a PNG). */ warnings?: string[]; layers?: LayerReport }> {
  const vs = versionsIn(a), cur = await renderVersion(a, version), R = a.brief.review ?? {};
  const pass = o.blind ? 'b' : passOf(a, version), cfg = a.project ? projectConfig(a.project) : undefined;
  const detail: SheetDetail = o.blind ? 'full' : o.detail ?? cfg?.review.sheetDetail?.[pass] ?? 'full', low = detail === 'low';
  const sc = low ? Math.min(3, R.scale ?? 4) : R.scale ?? 4, multi = cur.render.facings.length > 1;
  const sil = !TILE_KINDS.has(a.brief.kind);
  const scene = o.scene ? [{ label: 'in the scene, 2x: background | floor | beside a wall', grid: sceneGrid(a.dir, firstFacing(cur.render)), scale: 2, silhouette: false }] : [];
  if (o.blind) {
    const sheet = reviewSheet({
      title: R.label ?? a.brief.id, anchors: anchorsFor(a), maxEdge: cfg?.budget?.maxSheetEdge,
      rows: [{ label: a.brief.id, grid: cur.grid, scale: sc, bg: R.bg ?? a.dir.background, context: contextFor(a, cur.grid), silhouette: sil }, ...scene],
    });
    const path = join(outDir(a), `review-${version}-blind.png`), tokens = imageTokens(sheet.w, sheet.h);
    writeGrid(path, sheet);
    appendLedger(a.ledgerPath, { type: 'review', asset: a.brief.id, version, pass: 'b', blind: true, sheet: relPath(a, path), imageTokens: tokens, detail, by: 'agent' });
    return { path, tokens, render: cur };
  }
  const scores = new Map(ledgerFor(a).filter(e => isVersionScore(e) && e.version).map(e => [e.version!, e.score as number]));
  const ctx = (g: Grid) => contextFor(a, g);
  const rows: { label: string; grid: Grid; scale: number; bg?: string; context?: Grid; silhouette?: boolean }[] = [];
  if (a.brief.reference) {
    const ref = readGrid(resolve(a.path, a.brief.reference));
    rows.push({ label: `reference${a.brief.target !== undefined ? ` (target ${a.brief.target})` : ''}`, grid: ref, scale: sc, bg: R.bg, context: ctx(ref) });
  }
  const v = parseVersion(version)!, prev = v.kind === 'finish' ? cur.base : vs.filter(x => parseVersion(x)!.kind === 'base' && parseVersion(x)!.n < v.n).pop();
  const best = [...scores].filter(([k]) => parseVersion(k)?.kind === 'base' && k !== prev && k !== version).sort((x, y) => y[1] - x[1])[0]?.[0];
  // big sheets (8 facings × walk): earlier versions show their first facing only, so the version under review stays legible
  const big = cur.render.cells.length > 8 || low;
  for (const other of low ? [prev] : [best, prev]) if (other) {
    const r = await renderVersion(a, other), grid = big ? firstFacing(r.render) : r.grid;
    rows.push({ label: rowLabel(r, scores.get(other)) + (big ? ' | first facing' : ''), grid, scale: sc, bg: R.bg ?? a.dir.background, context: ctx(grid), silhouette: sil });
  }
  const curGrid = low && multi ? firstFacing(cur.render) : cur.grid;
  rows.push({ label: `>> ${rowLabel(cur)}${low && multi ? ' | first facing (low detail)' : ''}`, grid: curGrid, scale: sc, bg: R.bg ?? a.dir.background, context: ctx(curGrid), silhouette: sil }, ...scene);
  // the brief's reference images go under the anchors; one that isn't a PNG or is missing is skipped with a warning
  const refs = a.project && a.brief.refs?.length ? loadRefs(a.project, a.brief.refs) : { refs: [], warnings: [] as string[] };
  const sheet = reviewSheet({ title: `${R.label ?? a.brief.id} - ${version} (${pass})`, rows, anchors: anchorsFor(a), ...(refs.refs.length && { refs: refs.refs }), maxEdge: cfg?.budget?.maxSheetEdge });
  const path = join(outDir(a), `review-${version}.png`);
  writeGrid(path, sheet);
  writeRender(a, cur);
  const tokens = imageTokens(sheet.w, sheet.h), layers = await layerReport(a, version, prev, cur.render);
  appendLedger(a.ledgerPath, { type: 'review', asset: a.brief.id, version, pass, sheet: relPath(a, path), imageTokens: tokens, detail, ...(o.scene && { scene: true }), ...(layers?.changed && { layersChanged: layers.changed }), by: 'agent' });
  const warnings = [...refs.warnings, ...(layers?.outOfScope ? [`the feedback asked for layers.${layers.asked} only; this version also changes ${layers.outOfScope.join(', ')}`] : [])];
  return { path, tokens, render: cur, ...(layers && { layers }), ...(warnings.length && { warnings }) };
}

/**
 * The sprite in a stand-in scene at 1× (the sheet scales it to game zoom): on the direction background, on a floor
 * of the ground ramp (stone, else dirt, else the first ramp), and on that floor in front of a wall of its darker steps.
 */
export function sceneGrid(dir: Direction, sprite: Grid): Grid {
  const ramps = dir.palette.ramps, ramp = ramps[dir.palette.materials.stone ?? 'stone'] ?? ramps[dir.palette.materials.dirt ?? 'dirt'] ?? Object.values(ramps)[0];
  const step = (i: number) => ramp[Math.max(0, Math.min(ramp.length - 1, i))], mid = ramp.length >> 1;
  const pw = sprite.w + 8, ph = sprite.h + 4, g = new Grid(pw * 3, ph);
  g.fill(0, 0, pw, ph, dir.background ?? '#000000');
  for (let k = 1; k < 3; k++) {
    // floor: 4 px flagstones in two steps of the ramp
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) g.set(k * pw + x, y, ((x >> 2) + (y >> 2)) % 2 ? step(mid) : step(mid + 1));
    // wall: the top two thirds behind the sprite, bricks in the ramp's darker steps
    if (k === 2) for (let y = 0; y < Math.round(ph * 0.66); y++) for (let x = 0; x < pw; x++)
      g.set(k * pw + x, y, y % 4 === 3 || (x + (y >> 2) * 3) % 8 === 0 ? step(ramp.length - 1) : step(ramp.length - 2));
  }
  for (let k = 0; k < 3; k++) g.over(sprite, k * pw + 4, ph - sprite.h - 1);
  return g;
}

/** Path as recorded in the ledger: relative to the ledger's folder. */
export const relPath = (a: AssetDir, p: string) => relative(dirname(resolve(a.ledgerPath)), resolve(p)).split('\\').join('/');

/** Record a visual score for a version, with gate results, metrics and token estimates (analytics, D19). */
export async function scoreVersion(a: AssetDir, version: string, score: number, note = '', extra: Record<string, unknown> = {}): Promise<LedgerEntry> {
  // review.scoring: blind-only (#79): a blind score is the version's only score (`sole`, recorded under the version's own
  // pass), and an own score is kept as a note that decides nothing (`advisory`)
  const blindOnly = blindOnlyOf(a), sole = blindOnly && extra.blind === true, advisory = blindOnly && extra.blind !== true;
  const r = await renderVersion(a, version), v = parseVersion(version)!, pass = extra.blind === true && !sole ? 'b' : passOf(a, version);
  const vs = versionsIn(a).filter(x => parseVersion(x)!.kind === v.kind && parseVersion(x)!.n < v.n);
  const prevSrc = v.kind === 'finish' ? undefined : vs.length ? sourceOf(a, vs[vs.length - 1]) : undefined;
  const blind = extra.blind === true, reviews = ledgerFor(a).filter(e => e.type === 'review' && e.version === version && !!e.blind === blind && !e.stage);
  if (blind && !reviews.length) throw new Error(`${a.brief.id} ${version}: no blind sheet yet — artgen review ${a.brief.id} --version ${version} --blind, and give only that sheet to the reviewer`);
  if (v.kind === 'finish' && r.patches) {
    const snap = join(a.path, `${version}.snapshot.json`);
    if (!existsSync(snap)) writeFileSync(snap, JSON.stringify(finishSnapshot(r.patches)) + '\n');
  }
  // analytics (D19): the stage's model/effort from the config, wall time since the asset's previous record, Δ score
  const ledger = ledgerFor(a), prevTs = ledger.length ? Date.parse(ledger[ledger.length - 1].ts) : NaN;
  const scores = new Map(ledger.filter(e => isVersionScore(e) && e.version).map(e => [e.version!, e.score as number]));
  const prevBase = versionsIn(a).filter(x => parseVersion(x)!.kind === 'base' && parseVersion(x)!.n < v.n && scores.has(x)).pop();
  const ref = blind && !sole ? undefined : v.kind === 'finish' ? r.base : prevBase, delta = ref && scores.has(ref) ? Math.round((score - scores.get(ref)!) * 100) / 100 : undefined;
  const entry = {
    type: 'score' as const, asset: a.brief.id, version, pass, score, note, sourceHash: sourceHash(r.source),
    outputHash: r.strip.hash(), direction: { id: a.dir.id, version: a.dir.version }, metrics: r.report.metrics,
    conformance: { pass: r.report.pass, checks: r.report.checks }, stages: r.stages.keys, stageChecks: stageCheckLabels(r.stages.checks), ...(r.base && { base: r.base }),
    tokens: { code: codeTokens(r.source), edit: editTokens(prevSrc, r.source), ...(extra.measured as object | undefined) },
    imageTokens: reviews.length ? (reviews[reviews.length - 1].imageTokens as number) : undefined, by: 'agent' as const,
    ...stageModel(a, pass), ...(sole && { reviewModel: stageModel(a, 'b').reviewModel, sole: true }), ...(advisory && { advisory: true }),
    ...(Number.isFinite(prevTs) && { wallMs: Date.now() - prevTs }), ...(delta !== undefined && { delta }),
    ...(blind && !sole && scores.has(version) && { gap: Math.round((scores.get(version)! - score) * 100) / 100 }), ...Object.fromEntries(Object.entries(extra).filter(([k]) => k !== 'measured')),
  };
  appendLedger(a.ledgerPath, entry);
  return { ts: new Date().toISOString(), ...entry };
}

export async function passState(a: AssetDir): Promise<PassState & { stale?: string[] }> {
  const versions = versionsIn(a), finishBase: Record<string, string> = {};
  for (const v of versions) if (v.startsWith('finish.')) {
    const b = finishBaseOf(sourceOf(a, v));
    if (b) finishBase[v] = b;
  }
  const gates = gatesOf(a), ledger = ledgerFor(a);
  const st = planPasses({
    asset: a.brief.id, versions, ledger, revisionPasses: revisionPasses(a), finishPass: a.dir.pipeline.finishPass, finishBase,
    ...(a.project && { feedback: feedbackOf(a), extraRevisions: a.budget?.extraRevisions ?? 0, ...blindConfig(a.project) }),
    ...(gates.length && { gates, ...(await gateInputs(a, gates, versions, ledger)) }),
  });
  const lastFinish = versions.filter(v => v.startsWith('finish.')).pop();
  if (lastFinish && existsSync(join(a.path, `${lastFinish}.snapshot.json`))) {
    const stale = await staleOf(a, lastFinish);
    if (stale?.length) return { ...st, stale };
  }
  return st;
}

/**
 * `finish-stale` of a finish (its patches against the snapshot taken when it was scored), cached in `out/stale.json` under
 * a hash of everything the render reads: the finish and its base, the snapshot, the direction, the brief and the engine
 * build. `status` rendered every finished asset each time to learn this (#80).
 */
async function staleOf(a: AssetDir, version: string): Promise<string[] | undefined> {
  let key: string;
  try {
    const src = sourceOf(a, version), base = finishBaseOf(src);
    key = sourceHash([VERSION_LINE, src, base ? sourceOf(a, base) : '', readFileSync(join(a.path, `${version}.snapshot.json`), 'utf8'), JSON.stringify(a.dir), JSON.stringify(a.brief)].join('\0'));
  } catch { return (await renderVersion(a, version)).stale; }
  const cache = join(outDir(a), 'stale.json');
  try { const c = JSON.parse(readFileSync(cache, 'utf8')); if (c.version === version && c.key === key) return c.stale ?? undefined; } catch { /* no cache yet */ }
  const stale = (await renderVersion(a, version)).stale;
  try { mkdirSync(outDir(a), { recursive: true }); writeFileSync(cache, JSON.stringify({ version, key, stale: stale ?? null }) + '\n'); } catch { /* a read-only checkout: no cache */ }
  return stale;
}

/**
 * What the pass machine needs for stage gates (docs/STAGES.md §5.4): the stage keys recorded on each version's latest
 * score entry (a scored version of an older ledger has none: it is rendered once for its keys, only when the shape gate
 * is on) and the key of the current placeholder.
 */
async function gateInputs(a: AssetDir, gates: GateStage[], versions: string[], ledger: LedgerEntry[]): Promise<Pick<PlanInput, 'stageKeys' | 'placeholderKey'>> {
  const out: Pick<PlanInput, 'stageKeys' | 'placeholderKey'> = {};
  if (gates.includes('shape') || gates.includes('size')) {
    const keys: Record<string, StageKeys> = {}, size = gates.includes('size');
    for (const e of ledger) if (isVersionScore(e) && e.version && e.stages && typeof e.stages === 'object') keys[e.version] = e.stages as StageKeys;
    // the size gate also reads the blockout (base.v1 before any score) and older score lines written before the size key
    const want = (v: string) => parseVersion(v)!.kind === 'base' && (ledger.some(e => isVersionScore(e) && e.version === v) || (size && v === 'base.v1'));
    for (const v of versions) if (want(v) && (!keys[v] || (size && keys[v].size === undefined))) keys[v] = (await renderVersion(a, v)).stages.keys;
    out.stageKeys = keys;
  }
  if (gates.includes('placeholder')) { try { out.placeholderKey = placeholderKey(effectivePlaceholder(a)); } catch { /* no key: the gate stays open */ } }
  return out;
}

/** Review policy for the pass machine: the blind re-score (rev 9), the finishing-pass policy and the blind budget. */
function blindConfig(p: Project): Pick<PlanInput, 'blind' | 'finish' | 'approveMin' | 'blindRevisions' | 'blindOnly'> {
  const r = projectConfig(p).review, only = r.scoring === 'blind-only';
  return { finish: r.finish, approveMin: r.approveMin, blindRevisions: r.blindRevisions, ...((r.blind !== false || only) && { blind: { minScore: r.approveMin, maxGap: r.blindMaxGap } }), ...(only && { blindOnly: true }) };
}

/** `review.scoring` is `blind-only` in the asset's project (#79). */
export const blindOnlyOf = (a: AssetDir): boolean => !!a.project && projectConfig(a.project).review.scoring === 'blind-only';

/** Contact sheet of `n` seeded variants (variant 0 = defaults) and how many are distinct. */
export async function variantsSheet(a: AssetDir, version: string, n = 8): Promise<{ path: string; distinct: number; hashes: string[] }> {
  const items: { label: string; grid: Grid; bg?: string; context?: Grid }[] = [], hashes: string[] = [];
  for (let k = 0; k < n; k++) {
    const r = await renderVersion(a, version, { variant: k });
    hashes.push(r.strip.hash());
    items.push({ label: `#${k}${k ? '' : ' defaults'}`, grid: r.strip, bg: a.brief.review?.bg, context: a.brief.review?.iso ? iso.isoFloor(r.strip.w, r.strip.h) : undefined });
  }
  const distinct = new Set(hashes).size, cols = Math.min(4, n);
  const sheet = contactSheet(`${a.brief.id} ${version}: ${n} variants, ${distinct} distinct`, items, a.brief.review?.scale ?? 4, cols);
  const path = join(outDir(a), `variants-${version}.png`);
  writeGrid(path, sheet);
  return { path, distinct, hashes };
}

/** Pipeline stage of a pass → `models` key in artgen.config.json. */
export const stageKey = (pass: string): 'base' | 'revise' | 'finish' => (pass === 'r1' ? 'base' : pass.startsWith('f') ? 'finish' : 'revise');

/** The review tier that scores a pass: `blind` for blind re-scores, `reviewEarly` for r1/r2, else `review`. */
export const reviewKey = (pass: string): 'review' | 'reviewEarly' | 'blind' => (pass === 'b' ? 'blind' : pass === 'r1' || pass === 'r2' ? 'reviewEarly' : 'review');

/**
 * Model + effort recorded with a score: the config's mapping for the stage (`'default'` = the session's model), and
 * the reviewer's model for the pass's review tier (a tier left out of the config falls back to `models.review`).
 */
export function stageModel(a: AssetDir, pass: string): { model: string; effort: string; reviewModel: string } {
  const m = (a.project ? projectConfig(a.project).models : undefined) ?? {};
  const pick = (k: string) => { const v = (m as Record<string, unknown>)[k]; return v === undefined ? undefined : typeof v === 'string' ? { model: v, effort: 'default' } : { model: String((v as { model?: string })?.model ?? 'default'), effort: String((v as { effort?: string })?.effort ?? 'default') }; };
  const st = pick(stageKey(pass)) ?? { model: 'default', effort: 'default' };
  return { model: st.model, effort: st.effort, reviewModel: (pick(reviewKey(pass)) ?? pick('review'))?.model ?? 'default' };
}

/** The project's anchors of the asset's kind (fallback: all anchors), shown under every review sheet (R7). */
export function anchorsFor(a: AssetDir): { label: string; grid: Grid }[] {
  if (!a.project || !a.dir.anchors?.length) return [];
  const all = a.dir.anchors.map(f => ({ label: basename(f, '.png'), file: resolve(a.project!.art, f) })).filter(x => existsSync(x.file));
  const same = all.filter(x => x.label === a.brief.kind || (a.brief.kind === 'creature' && x.label === 'character') || (['tileset', 'texture'].includes(a.brief.kind) && x.label === 'tile'));
  return (same.length ? same : all).map(x => ({ label: `anchor ${x.label}`, grid: readGrid(x.file) }));
}

/** Source hash of a final as approved and exported: the base source plus, for a finish, its own source. */
export function finalHash(a: AssetDir, version: string): string {
  const v = parseVersion(version)!;
  if (v.kind === 'base') return sourceHash(sourceOf(a, version));
  const src = sourceOf(a, version), base = finishBaseOf(src);
  return sourceHash((base ? sourceOf(a, base) + '\n' : '') + src);
}
