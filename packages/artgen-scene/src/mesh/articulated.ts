/**
 * Articulated models (A4a, docs/BREADTH3D.md §4.2): a 3D-mode scene built in the bind pose of a parts articulation
 * (`ctx.lib.rigs.parts3d`) becomes rigid parts on pivots, written as a node tree for three.js. Parts are not skinned, so a
 * game can draw many copies with one instanced draw per part, and turns a part by setting one node's rotation.
 *
 *   parts    the scene's specs are split by their `bone` (the joint whose part they are; none means the root). Each part
 *            is meshed on its own, with its own paint (a slab recolours only its own part), under its share of the budget:
 *            60 triangles each, and the rest by each part's share of the surface voxels
 *   atlas    one UV atlas over every part, baked once per level: one material per level, shared by every part
 *   LODs     each a quarter of the previous budget and half the texel density, at most four, never below 60 a part
 *   clips    each state with a clip in the articulation is sampled at `keys` points, as joint values
 *   frame    glTF's: metres, y up, the model facing +z, the origin at the root part's footprint centre on the ground
 */
import { encodePNG } from 'artgen-primitives/lib/png.ts';
import { Grid } from 'artgen-primitives/lib/grid.ts';
import type { DirContext } from '../direction.ts';
import { jointAxis, jointMatrices, type Articulation, type JointDef } from '../anim/parts3d.ts';
import { KIT_ORIGINS, KIT_ROOT, type KitLayout } from '../anim/kit3d.ts';
import { applyRigid, type Rigid } from '../t2/rigid.ts';
import { Scene3D, type Spec3, type V3 } from '../t2/scene3d.ts';
import { glbBytes } from '../voxel/gltf.ts';
import { bakeTextures } from './bake.ts';
import type { MeshOptions, MeshResult } from './build.ts';
import { meshChecks, type MeshCheck } from './checks.ts';
import { contourBudget } from './contour.ts';
import { sceneField, type SceneField } from './field.ts';
import { ARRAY_BUFFER, binWriter, CLAMP, ELEMENT_ARRAY_BUFFER, materialOf, NEAREST, typedBytes } from './gltf.ts';
import { quatOf, type ClipSpec } from './rigged.ts';
import { layoutUvs, type TriMesh } from './uv.ts';
import { orbitCamera, rasterMesh, viewOfMesh, type ViewMesh } from './view.ts';

export interface ArticulatedOptions extends MeshOptions {
  /** Levels of detail (default 3). */
  lods?: number;
  /** Samples per clip (default 16; the last repeats the first for a looping clip). */
  keys?: number;
  clips: ClipSpec[];
}

/** One part of one level: its triangles in the level's mesh, its budget and its box (model units). */
export interface PartLevel {
  joint: string;
  budget: number;
  /** First triangle and count in the level's mesh. */
  first: number;
  triangles: number;
  bounds?: [number, number, number, number, number, number];
  grid?: { n: number; h: number };
}

export interface ArticulatedLod {
  /** Every part's triangles in one mesh, one atlas and one set of textures. */
  result: MeshResult;
  budget: number;
  parts: PartLevel[];
  /** Per triangle: the joint (index into `ArticulatedModel.joints`). */
  joint: Uint16Array;
}

export interface ArticulatedClip extends ClipSpec {
  /** Sample times, seconds, and every joint's value at each. */
  times: number[];
  values: Record<string, number>[];
}

export interface ArticulatedModel {
  articulation: Articulation;
  joints: JointDef[];
  /** Joints with geometry (their own solids), and the bones specs name that are not joints. */
  geometry: string[];
  unknown: string[];
  lods: ArticulatedLod[];
  clips: ArticulatedClip[];
  /** Each joint's part as a field, in the bind pose (checks sample them). */
  fields: Record<string, SceneField>;
  k: number;
}

/** The smallest budget a part gets in a level. */
export const MIN_PART = 60;

/** A spec tree kept to the solids of one part: those whose `bone` (their own or inherited) is `keep`. */
function partSpecs(specs: Spec3[], keep: (bone: string | undefined) => boolean): Spec3[] {
  const walk = (s: Spec3, bone: string | undefined): Spec3 | undefined => {
    const b = s.bone ?? bone;
    if (s.type !== 'group') return keep(b) ? s : undefined;
    const children = (s.children ?? []).map(c => walk(c, b)).filter((c): c is Spec3 => !!c);
    return children.length ? { ...s, children } : undefined;
  };
  return specs.map(s => walk(s, undefined)).filter((s): s is Spec3 => !!s);
}

