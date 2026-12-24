/**
 * Reviewed variants (A3, docs/GENERATE.md §6): `artgen sweep <asset>` generates every variant a brief's `vary` block
 * allows, runs the checks on each and draws a contact sheet; `artgen approve` then records the approval of the counted set
 * (`approveVary`), which `export --recipes` writes into the bundle and the generation library enforces.
 *
 *   variants 1..vary.variants          each generated and checked: the sprite gate, and the mesh and skin checks of
 *                                      its model when the recipe builds one (all of them up to 256, a spread sample above)
 *                                      and its game data against variant 0's (A5): a collision size 15 % off, a
 *                                      speed or event 10 % off, fails it (after scaling by height, with vary.scales)
 *   each open parameter                its lowest, middle and highest value, on a few of those variants
 *   art/sheets/sweep-<id>.png          the contact sheet: `--sample` variants, always with the ones nearest the extremes
 *                                      of each parameter (a bench asset: its out/<id>-sweep.png)
 *   ledger: sweep                      the result, for the version, source hash and direction version swept
 */
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { contactSheet, paramSchema, resolveParams, type BriefVary, type Grid, type LedgerEntry, type OpenValues } from 'artgen-core';
import { modelBuild } from 'artgen-generate/model.ts';
import { gameDrift } from 'artgen-scene/mesh/game.ts';
import type { LoadedRecipe } from 'artgen-generate';
import { contextFor, ledgerFor, loadBase, passState, renderVersion, versionsIn, type AssetDir } from './asset.ts';
import { initNodeSvg, writeGrid } from './node.ts';
import type { Project } from './project.ts';
import { buildsScene, recipeSources, recipeVersion } from './recipes.ts';
import { appendLedger } from './workflow.ts';

/** Above this many variants the sweep generates a spread sample of this many (docs/GENERATE.md §8, settled by A3). */
export const SWEEP_ALL_UP_TO = 256;
/** How many of the swept variants each open parameter's values are tried on. */
export const PROBE_VARIANTS = 4;

/** The variant numbers a sweep generates: all of 1..n up to 256 (or with `all`), else 256 spread evenly from 1 to n. */
export function sweepVariants(n: number, all = false): number[] {
  if (all || n <= SWEEP_ALL_UP_TO) return Array.from({ length: n }, (_, i) => i + 1);
  return [...new Set(Array.from({ length: SWEEP_ALL_UP_TO }, (_, i) => Math.round(1 + (i * (n - 1)) / (SWEEP_ALL_UP_TO - 1))))];
}

/** An open parameter's lowest, middle and highest value (a list: its first, middle and last), without repeats. */
export function probeValues(allowed: OpenValues): unknown[] {
  const xs = Array.isArray(allowed) ? [allowed[0], allowed[Math.floor((allowed.length - 1) / 2)], allowed[allowed.length - 1]] : [allowed.min, (allowed.min + allowed.max) / 2, allowed.max];
  return xs.filter((x, i) => xs.findIndex(y => JSON.stringify(y) === JSON.stringify(x)) === i);
}

/** `k` of a list, spread evenly from its first to its last. */
const spread = <T>(xs: T[], k: number): T[] => (xs.length <= k ? [...xs] : [...new Set(Array.from({ length: k }, (_, i) => xs[Math.round((i * (xs.length - 1)) / Math.max(1, k - 1))]))]);

export interface SweepFailure { what: 'sprites' | 'model'; id: string; detail: string }

export interface SweepRun {
  variant: number;
  /** The open parameter set on this run, when it is a probe. */
  params?: Record<string, unknown>;
  /** Every declared parameter's value on this run. */
  values: Record<string, unknown>;
  failures: SweepFailure[];
  /** Where the sprite was probably cut off by its frame (the `frame-edge` stage check): a flag, never a failure. */
  edge?: string;
}

export interface SweepResult {
  asset: string;
  /** The version swept (the final, else the latest base) and the base its model is made from. */
  version: string; base: string;
  /** As `export --recipes` hashes the recipe: an approval names it, and lapses when it changes. */
  sourceHash: string;
  direction: { id: string; version: number };
  variants: number; open: Record<string, OpenValues>;
  /** How many variant numbers were generated (all of them up to 256), and every run with the open parameters' probes. */
  swept: number; runs: number; sampled: boolean;
  model: boolean; pass: boolean;
  /** The runs that failed a check, each with its variant number and parameter values. */
  failures: SweepRun[];
  /** The runs that reach their frame's edge, passing or not (#117). */
  edges: SweepRun[];
  sheet: string; shown: string[];
  logged: boolean; ms: number;
}

