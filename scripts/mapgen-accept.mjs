// The same generated maps in every engine (#118): `engineCases` (packages/artgen-mapgen/src/engines.testkit.ts) run in this Node and in
// headless Chromium, and every digest compared. A digest covers every bit of a result: terrain fields, hexes, dungeons, their layouts, floors and
// tiles, and the bundled layouts solved as designs.
//
//   node scripts/mapgen-accept.mjs   (npm run accept:mapgen)
// Needs Playwright with Chromium.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { engineCases } from '../packages/artgen-mapgen/src/engines.testkit.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
const entry = fileURLToPath(new URL('../packages/artgen-mapgen/src/engines.testkit.ts', import.meta.url));
const made = await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'browser', target: 'es2022', write: false, logLevel: 'error' });
const code = made.outputFiles[0].text;

const server = createServer((req, res) => {
  const js = req.url === '/cases.js';
  res.writeHead(200, { 'content-type': js ? 'text/javascript' : 'text/html' }).end(js ? code : '<!doctype html><title>mapgen</title>');
});
await new Promise(r => server.listen(0, '127.0.0.1', r));

const browser = await chromium.launch();
let there;
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  console.log(`· Chromium ${browser.version()}; Node ${process.version}`);
  there = await page.evaluate(async () => (await import('/cases.js')).engineCases());
} finally { await browser.close(); server.close(); }

const here = engineCases(), names = Object.keys(here), differ = names.filter(n => here[n] !== there[n]);
if (differ.length || !names.length || names.length !== Object.keys(there).length) {
  console.log(`mapgen acceptance FAILED: ${differ.length} of ${names.length} results differ: ${differ.slice(0, 12).join(', ')}`);
  process.exit(1);
}
console.log(`mapgen acceptance passed: ${names.length} results, the same in both`);