/** Voxels on the surface of a part (a cell with an empty face neighbour): its share of the budget follows them. */
function surfaceCells(scene: Scene3D): number {
  const cells = scene.voxelSet().cells, set = new Set(cells.map(c => `${c.v[0]},${c.v[1]},${c.v[2]}`));
  let n = 0;
  for (const { v } of cells) if ([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].some(d => !set.has(`${v[0] + d[0]},${v[1] + d[1]},${v[2] + d[2]}`))) n++;
  return n;
}

/** Split a budget over parts: `MIN_PART` each, the rest by surface. The sum never passes the budget. */
export function partBudgets(budget: number, surface: number[]): number[] {
  const n = surface.length, total = surface.reduce((a, b) => a + b, 0);
  if (!n) return [];
  if (budget < MIN_PART * n) return surface.map(() => Math.floor(budget / n));
  const rest = budget - MIN_PART * n;
  return surface.map(s => MIN_PART + Math.floor((rest * (total ? s / total : 1 / n))));
}

/** Mesh an articulated scene (built in its parts' bind pose) at each level of detail, and sample the clips. */
export function buildArticulated(scene: Scene3D, o: ArticulatedOptions): ArticulatedModel {
  const pose = scene.parts;
  if (!pose) throw new Error('parts: the scene has no parts pose (build it with ctx.lib.t2.scene3d({ k, parts }) from ctx.lib.rigs.parts3d)');
  if (!pose.bind) throw new Error(`parts: the scene was built in ${pose.state} at t = ${pose.t}, not the bind pose (every joint at 0)`);
  const art = pose.articulation, joints = art.joints, names = new Set(joints.map(j => j.name)), root = art.root;
  const whole = sceneField(scene), bones = new Set(whole.solids.filter(s => s.geometry).map(s => s.bone));
  const unknown = [...bones].filter((b): b is string => b !== undefined && !names.has(b));
  // a solid with no bone, or one that is not a joint, belongs to the root part
  const ownerOf = (b: string | undefined) => (b !== undefined && names.has(b) ? b : root);
  const scenes: Record<string, Scene3D> = {}, fields: Record<string, SceneField> = {}, surface: Record<string, number> = {};
  for (const j of joints) {
    const sub = new Scene3D(scene.dir, { k: scene.k });
    sub.add(...partSpecs(scene.specs, b => ownerOf(b) === j.name));
    const f = sceneField(sub);
    if (!f.bounds || !f.solids.some(s => s.geometry)) continue;
    scenes[j.name] = sub; fields[j.name] = f; surface[j.name] = surfaceCells(sub);
  }
  const geometry = joints.map(j => j.name).filter(n => fields[n]);
  if (!geometry.length) throw new Error('parts: the scene is empty');
  const budget = o.budget ?? 2000, texels = o.texels ?? 4, mode = o.mode ?? 'auto', look = o.look ?? 'pbr', lods: ArticulatedLod[] = [];
  for (let i = 0; i < Math.max(1, Math.min(4, o.lods ?? 3)); i++) {
    // a quarter of the last level, but never below 60 triangles a part: a level that cannot be smaller is not made
    const b = i ? Math.max(Math.floor(budget / 4 ** i), MIN_PART * geometry.length) : budget;
    if (i && b >= lods[i - 1].budget) break;
    const level = meshLevel(scene, geometry, fields, partBudgets(b, geometry.map(n => surface[n])), b, { mode, look, texels: Math.max(0.5, texels / 2 ** i), seed: o.seed, shade: o.shade }, joints);
    // a lower level is only made when every part still fits its share and keeps its triangles (the first level is always made)
    if (i && (level.result.mesh.indices.length / 3 > b || level.parts.some(p => !p.triangles))) break;
    lods.push(level);
  }
  const keys = Math.max(2, o.keys ?? 16);
  const clips = o.clips.filter(c => art.clips[c.state]).map(c => {
    const times: number[] = [], values: Record<string, number>[] = [];
    for (let j = 0; j < keys; j++) {
      const u = j / (keys - 1);
      times.push(Math.round(u * c.duration * 1e6) / 1e6);
      values.push(art.pose(c.state, c.loop && j === keys - 1 ? 0 : u).values);
    }
    return { ...c, times, values };
  });
  return { articulation: art, joints, geometry, unknown, lods, clips, fields, k: scene.k };
}

