#!/usr/bin/env node
/**
 * The released file of artgen-generate (docs/GENERATE.md §4.1): `src/index.ts` bundled with esbuild into one minified ES
 * module with no imports, `dist/artgen-generate.js`, and `dist/artgen-generate.models.js` (the model path alone, to hold
 * its size budget). `bundle.test.ts` checks both.
 *
 *   node build.mjs [--out dir] [--version x.y.z]   (default: dist/, the artgen-dist version)
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const HERE = dirname(fileURLToPath(import.meta.url));
export const RELEASE = JSON.parse(readFileSync(join(HERE, '..', 'artgen-dist', 'package.json'), 'utf8')).version;

/** Size budgets, bytes: the model path, and everything (§4.1). */
export const BUDGET = { models: 350 * 1024, all: 500 * 1024 };

/** Build both bundles into `out`. Returns { all, models } with each file's path and size. */
export async function bundle(out = join(HERE, 'dist'), version = RELEASE) {
  out = resolve(out);
  const made = {};
  for (const [name, entry, file] of [['all', 'index.ts', 'artgen-generate.js'], ['models', 'models.ts', 'artgen-generate.models.js']]) {
    const r = await build({
      entryPoints: [join(HERE, 'src', entry)], outfile: join(out, file), bundle: true, format: 'esm', platform: 'neutral', target: 'es2022',
      mainFields: ['module', 'main'], minify: true, legalComments: 'none', metafile: true, logLevel: 'error',
      define: { __ARTGEN_VERSION__: JSON.stringify(version) },
    });
    made[name] = { file: join(out, file), bytes: Object.values(r.metafile.outputs)[0].bytes };
  }
  return made;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
  const made = await bundle(arg('--out'), arg('--version'));
  for (const [k, m] of Object.entries(made)) console.log(`${m.file}: ${(m.bytes / 1024).toFixed(1)} KB (budget ${BUDGET[k] / 1024} KB)`);
}
