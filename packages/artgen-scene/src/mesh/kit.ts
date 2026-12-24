/**
 * Kit checks (A4d, docs/BREADTH3D.md §4.7.5): pieces placed side by side must meet without a visible line.
 *
 *   kit-pieces  every piece the brief lists (with its variants) is in the model, with triangles
 *   kit-look    a kit is `pbr`: light baked into a wall would face the wrong way once the wall is turned
 *   kit-cell    the cell is a whole number of voxels, so every piece's voxel grid (and its grain) lines up across a seam
 *   kit-seams   two of each joining pair (wall and wall, wall and doorway or arch, floor and floor, floor and stairs) are
 *               set side by side and their meeting faces compared: a fail when the outlines differ by more than half a
 *               voxel, a flag when the material along the seam differs on more than 10 % of it
 *   kit-edges   in the finished mesh, every joining piece's end faces lie exactly on the cell's edge: a fail when a piece
 *               stops short of it (a line of background shows between two pieces), a flag when it reaches past it, or
 *               when only a coarser level of detail stops short
 */
import type { KitLayout, KitPiece, KitPieceKind } from '../anim/kit3d.ts';
import { kitCellIssue, kitEnds, kitPieceNames } from '../anim/kit3d.ts';

export { kitCellIssue, kitVoxelFix } from '../anim/kit3d.ts';
import type { V3 } from '../anim/rig3d.ts';
import type { ArticulatedModel } from './articulated.ts';
import type { MeshCheck } from './checks.ts';
import type { SceneField } from './field.ts';

/** Which kinds join which, and along which axis of the model frame (x: across a wall's cell; y: a floor's depth). */
const JOINS: [KitPieceKind, KitPieceKind[], 'x' | 'y'][] = [
  ['wall', ['wall', 'doorway', 'doorway-double', 'arch', 'portcullis'], 'x'],
  ['floor', ['floor'], 'x'],
  ['floor', ['floor', 'stairs-down', 'stairs-up'], 'y'],
];

const pct = (n: number) => `${Math.round(n * 100)} %`;

/** A piece's section at one end: the field sampled on the plane a little inside its end face. */
function section(f: SceneField, origin: V3, axis: 'x' | 'y', end: 1 | -1, half: number, span: [number, number, number, number], step: number, inset: number) {
  const out: { d: number; ramp?: string }[] = [], [u0, u1, v0, v1] = span;
  for (let v = v0; v <= v1 + 1e-9; v += step) for (let u = u0; u <= u1 + 1e-9; u += step) {
    const along = end * (half - inset);
    // axis x: the face lies across y (depth) and z (up); axis y: across x and z
    const p: V3 = axis === 'x' ? [origin[0] + along, origin[1] + u, origin[2] + v] : [origin[0] + u, origin[1] + along, origin[2] + v];
    const d = f.sdf(p[0], p[1], p[2]);
    out.push({ d, ramp: d <= 0 ? f.paint(p, f.normal(p[0], p[1], p[2])).ramp.join(',') : undefined });
  }
  return out;
}

/** Within this of the cell's edge (voxels), a vertex is meant to lie on it. */
const ON_EDGE = 0.1;

/** `kit-edges`: the ends of every joining piece in the meshes themselves, at each level of detail. */
function edgeCheck(m: ArticulatedModel, kit: KitLayout): MeshCheck {
  const short = new Set<string>(), coarse = new Set<string>(), past = new Set<string>(), mm = (d: number) => `${Math.round(Math.abs(d) * kit.unit * 1e5) / 100} mm`;
  let ends = 0;
  m.lods.forEach((lod, level) => {
    const { positions: P, indices: I } = lod.result.mesh;
    for (const p of kit.pieces) for (const { axis, at, side } of kitEnds(kit, p)) {
      const ji = m.joints.indexOf(p.name);
      // `reach`: the furthest a vertex goes past the edge (negative: short of it); `off`: the worst miss of a face meant to be on it
      let reach = -Infinity, off = 0;
      for (let t = 0; t < lod.joint.length; t++) if (lod.joint[t] === ji) for (let q = 0; q < 3; q++) {
        const d = side * (P[I[t * 3 + q] * 3 + axis] - Math.fround(at));
        reach = Math.max(reach, d);
        if (Math.abs(d) <= ON_EDGE / m.k) off = Math.max(off, Math.abs(d));
      }
      // a missing piece is `kit-pieces`'s to report
      if (reach === -Infinity) continue;
      ends++;
      const where = `${p.name}${level ? ` LOD${level}` : ''} at ${side < 0 ? '-' : '+'}${axis ? 'depth' : 'x'}`;
      if (reach < 0 || off) (level ? coarse : short).add(`${where}: ${mm(reach < 0 ? reach : off)} off the cell's edge`);
      else if (reach > 0) past.add(`${where}: ${mm(reach)} past the cell's edge`);
    }
  });
  const flags = [...coarse, ...past];
  return {
    id: 'kit-edges', status: short.size ? 'fail' : flags.length ? 'flag' : ends ? 'pass' : 'skip',
    detail: short.size ? [...short].join('; ') : flags.length ? flags.join('; ') : ends ? `${ends} ends lie exactly on the cell's edge` : 'no joining pieces',
  };
}

