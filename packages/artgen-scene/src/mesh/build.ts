/**
 * A 3D-mode scene as a true 3D mesh (docs/MESHES.md §4): the scene's distance field, dual-contoured under a triangle
 * budget, smooth or faceted per part, laid out in box-projected UV charts and baked into colour, normal and
 * roughness-metal textures. The voxels are untouched: this is a second renderer of the same source.
 */
import type { DirContext } from '../direction.ts';
import type { Scene3D, V3 } from '../t2/scene3d.ts';
import { bakeTextures, type BakedTextures, type MeshLook } from './bake.ts';
import { contourBudget, type Contour } from './contour.ts';
import { decimate } from './decimate.ts';
import { sceneField, type SceneField, type Solid } from './field.ts';
import { timed } from './timing.ts';
import { layoutUvs, type TriMesh } from './uv.ts';

export type MeshMode = 'auto' | 'smooth' | 'faceted';

export interface MeshOptions {
  /** Triangles at most (default by kind, `meshBudget`). */
  budget?: number;
  /** `auto` (default): smooth normals for `toon` parts, faceted for `flat` ones. */
  mode?: MeshMode;
  /** Texels per model unit (default 4). */
  texels?: number;
  look?: MeshLook;
  /** Grain noise seed. */
  seed?: number;
  /** Shading of parts without `shade` (as the raster renderer's `shade`; default `flat`). */
  shade?: 'flat' | 'toon';
  /** The scene's field, when the caller has it already (levels of detail share one). */
  field?: SceneField;
  /** The previous level of detail (A6): its contour samples are reused, with no search (`contourBudget`'s `from`). */
  from?: MeshResult;
  /** Join flat faces into fewer triangles (A6, `decimate`; default true). */
  decimate?: boolean;
}

export interface MeshResult {
  mesh: TriMesh;
  textures: BakedTextures;
  /** Atlas size and the texel density used (it halves when the atlas would pass 2048). */
  atlas: [number, number];
  texels: number;
  charts: number;
  budget: number;
  mode: MeshMode;
  look: MeshLook;
  /** Contour grid: cells along the longest side, and the spacing in model units. */
  grid: { n: number; h: number };
  /** Model-unit box of the mesh. */
  bounds: [number, number, number, number, number, number];
  /** The contour before decimation, whose samples the next level of detail reuses. */
  contour?: Contour;
}

/** Triangle budgets by kind (docs/MESHES.md §4.1). */
export const MESH_BUDGETS: Record<string, number> = {
  character: 4000, creature: 4000, vehicle: 3000, building: 3000, prop: 1500, item: 1500, weapon: 1500, tile: 500, tileset: 500, texture: 500,
  // a kit (A4d) is a dozen pieces or more in one model
  kit: 8000,
  // a plant (A4c) has leaves as solid geometry; a grass clump should brief its own budget near 200
  plant: 1500,
};
export const meshBudget = (kind?: string): number => (kind && MESH_BUDGETS[kind]) || 2000;

/**
 * The side of a contour cell (model units) that a budget gives a model `extent` units across, about (A4b): a closed box
 * that size meshed at cell h has 12·(extent/h)² triangles, so h = extent·√(12 / budget). Real shapes have less surface
 * than their box, so the contour is finer than this: it is an upper bound to size thin parts by.
 */
export const meshCell = (budget: number, extent: number): number => (extent > 0 && budget > 0 ? extent * Math.sqrt(12 / budget) : 0);

/** The solid that paints triangle `t` (at its centroid). */
export function paintAt(field: { paint: SceneField['paint']; normal: SceneField['normal'] }, P: Float32Array, I: Uint32Array, t: number): Solid {
  const v = [0, 1, 2].map(k => I[t * 3 + k]), ctr: V3 = [0, 1, 2].map(a => (P[v[0] * 3 + a] + P[v[1] * 3 + a] + P[v[2] * 3 + a]) / 3) as V3;
  return field.paint(ctr, field.normal(...ctr));
}

/** Per-triangle values carried to the decimated triangles. */
export function pick<T extends Uint8Array | Uint16Array | Float32Array>(a: T, from: Uint32Array): T {
  const out = new (a.constructor as new (n: number) => T)(from.length);
  for (let i = 0; i < from.length; i++) out[i] = a[from[i]];
  return out;
}

/** Mesh a 3D-mode scene: contour the field under the budget, lay out the UVs, bake the textures. */
export function buildMesh(scene: Scene3D, o: MeshOptions = {}): MeshResult {
  const field = o.field ?? sceneField(scene), budget = o.budget ?? 2000, mode = o.mode ?? 'auto', look = o.look ?? 'pbr', texels = o.texels ?? 4;
  if (!field.bounds) throw new Error('mesh: the scene is empty');
  const [x0, y0, z0, x1, y1, z1] = field.bounds, pad = 1 / scene.k;
  const normal = (x: number, y: number, z: number) => field.normal(x, y, z);
  const c = contourBudget(field.sdf, normal, [x0 - pad, y0 - pad, z0 - pad, x1 + pad, y1 + pad, z1 + pad], budget, undefined, { sign: field.sign, from: o.from?.contour });
  const tris0 = c.indices.length / 3, part0 = new Uint16Array(tris0), smooth0 = new Uint8Array(tris0), key = new Int32Array(tris0), parts: string[] = [], pi = new Map<string, number>();
  const sway0 = field.solids.some(s => s.sway !== undefined) ? new Float32Array(tris0) : undefined, solid = new Map(field.solids.map((s, i) => [s, i]));
  for (let t = 0; t < tris0; t++) {
    const s = paintAt(field, c.positions, c.indices, t);
    if (!pi.has(s.part)) { pi.set(s.part, parts.length); parts.push(s.part); }
    part0[t] = pi.get(s.part)!;
    if (sway0) sway0[t] = Math.max(0, Math.min(1, s.sway ?? 0));
    smooth0[t] = mode === 'smooth' ? 1 : mode === 'faceted' ? 0 : (s.shade ?? o.shade ?? 'flat') === 'toon' ? 1 : 0;
    // flat triangles of the same part and paint may join a planar region (A6)
    key[t] = smooth0[t] ? -1 : part0[t] * field.solids.length + solid.get(s)!;
  }
  const d = o.decimate === false ? { positions: c.positions, indices: c.indices, from: Uint32Array.from({ length: tris0 }, (_, i) => i) } : decimate(c.positions, c.indices, key, c.h), P = d.positions, I = d.indices, part = pick(part0, d.from), smooth = pick(smooth0, d.from), sway = sway0 && pick(sway0, d.from);
  const uv = timed('uv', () => layoutUvs({ positions: P, indices: I, part, parts, smooth, ...(sway && { sway }), normal: p => field.normal(p[0], p[1], p[2]) }, texels));
  const textures = timed('bake', () => bakeTextures(uv.mesh, uv.width, uv.height, field, scene.dir as DirContext, { look, seed: o.seed }));
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], P[i + a]); hi[a] = Math.max(hi[a], P[i + a]); }
  return {
    mesh: uv.mesh, textures, atlas: [uv.width, uv.height], texels: uv.texels, charts: uv.charts, budget, mode, look,
    grid: { n: c.n, h: c.h }, bounds: [lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]], contour: c,
  };
}