const isRange = (s: { type: string }) => s.type === 'range';

/** A run that throws counts as a failure of what it was generating. */
function attempt(what: SweepFailure['what'], f: () => SweepFailure[]): SweepFailure[] {
  try { return f(); } catch (e) { return [{ what, id: 'error', detail: (e as Error).message.split('\n')[0] }]; }
}

/** Variant 0's model, or nothing when it does not build (each run then reports its own failure). */
function attempt0<T>(f: () => T): T | undefined {
  try { return f(); } catch { return undefined; }
}

/** The version a sweep checks: the final the bundle would export (with the base it binds), else the latest base. */
export async function sweepVersion(a: AssetDir): Promise<{ base: string; finish?: string; version: string }> {
  const st = await passState(a), final = st.next.action === 'ready' ? st.next.final : undefined;
  if (!final && !versionsIn(a).some(v => v.startsWith('base.'))) throw new Error(`${a.brief.id}: no base version to sweep`);
  const v = recipeVersion(a, { final });
  return { ...v, version: v.finish ?? v.base };
}

/** The project an asset belongs to, or for a bench asset a stand-in that names files relative to the working directory. */
const projectOf = (a: AssetDir): Project => a.project ?? { root: process.cwd(), art: dirname(resolve(a.path)) };

/** The hash a variant approval must name for an asset as it is now (`export --recipes`' `sourceHash`). */
export async function currentHash(a: AssetDir): Promise<{ hash: string; version: string }> {
  const v = await sweepVersion(a);
  return { hash: recipeSources(projectOf(a), a, v).hash, version: v.version };
}

/**
 * `artgen sweep` (§6.3): generate and check every variant the brief's `vary` block allows, and each open parameter's
 * extremes on a few of them; draw the contact sheet; log the result when the asset is a project's (or `ledger` is given).
 */
