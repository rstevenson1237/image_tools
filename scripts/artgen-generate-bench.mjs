// The generation benchmark (A6 step 1, docs/BREADTH3D.md §6.2): the released bundle of artgen-generate generates a fixed
// set of bench assets through `generateModel`, five times each, in Node and in a headless Chromium module worker, and
// writes the median of each step to docs/metrics/generate.json.
//
// The set: the rigged hero, the warden (billboard-crawler), one prop (isochest), the tank, the tree (oak) and the kit,
// and a plain crate for the triangle count of a box. Each asset records the median of the whole call and of each step in
// `ModelResult.ms`, its triangles per level and its `.glb` size. In Chromium the worker also returns the model as arrays
// (`generateModelArrays`, timed separately); the page times a three.js parse of the `.glb` and building the same
// model's geometry and textures straight from the transferred arrays.
//
//   node scripts/artgen-generate-bench.mjs [--runs 5] [--only node|chromium] [--out docs/metrics/generate.json]   (npm run bench:generate)
// Chromium needs Playwright.
import { createReadStream, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, cpSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { bundle } from '../packages/artgen-generate/build.mjs';
import { openAsset } from '../packages/artgen-cli/src/asset.ts';
import { createHash } from 'node:crypto';

const sourceHash = s => createHash('sha256').update(s).digest('hex').slice(0, 16);
const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };
const root = join(import.meta.dirname, '..'), bench = join(root, 'packages', 'artgen-core', 'bench');
const RUNS = Number(arg('--runs', '5')), only = arg('--only', ''), outFile = resolve(root, arg('--out', 'docs/metrics/generate.json'));
const STEPS = ['scene', 'field', 'contour', 'decimate', 'uv', 'bake', 'skin', 'clips', 'encode'];

/** The set, by name: the asset's folder. */
const SET = {
  hero: join(bench, 'r7', 'rigged-hero'),
  warden: join(root, 'examples', 'billboard-crawler', 'art', 'assets', 'character', 'warden'),
  prop: join(bench, 'pipeline', 'isochest'),
  tank: join(bench, 'a4', 'tank'),
  tree: join(bench, 'a4', 'oak'),
  kit: join(bench, 'a4', 'crypt-kit'),
};

/** A plain crate: one box, a prop's budget. */
const CRATE = `export const meta = { brief: 'crate', pass: 'r1' };
function model(ctx) { const m = ctx.lib.t2.scene3d({ k: 2, unit: 0.05 }); m.add({ type: 'box', name: 'crate', x: -6, y: -6, z: 0, w: 12, d: 12, h: 12, mat: 'wood' }); return m; }
export function scene(ctx) { return model(ctx); }
export function render(ctx) { const [w, h] = ctx.size; return model(ctx).render(w, h, { renderer: 'raster', view: ctx.brief.view, scale: 1, at: [w / 2, Math.round(h * 0.85)], pivot: [0, 0, 0], facing: ctx.facing }); }
`;

const work = mkdtempSync(join(tmpdir(), 'artgen-generate-bench-'));
mkdirSync(join(work, 'recipes'), { recursive: true });

// each recipe as a bundle lists it: the module copied unchanged, the entry and the direction as data
const recipes = {};
for (const [name, at] of Object.entries(SET)) {
  const a = openAsset(at), n = Math.max(...readdirSync(at).map(f => /^base\.v(\d+)\.js$/.exec(f)?.[1]).filter(Boolean).map(Number)), version = `base.v${n}`;
  const source = readFileSync(join(at, `${version}.js`), 'utf8'), file = `recipes/${name}.js`;
  cpSync(join(at, `${version}.js`), join(work, file));
  recipes[name] = { module: file, dir: a.dir, entry: { id: a.brief.id, kind: a.brief.kind, brief: a.brief, module: file, version, sourceHash: sourceHash(source), status: 'draft', can: [], params: {} } };
}
{
  const brief = { id: 'crate', kind: 'prop', view: 'iso', size: [32, 32], states: ['idle'], height: 0.6 };
  writeFileSync(join(work, 'recipes', 'crate.js'), CRATE);
  recipes.crate = { module: 'recipes/crate.js', dir: openAsset(SET.tank).dir, entry: { id: 'crate', kind: 'prop', brief, module: 'recipes/crate.js', version: 'base.v1', sourceHash: sourceHash(CRATE), status: 'draft', can: [], params: {} } };
}

const median = xs => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return Math.round((s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) * 10) / 10; };
/** The medians of a set of runs: the whole call and each step. */
function summary(runs) {
  const r0 = runs[0];
  return {
    total: median(runs.map(r => r.ms)), ...Object.fromEntries(STEPS.map(k => [k, median(runs.map(r => r.parts[k] ?? 0))])),
    ...(runs[0].arrays !== undefined && { arrays: median(runs.map(r => r.arrays)) }),
    triangles: r0.lods, bytes: r0.bytes,
  };
}

const lib = await bundle(work), out = existsSync(outFile) ? JSON.parse(readFileSync(outFile, 'utf8')) : {};
console.log(`· artgen-generate bundled: ${(lib.all.bytes / 1024).toFixed(1)} KB; ${RUNS} runs each`);

if (only !== 'chromium') {
  const g = await import(pathToFileURL(lib.all.file).href), assets = {};
  for (const [name, r] of Object.entries(recipes)) {
    const module = await import(pathToFileURL(join(work, r.module)).href), runs = [];
    for (let i = 0; i < RUNS; i++) {
      const t0 = performance.now(), m = g.generateModel({ entry: r.entry, module }, r.dir, {}, { unreviewed: true });
      runs.push({ ms: performance.now() - t0, parts: m.ms, lods: m.info.lods.map(l => l.triangles), bytes: m.glb.length });
    }
    assets[name] = summary(runs);
    console.log(`  node     ${name.padEnd(7)} ${String(assets[name].total).padStart(7)} ms  ${STEPS.map(k => `${k} ${assets[name][k]}`).join(', ')}; triangles ${assets[name].triangles.join(' / ')}`);
  }
  out.node = { runtime: `Node ${process.version}`, assets };
}