export function kitChecks(m: ArticulatedModel, kit: KitLayout, o: { look?: string; brief?: { pieces: KitPieceKind[]; variants?: Partial<Record<KitPieceKind, number>> } } = {}): MeshCheck[] {
  const out: MeshCheck[] = [], lod0 = m.lods[0], voxel = 1 / m.k, unit = kit.unit;
  const want = kitPieceNames(o.brief ?? { pieces: [...new Set(kit.pieces.map(p => p.kind))], variants: Object.fromEntries(kit.pieces.filter(p => p.variant > 1).map(p => [p.kind, p.variant])) as never });
  const tris = new Map<string, number>();
  for (const ji of lod0.joint) tris.set(m.joints[ji], (tris.get(m.joints[ji]) ?? 0) + 1);
  // a door's piece may hold only its leaves: count a piece's triangles with its leaves'
  const count = (p: KitPiece) => (tris.get(p.name) ?? 0) + p.leaves.reduce((s, l) => s + (tris.get(l.name) ?? 0), 0);
  const missing = want.filter(w => { const p = kit.pieces.find(x => x.name === w.name); return !p || !count(p); }).map(w => w.name);
  out.push({ id: 'kit-pieces', status: missing.length ? 'fail' : 'pass', detail: missing.length ? `pieces missing or empty: ${missing.join(', ')}` : `${kit.pieces.length} pieces: ${kit.pieces.map(p => p.name).join(', ')}` });
  out.push({ id: 'kit-look', status: o.look === 'baked' ? 'fail' : 'pass', detail: o.look === 'baked' ? 'a kit must be pbr: a baked look keeps the light of the side the piece was built facing' : `look ${o.look ?? 'pbr'}` });
  const cellIssue = kitCellIssue(kit.dims.cell, unit, m.k);
  out.push({ id: 'kit-cell', status: cellIssue ? 'fail' : 'pass', detail: cellIssue ?? `a cell is ${Math.round((kit.dims.cell / unit) * m.k)} voxels` });
  // seams
  const half = kit.dims.cell / unit / 2, H = kit.dims.height / unit, T = Math.max(kit.dims.wall, kit.dims.floor) / unit, step = voxel / 2, inset = voxel / 4;
  const fails: string[] = [], flags: string[] = [], sections = new Map<string, ReturnType<typeof section>>();
  // a piece's section at one end, sampled once however many pieces it joins (A6)
  const sectionOf = (name: string, f: SceneField, origin: V3, axis: 'x' | 'y', end: 1 | -1, kind: KitPieceKind, span: [number, number, number, number]) => {
    const k = `${name}|${axis}|${end}|${kind}`;
    let x = sections.get(k);
    if (!x) sections.set(k, (x = section(f, origin, axis, end, half, span, step, inset)));
    return x;
  };
  let pairs = 0;
  for (const [a, bs, axis] of JOINS) for (const pa of kit.pieces.filter(p => p.kind === a)) for (const pb of kit.pieces.filter(p => bs.includes(p.kind))) {
    const fa = m.geometry.get(pa.name)?.field, fb = m.geometry.get(pb.name)?.field;
    if (!fa || !fb) continue;
    pairs++;
    // the cross-section: a wall's is its thickness by its height, a floor's its width by its thickness (both a little wider)
    const span: [number, number, number, number] = a === 'wall' ? [-T, T, -voxel, H + voxel] : [-half - voxel, half + voxel, -T - voxel, voxel];
    // stairs go down (or up) toward −y, so the floor beside them meets their +y edge
    const [ea, eb]: [1 | -1, 1 | -1] = axis === 'y' ? [-1, 1] : [1, -1];
    const sa = sectionOf(pa.name, fa, pa.origin, axis, ea, a, span), sb = sectionOf(pb.name, fb, pb.origin, axis, eb, a, span);
    let worst = 0, solid = 0, differ = 0;
    sa.forEach((x, i) => {
      const y = sb[i];
      if ((x.d <= 0) !== (y.d <= 0)) worst = Math.max(worst, Math.abs(x.d) + Math.abs(y.d));
      if (x.d <= 0 && y.d <= 0) { solid++; if (x.ramp !== y.ramp) differ++; }
    });
    const name = `${pa.name}|${pb.name}${axis === 'y' ? ' (depth)' : ''}`;
    if (worst > voxel / 2) fails.push(`${name}: outlines differ by ${Math.round((worst / voxel) * 10) / 10} voxels`);
    else if (solid && differ / solid > 0.1) flags.push(`${name}: the material differs on ${pct(differ / solid)} of the seam`);
  }
  out.push({
    id: 'kit-seams', status: fails.length ? 'fail' : flags.length ? 'flag' : pairs ? 'pass' : 'skip',
    detail: fails.length ? fails.join('; ') : flags.length ? flags.join('; ') : pairs ? `${pairs} joining pairs meet within half a voxel` : 'no joining pieces',
  });
  out.push(edgeCheck(m, kit));
  return out;
}