export async function sweepAsset(a: AssetDir, o: { sample?: number; sheet?: string; all?: boolean; log?: boolean } = {}): Promise<SweepResult> {
  const t0 = performance.now(), id = a.brief.id, vary = a.brief.vary as BriefVary | undefined;
  if (!vary) throw new Error(`${id}: the brief has no vary block — add one (brief add ${id} … --vary 64 [--open name=min..max]) to sweep its variants`);
  await initNodeSvg();
  const v = await sweepVersion(a), { hash } = recipeSources(projectOf(a), a, v), { module } = await loadBase(a, v.base);
  const declared = (module.params ?? {}) as Record<string, unknown>, schema = paramSchema(declared), open = vary.open ?? {};
  const unknown = Object.keys(open).filter(k => !(k in declared));
  if (unknown.length) throw new Error(`${id} ${v.base}: vary.open names ${unknown.join(', ')}, which the recipe does not declare (its params: ${Object.keys(declared).join(', ') || 'none'})`);
  const recipe: LoadedRecipe = { module, entry: { id, kind: a.brief.kind, brief: a.brief, module: `${v.base}.js`, version: v.base, sourceHash: hash, status: 'draft', can: [], params: schema } };
  const model = buildsScene(module, a.dir, a.brief), label = `${id} ${v.base}`;

  const numbers = sweepVariants(vary.variants, o.all), plan: { variant: number; params?: Record<string, unknown> }[] = numbers.map(variant => ({ variant }));
  for (const [k, allowed] of Object.entries(open)) for (const x of probeValues(allowed)) for (const variant of spread(numbers, PROBE_VARIANTS)) plan.push({ variant, params: { [k]: x } });

  // game data holds for every variant only if it stays near variant 0's (A5, docs/BREADTH3D.md §5.2)
  const scales = vary.scales?.height, v0 = model ? attempt0(() => modelBuild(recipe, a.dir, { variant: 0 }, {}, label).result) : undefined;
  const h0 = resolveParams(declared, 0, {}).height;
  const runs: (SweepRun & { grid?: Grid })[] = [];
  for (const q of plan) {
    let grid: Grid | undefined, edge: string | undefined;
    const failures: SweepFailure[] = [];
    try {
      const r = await renderVersion(a, v.version, { variant: q.variant, ...(q.params && { params: q.params }) });
      grid = r.render.cells[0]?.grid;
      edge = r.stages.checks.find(c => c.id === 'frame-edge')?.detail;
      failures.push(...r.report.checks.filter(c => c.status === 'fail').map(c => ({ what: 'sprites' as const, id: c.id, detail: c.detail ?? '' })));
    } catch (e) { failures.push({ what: 'sprites', id: 'error', detail: (e as Error).message.split('\n')[0] }); }
    const values = resolveParams(declared, q.variant, q.params ?? {});
    if (model) failures.push(...attempt('model', () => {
      const b = modelBuild(recipe, a.dir, q, {}, label), m = b.result, out = m.checks.filter(c => c.status === 'fail').map(c => ({ what: 'model' as const, id: c.id, detail: c.detail }));
      const ratio = typeof values.height === 'number' && typeof h0 === 'number' && h0 > 0 ? values.height / h0 : 1;
      const drift = v0 ? gameDrift(v0.info, m.info, { ratio, scales, voxel: m.info.metresPerUnit / b.scene.k }) : [];
      if (drift.length) out.push({ what: 'model', id: 'game-drift', detail: drift.join('; ') });
      return out;
    }));
    runs.push({ variant: q.variant, ...(q.params && { params: q.params }), values: Object.fromEntries(Object.keys(schema).concat(Object.keys(q.params ?? {})).map(k => [k, values[k]])), failures, ...(edge && { edge }), grid });
  }

  // the sheet: failures first, then a few that reach their frame's edge, then the variants nearest each range parameter's extremes and the open parameters' extremes, then a spread of the rest
  const sample = Math.max(1, o.sample ?? 16), plain = runs.filter(r => !r.params), picked: typeof runs = [], notes = new Map<SweepRun, string[]>();
  const fmt = (x: unknown) => (typeof x === 'number' ? String(Math.round(x * 1000) / 1000) : JSON.stringify(x));
  const add = (r: (typeof runs)[number] | undefined, note?: string) => {
    if (!r || !r.grid) return;
    if (note) notes.set(r, [...(notes.get(r) ?? []), note]);
    if (!picked.includes(r)) picked.push(r);
  };
  for (const r of runs.filter(x => x.failures.length).slice(0, sample)) add(r);
  // when most runs reach the edge the default does too, and the sheet shows it whichever are picked
  const cut = runs.filter(x => x.edge && !x.failures.length);
  if (cut.length < runs.length / 2) for (const r of cut.slice(0, Math.ceil(sample / 4))) add(r);
  for (const [k, s] of Object.entries(schema)) if (isRange(s)) {
    const by = plain.filter(r => typeof r.values[k] === 'number').sort((x, y) => (x.values[k] as number) - (y.values[k] as number));
    if (by.length) { add(by[0], `${k} ${fmt(by[0].values[k])}`); add(by[by.length - 1], `${k} ${fmt(by[by.length - 1].values[k])}`); }
  }
  for (const [k, allowed] of Object.entries(open)) {
    const ps = probeValues(allowed), first = runs.find(r => r.params);
    for (const x of [ps[0], ps[ps.length - 1]]) add(runs.find(r => r.params && JSON.stringify(r.params[k]) === JSON.stringify(x) && r.variant === first?.variant));
  }
  for (const r of spread(plain, sample)) { if (picked.length >= sample) break; add(r); }
  for (const r of plain) { if (picked.length >= sample) break; add(r); }
  const items = picked.map(r => ({
    label: `v${r.variant}${r.params ? ' ' + Object.entries(r.params).map(([k, x]) => `${k}=${fmt(x)}`).join(' ') : ''}${notes.has(r) ? ` (${notes.get(r)!.join(', ')})` : ''}${r.failures.length ? ' FAIL' : ''}${r.edge ? ' EDGE' : ''}`,
    grid: r.grid!, bg: a.brief.review?.bg ?? a.dir.background, context: contextFor(a, r.grid!),
  }));
  const bare = runs.map(({ grid: _, ...r }) => r), failures = bare.filter(r => r.failures.length), edges = bare.filter(r => r.edge), pass = !failures.length;
  const title = `${id} ${v.version}: ${numbers.length}${numbers.length < vary.variants ? ` of ${vary.variants}` : ''} variants${Object.keys(open).length ? ` + open ${Object.keys(open).join(', ')}` : ''}, ${pass ? 'all pass' : `${failures.length} fail`}`;
  const sheetFile = o.sheet ? resolve(o.sheet) : a.project ? join(a.project.art, 'sheets', `sweep-${id}.png`) : join(a.path, 'out', `${id}-sweep.png`);
  writeGrid(sheetFile, contactSheet(title, items, a.brief.review?.scale ?? 4, Math.min(8, Math.ceil(Math.sqrt(items.length)))));

  const direction = { id: a.dir.id, version: a.dir.version }, logged = o.log ?? !!a.project;
  if (logged) appendLedger(a.ledgerPath, {
    type: 'sweep', asset: id, version: v.version, base: v.base, sourceHash: hash, direction, variants: vary.variants, open, swept: numbers.length, runs: runs.length, passed: pass,
    failures: failures.slice(0, 20).map(f => ({ variant: f.variant, ...(f.params && { params: f.params }), values: f.values, checks: f.failures.map(x => `${x.what}:${x.id}`) })),
    ...(edges.length && { edges: edges.length }), sheet: relative(dirname(a.ledgerPath), sheetFile).split('\\').join('/'), by: 'agent',
  });
  return {
    asset: id, version: v.version, base: v.base, sourceHash: hash, direction, variants: vary.variants, open, swept: numbers.length, runs: runs.length, sampled: numbers.length < vary.variants,
    model, pass, failures, edges, sheet: relative(process.cwd(), sheetFile), shown: items.map(x => x.label), logged, ms: Math.round(performance.now() - t0),
  };
}

