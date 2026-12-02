/**
 * What the library enforces (docs/GENERATE.md §6.4, A3): a game may generate only what a person approved. Without an
 * approval (`entry.vary`) that is variant 0 with no overrides; with one, the variant numbers 1 to `variants` and
 * overrides of the `open` parameters inside their allowed values. Anything else is refused with an error naming the
 * asset, the request and the limit. `unreviewed: true` in the options turns a refusal into a console warning: that
 * switch is for development, and a game's release build must not set it.
 */
import type { Direction } from 'artgen-core/generate';
import type { GenerateRequest, RecipeEntry, VariantApproval } from './types.ts';

/** An `open` parameter's allowed values: a range, or a list of values. */
export type OpenValues = VariantApproval['open'][string];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Whether a value is inside an `open` parameter's allowed values. */
export function allowedValue(allowed: OpenValues, v: unknown): boolean {
  if (Array.isArray(allowed)) return allowed.some(x => same(x, v));
  return typeof v === 'number' && Number.isFinite(v) && v >= allowed.min && v <= allowed.max;
}

const limitText = (allowed: OpenValues) => (Array.isArray(allowed) ? `one of ${JSON.stringify(allowed)}` : `${allowed.min} to ${allowed.max}`);

/**
 * Why the entry's approval does not hold for this request, or why the request goes beyond it; undefined when the
 * request is allowed. An approval whose source hash or direction version no longer matches has lapsed, and counts as none.
 */
export function refusal(entry: RecipeEntry, direction: Pick<Direction, 'version'>, request: GenerateRequest = {}): string | undefined {
  const variant = request.variant ?? 0, params = request.params ?? {}, names = Object.keys(params);
  const lapsed = entry.vary && (entry.vary.sourceHash !== entry.sourceHash ? 'the recipe changed since' : entry.vary.direction !== direction.version ? `direction v${entry.vary.direction} became v${direction.version} since` : undefined);
  const vary = lapsed ? undefined : entry.vary;
  const none = lapsed ? `its variant approval has lapsed (${lapsed}: sweep and approve it again)` : 'it has no variant approval (artgen sweep, then artgen approve)';
  const what = `${entry.id}: ${JSON.stringify({ variant, ...(names.length && { params }) })} refused`;
  if (!Number.isInteger(variant) || variant < 0) return `${what}: a variant is a whole number from 0`;
  if (variant > 0) {
    if (!vary) return `${what}: only variant 0 may be generated, because ${none}`;
    if (variant > vary.variants) return `${what}: variant ${variant} is beyond the ${vary.variants} approved (1 to ${vary.variants})`;
  }
  for (const k of names) {
    if (!vary) return `${what}: no parameter may be set, because ${none}`;
    const allowed = Object.prototype.hasOwnProperty.call(vary.open, k) ? vary.open[k] : undefined;
    if (allowed === undefined) {
      const open = Object.keys(vary.open);
      return `${what}: ${k} is not an open parameter (${open.length ? `open: ${open.join(', ')}` : 'none is open'})`;
    }
    if (!allowedValue(allowed, params[k])) return `${what}: ${k} = ${JSON.stringify(params[k])} is outside its allowed values (${limitText(allowed)})`;
  }
  return undefined;
}

/** Throw the refusal, or with `unreviewed` warn on the console and go on. */
export function enforce(entry: RecipeEntry, direction: Pick<Direction, 'version'>, request: GenerateRequest | undefined, unreviewed: boolean | undefined): void {
  const why = refusal(entry, direction, request);
  if (!why) return;
  if (!unreviewed) throw new Error(why);
  console.warn(`artgen-generate: unreviewed: ${why}`);
}
