/**
 * Recipes and models for games (A2, docs/GENERATE.md §5): `artgen export --recipes` writes the recipe bundle the generation
 * library (`artgen-generate`) reads, and `artgen export --models` writes each 3D recipe's model at build time.
 *
 *   <recipeDir>/recipes.json                   the bundle (RecipeBundle, `artgen schema recipes`)
 *   <recipeDir>/modules/<id>.<hash8>.js        each recipe's base module, copied unchanged
 *   <recipeDir>/modules/<id>.finish.<hash8>.js its finish module, when the approved final is a finish
 *   <recipesTs>                                typed recipe ids, each recipe's parameter names, the bundle's address
 *   <modelDir>/<id>.rigged.glb | <id>.mesh.glb  variant 0 of every recipe that builds a 3D scene (`--models`)
 *   <modelDir>/models.json                     what `--models` wrote; `assets.ts` lists it as `Models` on every export
 *
 * Recipes get everything through `ctx.lib`, so a bundled module has no import. The export refuses a module that imports,
 * naming the line, with one exception it resolves itself: a finish that replays the finish before it
 * (`import * as prev from './finish.vN.js'`, as `import-edit` and feedback finishes are written) has that finish folded in.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import {
  firstCell, paramSchema, parseVersion, RECIPE_BUNDLE_FORMAT, renderAsset, Scene3D, sourceHash, finishBaseOf,
  type AssetModule, type Direction, type ModelsTsEntry, type PackManifest,
} from 'artgen-core';
import { generateModel } from 'artgen-generate/model.ts';
import { directionHash, sortedJson } from 'artgen-generate/key.ts';
import { GENERATION } from 'artgen-generate/version.ts';
import type { ModelResult, RecipeEntry, VariantApproval } from 'artgen-generate';
import { ledgerFor, loadBase, openAsset, sourceOf, versionsIn, type AssetDir } from './asset.ts';
import { initNodeSvg } from './node.ts';
import { projectConfig, readJson, writeJson, type Project } from './project.ts';
import type { AssetRow } from './w2.ts';

/** The recipe bundle (§5.2): `recipes.json`. */
export interface RecipeBundle {
  format: typeof RECIPE_BUNDLE_FORMAT;
  /** The artgen release that wrote it. */
  generator: string;
  /** `GENERATION` of that release. */
  generation: number;
  /** The locked art direction, in full. */
  direction: Direction;
  directionHash: string;
  recipes: Record<string, RecipeEntry>;
}

/** The export paths of A2, from `art/artgen.config.json` → `export`, with their defaults. */
export function recipePaths(p: Project): { recipeDir: string; recipesTs: string; modelDir: string } {
  const e = projectConfig(p).export;
  return { recipeDir: e.recipeDir ?? 'public/assets/recipes', recipesTs: e.recipesTs ?? 'src/art/recipes.ts', modelDir: e.modelDir ?? 'public/assets/models' };
}

/** A file's address in the game: site-root under `public/` (`/assets/models/x.glb`), else the project-relative path. As the pack export addresses `pack.json`. */
export function siteUrl(dir: string, file: string): string {
  const pub = dir.replace(/\\/g, '/').replace(/^\.?\/?/, '');
  return pub.startsWith('public/') || pub === 'public' ? `/${pub.slice(7)}/${file}`.replace(/\/+/g, '/') : `${pub}/${file}`;
}

const rel = (p: Project, f: string) => relative(p.root, f).split('\\').join('/');

// ---- imports