/** Refuse unless the asset's latest sweep passed for the recipe and the direction as they are now (§6.3). */
export async function sweepHolds(a: AssetDir): Promise<{ vary: BriefVary; hash: string; version: string; sweep: LedgerEntry }> {
  const id = a.brief.id, vary = a.brief.vary as BriefVary | undefined;
  if (!vary) throw new Error(`${id}: the brief has no vary block, so there are no variants to approve`);
  const { hash, version } = await currentHash(a), sweep = [...ledgerFor(a)].reverse().find(e => e.type === 'sweep');
  if (!sweep) throw new Error(`${id}: no sweep of its variants yet — run artgen sweep ${id}, show the user the sheet, then approve (A3)`);
  if (sweep.sourceHash !== hash) throw new Error(`${id}: the recipe or its brief changed since the last sweep (of ${String(sweep.version)}) — run artgen sweep ${id} again before approving its variants`);
  if (sweep.direction?.version !== a.dir.version || sweep.direction?.id !== a.dir.id) throw new Error(`${id}: the last sweep was under direction v${sweep.direction?.version}, now v${a.dir.version} — run artgen sweep ${id} again`);
  if (sweep.passed !== true) throw new Error(`${id}: the last sweep failed (${(sweep.failures as unknown[] | undefined)?.length ?? '?'} runs, e.g. variant ${(sweep.failures as { variant: number }[] | undefined)?.[0]?.variant}) — fix the recipe or narrow vary, then sweep again`);
  return { vary, hash, version, sweep };
}

/**
 * The approval of an asset's variants (§6.3), refused unless its latest sweep passed for the recipe and the direction as
 * they are now. Records a `vary` ledger entry, which `export --recipes` writes into the bundle as the entry's `vary`.
 */
export async function approveVary(a: AssetDir, o: { note?: string; via?: string } = {}): Promise<LedgerEntry> {
  const id = a.brief.id, { vary, hash, version, sweep } = await sweepHolds(a);
  // keep the sheet the variants were approved from beside the asset approval's (art/sheets/approved/ is committed)
  let sheet = typeof sweep.sheet === 'string' ? sweep.sheet : undefined;
  if (sheet && a.project) {
    const src = resolve(dirname(a.ledgerPath), sheet), kept = join(a.project.art, 'sheets', 'approved', `${id}-${version}-variants.png`);
    if (existsSync(src)) { mkdirSync(dirname(kept), { recursive: true }); copyFileSync(src, kept); sheet = relative(dirname(a.ledgerPath), kept).split('\\').join('/'); }
  }
  const e = {
    type: 'vary' as const, asset: id, version, variants: vary.variants, open: vary.open ?? {}, sourceHash: hash, direction: { id: a.dir.id, version: a.dir.version },
    swept: sweep.swept as number, ...(sheet && { sheet }), note: o.note ?? '', by: 'user' as const, ...(o.via && { via: o.via }),
  };
  appendLedger(a.ledgerPath, e);
  return { ts: new Date().toISOString(), ...e };
}
