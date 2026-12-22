declare const __SOUNDGEN_VERSION__: string | undefined;
/** The version of the library (set when the bundle is built; `dev` from this repo's sources). */
export const VERSION: string = typeof __SOUNDGEN_VERSION__ === 'string' ? __SOUNDGEN_VERSION__ : 'dev';

/**
 * Rises when, and only when, the samples for an unchanged request can change (docs/SOUNDGEN.md A.1). It is the first part of
 * every key, so a rise empties every cache.
 */
export const GENERATION = 1;
