// Bench recipes as the generation library takes them, for the tests: the brief, the latest base module and the direction,
// read straight from packages/artgen-core/bench (the command line's `openAsset` is a layer above this package).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Direction } from 'artgen-core/generate';
import { fnv1a64 } from './key.ts';
import type { AssetModule, FinishModule, LoadedRecipe } from './types.ts';

export const BENCH = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'artgen-core', 'bench');

const latest = (at: string, kind: 'base' | 'finish') => Math.max(...readdirSync(at).map(f => new RegExp(`^${kind}\\.v(\\d+)\\.js$`).exec(f)).filter(m => !!m).map(m => Number(m![1])));

/**
 * A bench asset (`pipeline/isochest`) as a loaded recipe and its direction: the latest base, or with `finish` the latest
 * finish and the base it is bound to, as a bundle would list an approved finish.
 */
export async function benchRecipe(id: string, o: { finish?: boolean } = {}): Promise<{ recipe: LoadedRecipe; dir: Direction; file: string; at: string }> {
  const at = join(BENCH, id), brief = JSON.parse(readFileSync(join(at, 'brief.json'), 'utf8'));
  let finish: FinishModule | undefined, version = `base.v${latest(at, 'base')}`, fin = '';
  if (o.finish) {
    const f = join(at, `finish.v${latest(at, 'finish')}.js`);
    finish = await import(pathToFileURL(f).href) as FinishModule;
    version = finish.base!;
    fin = readFileSync(f, 'utf8');
  }
  const file = join(at, `${version}.js`), source = readFileSync(file, 'utf8');
  const module = await import(pathToFileURL(file).href) as AssetModule, dir = JSON.parse(readFileSync(resolve(at, brief.direction), 'utf8')) as Direction;
  return {
    file, at, dir,
    recipe: { module, ...(finish && { finish }), entry: { id: brief.id, kind: brief.kind, brief, module: `${version}.js`, version, sourceHash: fnv1a64(source + fin), status: 'draft', can: [], params: {} } },
  };
}
