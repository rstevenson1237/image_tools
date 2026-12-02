declare const __ARTGEN_VERSION__: string | undefined;
/** The artgen release the library is part of (set when the bundle is built; `dev` from this repo's sources). */
export const VERSION: string = typeof __ARTGEN_VERSION__ === 'string' ? __ARTGEN_VERSION__ : 'dev';

/**
 * Rises when, and only when, the bytes produced for an unchanged request can change (docs/GENERATE.md §4.1). It is the
 * first part of every key, so a rise empties every cache. A1 to A6 ship as one release at generation 1 (§S6.5).
 */
export const GENERATION = 1;

/** Milliseconds, for the timings a result reports (the only use the library makes of the clock). */
export const now = (): number => globalThis.performance?.now() ?? Date.now();
