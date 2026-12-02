/**
 * Specs under any rigid transform (A4a, docs/BREADTH3D.md §4.2): `Spec3` turns only by quarter turns, so a part that a
 * joint turns by 30° is drawn as an equivalent `sdf` spec. `rigidSpec(spec, m)` returns that spec: its distance function
 * is the spec's own (its transform included) read through the inverse of `m`, and its box is the spec's box moved by `m`.
 * A group keeps its children's materials: each child is turned on its own. A slab stays a slab (it still only recolours).
 * The identity returns the spec itself, so a part in the bind pose is drawn exactly as before.
 */
import { applyRigid, composeRigid, IDENTITY, invertRigid, isIdentity, type PartsPose, type Rigid } from '../anim/parts3d.ts';
import { specSdf } from '../mesh/field.ts';
import type { Spec3, V3 } from './scene3d.ts';

type Box = [number, number, number, number, number, number];

/** A node's translate / quarter turns / mirror as a continuous map from its own coordinates to its parent's. */
export function specXform(s: Pick<Spec3, 'translate' | 'rotate' | 'mirror' | 'origin'>): Rigid {
  if (!s.translate && !s.rotate && !s.mirror) return IDENTITY;
  const [ox, oy] = s.origin ?? [0, 0, 0];
  let m: Rigid = IDENTITY;
  if (s.mirror === 'x') m = { R: [-1, 0, 0, 0, 1, 0, 0, 0, 1], t: [2 * ox, 0, 0] };
  else if (s.mirror === 'y') m = { R: [1, 0, 0, 0, -1, 0, 0, 0, 1], t: [0, 2 * oy, 0] };
  const quarter: Rigid = { R: [0, -1, 0, 1, 0, 0, 0, 0, 1], t: [ox + oy, oy - ox, 0] };
  for (let r = 0; r < ((((s.rotate ?? 0) % 360) + 360) % 360) / 90; r++) m = composeRigid(quarter, m);
  if (s.translate) m = composeRigid({ R: IDENTITY.R, t: s.translate }, m);
  return m;
}

const corners = (b: Box): V3[] => [0, 1, 2, 3, 4, 5, 6, 7].map(i => [b[i & 1 ? 3 : 0], b[i & 2 ? 4 : 1], b[i & 4 ? 5 : 2]] as V3);
const boxOf = (ps: V3[]): Box => {
  const b: Box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const p of ps) for (let a = 0; a < 3; a++) { b[a] = Math.min(b[a], p[a]); b[a + 3] = Math.max(b[a + 3], p[a]); }
  return b;
};
const moveBox = (m: Rigid, b: Box): Box => (isIdentity(m) ? b : boxOf(corners(b).map(p => applyRigid(m, p))));

/** A spec's box in its parent's coordinates (model units; `k` places imported cells). */
export function specBounds(s: Spec3, k = 1): Box {
  let b: Box;
  switch (s.type) {
    case 'box': case 'slab': {
      if (s.fn && s.bbox) { b = [...s.bbox] as Box; break; }
      const x = s.x ?? 0, y = s.y ?? 0, z = s.z ?? 0;
      b = boxOf([[x, y, z], [x + (s.w ?? 0), y + (s.d ?? 0), z + (s.h ?? 0)]]);
      break;
    }
    case 'ellipsoid': { const rx = s.rx ?? 0, ry = s.ry ?? rx, rz = s.rz ?? rx, cx = s.cx ?? 0, cy = s.cy ?? 0, cz = s.cz ?? 0; b = [cx - rx, cy - ry, cz - rz, cx + rx, cy + ry, cz + rz]; break; }
    case 'capsule': { const a = s.a ?? [0, 0, 0], e = s.b ?? a, r = s.r ?? 0, q = boxOf([a, e]); b = [q[0] - r, q[1] - r, q[2] - r, q[3] + r, q[4] + r, q[5] + r]; break; }
    case 'sdf': b = [...(s.bbox ?? [0, 0, 0, 0, 0, 0])] as Box; break;
    case 'cells': { const q = boxOf((s.cells ?? []).flatMap(c => [c, [c[0] + 1, c[1] + 1, c[2] + 1] as V3])); b = q.map(v => v / k) as Box; break; }
    case 'subtract': b = s.shapes?.[0] ? specBounds(s.shapes[0], k) : [0, 0, 0, 0, 0, 0]; break;
    default: {
      const kids = (s.children ?? s.shapes ?? []).map(c => specBounds(c, k));
      b = kids.length ? boxOf(kids.flatMap(c => [[c[0], c[1], c[2]], [c[3], c[4], c[5]]] as V3[])) : [0, 0, 0, 0, 0, 0];
      if (s.type === 'intersect' && kids.length) for (const c of kids) for (let a = 0; a < 3; a++) { b[a] = Math.max(b[a], c[a]); b[a + 3] = Math.min(b[a + 3], c[a + 3]); }
    }
  }
  return moveBox(specXform(s), b);
}

const strip = ({ translate, rotate, mirror, origin, ...rest }: Spec3): Spec3 => rest;

/** Turn a spec (a leaf or a boolean) into an `sdf` spec (or a slab given by its function) under `m`. */
function leaf(s: Spec3, m: Rigid, k: number): Spec3 {
  const own = specSdf(s, k), inv = invertRigid(m), b = moveBox(m, specBounds(s, k)), pad = 0.5 / k;
  const { type, x, y, z, w, d, h, cx, cy, cz, rx, ry, rz, a, b: _b, r, fn: _fn, bbox: _bbox, shapes, children, cells, ...keep } = strip(s);
  return {
    ...keep, type: s.type === 'slab' ? 'slab' : 'sdf',
    fn: (px, py, pz) => { const q = applyRigid(inv, [px, py, pz]); return own(q[0], q[1], q[2]); },
    bbox: [b[0] - pad, b[1] - pad, b[2] - pad, b[3] + pad, b[4] + pad, b[5] + pad],
  };
}

/** Each leaf moved by its bone's matrix, read in the leaf's parent coordinates (`A` maps them to the model's). Groups keep their transforms. */
function walk(s: Spec3, A: Rigid, matrixOf: (bone: string | undefined) => Rigid, bone: string | undefined, k: number): Spec3 {
  const own = s.bone ?? bone;
  if (s.type === 'group') {
    const inner = composeRigid(A, specXform(s)), kids = s.children ?? [], moved = kids.map(c => walk(c, inner, matrixOf, own, k));
    return moved.every((c, i) => c === kids[i]) ? s : { ...s, children: moved };
  }
  const M = matrixOf(own);
  if (isIdentity(M)) return s;
  const L = isIdentity(A) ? M : composeRigid(invertRigid(A), composeRigid(M, A));
  return isIdentity(L) ? s : leaf(s, L, k);
}

/** A spec moved by any rigid transform, as specs the scene draws (`ctx.lib.t2.rigidSpec`). `k` is the scene's, for imported cells. */
export function rigidSpec(spec: Spec3, m: Rigid, k = 1): Spec3 {
  if (isIdentity(m)) return spec;
  return walk(spec, IDENTITY, () => m, undefined, k);
}

/**
 * A spec moved into a joint pose: every part moves with the joint its `bone` names (inherited through groups; none is
 * the root, which never moves). The bind pose returns the spec itself.
 */
export function moveSpec(spec: Spec3, pose: PartsPose, k = 1): Spec3 {
  if (pose.bind) return spec;
  const root = pose.parts.joints.find(j => j.parent === undefined)?.name;
  return walk(spec, IDENTITY, b => (b === undefined || b === root ? IDENTITY : pose.matrix(b)), undefined, k);
}
