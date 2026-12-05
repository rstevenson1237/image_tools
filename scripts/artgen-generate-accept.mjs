// Generation library acceptance in a browser (docs/GENERATE.md §4.7, A1 accept 5): headless Chromium runs the released
// bundle of artgen-generate in a module worker, the way a game's worker pool will (docs/GENERATE.md §7.3). The worker
// imports the bundle and two bench recipes with `import()`, and generates the rigged bench biped (`r7/rigged-hero`) and a
// prop (`pipeline/isochest`), each twice. The page loads both through three's GLTFLoader, the biped with the runtime's
// `riggedModel`. Checks:
//
//   - each request gives identical bytes twice in the browser
//   - the biped loads as a rigged model: a clip per state (idle, walk, attack, hurt), three levels of detail, 12 bones
//   - the prop loads as a mesh per level of detail (A5: three by default)
//   - the page logs no errors
//
// Recorded, not required (§4.5): whether the browser's bytes match Node's for the same request, the times, and the longest
// gap between the page's frames while the worker ran.
//
//   node scripts/artgen-generate-accept.mjs [--out <dir>]   (npm run accept:generate)
// Needs Playwright with Chromium.
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, cpSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { bundle } from '../packages/artgen-generate/build.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };
const root = join(import.meta.dirname, '..'), bench = join(root, 'packages', 'artgen-core', 'bench');
const keep = arg('--out', ''), work = keep ? resolve(keep) : mkdtempSync(join(tmpdir(), 'artgen-generate-accept-'));
mkdirSync(join(work, 'recipes'), { recursive: true });
const failures = [];
const ok = (cond, m) => { console.log(`${cond ? '  ok  ' : '  FAIL'} ${m}`); if (!cond) failures.push(m); };
const sha = b => createHash('sha256').update(b).digest('hex');

// the library as released, and the page's own code (three and the runtime) as a game would bundle it
const lib = await bundle(work);
console.log(`· artgen-generate bundled: ${(lib.all.bytes / 1024).toFixed(1)} KB`);
writeFileSync(join(work, 'page-src.mjs'), `
  import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
  import { riggedModel } from 'artgen-runtime/three';
  globalThis.__three = { GLTFLoader, riggedModel };
`);
await build({ entryPoints: [join(work, 'page-src.mjs')], outfile: join(work, 'page.js'), bundle: true, format: 'esm', nodePaths: [join(root, 'node_modules')], absWorkingDir: root, logLevel: 'error' });

// the two recipes, as a bundle (A2) will list them: the module copied unchanged, the entry and the direction as data
const recipes = {};
for (const id of ['r7/rigged-hero', 'pipeline/isochest']) {
  const at = join(bench, id), brief = JSON.parse(readFileSync(join(at, 'brief.json'), 'utf8'));
  const n = Math.max(...readdirSync(at).map(f => /^base\.v(\d+)\.js$/.exec(f)?.[1]).filter(Boolean).map(Number)), version = `base.v${n}`;
  const source = readFileSync(join(at, `${version}.js`), 'utf8'), file = `recipes/${brief.id}.${sha(source).slice(0, 8)}.js`;
  cpSync(join(at, `${version}.js`), join(work, file));
  recipes[brief.id] = {
    module: file, dir: JSON.parse(readFileSync(resolve(at, brief.direction), 'utf8')),
    entry: { id: brief.id, kind: brief.kind, brief, module: file, version, sourceHash: sha(source).slice(0, 16), status: 'draft', can: [], params: {} },
  };
}

// Node's bytes for the same requests, from the same bundle
const nodeLib = await import(pathToFileURL(lib.all.file).href), node = {};
for (const [id, r] of Object.entries(recipes)) {
  const module = await import(pathToFileURL(join(work, r.module)).href), t0 = performance.now();
  const g = nodeLib.generateModel({ entry: r.entry, module }, r.dir);
  node[id] = { sha: sha(g.glb), ms: performance.now() - t0, key: g.key };
}