/** One level: each part contoured under its budget, one atlas laid over them all and baked from each part's own field. */
function meshLevel(scene: Scene3D, geometry: string[], fields: Record<string, SceneField>, budgets: number[], budget: number,
  o: { mode: NonNullable<MeshOptions['mode']>; look: NonNullable<MeshOptions['look']>; texels: number; seed?: number; shade?: 'flat' | 'toon' }, joints: JointDef[]): ArticulatedLod {
  const pos: number[] = [], idx: number[] = [], partOf: number[] = [], smooth: number[] = [], jointOf: number[] = [], vfield: SceneField[] = [], parts: string[] = [], pi = new Map<string, number>();
  const levels: PartLevel[] = [];
  geometry.forEach((name, gi) => {
    const f = fields[name], [x0, y0, z0, x1, y1, z1] = f.bounds!, pad = 1 / scene.k, base = pos.length / 3, first = idx.length / 3;
    const c = contourBudget(f.sdf, (x, y, z) => f.normal(x, y, z), [x0 - pad, y0 - pad, z0 - pad, x1 + pad, y1 + pad, z1 + pad], budgets[gi]);
    const P = c.positions, I = c.indices, ji = joints.findIndex(j => j.name === name);
    for (let v = 0; v < P.length / 3; v++) { pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); vfield.push(f); }
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < P.length; i += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], P[i + a]); hi[a] = Math.max(hi[a], P[i + a]); }
    for (let t = 0; t < I.length / 3; t++) {
      const v = [0, 1, 2].map(k => I[t * 3 + k]), ctr: V3 = [0, 1, 2].map(a => (P[v[0] * 3 + a] + P[v[1] * 3 + a] + P[v[2] * 3 + a]) / 3) as V3;
      const s = f.paint(ctr, f.normal(...ctr));
      if (!pi.has(s.part)) { pi.set(s.part, parts.length); parts.push(s.part); }
      partOf.push(pi.get(s.part)!);
      smooth.push(o.mode === 'smooth' ? 1 : o.mode === 'faceted' ? 0 : (s.shade ?? o.shade ?? 'flat') === 'toon' ? 1 : 0);
      jointOf.push(ji);
      idx.push(v[0] + base, v[1] + base, v[2] + base);
    }
    levels.push({ joint: name, budget: budgets[gi], first, triangles: I.length / 3, ...(I.length && { bounds: [lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]] as PartLevel['bounds'] }), grid: { n: c.n, h: c.h } });
  });
  const P = new Float32Array(pos), I = new Uint32Array(idx), joint = Uint16Array.from(jointOf), whole = fields[geometry[0]];
  const uv = layoutUvs({ positions: P, indices: I, part: Uint16Array.from(partOf), parts, smooth: Uint8Array.from(smooth), normal: p => whole.normal(p[0], p[1], p[2]), vertexNormal: (v, p) => vfield[v].normal(p[0], p[1], p[2]) }, o.texels);
  const fieldOfTri = (t: number) => fields[joints[joint[t]].name];
  const textures = bakeTextures(uv.mesh, uv.width, uv.height, whole, scene.dir as DirContext, { look: o.look, seed: o.seed, fieldOf: fieldOfTri });
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], P[i + a]); hi[a] = Math.max(hi[a], P[i + a]); }
  const g = levels.reduce((a, l) => (l.grid && (!a || l.grid.n > a.n) ? l.grid : a), undefined as PartLevel['grid']) ?? { n: 0, h: 0 };
  const result: MeshResult = {
    mesh: uv.mesh, textures, atlas: [uv.width, uv.height], texels: uv.texels, charts: uv.charts, budget, mode: o.mode, look: o.look, grid: g,
    bounds: [lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]],
  };
  return { result, budget, parts: levels, joint };
}

// ---- checks

export interface ArticulatedCheckOptions {
  /** Budget of the first level. */
  budget: number;
  metresPerUnit: number;
  height?: number;
  /** The joints a spec named in the scene (any solid, slabs included), when known. */
  bones?: (string | undefined)[];
}

const f2 = (n: number) => (Math.round(n * 100) / 100).toString();

/** Whether every directed edge of a triangle set is matched by the reverse edge (a closed surface). */
function closedPart(m: TriMesh, first: number, count: number): number {
  const P = m.positions, I = m.indices, key = (v: number) => `${P[v * 3]},${P[v * 3 + 1]},${P[v * 3 + 2]}`, edges = new Map<string, number>();
  for (let t = first; t < first + count; t++) for (let c = 0; c < 3; c++) {
    const e = `${key(I[t * 3 + c])}|${key(I[t * 3 + ((c + 1) % 3)])}`;
    edges.set(e, (edges.get(e) ?? 0) + 1);
  }
  let open = 0;
  for (const [e, n] of edges) { const [a, b] = e.split('|'); open += Math.abs(n - (edges.get(`${b}|${a}`) ?? 0)); }
  return open;
}

