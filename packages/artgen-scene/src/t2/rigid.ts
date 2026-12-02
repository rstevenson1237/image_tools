/**
 * Rigid transforms of 3D-mode specs (A4a, docs/BREADTH3D.md §4.2.1): `Spec3` only turns by quarter turns, so a part that
 * turns by any angle (a turret aimed 30° off, a lid half open) is rebuilt as distance functions. `rigidSpec(spec, m)` is
 * the spec moved by `m`: each primitive or boolean becomes an `sdf` spec (a slab stays a slab, carrying its shape as `fn`)
 * evaluated through the inverse of `m` and the spec's own node transforms, so it is the same solid, moved. A group stays a
 * group, with its children moved. The `bone`, material, name and surface fields are kept.
 */
import { invert, specSdf } from '../mesh/field.ts';
import type { Spec3, V3 } from './scene3d.ts';

/** A rigid transform, row-major [R | t]: 12 numbers (x' = R·x + t). */
export type Rigid = number[];

export const IDENTITY: Rigid = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

/** Rotation matrix (row-major 3×3) about an axis by `deg` degrees, right-handed. */
export function axisRotation(axis: V3, deg: number): number[] {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), C = 1 - c, l = Math.hypot(...axis) || 1, [x, y, z] = [axis[0] / l, axis[1] / l, axis[2] / l];
  return [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C];
}

/** a ∘ b: apply b, then a. */
export function compose(a: Rigid, b: Rigid): Rigid {
  const r = new Array(12).fill(0);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 4 + j] += a[i * 4 + k] * b[k * 4 + j];
    r[i * 4 + 3] = a[i * 4 + 3];
    for (let k = 0; k < 3; k++) r[i * 4 + 3] += a[i * 4 + k] * b[k * 4 + 3];
  }
  return r;
}

export const applyRigid = (m: Rigid, p: V3): V3 => [
  m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11],
];

/** The inverse of a rigid transform. */
export function invertRigid(m: Rigid): Rigid {
  const R = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]], t = [m[3], m[7], m[11]];
  return [R[0], R[1], R[2], -(R[0] * t[0] + R[1] * t[1] + R[2] * t[2]), R[3], R[4], R[5], -(R[3] * t[0] + R[4] * t[1] + R[5] * t[2]), R[6], R[7], R[8], -(R[6] * t[0] + R[7] * t[1] + R[8] * t[2])];
}

export const isIdentity = (m: Rigid): boolean => m.every((v, i) => Math.abs(v - IDENTITY[i]) < 1e-12);

type Box = [number, number, number, number, number, number];

/** A node's own transform forward (mirror, quarter turns about `origin`, translate), as the voxels place it. */
function forward(s: Spec3, k: number, p: V3): V3 {
  let [x, y, z] = p;
  const [ox, oy] = s.origin ?? [0, 0, 0], rot = ((((s.rotate ?? 0) % 360) + 360) % 360) / 90;
  if (s.mirror === 'x') x = 2 * ox - x;
  else if (s.mirror === 'y') y = 2 * oy - y;
  for (let r = 0; r < rot; r++) [x, y] = [ox - (y - oy), oy + (x - ox)];
  if (s.translate) { x += Math.round(s.translate[0] * k) / k; y += Math.round(s.translate[1] * k) / k; z += Math.round(s.translate[2] * k) / k; }
  return [x, y, z];
}

const corners = (b: Box): V3[] => [0, 1, 2, 3, 4, 5, 6, 7].map(i => [b[i & 1 ? 3 : 0], b[i & 2 ? 4 : 1], b[i & 4 ? 5 : 2]] as V3);
const boxOf = (ps: V3[]): Box => {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of ps) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]); }
  return [lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]];
};