/** The lines of a module's source that import (1-based), leaving out comments. */
export function importLines(src: string): { line: number; text: string }[] {
  const out: { line: number; text: string }[] = [];
  let inBlock = false;
  src.split('\n').forEach((raw, i) => {
    let code = raw;
    if (inBlock) { const end = code.indexOf('*/'); if (end < 0) return; code = code.slice(end + 2); inBlock = false; }
    code = code.replace(/\/\*.*?\*\//g, '');
    const open = code.indexOf('/*');
    if (open >= 0) { code = code.slice(0, open); inBlock = true; }
    code = code.replace(/(^|[^:])\/\/.*$/, '$1');
    if (/^\s*import\s*[\w{*'"$]/.test(code) || /^\s*export\s*(\*|\{[^}]*\})\s*from\b/.test(code) || /(^|[^\w$.])import\s*\(/.test(code)) out.push({ line: i + 1, text: raw.trim() });
  });
  return out;
}

const refuse = (file: string, at: { line: number; text: string }, why = 'a recipe module may not import: recipes draw everything through ctx.lib') =>
  new Error(`export --recipes refused ${file}:${at.line}: ${why} (${at.text})`);

/** A base module's source, refused when it imports. */
function baseSource(p: Project, a: AssetDir, version: string): string {
  const src = sourceOf(a, version), bad = importLines(src)[0];
  if (bad) throw refuse(rel(p, join(a.path, `${version}.js`)), bad);
  return src;
}

const PREV = /^\s*import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+['"]\.\/(finish\.v\d+)\.js['"]\s*;?\s*$/;
const EXPORT_DECL = /^(\s*)export\s+((?:async\s+)?function\s*\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/;

/**
 * A finish module with no import: each `import * as X from './finish.vN.js'` (a finish replaying the one before it) is
 * replaced by that finish's own source, folded the same way, in a function that returns its exports as `X`. Any other
 * import is refused with its line.
 */
export function foldFinish(p: Project, a: AssetDir, version: string, seen: string[] = []): string {
  if (seen.includes(version)) throw new Error(`export --recipes: ${a.brief.id}'s finishes import each other in a loop (${[...seen, version].join(' → ')})`);
  const file = rel(p, join(a.path, `${version}.js`)), src = sourceOf(a, version), bad = new Map(importLines(src).map(x => [x.line, x]));
  return src.split('\n').map((line, i) => {
    const at = bad.get(i + 1);
    if (!at) return line;
    const m = line.match(PREV);
    if (!m || !existsSync(join(a.path, `${m[2]}.js`))) throw refuse(file, at, 'a recipe module may not import (a finish may only replay an earlier finish of the same asset, import * as prev from \'./finish.vN.js\')');
    const inner = foldFinish(p, a, m[2], [...seen, version]).split('\n'), names: string[] = [];
    const body = inner.map((l, j) => {
      const d = l.match(EXPORT_DECL);
      if (d) { names.push(d[3]); return l.replace(/export\s+/, ''); }
      if (/^\s*export\b/.test(l)) throw refuse(rel(p, join(a.path, `${m[2]}.js`)), { line: j + 1, text: l.trim() }, 'a replayed finish may only export declarations (export const, export function)');
      return l;
    });
    return [`// ${m[2]}, folded in by artgen export --recipes (it was imported as ${m[1]})`, `const ${m[1]} = (() => {`, ...body, `return { ${names.join(', ')} };`, '})();'].join('\n');
  }).join('\n');
}

// ---- recipes

/** What a recipe's latest base or approved final is: the base module, and the finish when the final is one. */
export function recipeVersion(a: AssetDir, row: Pick<AssetRow, 'final'>): { base: string; finish?: string } {
  const latest = () => { const v = versionsIn(a).filter(x => x.startsWith('base.')).pop(); if (!v) throw new Error(`${a.brief.id}: no base version`); return v; };
  if (!row.final) return { base: latest() };
  const v = parseVersion(row.final)!;
  if (v.kind === 'base') return { base: row.final };
  const base = finishBaseOf(sourceOf(a, row.final));
  if (!base) throw new Error(`${a.brief.id} ${row.final}: export const base = 'base.vN' is required`);
  return { base, finish: row.final };
}

/** Whether a recipe's first cell builds a 3D-mode scene (so the library can make a model of it). */
export function buildsScene(module: AssetModule, dir: Direction, brief: AssetDir['brief']): boolean {
  let found = false;
  renderAsset(module, { dir, brief, cells: [firstCell(brief)], onScene: (_, sc) => { if (sc instanceof Scene3D) found = true; } });
  return found;
}

const statusOf = (s: AssetRow['status']): RecipeEntry['status'] => (s === 'approved' || s === 'exported' ? 'approved' : s === 'final' ? 'final' : 'draft');

/**
 * A recipe's sources as the bundle writes them (the base module, the folded finish) and their `sourceHash`: over both and
 * the brief's JSON with keys sorted. `artgen sweep` and `artgen approve` hash a recipe the same way, so a variant approval
 * names the hash the bundle entry carries.
 */
export function recipeSources(p: Project, a: AssetDir, v: { base: string; finish?: string }): { base: string; finish?: string; hash: string } {
  const base = baseSource(p, a, v.base), finish = v.finish ? foldFinish(p, a, v.finish) : undefined;
  return { base, finish, hash: sourceHash([base, finish ?? '', sortedJson(a.brief)].join('\n\0\n')) };
}

/** The variant approval (§6.3) that holds for a recipe: the latest `vary` entry in its ledger for this source hash and direction version. */
export function varyApproval(a: AssetDir, hash: string): VariantApproval | undefined {
  const e = [...ledgerFor(a)].reverse().find(x => x.type === 'vary' && x.sourceHash === hash && x.direction?.version === a.dir.version && x.direction?.id === a.dir.id);
  return e && { variants: e.variants as number, open: (e.open ?? {}) as VariantApproval['open'], sourceHash: hash, direction: a.dir.version, swept: e.swept as number };
}

/** One recipe's bundle entry, its sources as written, and variant 0's model (when it builds one). */
export async function recipeEntry(p: Project, row: AssetRow): Promise<{ entry: RecipeEntry; base: string; finish?: string; model?: ModelResult; module: AssetModule }> {
  await initNodeSvg();
  const a = openAsset(join(p.root, row.path)), b = a.brief, v = recipeVersion(a, row);
  const { base, finish, hash } = recipeSources(p, a, v), h8 = hash.slice(0, 8), vary = varyApproval(a, hash);
  const { module } = await loadBase(a, v.base);
  const entry: RecipeEntry = {
    id: b.id, kind: b.kind, brief: JSON.parse(JSON.stringify(b)), module: `modules/${b.id}.${h8}.js`, ...(finish && { finish: `modules/${b.id}.finish.${h8}.js` }),
    version: v.base, sourceHash: hash, status: statusOf(row.status), can: ['sprites'], params: paramSchema(module.params as Record<string, unknown> | undefined),
    ...(vary && { vary }),
  };
  let model: ModelResult | undefined;
  if (buildsScene(module, a.dir, b)) {
    model = generateModel({ entry, module }, a.dir);
    const i = model.info;
    entry.can = model.form === 'static' ? ['model', 'sprites'] : ['model', model.form, 'sprites'];
    // game data (A5, docs/BREADTH3D.md §5.7): variant 0's, with how it scales with an open parameter
    const scales = (b.vary as { scales?: Record<string, ('collision' | 'speed')[]> } | undefined)?.scales;
    entry.model = { height: i.height, bounds: i.bounds, clips: i.clips, lods: i.lods.map(l => l.distance), ...(i.parts && { parts: i.parts }), game: { ...i.game, ...(scales && { scales }) } };
    // a kit's dimensions and pieces, so a level builder can plan a level without generating (A4d)
    if (i.kit) entry.kit = i.kit;
  }
  return { entry, base, finish, model, module };
}

export interface RecipesExport {
  /** `recipes.json`, project-relative. */
  file: string;
  ts: string;
  recipes: { id: string; status: RecipeEntry['status']; version: string; finish?: string; can: RecipeEntry['can'] }[];
  skipped: { id: string; status: AssetRow['status'] }[];
  /** Module files of an earlier export that this one no longer lists. */
  removed: string[];
}

/**
 * `export --recipes` (§5.1): the approved assets (with `includeDrafts`, every asset with a base) as a recipe bundle, with
 * their modules and the typed `recipes.ts`. Writing it twice writes the same files.
 */
export async function exportRecipes(p: Project, dir: Direction, rows: AssetRow[], o: { includeDrafts?: boolean; generator?: string } = {}): Promise<RecipesExport> {
  const paths = recipePaths(p), out = join(p.root, paths.recipeDir), mods = join(out, 'modules');
  const recipes: Record<string, RecipeEntry> = {}, files = new Map<string, string>(), skipped: RecipesExport['skipped'] = [];
  for (const row of rows) {
    const ok = row.status === 'approved' || row.status === 'exported' || (o.includeDrafts && row.status !== 'brief');
    if (!ok) { skipped.push({ id: row.id, status: row.status }); continue; }
    const r = await recipeEntry(p, row);
    recipes[row.id] = r.entry;
    files.set(r.entry.module, r.base);
    if (r.entry.finish) files.set(r.entry.finish, r.finish!);
  }
  const bundle: RecipeBundle = { format: RECIPE_BUNDLE_FORMAT, generator: o.generator ?? 'artgen', generation: GENERATION, direction: dir, directionHash: directionHash(dir), recipes };
  mkdirSync(mods, { recursive: true });
  const removed = readdirSync(mods).filter(f => f.endsWith('.js') && !files.has(`modules/${f}`));
  for (const f of removed) rmSync(join(mods, f));
  for (const [f, src] of files) writeFileSync(join(out, f), src);
  writeJson(join(out, 'recipes.json'), bundle);
  const ts = join(p.root, paths.recipesTs);
  mkdirSync(dirname(ts), { recursive: true });
  writeFileSync(ts, recipesTs(bundle, siteUrl(paths.recipeDir, 'recipes.json')));
  return {
    file: rel(p, join(out, 'recipes.json')), ts: rel(p, ts), skipped, removed: removed.map(f => rel(p, join(mods, f))),
    recipes: Object.values(recipes).map(e => ({ id: e.id, status: e.status, version: e.version, ...(e.finish && { finish: rows.find(r => r.id === e.id)!.final }), can: e.can })),
  };
}

const ident = (s: string) => (/^[A-Za-z_$][\w$]*$/.test(s) ? s : JSON.stringify(s));

/** `recipes.ts`: the bundle's address, typed recipe ids, and each recipe's kind, status, abilities and parameter names. */
export function recipesTs(bundle: RecipeBundle, url: string): string {
  let out = '// Generated by `artgen export --recipes` — do not edit. Typed ids for the recipe bundle (docs/GENERATE.md §5).\n\n';
  if (url.startsWith('/')) out += "// The site base: Vite's BASE_URL when the game is served from a sub-path (e.g. GitHub Pages), else '/'.\n"
    + "const base: string = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';\n\n";
  out += `/** The bundle's address: fetch it, then import each recipe's module from beside it. */\nexport const RecipeBundle = ${url.startsWith('/') ? `\`\${base}${url.slice(1).replace(/[`\\$]/g, '\\$&')}\`` : JSON.stringify(url)};\n\n`;
  out += `/** The bundle's format and generation (a cache of generated results belongs to one generation). */\nexport const RecipeFormat = { format: ${bundle.format}, generation: ${bundle.generation}, directionHash: ${JSON.stringify(bundle.directionHash)} } as const;\n\n`;
  out += 'export const Recipes = {\n';
  for (const e of Object.values(bundle.recipes))
    out += `  ${ident(e.id)}: { id: ${JSON.stringify(e.id)}, kind: ${JSON.stringify(e.kind)}, status: ${JSON.stringify(e.status)}, can: ${JSON.stringify(e.can)}, params: ${JSON.stringify(Object.keys(e.params))} },\n`;
  out += '} as const;\n\nexport type RecipeId = keyof typeof Recipes;\nexport type ParamOf<K extends RecipeId> = (typeof Recipes)[K][\'params\'][number];\n';
  return out;
}

// ---- models

/** `models.json` in the model folder: what `export --models` wrote, so every later export can list it in `assets.ts`. */
export interface ModelsManifest {
  format: 1;
  generator: string;
  models: (Omit<ModelsTsEntry, 'url'> & { file: string; version: string })[];
}

export interface ModelsExport {
  dir: string;
  models: { id: string; file: string; version: string; rigged: boolean; form: ModelResult['form']; triangles: number }[];
  /** Model files of an earlier export that this one no longer writes. */
  removed: string[];
}

/**
 * `export --models` (§5.3): for every asset whose latest base builds a 3D scene, variant 0's model as `<id>.rigged.glb`,
 * `<id>.parts.glb` (articulated, A4a) or `<id>.mesh.glb` in the model folder (the bytes `artgen rig` or `artgen mesh`
 * writes), and `models.json`.
 */
export async function exportModels(p: Project, rows: AssetRow[], o: { generator?: string } = {}): Promise<ModelsExport> {
  await initNodeSvg();
  const dir = join(p.root, recipePaths(p).modelDir), list: ModelsManifest['models'] = [], written: { file: string; glb: Uint8Array }[] = [];
  const out: ModelsExport['models'] = [];
  for (const row of rows) {
    if (row.status === 'brief') continue;
    const a = openAsset(join(p.root, row.path)), version = versionsIn(a).filter(x => x.startsWith('base.')).pop();
    if (!version) continue;
    const { module, source } = await loadBase(a, version);
    if (!buildsScene(module, a.dir, a.brief)) continue;
    const entry: RecipeEntry = { id: a.brief.id, kind: a.brief.kind, brief: a.brief, module: `${version}.js`, version, sourceHash: sourceHash(source), status: statusOf(row.status), can: [], params: {} };
    const m = generateModel({ entry, module }, a.dir), file = `${a.brief.id}.${MODEL_SUFFIX[m.form]}.glb`;
    written.push({ file, glb: m.glb });
    list.push({
      id: a.brief.id, file, version, rigged: m.rigged, clips: m.info.clips, height: m.info.height, bounds: m.info.bounds, lods: m.info.lods.map(l => l.distance), game: m.info.game,
      ...(m.form === 'articulated' && { form: m.form, parts: m.info.parts }), ...(m.form === 'kit' && { form: m.form, kit: m.info.kit }),
    });
    out.push({ id: a.brief.id, file: rel(p, join(dir, file)), version, rigged: m.rigged, form: m.form, triangles: m.info.lods[0].triangles });
  }
  const prev = readModelsManifest(p), keep = new Set(written.map(w => w.file));
  const removed = (prev?.models ?? []).map(m => m.file).filter(f => !keep.has(f) && existsSync(join(dir, f)));
  for (const f of removed) rmSync(join(dir, f));
  mkdirSync(dir, { recursive: true });
  for (const w of written) writeFileSync(join(dir, w.file), w.glb);
  writeJson(join(dir, 'models.json'), { format: 1, generator: o.generator ?? 'artgen', models: list } satisfies ModelsManifest);
  return { dir: rel(p, dir), models: out, removed: removed.map(f => rel(p, join(dir, f))) };
}

/** The file name each form of model is written under: `<id>.<suffix>.glb`. */
export const MODEL_SUFFIX: Record<ModelResult['form'], string> = { static: 'mesh', rigged: 'rigged', articulated: 'parts', kit: 'kit' };

/** The model folder's `models.json`, when `export --models` has written one. */
export function readModelsManifest(p: Project): ModelsManifest | undefined {
  const f = join(p.root, recipePaths(p).modelDir, 'models.json');
  return existsSync(f) ? readJson<ModelsManifest>(f) : undefined;
}

/** The models `assets.ts` lists, with their addresses, when `export --models` has run. */
export function modelsTs(p: Project): ModelsTsEntry[] | undefined {
  const m = readModelsManifest(p), dir = recipePaths(p).modelDir;
  return m?.models.map(({ file, version: _, ...x }) => ({ id: x.id, url: siteUrl(dir, file), rigged: x.rigged, clips: x.clips, height: x.height, bounds: x.bounds, lods: x.lods, ...(x.game && { game: x.game }), ...(x.form && { form: x.form, ...(x.parts && { parts: x.parts }), ...(x.kit && { kit: x.kit }) }) }));
}

/** The pack manifests already on disk, for an `assets.ts` written without exporting packs (`export --models` alone). */
export function packsOnDisk(p: Project): { manifest: PackManifest; url: string }[] {
  const cfg = projectConfig(p), out: { manifest: PackManifest; url: string }[] = [];
  for (const pack of Object.keys(cfg.packs)) {
    const f = join(p.root, cfg.export.packDir, pack, 'pack.json');
    if (existsSync(f)) out.push({ manifest: JSON.parse(readFileSync(f, 'utf8')) as PackManifest, url: siteUrl(cfg.export.packDir, `${pack}/pack.json`) });
  }
  return out;
}
