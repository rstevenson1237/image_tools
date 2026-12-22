// soundgen acceptance in a browser (docs/SOUNDGEN.md S1 accepts 2 and 7, S2 accepts 1 and 6): headless Chromium runs the released
// bundle in a module worker, the way the game engine will, and renders the whole bench set. Checks:
//
//   - every sound's variants and every tune's layers have the stored hashes (`packages/soundgen/bench/hashes.json`), which the
//     package's tests hold Node to: the same samples in both
//   - no bench sound under 2 seconds takes more than 50 ms, and the 23-second tune of three layers takes under 1 second, the
//     first time each is asked for in a new worker after one small sound (the best of three workers, since a shared machine stalls)
//
//   node scripts/soundgen-accept.mjs   (npm run accept:soundgen)
// Needs Playwright with Chromium.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bundle } from '../packages/soundgen/build.mjs';
import { SOUNDS, TUNES } from '../packages/soundgen/src/testkit.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
const SOUND_MS = 50, TUNE_MS = 1000, WORKERS = 3, LONG_TUNE = 'deep-hall';
const failures = [], ok = (cond, m) => { console.log(`${cond ? '  ok  ' : '  FAIL'} ${m}`); if (!cond) failures.push(m); };

const work = mkdtempSync(join(tmpdir(), 'soundgen-accept-')), lib = await bundle(work), code = readFileSync(lib.file, 'utf8');
rmSync(work, { recursive: true, force: true });
const stored = JSON.parse(readFileSync(new URL('../packages/soundgen/bench/hashes.json', import.meta.url), 'utf8'));

const worker = `
  import { renderSound, renderTune } from './soundgen.js';
  const sha = async parts => {
    const all = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
    let at = 0;
    for (const p of parts) { all.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), at); at += p.byteLength; }
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', all))].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 16);
  };
  onmessage = async ({ data: { sounds, tunes, long } }) => {
    const out = { sounds: {}, tunes: {} };
    renderSound({ blocks: [{ kind: 'tone' }] });
    for (const { id, spec, style, seed } of sounds) {
      const hashes = [], ms = [];
      let seconds = 0;
      for (let variant = 0; variant < (spec.variants ?? 1); variant++) {
        const t = performance.now(), r = renderSound(spec, style, { seed, variant });
        ms.push(performance.now() - t); hashes.push(await sha([r.samples])); seconds = r.samples.length / r.rate;
      }
      out.sounds[id] = { hashes, ms: Math.max(...ms), seconds };
    }
    for (const { id, spec, style, seed } of [...tunes].sort((a, b) => (b.id === long) - (a.id === long))) {
      const t = performance.now(), r = renderTune(spec, style, { seed }), ms = performance.now() - t, hashes = [];
      for (const l of r.layers) hashes.push(await sha([l.samples]));
      out.tunes[id] = { hashes, ms, seconds: r.layers[0].samples.length / r.rate };
    }
    postMessage(out);
  };`;
const FILES = { '/': ['text/html', '<!doctype html><title>soundgen</title>'], '/soundgen.js': ['text/javascript', code], '/worker.js': ['text/javascript', worker] };
const server = createServer((req, res) => { const f = FILES[req.url]; if (!f) { res.writeHead(404).end(); return; } res.writeHead(200, { 'content-type': f[0] }).end(f[1]); });
await new Promise(r => server.listen(0, '127.0.0.1', r));

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  console.log(`· soundgen ${(lib.bytes / 1024).toFixed(1)} KB; Chromium ${browser.version()}; Node ${process.version}`);
  const runs = [];
  for (let i = 0; i < WORKERS; i++) {
    runs.push(await page.evaluate(job => new Promise((done, fail) => {
      const w = new Worker('worker.js', { type: 'module' });
      w.onmessage = e => { w.terminate(); done(e.data); };
      w.onerror = e => fail(new Error(e.message));
      w.postMessage(job);
    }), { sounds: SOUNDS, tunes: TUNES, long: LONG_TUNE }));
  }
  const best = (what, id) => Math.min(...runs.map(r => r[what][id].ms));
  for (const what of ['sounds', 'tunes']) {
    const list = what === 'sounds' ? SOUNDS : TUNES, differ = list.filter(({ id }) => runs.some(r => r[what][id].hashes.join() !== stored[what][id]?.join())).map(x => x.id);
    ok(!differ.length, `${list.length} ${what}: ${differ.length ? `samples differ from the stored ones: ${differ.join(', ')}` : 'the same samples as Node'}`);
  }
  const short = SOUNDS.filter(({ id }) => runs[0].sounds[id].seconds < 2).map(({ id }) => ({ id, ms: best('sounds', id) })).sort((a, b) => b.ms - a.ms);
  ok(short[0].ms <= SOUND_MS, `${short.length} sounds under 2 seconds: the slowest, ${short[0].id}, takes ${short[0].ms.toFixed(1)} ms (at most ${SOUND_MS})`);
  const long = runs[0].tunes[LONG_TUNE], ms = best('tunes', LONG_TUNE);
  ok(ms < TUNE_MS, `${LONG_TUNE}, ${long.seconds.toFixed(1)} seconds of ${long.hashes.length} layers: ${Math.round(ms)} ms (under ${TUNE_MS})`);
} finally { await browser.close(); server.close(); }
if (failures.length) { console.log(`soundgen acceptance FAILED (${failures.length})`); process.exit(1); }
console.log('soundgen acceptance passed');