/** A spec's box in its parent's coordinates (its own transform included); undefined for an empty one. */
export function specBounds(s: Spec3, k = 1): Box | undefined {
  let b: Box | undefined;
  switch (s.type) {
    case 'box': case 'slab':
      b = s.fn && s.bbox ? [...s.bbox] as Box : [s.x ?? 0, s.y ?? 0, s.z ?? 0, (s.x ?? 0) + (s.w ?? 0), (s.y ?? 0) + (s.d ?? 0), (s.z ?? 0) + (s.h ?? 0)];
      break;
    case 'ellipsoid': {
      const rx = s.rx ?? 0, ry = s.ry ?? rx, rz = s.rz ?? rx;
      b = [(s.cx ?? 0) - rx, (s.cy ?? 0) - ry, (s.cz ?? 0) - rz, (s.cx ?? 0) + rx, (s.cy ?? 0) + ry, (s.cz ?? 0) + rz];
      break;
    }
    case 'capsule': {
      const a = s.a ?? [0, 0, 0], c = s.b ?? a, r = s.r ?? 0;
      b = [Math.min(a[0], c[0]) - r, Math.min(a[1], c[1]) - r, Math.min(a[2], c[2]) - r, Math.max(a[0], c[0]) + r, Math.max(a[1], c[1]) + r, Math.max(a[2], c[2]) + r];
      break;
    }
    case 'sdf': b = s.bbox ? [...s.bbox] as Box : undefined; break;
    case 'cells': {
      const cs = s.cells ?? [];
      if (cs.length) { const q = boxOf(cs); b = [q[0] / k, q[1] / k, q[2] / k, (q[3] + 1) / k, (q[4] + 1) / k, (q[5] + 1) / k]; }
      break;
    }
    case 'group': case 'union': {
      const bs = (s.children ?? s.shapes ?? []).map(c => specBounds(c, k)).filter((x): x is Box => !!x);
      if (bs.length) b = boxOf(bs.flatMap(corners));
      break;
    }
    case 'subtract': case 'intersect': b = s.shapes?.[0] ? specBounds(s.shapes[0], k) : undefined; break;
  }
  if (!b || (!s.translate && !s.rotate && !s.mirror)) return b;
  return boxOf(corners(b).map(p => forward(s, k, p)));
}

/** Fields that place a spec's geometry: they move into its distance function. */
const GEOMETRY = ['x', 'y', 'z', 'w', 'd', 'h', 'cx', 'cy', 'cz', 'rx', 'ry', 'rz', 'a', 'b', 'r', 'cells', 'shapes', 'children', 'fn', 'bbox', 'translate', 'rotate', 'mirror', 'origin'] as const;
const strip = (s: Spec3): Spec3 => { const o = { ...s } as Record<string, unknown>; for (const f of GEOMETRY) delete o[f]; return o as unknown as Spec3; };

/**
 * `ctx.lib.t2.rigidSpec`: a spec moved by a rigid transform (row-major [R | t], 12 numbers), for any angle. `k` (voxels
 * per model unit, default 1) only matters for `cells` specs and for how node translations round, as in the scene.
 */
export function rigidSpec(spec: Spec3, m: Rigid, k = 1): Spec3 {
  if (!Array.isArray(m) || m.length !== 12 || !m.every(Number.isFinite)) throw new Error('rigidSpec: the transform must be 12 numbers, row-major [R | t]');
  if (isIdentity(m)) return spec;
  const inv = invertRigid(m), pad = 1 / k;
  /** `toParent` maps a world point into the coordinates of `s`'s parent; `up` maps a box there back to the world. */
  const convert = (s: Spec3, toParent: (p: V3) => V3, up: (b: Box) => Box): Spec3 => {
    if (s.type === 'group') {
      const inside = (p: V3) => invert(s, k, toParent(p)), out = (b: Box) => up(boxOf(corners(b).map(p => forward(s, k, p))));
      return { ...strip(s), type: 'group', children: (s.children ?? []).map(c => convert(c, inside, out)) };
    }
    const own = specSdf(s, k), b = specBounds(s, k);
    const bbox: Box = b ? up(b) : [0, 0, 0, 0, 0, 0];
    return { ...strip(s), type: s.type === 'slab' ? 'slab' : 'sdf', fn: (x, y, z) => { const q = toParent([x, y, z]); return own(q[0], q[1], q[2]); }, bbox: [bbox[0] - pad, bbox[1] - pad, bbox[2] - pad, bbox[3] + pad, bbox[4] + pad, bbox[5] + pad] };
  };
  return convert(spec, p => applyRigid(inv, p), b => boxOf(corners(b).map(p => applyRigid(m, p))));
}
