// Kit acceptance (docs/BREADTH3D.md §4.9 accept 8, A4d): the bench crypt kit is meshed with `artgen mesh`, and headless
// Chromium (software WebGL) loads `crypt-kit.kit.glb` with three.js's GLTFLoader, builds a 6 × 6 room from its pieces
// (scripts/artgen-kit-accept.page.ts) and draws it. Checks:
//
//   - every piece the brief lists is a root node of the file
//   - no seam line on the floor: seen from straight above, the pixel columns and rows on the cells' edges are as bright as
//     the columns beside them, and no background shows through; as a control, the joint the template draws through each
//     cell's middle does show as a line under the same measure
//   - the room looks as stored: the perspective picture matches scripts/artgen-kit-accept.png (mean difference at most
//     2/255, at most 1 % of pixels off by more than 24/255)
//   - the page logs no errors
//
//   node scripts/artgen-kit-accept.mjs [--out <dir>] [--update]   (npm run accept:kit)
// --update rewrites the stored picture. Needs Playwright with Chromium.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { decodePNG } from '../packages/artgen-primitives/src/lib/png.ts';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { build } = require('esbuild');

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };
const root = join(import.meta.dirname, '..'), kitDir = join(root, 'packages', 'artgen-core', 'bench', 'a4', 'crypt-kit');
const keep = arg('--out', ''), work = keep ? resolve(keep) : mkdtempSync(join(tmpdir(), 'artgen-kit-accept-'));
const STORED = join(import.meta.dirname, 'artgen-kit-accept.png'), update = process.argv.includes('--update');
mkdirSync(work, { recursive: true });
const failures = [];
const ok = (cond, m) => { console.log(`${cond ? '  ok  ' : '  FAIL'} ${m}`); if (!cond) failures.push(m); };

execFileSync(process.execPath, [join(root, 'packages', 'artgen-cli', 'src', 'bin.ts'), 'mesh', kitDir, '--out', work], { stdio: 'ignore' });
const glb = readFileSync(join(work, 'crypt-kit.kit.glb'));
console.log(`· meshed the bench crypt kit (${Math.round(glb.length / 1024)} KB) into ${work}`);

const bundled = await build({ entryPoints: [join(import.meta.dirname, 'artgen-kit-accept.page.ts')], bundle: true, format: 'iife', platform: 'browser', target: 'es2022', write: false, logLevel: 'error' });
writeFileSync(join(work, 'page.js'), bundled.outputFiles[0].text);
writeFileSync(join(work, 'index.html'), '<!doctype html><meta charset="utf-8"><title>kit accept</title><body style="margin:0"><script src="page.js"></script>');

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let result;
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 600, height: 600 } });
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.goto(`file://${join(work, 'index.html')}`);
  result = await page.evaluate(b64 => globalThis.runAccept(b64), glb.toString('base64'));
} finally {
  await browser.close();
}
const png = url => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
writeFileSync(join(work, 'floor.png'), png(result.floor.png));
writeFileSync(join(work, 'room.png'), png(result.view.png));

// 1. the pieces
const brief = JSON.parse(readFileSync(join(kitDir, 'brief.json'), 'utf8')), want = brief.kit.pieces.flatMap(k => Array.from({ length: brief.kit.variants?.[k] ?? 1 }, (_, i) => (i ? `${k}.${i + 1}` : k)));
ok(want.every(n => result.pieces.includes(n)), `the file holds every listed piece (${want.length}: ${want.join(', ')})`);

// 2. the floor's seams, from above: 80 px a cell
const { w, h, rgba } = result.floor, lum = (x, y) => { const i = (y * w + x) * 4; return 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]; };
const bg = (x, y) => { const i = (y * w + x) * 4; return rgba[i] === 255 && rgba[i + 1] === 0 && rgba[i + 2] === 255; };
let holes = 0;
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (bg(x, y)) holes++;
ok(holes === 0, `the floor covers the room: ${holes} background pixels show through`);
// a line's strength: how far the mean of a 2 px band differs from the mean of the bands 3 px either side, along its length
const band = (axis, at) => {
  let s = 0, n = 0;
  for (let t = 0; t < (axis === 'x' ? h : w); t++) for (const d of [0, -1]) { s += axis === 'x' ? lum(at + d, t) : lum(t, at + d); n++; }
  return s / n;
};
const strength = (axis, at) => Math.abs(band(axis, at) - (band(axis, at - 3) + band(axis, at + 3)) / 2);
const seams = [], joints = [];
for (const axis of ['x', 'y']) for (let i = 1; i < 6; i++) { seams.push(strength(axis, i * 80)); joints.push(strength(axis, i * 80 - 40)); }
joints.push(strength('x', 440), strength('y', 440));
const worstSeam = Math.max(...seams), weakestJoint = Math.min(...joints), r1 = v => Math.round(v * 10) / 10;
ok(worstSeam <= 6, `no seam line between floor pieces: the strongest seam differs from beside it by ${r1(worstSeam)}/255 (at most 6)`);
ok(weakestJoint > 2 * Math.max(worstSeam, 3), `the measure sees a line: the template's joint through each cell differs by at least ${r1(weakestJoint)}/255`);

// 3. the stored picture
if (update || !existsSync(STORED)) {
  writeFileSync(STORED, png(result.view.png));
  console.log(`· wrote the stored picture ${STORED}`);
} else {
  const a = decodePNG(new Uint8Array(readFileSync(STORED))), b = decodePNG(new Uint8Array(png(result.view.png)));
  let sum = 0, far = 0, n = 0;
  if (a.w !== b.w || a.h !== b.h) ok(false, `the picture is ${b.w}×${b.h}, the stored one ${a.w}×${a.h}`);
  else {
    for (let i = 0; i < a.d.length; i += 4) {
      const d = Math.max(Math.abs(a.d[i] - b.d[i]), Math.abs(a.d[i + 1] - b.d[i + 1]), Math.abs(a.d[i + 2] - b.d[i + 2]));
      sum += d; n++; if (d > 24) far++;
    }
    ok(sum / n <= 2 && far / n <= 0.01, `the room matches the stored picture: mean difference ${r1(sum / n)}/255, ${r1((far / n) * 100)} % of pixels off by more than 24`);
  }
}
for (const e of errors) ok(false, e);
console.log(`· ${result.renderer}`);
if (!keep) rmSync(work, { recursive: true, force: true });
if (failures.length) { console.log(`kit acceptance FAILED (${failures.length})`); process.exit(1); }
console.log('kit acceptance passed: a 6 × 6 room from the bench crypt kit, no seam lines, as stored');