/** The descendants of a joint (itself included). */
function subtree(joints: JointDef[], name: string): Set<string> {
  const out = new Set([name]);
  let grew = true;
  while (grew) { grew = false; for (const j of joints) if (j.parent !== undefined && out.has(j.parent) && !out.has(j.name)) { out.add(j.name); grew = true; } }
  return out;
}

/** The values a moving joint is swept through: 9 across its limits, or a full turn. */
export function sweepValues(j: JointDef): number[] {
  const [a, b] = j.limits ?? [0, 360];
  return Array.from({ length: 9 }, (_, i) => a + ((b - a) * i) / 8);
}

/**
 * The mesh checks of R7a on the first level (`mesh-closed` per part), then the parts': the joint tree, what the specs
 * name, where the pivots are, what a part cuts through when it moves, the levels' budgets, light baked into a moving
 * part, and parts lost in a level.
 */
export function articulatedChecks(m: ArticulatedModel, o: ArticulatedCheckOptions): MeshCheck[] {
  const lod0 = m.lods[0], mesh = lod0.result.mesh, joints = m.joints, by = new Map(joints.map(j => [j.name, j])), voxel = 1 / m.k;
  const out = meshChecks(mesh, { budget: o.budget, atlas: lod0.result.atlas, texels: lod0.result.texels, metresPerUnit: o.metresPerUnit, height: o.height });
  const open = lod0.parts.map(p => ({ joint: p.joint, open: closedPart(mesh, p.first, p.triangles), tris: p.triangles }));
  const bad = open.filter(p => p.open || !p.tris);
  out[out.findIndex(c => c.id === 'mesh-closed')] = {
    id: 'mesh-closed', status: bad.length ? 'fail' : 'pass',
    detail: bad.length ? bad.map(p => (p.tris ? `${p.joint}: ${p.open} unmatched edges` : `${p.joint}: no triangles`)).join('; ') : `each of ${open.length} parts is closed`,
  };
  // the tree
  out.push({ id: 'parts-tree', status: m.articulation.issues.length ? 'fail' : 'pass', detail: m.articulation.issues.length ? m.articulation.issues.join('; ') : `${joints.length} joints, one root (${m.articulation.root})` });
  // what the specs name
  const unknown = [...new Set([...(o.bones ?? []).filter((b): b is string => b !== undefined && !by.has(b)), ...m.unknown])];
  const empty = joints.filter(j => j.kind !== 'fixed' && !m.geometry.includes(j.name)).map(j => j.name);
  out.push({
    id: 'parts-bound', status: unknown.length ? 'fail' : empty.length ? 'flag' : 'pass',
    detail: unknown.length ? `specs name parts that are not joints: ${unknown.join(', ')} (joints: ${joints.map(j => j.name).join(', ')})`
      : empty.length ? `moving joints with no geometry: ${empty.join(', ')}` : `${m.geometry.length} parts with geometry; every spec names a joint`,
  });
  // pivots: a moving part's pivot within a voxel of its own box or its parent's
  const boxOf = (n?: string) => (n === undefined ? undefined : lod0.parts.find(p => p.joint === n)?.bounds);
  const near = (b: PartLevel['bounds'], p: V3) => !!b && p.every((v, a) => v >= b[a] - voxel && v <= b[a + 3] + voxel);
  const far = joints.filter(j => j.kind !== 'fixed' && j.parent !== undefined && !near(boxOf(j.name), j.pivot) && !near(boxOf(j.parent), j.pivot)).map(j => j.name);
  out.push({ id: 'parts-pivot', status: far.length ? 'flag' : 'pass', detail: far.length ? `pivots more than a voxel outside their part and its parent: ${far.join(', ')}` : 'every moving pivot lies on its part or its parent' });
  out.push(sweepCheck(m, lod0, voxel));
  const over = m.lods.map((l, i) => ({ i, tris: l.result.mesh.indices.length / 3, budget: l.budget })).filter(l => l.tris > l.budget);
  out.push({ id: 'parts-budget', status: over.length ? 'fail' : 'pass', detail: m.lods.map((l, i) => `LOD${i} ${l.result.mesh.indices.length / 3}/${l.budget}`).join(', ') });
  const moving = joints.some(j => j.kind !== 'fixed');
  out.push({
    id: 'parts-baked-light', status: lod0.result.look === 'baked' && moving ? 'flag' : 'pass',
    detail: lod0.result.look === 'baked' && moving ? 'look baked with moving parts: the light baked into a part turns with it (use pbr)' : `look ${lod0.result.look}`,
  });
  out.push(partLost(m));
  return out;
}