writeFileSync(join(work, 'worker.js'), `
  import { generateModel } from './artgen-generate.js';
  onmessage = async ({ data: { id, recipe } }) => {
    try {
      const module = await import('./' + recipe.module), runs = [];
      for (let i = 0; i < 2; i++) {
        const t0 = performance.now(), r = generateModel({ entry: recipe.entry, module }, recipe.dir);
        runs.push({ glb: r.glb, ms: performance.now() - t0, parts: r.ms, key: r.key, rigged: r.rigged, info: r.info });
      }
      postMessage({ id, runs }, runs.map(r => r.glb.buffer));
    } catch (e) { postMessage({ id, error: String(e && e.stack || e) }); }
  };
`);
writeFileSync(join(work, 'index.html'), '<!doctype html><meta charset="utf-8"><title>artgen-generate</title><script type="module" src="page.js"></script>');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const server = createServer((req, res) => {
  const p = join(work, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = existsSync(p) && statSync(p).isDirectory() ? join(p, 'index.html') : p;
  if (!file.startsWith(work) || !existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.goto(url);
  await page.waitForFunction(() => globalThis.__three, null, { timeout: 30_000 });
  console.log(`· Chromium ${browser.version()}; Node ${process.version}`);

  const out = await page.evaluate(async recipes => {
    const sha = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');
    const { GLTFLoader, riggedModel } = globalThis.__three, loader = new GLTFLoader(), worker = new Worker('worker.js', { type: 'module' });
    // the longest gap between frames while the worker generates
    let last = performance.now(), gap = 0, running = true;
    const tick = () => { const t = performance.now(); gap = Math.max(gap, t - last); last = t; if (running) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    const ask = id => new Promise(res => { worker.addEventListener('message', function on(e) { if (e.data.id === id) { worker.removeEventListener('message', on); res(e.data); } }); worker.postMessage({ id, recipe: recipes[id] }); });
    const result = {};
    for (const id of Object.keys(recipes)) {
      const m = await ask(id);
      if (m.error) { result[id] = { error: m.error }; continue; }
      const [a, b] = m.runs, t0 = performance.now(), parsed = await loader.parseAsync(a.glb.buffer.slice(0), ''), parse = performance.now() - t0;
      const r = { shas: [await sha(a.glb), await sha(b.glb)], ms: m.runs.map(x => Math.round(x.ms)), parts: a.parts, parse: Math.round(parse), key: a.key, rigged: a.rigged, bytes: a.glb.length };
      if (a.rigged) {
        const w = await riggedModel({ loadAsync: async () => loader.parseAsync(a.glb.buffer.slice(0), '') }, `${id}.rigged.glb`);
        let bones = 0;
        w.object.traverse(o => { if (o.isSkinnedMesh) bones = o.skeleton.bones.length; });
        w.play('walk'); w.update(100);
        Object.assign(r, { clips: Object.keys(w.clips), lods: w.lods.map(l => l.triangles), bones, state: w.state });
      } else {
        let meshes = 0;
        parsed.scene.traverse(o => { if (o.isMesh) meshes++; });
        r.meshes = meshes;
      }
      result[id] = r;
    }
    running = false;
    worker.terminate();
    return { result, gap: Math.round(gap) };
  }, recipes);

  for (const [id, r] of Object.entries(out.result)) {
    if (r.error) { ok(false, `${id}: ${r.error}`); continue; }
    ok(r.shas[0] === r.shas[1], `${id}: the same bytes twice in the browser (${(r.bytes / 1024).toFixed(0)} KB; ${r.ms.join(' ms, ')} ms; drawing ${r.parts.scene} ms, meshing ${r.parts.build} ms, writing ${r.parts.encode} ms; three.js parse ${r.parse} ms)`);
    ok(r.key === node[id].key, `${id}: the same key as Node (${r.key})`);
    if (r.rigged) {
      ok(['idle', 'walk', 'attack', 'hurt'].every(c => r.clips.includes(c)), `${id}: loads through riggedModel with clips ${r.clips.join(', ')}`);
      ok(r.lods.length === 3 && r.bones === 12 && r.state === 'walk', `${id}: three levels (${r.lods.join(' / ')} triangles), ${r.bones} bones, walks`);
    } else ok(r.meshes === 3, `${id}: loads as ${r.meshes} meshes, a level of detail each`);
    const same = r.shas[0] === node[id].sha;
    console.log(`  note ${id}: browser bytes ${same ? 'match' : 'DIFFER from'} Node's (Node took ${Math.round(node[id].ms)} ms)`);
  }
  console.log(`  note the longest gap between the page's frames while the worker ran: ${out.gap} ms`);
  for (const e of errors) ok(false, e);
} finally {
  await browser.close();
  server.close();
}
if (!keep) rmSync(work, { recursive: true, force: true });
if (failures.length) { console.log(`generation library acceptance FAILED (${failures.length})`); process.exit(1); }
console.log('generation library acceptance passed: the bundle generates the rigged biped and a prop in a browser worker, repeatably, and the runtime loads both');
