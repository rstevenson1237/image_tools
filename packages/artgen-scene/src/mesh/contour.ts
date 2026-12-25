/**
 * Dual contouring of a distance field (docs/MESHES.md §4): the field is sampled on a grid; every grid edge whose ends
 * differ in sign gives a quad of the four cells round it, and each cell's one vertex sits at the least-squares point of
 * the crossings' tangent planes (about their mean, kept inside the cell), so flat faces stay flat and
 * box edges stay sharp. The surface is closed by construction. `contourBudget` picks the largest grid whose triangle
 * count fits a budget (a binary search: the count only needs the samples).
 */
import type { V3 } from '../t2/scene3d.ts';
import type { Sdf } from './field.ts';
import { timed } from './timing.ts';

/** An indexed triangle surface in model units: one vertex per contoured cell. */
export interface Contour {
  positions: Float32Array;
  indices: Uint32Array;
  /** Cells along the longest side of the box. */
  n: number;
  /** Grid spacing, model units. */
  h: number;
}

interface Samples { v: Float32Array; nx: number; ny: number; nz: number; o: V3; h: number }

function sample(sdf: Sdf, box: [number, number, number, number, number, number], n: number): Samples {
  return timed('field', () => sampleGrid(sdf, box, n));
}

function sampleGrid(sdf: Sdf, box: [number, number, number, number, number, number], n: number): Samples {
  const L = Math.max(box[3] - box[0], box[4] - box[1], box[5] - box[2], 1e-6), h = L / n;
  // one empty cell all round, so every crossing has its four cells and the border is outside
  const dims = [0, 1, 2].map(a => Math.max(1, Math.ceil((box[a + 3] - box[a]) / h - 1e-9)) + 2);
  const o: V3 = [0, 1, 2].map(a => (box[a] + box[a + 3]) / 2 - (dims[a] * h) / 2) as V3;
  const [nx, ny, nz] = dims, v = new Float32Array((nx + 1) * (ny + 1) * (nz + 1));
  let i = 0;
  for (let z = 0; z <= nz; z++) for (let y = 0; y <= ny; y++) for (let x = 0; x <= nx; x++) {
    const border = x === 0 || y === 0 || z === 0 || x === nx || y === ny || z === nz;
    v[i++] = border ? Math.max(h, sdf(o[0] + x * h, o[1] + y * h, o[2] + z * h)) : sdf(o[0] + x * h, o[1] + y * h, o[2] + z * h);
  }
  return { v, nx, ny, nz, o, h };
}

const inside = (d: number) => d <= 0;

/** Triangles dual contouring would make at this grid: two per crossing edge. */
function crossings(s: Samples): number {
  const { v, nx, ny, nz } = s, X = 1, Y = nx + 1, Z = (nx + 1) * (ny + 1);
  let c = 0;
  for (let z = 0; z <= nz; z++) for (let y = 0; y <= ny; y++) for (let x = 0; x <= nx; x++) {
    const i = z * Z + y * Y + x, a = inside(v[i]);
    if (x < nx && a !== inside(v[i + X])) c++;
    if (y < ny && a !== inside(v[i + Y])) c++;
    if (z < nz && a !== inside(v[i + Z])) c++;
  }
  return c * 2;
}

/**
 * The least-squares offset d minimising Σ (nᵢ·d − bᵢ)², from A = Σ nᵢnᵢᵀ (row-major, symmetric) and b = Σ nᵢbᵢ: A's
 * eigenvectors by Jacobi rotations, and each direction whose eigenvalue is under a fiftieth of the largest left at 0 (the
 * truncated pseudo-inverse of classic dual contouring). So a cell on a box's edge or corner puts its vertex exactly on
 * the edge or corner, and a cell on a flat or gently curved patch stays at its crossings' mean along the patch.
 */