/** `parts-sweep`: each moving part, turned through its range, against every part that is not its parent or its child. */
function sweepCheck(m: ArticulatedModel, lod0: ArticulatedLod, voxel: number): MeshCheck {
  const P = lod0.result.mesh.positions, I = lod0.result.mesh.indices, hits: string[] = [];
  for (const j of m.joints) {
    if (j.kind === 'fixed' || !m.geometry.includes(j.name)) continue;
    const moving = subtree(m.joints, j.name), others = m.geometry.filter(n => !moving.has(n) && n !== j.parent);
    if (!others.length) continue;
    // the moving part's own vertices (its children move with it; they are checked as their own joints)
    const own = lod0.parts.find(p => p.joint === j.name)!, verts = new Set<number>();
    for (let t = own.first; t < own.first + own.triangles; t++) for (let c = 0; c < 3; c++) verts.add(I[t * 3 + c]);
    let worst = 0, at = '';
    for (const v of sweepValues(j)) {
      if (!v) continue;
      const M = jointMatrices(m.joints, { [j.name]: v })[j.name];
      for (const q of others) {
        const f = m.fields[q], b = lod0.parts.find(p => p.joint === q)?.bounds;
        if (!b) continue;
        for (const i of verts) {
          const p = applyRigid(M, [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
          if (p[0] < b[0] - voxel || p[1] < b[1] - voxel || p[2] < b[2] - voxel || p[0] > b[3] + voxel || p[1] > b[4] + voxel || p[2] > b[5] + voxel) continue;
          const d = -f.sdf(p[0], p[1], p[2]);
          if (d > worst) { worst = d; at = `${q} at ${f2(v)}${j.kind === 'slide' ? '' : '°'}`; }
        }
      }
    }
    if (worst > voxel / 2) hits.push(`${j.name} cuts ${at} by ${f2(worst / voxel)} voxels`);
  }
  return { id: 'parts-sweep', status: hits.length ? 'flag' : 'pass', detail: hits.length ? hits.join('; ') : 'no moving part cuts another through its range' };
}

/** `part-lost`: a part with solids that makes no triangles in a level (fail on the first level, flag on later ones). */
export function partLost(m: { lods: { parts: { joint: string; triangles: number }[] }[] }, label = 'part'): MeshCheck {
  const lost = m.lods.flatMap((l, i) => l.parts.filter(p => !p.triangles).map(p => ({ i, joint: p.joint })));
  const first = lost.filter(l => l.i === 0);
  return {
    id: 'part-lost', status: first.length ? 'fail' : lost.length ? 'flag' : 'pass',
    detail: lost.length ? lost.map(l => `${label} ${l.joint} has no triangles in LOD${l.i}`).join('; ') : `every ${label} has triangles in every level`,
  };
}

// ---- glTF

export interface ArticulatedGlbOptions {
  name?: string;
  metresPerUnit: number;
  /** Switch distances of the levels, metres (default: the model's height × 0, 4, 12, 30). */
  distances?: number[];
  /** Empty nodes under parts (sockets, A5): name, joint, point in model units. */
  sockets?: { name: string; joint: string; at: V3 }[];
  /** A kit (A4d): each piece is a root node at its own origin, and `extras.artgen.kit` lists the pieces. */
  kit?: KitLayout;
}

/** artgen x / y / z → glTF x / z / y (a mirror). */
const M3 = (R: number[]) => [R[0], R[2], R[1], R[6], R[8], R[7], R[3], R[5], R[4]];

/** The model frame's origin in glTF: the root part's footprint centre on the ground (z = 0). */
export function articulatedOrigin(m: ArticulatedModel): V3 {
  const b = m.lods[0].parts.find(p => p.joint === m.articulation.root)?.bounds ?? m.lods[0].result.bounds;
  return [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, 0];
}

/** `.glb` bytes for an articulated model: a node per joint at its pivot, a mesh node per level under it, one material per level, a clip per state. */
export function articulatedGlb(m: ArticulatedModel, o: ArticulatedGlbOptions): Uint8Array {
  const s = o.metresPerUnit, kit = o.kit, name = o.name ?? 'parts', O: V3 = kit ? [0, 0, 0] : articulatedOrigin(m), joints = m.joints;
  const G = (p: V3): V3 => [(p[0] - O[0]) * s, (p[2] - O[2]) * s, (p[1] - O[1]) * s];
  const Gv = (v: V3): V3 => [v[0], v[2], v[1]];
  const w = binWriter(), accessors: any[] = [], acc = (a: any) => { accessors.push(a); return accessors.length - 1; };
  // an articulated model hangs under one root node; a kit's pieces are root nodes, each at its own origin
  const nodes: any[] = kit ? [] : [{ name, children: [] as number[] }], jointNode: Record<string, number> = {}, roots: number[] = kit ? [] : [0];
  const by = new Map(joints.map(j => [j.name, j]));
  for (const j of joints) {
    if (kit && j.name === KIT_ROOT) continue;
    const piece = kit && j.parent === KIT_ROOT, p = G(j.pivot), pp = j.parent !== undefined && by.has(j.parent) ? G(by.get(j.parent)!.pivot) : [0, 0, 0];
    jointNode[j.name] = nodes.length;
    nodes.push({ name: j.name, translation: piece ? [0, 0, 0] : [p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]], children: [] as number[] });
    if (piece) roots.push(jointNode[j.name]);
  }
  for (const j of joints) {
    if (jointNode[j.name] === undefined || (kit && j.parent === KIT_ROOT)) continue;
    (j.parent !== undefined && jointNode[j.parent] !== undefined && j.parent !== j.name ? nodes[jointNode[j.parent]] : nodes[0]).children.push(jointNode[j.name]);
  }

  const meshes: any[] = [], materials: any[] = [], images: any[] = [], textures: any[] = [];
  const height = (m.lods[0].result.bounds[5] - Math.min(0, m.lods[0].result.bounds[2])) * s, dists = o.distances ?? [0, 4, 12, 30].map(k => Math.round(k * height * 100) / 100);
  const lodInfo = m.lods.map((l, li) => {
    const r = l.result, { positions: P, normals: N, tangents: T, uvs: U, indices: I } = r.mesh, first = textures.length;
    for (const img of [r.textures.color, r.textures.normal, r.textures.orm]) { images.push({ bufferView: w.view(encodePNG(img)), mimeType: 'image/png' }); textures.push({ sampler: 0, source: images.length - 1 }); }
    materials.push(materialOf(`${name}_LOD${li}`, r.look, first));
    for (const part of l.parts) {
      if (!part.triangles) continue;
      const j = by.get(part.joint)!, pv = G(j.pivot), remap = new Map<number, number>(), order: number[] = [];
      for (let t = part.first; t < part.first + part.triangles; t++) for (const c of [0, 2, 1]) { const v = I[t * 3 + c]; if (!remap.has(v)) { remap.set(v, order.length); order.push(v); } }
      const n = order.length, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), tan = new Float32Array(n * 4), uv = new Float32Array(n * 2), idx = new Uint32Array(part.triangles * 3);
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      order.forEach((v, i) => {
        const g = G([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]), q = [g[0] - pv[0], g[1] - pv[1], g[2] - pv[2]];
        pos.set(q, i * 3);
        for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], q[a]); max[a] = Math.max(max[a], q[a]); }
        nor.set([N[v * 3], N[v * 3 + 2], N[v * 3 + 1]], i * 3);
        tan.set([T[v * 4], T[v * 4 + 2], T[v * 4 + 1], -T[v * 4 + 3]], i * 4);
        uv.set([U[v * 2], U[v * 2 + 1]], i * 2);
      });
      // the mirror reverses the winding
      for (let t = 0; t < part.triangles; t++) { const b = (part.first + t) * 3; idx[t * 3] = remap.get(I[b])!; idx[t * 3 + 1] = remap.get(I[b + 2])!; idx[t * 3 + 2] = remap.get(I[b + 1])!; }
      const attributes = {
        POSITION: acc({ bufferView: w.view(typedBytes(pos), ARRAY_BUFFER), componentType: 5126, count: n, type: 'VEC3', min, max }),
        NORMAL: acc({ bufferView: w.view(typedBytes(nor), ARRAY_BUFFER), componentType: 5126, count: n, type: 'VEC3' }),
        TANGENT: acc({ bufferView: w.view(typedBytes(tan), ARRAY_BUFFER), componentType: 5126, count: n, type: 'VEC4' }),
        TEXCOORD_0: acc({ bufferView: w.view(typedBytes(uv), ARRAY_BUFFER), componentType: 5126, count: n, type: 'VEC2' }),
      };
      const indices = acc({ bufferView: w.view(typedBytes(idx), ELEMENT_ARRAY_BUFFER), componentType: 5125, count: idx.length, type: 'SCALAR' });
      meshes.push({ name: `${part.joint}_LOD${li}`, primitives: [{ attributes, indices, material: li }] });
      nodes.push({ name: `${part.joint}_LOD${li}`, mesh: meshes.length - 1 });
      nodes[jointNode[part.joint]].children.push(nodes.length - 1);
    }
    return { name: `_LOD${li}`, triangles: I.length / 3, budget: l.budget, texelsPerUnit: r.texels, distance: dists[li] ?? dists[dists.length - 1], parts: Object.fromEntries(l.parts.map(p => [p.joint, p.triangles])) };
  });
  for (const k of o.sockets ?? []) {
    const j = by.get(k.joint);
    if (!j) continue;
    const p = G(k.at), pv = G(j.pivot);
    nodes.push({ name: `socket:${k.name}`, translation: [p[0] - pv[0], p[1] - pv[1], p[2] - pv[2]] });
    nodes[jointNode[j.name]].children.push(nodes.length - 1);
  }
  for (const n of nodes) if (!n.children?.length) delete n.children;

  const moving = joints.filter(j => j.kind !== 'fixed');
  const animations = moving.length ? m.clips.map(c => {
    const input = acc({ bufferView: w.view(typedBytes(new Float32Array(c.times))), componentType: 5126, count: c.times.length, type: 'SCALAR', min: [c.times[0]], max: [c.times[c.times.length - 1]] });
    const samplers: any[] = [], channels: any[] = [];
    for (const j of moving) {
      const node = nodes[jointNode[j.name]], a = jointAxis(j);
      let data: Float32Array, path: 'rotation' | 'translation';
      if (j.kind === 'slide') {
        path = 'translation'; data = new Float32Array(c.times.length * 3);
        const ga = Gv(a);
        c.values.forEach((v, i) => { const d = (v[j.name] ?? 0) * s; data.set([node.translation[0] + ga[0] * d, node.translation[1] + ga[1] * d, node.translation[2] + ga[2] * d], i * 3); });
      } else {
        path = 'rotation'; data = new Float32Array(c.times.length * 4);
        let prev: number[] | undefined;
        c.values.forEach((v, i) => {
          let q = quatOf(M3(rotation(a, v[j.name] ?? 0)));
          if (prev && q[0] * prev[0] + q[1] * prev[1] + q[2] * prev[2] + q[3] * prev[3] < 0) q = q.map(x => -x) as typeof q;
          data.set(q, i * 4); prev = q;
        });
      }
      samplers.push({ input, interpolation: 'LINEAR', output: acc({ bufferView: w.view(typedBytes(data)), componentType: 5126, count: c.times.length, type: path === 'rotation' ? 'VEC4' : 'VEC3' }) });
      channels.push({ sampler: samplers.length - 1, target: { node: jointNode[j.name], path } });
    }
    return { name: c.state, samplers, channels };
  }) : [];

  const unlit = m.lods[0].result.look === 'baked';
  const json = {
    asset: { version: '2.0', generator: 'artgen' }, ...(unlit && { extensionsUsed: ['KHR_materials_unlit'] }),
    scene: 0, scenes: [{ nodes: roots }], nodes, meshes, materials, ...(animations.length && { animations }),
    samplers: [{ magFilter: NEAREST, minFilter: NEAREST, wrapS: CLAMP, wrapT: CLAMP }], textures, images, accessors, bufferViews: w.views,
    buffers: [{ byteLength: w.length }],
    extras: {
      artgen: {
        form: kit ? 'kit' : 'articulated', metresPerUnit: s, look: m.lods[0].result.look, mode: m.lods[0].result.mode,
        ...(kit ? { kit: kitInfo(kit, s, Gv) } : { parts: joints.map(j => partInfo(j, s, G, Gv)) }),
        lods: lodInfo, clips: Object.fromEntries(m.clips.map(c => [c.state, { duration: c.duration, loop: c.loop, keys: c.times.length }])),
      },
    },
  };
  return glbBytes(json, w.bin());
}