if (only !== 'node') {
  const require = createRequire(import.meta.url), { chromium } = require('playwright');
  writeFileSync(join(work, 'page-src.mjs'), `
    import * as THREE from 'three';
    import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
    globalThis.__three = { THREE, GLTFLoader };
  `);
  await build({ entryPoints: [join(work, 'page-src.mjs')], outfile: join(work, 'page.js'), bundle: true, format: 'esm', nodePaths: [join(root, 'node_modules')], absWorkingDir: root, logLevel: 'error' });
  writeFileSync(join(work, 'worker.js'), `
    import * as g from './artgen-generate.js';
    onmessage = async ({ data: { id, recipe, runs: n } }) => {
      try {
        const module = await import('./' + recipe.module), runs = [];
        for (let i = 0; i < n; i++) {
          const t0 = performance.now(), m = g.generateModel({ entry: recipe.entry, module }, recipe.dir, {}, { unreviewed: true }), ms = performance.now() - t0;
          let arrays;
          if (g.generateModelArrays) { const t1 = performance.now(); g.generateModelArrays({ entry: recipe.entry, module }, recipe.dir, {}, { unreviewed: true }); arrays = performance.now() - t1; }
          runs.push({ ms, arrays, parts: m.ms, lods: m.info.lods.map(l => l.triangles), bytes: m.glb.length, glb: i === 0 ? m.glb : undefined });
        }
        const a = g.generateModelArrays ? g.generateModelArrays({ entry: recipe.entry, module }, recipe.dir, {}, { unreviewed: true }) : undefined;
        const transfer = a ? g.transferList(a) : [];
        postMessage({ id, runs, arrays: a }, [runs[0].glb.buffer, ...transfer]);
      } catch (e) { postMessage({ id, error: String(e && e.stack || e) }); }
    };
  `);
  writeFileSync(join(work, 'index.html'), '<!doctype html><meta charset="utf-8"><title>bench</title><script type="module" src="page.js"></script>');
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript' };
  const server = createServer((req, res) => {
    const p = join(work, decodeURIComponent(new URL(req.url, 'http://x').pathname)), file = existsSync(p) && statSync(p).isDirectory() ? join(p, 'index.html') : p;
    if (!file.startsWith(work) || !existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on('pageerror', e => console.log(`  pageerror: ${e.message}`));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => globalThis.__three, null, { timeout: 30_000 });
    const res = await page.evaluate(async ({ recipes, runs }) => {
      const { THREE, GLTFLoader } = globalThis.__three, loader = new GLTFLoader(), worker = new Worker('worker.js', { type: 'module' });
      const renderer = new THREE.WebGLRenderer({ canvas: new OffscreenCanvas(64, 64) });
      const ask = id => new Promise(res => { worker.addEventListener('message', function on(e) { if (e.data.id === id) { worker.removeEventListener('message', on); res(e.data); } }); worker.postMessage({ id, recipe: recipes[id], runs }); });
      /** Main-thread work to display from arrays: three textures per material, uploaded, and the geometry of each mesh. */
      const display = a => {
        const t0 = performance.now(), tex = (t, k) => { const x = new THREE.DataTexture(t[k], t.width, t.height); x.needsUpdate = true; renderer.initTexture(x); return x; };
        const mats = a.textures.map(t => new THREE.MeshStandardMaterial({ map: tex(t, 'color'), normalMap: tex(t, 'normal'), roughnessMap: tex(t, 'roughMetal') }));
        for (const m of a.meshes) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.BufferAttribute(m.position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
          g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2)); g.setIndex(new THREE.BufferAttribute(m.index, 1));
          new THREE.Mesh(g, mats[m.texture]);
        }
        return performance.now() - t0;
      };
      const out = {};
      for (const id of Object.keys(recipes)) {
        const m = await ask(id);
        if (m.error) { out[id] = { error: m.error }; continue; }
        const t0 = performance.now();
        await loader.parseAsync(m.runs[0].glb.buffer, '');
        out[id] = { runs: m.runs.map(({ glb: _, ...r }) => r), parse: performance.now() - t0, display: m.arrays ? display(m.arrays) : undefined };
      }
      worker.terminate();
      return out;
    }, { recipes, runs: RUNS });
    const assets = {};
    for (const [name, r] of Object.entries(res)) {
      if (r.error) { console.log(`  chromium ${name}: ${r.error}`); process.exitCode = 1; continue; }
      assets[name] = { ...summary(r.runs), parse: Math.round(r.parse * 10) / 10, ...(r.display !== undefined && { display: Math.round(r.display * 10) / 10 }) };
      const a = assets[name];
      console.log(`  chromium ${name.padEnd(7)} ${String(a.total).padStart(7)} ms  ${STEPS.map(k => `${k} ${a[k]}`).join(', ')}${a.arrays !== undefined ? `; arrays ${a.arrays} ms` : ''}; parse ${a.parse} ms${a.display !== undefined ? `, display ${a.display} ms` : ''}`);
    }
    out.chromium = { runtime: `Chromium ${browser.version()}`, assets };
  } finally {
    await browser.close();
    server.close();
  }
}

out.note = 'npm run bench:generate (docs/BREADTH3D.md §6.2): medians of each step in milliseconds, triangles per level, .glb bytes';
writeFileSync(outFile, `${JSON.stringify(out, null, 2)}\n`);
rmSync(work, { recursive: true, force: true });
console.log(`· wrote ${outFile}`);