function qef(A: number[], b: V3): V3 {
  const a = A.slice(), v = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  for (let sweep = 0; sweep < 8; sweep++) {
    const off = Math.abs(a[1]) + Math.abs(a[2]) + Math.abs(a[5]);
    if (off < 1e-14) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      const apq = a[p * 3 + q];
      if (Math.abs(apq) < 1e-15) continue;
      const theta = (a[q * 3 + q] - a[p * 3 + p]) / (2 * apq), t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) {
        const akp = a[k * 3 + p], akq = a[k * 3 + q];
        a[k * 3 + p] = c * akp - s * akq; a[k * 3 + q] = s * akp + c * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[p * 3 + k], aqk = a[q * 3 + k];
        a[p * 3 + k] = c * apk - s * aqk; a[q * 3 + k] = s * apk + c * aqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = v[k * 3 + p], vkq = v[k * 3 + q];
        v[k * 3 + p] = c * vkp - s * vkq; v[k * 3 + q] = s * vkp + c * vkq;
      }
    }
  }
  const ev = [a[0], a[4], a[8]], top = Math.max(ev[0], ev[1], ev[2]), d: V3 = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    if (!(ev[i] > 0.02 * top) || ev[i] < 1e-12) continue;
    const proj = (v[i] * b[0] + v[3 + i] * b[1] + v[6 + i] * b[2]) / ev[i];
    for (let k = 0; k < 3; k++) d[k] += v[k * 3 + i] * proj;
  }
  return d;
}

/** A plane the surface ends in: across `axis`, at `at`, with nothing beyond it on `side`. */
export interface EndPlane { axis: 0 | 1 | 2; at: number; side: 1 | -1 }