const rotation = (a: V3, deg: number) => {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), sn = Math.sin(r), C = 1 - c, [x, y, z] = a;
  return [c + x * x * C, x * y * C - z * sn, x * z * C + y * sn, y * x * C + z * sn, c + y * y * C, y * z * C - x * sn, z * x * C - y * sn, z * y * C + x * sn, c + z * z * C];
};

/**
 * A joint as `extras.artgen.parts` lists it, in glTF's frame: `pivot` in metres from the model's origin, `axis` a unit
 * vector such that turning the joint's node by the value about it (right-handed, degrees) is the recipe's turn (the mirror
 * from artgen's frame flips a rotation's sense, so a rotary axis is the mirrored axis reversed), `radius` in metres, and
 * a slide's value and limits in metres.
 */
function partInfo(j: JointDef, s: number, G: (p: V3) => V3, Gv: (v: V3) => V3) {
  const a = Gv(jointAxis(j)), axis = j.kind === 'slide' ? a : a.map(v => (v === 0 ? 0 : -v)), r6 = (v: number) => Math.round(v * 1e6) / 1e6;
  return {
    name: j.name, parent: j.parent ?? null, kind: j.kind, axis: axis.map(r6), pivot: G(j.pivot).map(r6),
    ...(j.limits && { limits: j.kind === 'slide' ? j.limits.map(v => r6(v * s)) : j.limits }), ...(j.radius !== undefined && { radius: r6(j.radius * s) }),
  };
}

