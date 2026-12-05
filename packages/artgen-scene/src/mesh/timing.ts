/**
 * Step timings for the generation benchmark (A6, docs/BREADTH3D.md §6.1): each meshing step adds its milliseconds here,
 * and `generateModel` reads them into `ModelResult.ms`. Timings never change the bytes of a model.
 */

/** The meshing steps a model's time is split into. */
export type MeshStep = 'field' | 'contour' | 'decimate' | 'uv' | 'bake' | 'skin' | 'clips';

const clock = (): number => globalThis.performance?.now() ?? Date.now();
let steps: Record<MeshStep, number> = blank();

function blank(): Record<MeshStep, number> { return { field: 0, contour: 0, decimate: 0, uv: 0, bake: 0, skin: 0, clips: 0 }; }

/** Run `f`, adding its time to `step`. */
export function timed<T>(step: MeshStep, f: () => T): T {
  const t0 = clock();
  try { return f(); } finally { steps[step] += clock() - t0; }
}

/** Start counting afresh; returns the counts so far. */
export function resetSteps(): Record<MeshStep, number> { const s = steps; steps = blank(); return s; }