function mesh(sdf: Sdf, normal: (x: number, y: number, z: number) => V3, s: Samples, planes: readonly EndPlane[] = []): Contour & { n: number } {
  const { v, nx, ny, nz, o, h } = s, X = 1, Y = nx + 1, Z = (nx + 1) * (ny + 1);
  const cellOf = (x: number, y: number, z: number) => (z * ny + y) * nx + x;
  // per cell: the crossings on its edges (point, normal)
  const acc = new Map<number, { p: number[]; n: number[] }>();
  // per cell: the end planes its crossings lie on
  const held = new Map<number, Set<EndPlane>>();
  const edges: [number, number, number, number, boolean][] = []; // x, y, z, axis, inside at the lower end
  const point = (x: number, y: number, z: number): V3 => [o[0] + x * h, o[1] + y * h, o[2] + z * h];
  for (let z = 0; z <= nz; z++) for (let y = 0; y <= ny; y++) for (let x = 0; x <= nx; x++) {
    const i = z * Z + y * Y + x, a = inside(v[i]);
    for (let ax = 0; ax < 3; ax++) {
      const lim = ax === 0 ? x < nx : ax === 1 ? y < ny : z < nz;
      if (!lim) continue;
      const j = i + (ax === 0 ? X : ax === 1 ? Y : Z);
      if (a === inside(v[j])) continue;
      edges.push([x, y, z, ax, a]);
      // the crossing: bisection on the real field, between the two samples
      const p0 = point(x, y, z), p1 = point(x + (ax === 0 ? 1 : 0), y + (ax === 1 ? 1 : 0), z + (ax === 2 ? 1 : 0));
      let lo = 0, hi = 1;
      for (let it = 0; it < 10; it++) {
        const t = (lo + hi) / 2, d = sdf(p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t);
        if (inside(d) === a) lo = t; else hi = t;
      }
      const t = (lo + hi) / 2, c: V3 = [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t], nn = normal(c[0], c[1], c[2]);
      const on = planes.filter(e => Math.abs(c[e.axis] - e.at) < h / 256 && nn[e.axis] * e.side > 0.9);
      // the four cells sharing this edge
      const u = (ax + 1) % 3, w = (ax + 2) % 3;
      for (const [du, dw] of [[-1, -1], [0, -1], [0, 0], [-1, 0]]) {
        const q = [x, y, z];
        q[u] += du; q[w] += dw;
        if (q[0] < 0 || q[1] < 0 || q[2] < 0 || q[0] >= nx || q[1] >= ny || q[2] >= nz) continue;
        const k = cellOf(q[0], q[1], q[2]);
        let e = acc.get(k);
        if (!e) acc.set(k, (e = { p: [], n: [] }));
        e.p.push(...c); e.n.push(...nn);
        for (const pl of on) held.set(k, (held.get(k) ?? new Set()).add(pl));
      }
    }
  }
  // one vertex per cell: argmin Σ (n·(x − p))² (the truncated least squares about the crossings' mean), kept inside the cell
  const index = new Map<number, number>(), pos: number[] = [];
  for (const k of [...acc.keys()].sort((a, b) => a - b)) {
    const { p, n } = acc.get(k)!, m = p.length / 3, mean: V3 = [0, 0, 0];
    for (let i = 0; i < m; i++) for (let a = 0; a < 3; a++) mean[a] += p[i * 3 + a] / m;
    const A = [0, 0, 0, 0, 0, 0, 0, 0, 0], b: V3 = [0, 0, 0];
    for (let i = 0; i < m; i++) {
      const ni = [n[i * 3], n[i * 3 + 1], n[i * 3 + 2]], di = ni[0] * (p[i * 3] - mean[0]) + ni[1] * (p[i * 3 + 1] - mean[1]) + ni[2] * (p[i * 3 + 2] - mean[2]);
      for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) A[r * 3 + c] += ni[r] * ni[c]; b[r] += ni[r] * di; }
    }
    // a vertex of an end plane stays in it: that coordinate is known, and the fit solves the others
    const fixed = [...(held.get(k) ?? [])];
    for (const { axis, at } of fixed) {
      for (let r = 0; r < 3; r++) b[r] -= A[r * 3 + axis] * (at - mean[axis]);
      for (let r = 0; r < 3; r++) A[r * 3 + axis] = A[axis * 3 + r] = 0;
      b[axis] = 0;
    }
    const d = qef(A, b), cx = k % nx, cy = Math.floor(k / nx) % ny, cz = Math.floor(k / (nx * ny));
    const lo = point(cx, cy, cz);
    index.set(k, pos.length / 3);
    const at: V3 = [0, 1, 2].map(a => Math.min(lo[a] + h, Math.max(lo[a], mean[a] + d[a]))) as V3;
    for (const e of fixed) at[e.axis] = e.at;
    // nothing is beyond an end plane, so a vertex the fit threw past one goes back to it
    for (const e of planes) if ((at[e.axis] - e.at) * e.side > 0) at[e.axis] = e.at;
    pos.push(...at);
  }
  const idx: number[] = [], P = (i: number): V3 => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
  const d2 = (a: V3, b: V3) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  for (const [x, y, z, ax, a] of edges) {
    const u = (ax + 1) % 3, w = (ax + 2) % 3;
    // the cells round the edge, counter-clockwise seen from +axis (u × w = axis)
    const q = [[-1, -1], [0, -1], [0, 0], [-1, 0]].map(([du, dw]) => { const c = [x, y, z]; c[u] += du; c[w] += dw; return index.get(cellOf(c[0], c[1], c[2]))!; });
    // outward is +axis when the lower end is inside
    const [q0, q1, q2, q3] = a ? q : [q[0], q[3], q[2], q[1]];
    if (d2(P(q0), P(q2)) <= d2(P(q1), P(q3))) idx.push(q0, q1, q2, q0, q2, q3);
    else idx.push(q0, q1, q3, q1, q2, q3);
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx), n: Math.max(nx, ny, nz) - 2, h };
}

/** Contour a field in a box at `n` cells along its longest side. */
export function contourField(sdf: Sdf, normal: (x: number, y: number, z: number) => V3, box: [number, number, number, number, number, number], n: number, sign: Sdf = sdf, planes?: readonly EndPlane[]): Contour {
  return contourOf(sdf, normal, sample(sign, box, n), planes);
}