/** `extras.artgen.kit`: the dimensions in metres, and each piece with its kind, variant, origin rule and leaves (pivots from the piece's origin). */
export function kitInfo(kit: KitLayout, s: number, Gv: (v: V3) => V3 = v => [v[0], v[2], v[1]]) {
  return {
    ...kit.dims,
    pieces: kit.pieces.map(p => {
      const G = (q: V3): V3 => Gv([(q[0] - p.origin[0]) * s, (q[1] - p.origin[1]) * s, (q[2] - p.origin[2]) * s]);
      return { name: p.name, kind: p.kind, variant: p.variant, origin: KIT_ORIGINS[p.kind], ...(p.leaves.length && { leaves: p.leaves.map(l => partInfo({ ...l, parent: p.name }, s, G, Gv)) }) };
    }),
  };
}

// ---- preview

/** A level posed by joint values: what the rasteriser draws. */
export function posedPartsView(m: ArticulatedModel, values: Record<string, number> = {}, lod = 0): ViewMesh {
  const l = m.lods[Math.min(lod, m.lods.length - 1)], base = viewOfMesh(l.result), M = jointMatrices(m.joints, values);
  const P = l.result.mesh.positions, N = l.result.mesh.normals, I = l.result.mesh.indices, pos = new Float32Array(P), nor = new Float32Array(N), owner = new Int32Array(P.length / 3).fill(-1);
  for (let t = 0; t < I.length / 3; t++) for (let c = 0; c < 3; c++) owner[I[t * 3 + c]] = l.joint[t];
  for (let v = 0; v < owner.length; v++) {
    if (owner[v] < 0) continue;
    const R: Rigid = M[m.joints[owner[v]].name], p = applyRigid(R, [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]), n = applyRigid([R[0], R[1], R[2], 0, R[4], R[5], R[6], 0, R[8], R[9], R[10], 0], [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]]);
    pos.set(p, v * 3); nor.set(n, v * 3);
  }
  return { ...base, positions: pos, normals: nor };
}

