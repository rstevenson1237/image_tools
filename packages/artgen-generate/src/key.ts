/**
 * The cache key of a request (docs/GENERATE.md §4.4): 16 hexadecimal digits, the FNV-1a 64-bit hash of eight parts
 * joined by a zero byte. Two requests with the same key produce the same bytes on one JavaScript engine. The algorithm
 * never changes without a rise of `GENERATION`; `key.test.ts` holds a table of requests and their keys.
 */
import { meshSettings, type BriefEntry, type Direction } from 'artgen-core/generate';
import type { GenerateRequest, ModelOptions, RecipeEntry, SpritesOptions } from './types.ts';
import { GENERATION } from './version.ts';

const OFFSET = 0xcbf29ce484222325n, PRIME = 0x100000001b3n, MASK = 0xffffffffffffffffn;
const utf8 = new TextEncoder();

/** FNV-1a, 64 bits, of a string's UTF-8 bytes, as 16 hexadecimal digits. */
export function fnv1a64(text: string): string {
  let h = OFFSET;
  for (const b of utf8.encode(text)) h = ((h ^ BigInt(b)) * PRIME) & MASK;
  return h.toString(16).padStart(16, '0');
}

/** JSON with every object's keys sorted (arrays keep their order; undefined fields are left out, as JSON does). */
export function sortedJson(v: unknown): string {
  return JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) && !ArrayBuffer.isView(x)
    ? Object.fromEntries(Object.keys(x).sort().map(k => [k, (x as Record<string, unknown>)[k]])) : x));
}

const dirHashes = new WeakMap<object, string>();

/** The hash of an art direction: FNV-1a 64 of its JSON with keys sorted. A bundle (§5.2) records it as `directionHash`. */
export function directionHash(dir: Direction): string {
  let h = dirHashes.get(dir);
  if (!h) dirHashes.set(dir, (h = fnv1a64(sortedJson(dir))));
  return h;
}

/** Model options with the defaults filled in from the brief and the kind, as the key hashes them. */
export function modelDefaults(brief: BriefEntry, o: ModelOptions = {}): Required<Pick<ModelOptions, 'budget' | 'mode' | 'texels' | 'look' | 'lods' | 'keys'>> & ModelOptions {
  return {
    ...meshSettings(brief, o), lods: o.lods ?? brief.mesh?.lods ?? 3, keys: o.keys ?? brief.mesh?.keys ?? 16,
    ...(o.form !== undefined && { form: o.form }), ...(o.rigid && { rigid: true }), ...(o.cell !== undefined && { cell: o.cell }), ...(o.scale !== undefined && { scale: o.scale }),
  };
}

/** Sprite options with the defaults filled in. */
export const spriteDefaults = (o: SpritesOptions = {}): Required<Pick<SpritesOptions, 'normals'>> => ({ normals: o.normals ?? true });

/** The cache key for a request. Needs only the bundle's data, not the loaded module. */
export function requestKey(entry: RecipeEntry, dirHash: string, what: 'model' | 'sprites', request: GenerateRequest = {}, options: object = {}): string {
  const filled = what === 'model' ? modelDefaults(entry.brief, options as ModelOptions) : spriteDefaults(options as SpritesOptions);
  return fnv1a64([
    String(GENERATION), what, entry.sourceHash, dirHash, String(request.variant ?? 0), sortedJson(request.params ?? {}), String(request.seed ?? 1), sortedJson(filled),
  ].join('\0'));
}
