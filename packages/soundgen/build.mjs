#!/usr/bin/env node
/**
 * The released file of soundgen (docs/SOUNDGEN.md A.1): `src/index.ts` bundled with esbuild into one minified ES module with
 * no imports, `dist/soundgen.js`. `bundle.test.ts` checks its imports, its maths and its size.
 *
 *   node build.mjs [--out dir] [--version x.y.z]   (default: dist/, the version in package.json)
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const HERE = dirname(fileURLToPath(import.meta.url));
export const RELEASE = JSON.parse(readFileSync(join(HERE, 'package.json'), 'utf8')).version;
/** The size budget, bytes. */
export const BUDGET = 60 * 1024;

/** Build the bundle into `out`. Returns the file's path and size. */
export async function bundle(out = join(HERE, 'dist'), version = RELEASE) {
  const file = join(resolve(out), 'soundgen.js');
  const r = await build({
    entryPoints: [join(HERE, 'src', 'index.ts')], outfile: file, bundle: true, format: 'esm', platform: 'neutral', target: 'es2022',
    minify: true, legalComments: 'none', metafile: true, logLevel: 'error', define: { __SOUNDGEN_VERSION__: JSON.stringify(version) },
  });
  return { file, bytes: Object.values(r.metafile.outputs)[0].bytes };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
  const made = await bundle(arg('--out'), arg('--version'));
  console.log(`${made.file}: ${(made.bytes / 1024).toFixed(1)} KB (budget ${BUDGET / 1024} KB)`);
}