export interface PartsStripOptions { frames?: number; yaw?: number; pitch?: number; w?: number; h?: number; light?: V3; background?: string; ss?: number }

/** A row per clip (or one row of the bind pose when there are none), from one fixed camera, framed on the bind pose. */
export function partsStrip(m: ArticulatedModel, o: PartsStripOptions = {}): Grid {
  const n = o.frames ?? 6, w = o.w ?? 96, h = o.h ?? 96, clips = m.clips.length ? m.clips : [undefined], rows = clips.length, out = new Grid(n * (w + 1) - 1, rows * (h + 1) - 1);
  const [x0, y0, z0, x1, y1, z1] = m.lods[0].result.bounds, center: V3 = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], fov = 30, tv = Math.tan((fov * Math.PI) / 360);
  const r = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2, distance = (r * 1.25) / tv;
  const cam = orbitCamera({ target: center, yaw: o.yaw ?? 30, pitch: o.pitch ?? 20, distance, fov, w, h });
  clips.forEach((c, row) => {
    for (let i = 0; i < n; i++) {
      const values = c ? c.values[Math.min(c.values.length - 1, Math.round((i / (c.loop ? n : Math.max(1, n - 1))) * (c.values.length - 1)))] : {};
      out.blit(rasterMesh(posedPartsView(m, values), cam, { light: o.light, background: o.background, ss: o.ss }), i * (w + 1), row * (h + 1));
    }
  });
  return out;
}