function contourOf(sdf: Sdf, normal: (x: number, y: number, z: number) => V3, s: Samples, planes?: readonly EndPlane[]): Contour {
  const c = timed('contour', () => mesh(sdf, normal, s, planes));
  Object.defineProperty(c, 'samples', { value: s, enumerable: false });
  return c;
}

/**
 * A grid of half the cells whose points are every other point of `s` (the same origin, twice the spacing): its samples
 * are `s`'s, with only a last layer sampled afresh where `s` has an odd number of cells along an axis (A6).
 */
function coarsen(s: Samples, sign: Sdf): Samples {
  const nx = Math.ceil(s.nx / 2), ny = Math.ceil(s.ny / 2), nz = Math.ceil(s.nz / 2), h = s.h * 2, o = s.o, v = new Float32Array((nx + 1) * (ny + 1) * (nz + 1));
  const SX = 1, SY = s.nx + 1, SZ = (s.nx + 1) * (s.ny + 1);
  let i = 0;
  for (let z = 0; z <= nz; z++) for (let y = 0; y <= ny; y++) for (let x = 0; x <= nx; x++) {
    const X = 2 * x, Y = 2 * y, Z = 2 * z, border = x === 0 || y === 0 || z === 0 || x === nx || y === ny || z === nz;
    const d = X <= s.nx && Y <= s.ny && Z <= s.nz ? s.v[Z * SZ + Y * SY + X * SX] : sign(o[0] + x * h, o[1] + y * h, o[2] + z * h);
    v[i++] = border ? Math.max(h, d) : d;
  }
  return { v, nx, ny, nz, o, h };
}

export interface ContourOptions {
  /** Sampled in place of `sdf` for the grid (the same sign; see `SceneField.sign`). */
  sign?: Sdf;
  /**
   * The previous level of detail's contour (A6): this level takes every other of its samples, with no search, and steps
   * the grid down a cell at a time while it is over the budget.
   */
  from?: Contour;
  /** Planes the surface ends in (a kit piece's cell edges): their vertices lie exactly in them. */
  planes?: readonly EndPlane[];
}

/**
 * The finest grid (4–`max` cells along the longest side) whose contour has at most `budget` triangles; the coarsest when
 * none does. With `from`, a level of detail's grid: half the previous level's cells when that fits, else the next one down that does
 * (to 2 cells: a level of detail is under its budget whenever some grid keeps any of the surface).
 */
export function contourBudget(sdf: Sdf, normal: (x: number, y: number, z: number) => V3, box: [number, number, number, number, number, number], budget: number, max = 160, o: ContourOptions = {}): Contour {
  const sign = o.sign ?? sdf, count = (n: number) => crossings(sample(sign, box, n)), prev = o.from && (o.from as Contour & { samples?: Samples }).samples;
  if (prev && o.from) {
    // half the cells, then a cell fewer at a time, down to 2 (a level must fit its budget, and keep its surface)
    const half = coarsen(prev, sign), c = crossings(half);
    if (c && c <= budget) return contourOf(sdf, normal, half, o.planes);
    for (let n = Math.min(max, Math.floor(o.from.n / 2)) - 1; n >= 2; n--) {
      const s = sample(sign, box, n), k = crossings(s);
      if (k && k <= budget) return contourOf(sdf, normal, s, o.planes);
    }
    return contourField(sdf, normal, box, 4, sign, o.planes);
  }
  let lo = 4;
  if (count(lo) > budget) return contourField(sdf, normal, box, lo, sign, o.planes);
  let hi = lo;
  while (hi < max) { const next = Math.min(max, hi * 2); if (count(next) > budget) { hi = next; break; } lo = hi = next; }
  // count(lo) fits; count(hi) does not, unless hi = lo = max
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (count(mid) <= budget) lo = mid; else hi = mid; }
  return contourField(sdf, normal, box, lo, sign, o.planes);
}
