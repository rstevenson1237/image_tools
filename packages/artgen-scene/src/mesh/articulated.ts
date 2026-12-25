/**
 * Articulated models (A4a, docs/BREADTH3D.md §4.2): rigid parts on pivots. A 3D-mode scene built in the bind pose of a
 * `parts3d` joint set is meshed part by part, laid out in one atlas and baked once, and written as a `.glb` whose node
 * tree is the joint tree, so a game turns a turret by setting one node's rotation (and can instance each part).
 *
 *   parts    a solid belongs to the joint its `bone` names (inherited through groups); none is the root. Paint stays in a
 *            part: each part is its own field, so a slab on the hull never paints the turret over it
 *   budget   each part's share of the triangles is its share of the surface voxels, at least 60
 *   LODs     as rigged models: each level a quarter of the budget at half the texel density, at most four
 *   clips    each state's clip sampled at `keys` points, as joint values
 *   frame    glTF's: metres, y up, the model facing +z, the root part's footprint centre on the ground at the origin
 */
import { KIT_ORIGINS, KIT_ROOT, kitEnds, type KitLayout } from '../anim/kit3d.ts';
import { applyRigid, axisAngle, clampJoint, DEFAULT_AXIS, invertRigid, jointMove, type Articulation, type JointDef } from '../anim/parts3d.ts';
import type { DirContext } from '../direction.ts';
import { Scene3D, type Spec3, type V3 } from '../t2/scene3d.ts';
import { bakeTextures } from './bake.ts';
import { paintAt, type MeshOptions, type MeshResult } from './build.ts';
import { meshChecks, type MeshCheck } from './checks.ts';
import { contourBudget, type Contour } from './contour.ts';
import { sceneField, type SceneField, type Solid } from './field.ts';
import { decimate } from './decimate.ts';
import { ARRAY_BUFFER, binWriter, CLAMP, ELEMENT_ARRAY_BUFFER, glbOf, glMeshArrays, materialOf, NEAREST, typedBytes, type GlbDoc } from './gltf.ts';
import { quatOf, type ClipSpec } from './rigged.ts';
import { timed } from './timing.ts';
import { layoutUvs, type TriMesh } from './uv.ts';
import { socketNodeJson, type ClipGame, type GameData, type SocketNode } from './game.ts';

type Box = [number, number, number, number, number, number];

export interface ArticulatedOptions extends MeshOptions {
  /** Levels of detail (default 3): each a quarter of the previous budget at half the texel density. */
  lods?: number;
  /** Samples per clip (default 16; the last repeats the first for a looping clip). */
  keys?: number;
  clips: ClipSpec[];
}

/** One part's own geometry: its field, its voxel centres on the surface, and its box. */
export interface PartGeometry {
  joint: string;
  field: SceneField;
  /** Voxel centres (model units) with an empty neighbour. */
  surface: V3[];
  bounds: Box;
}

export interface ArticulatedLod {
  /** Every part in one mesh and one atlas; `joint[t]` is the index into the model's `joints` of triangle t's part. */
  result: MeshResult;
  joint: Uint16Array;
  budget: number;
  /** Each part's share of the budget. */
  budgets: Record<string, number>;
  /** Each part's contour, whose samples the next level reuses (A6). */
  contours?: Map<string, Contour>;
}

export interface ArticulatedClip extends ClipSpec {
  times: number[];
  /** The joint values at each time. */
  values: Record<string, number>[];
}

export interface ArticulatedModel {
  parts: Articulation;
  /** The joint names, in tree order (the index a level's `joint` holds). */
  joints: string[];
  /** The parts that have geometry. */
  geometry: Map<string, PartGeometry>;
  /** Bones that specs name and the joint set has not. */
  unknown: string[];
  lods: ArticulatedLod[];
  clips: ArticulatedClip[];
  /** The root part's footprint centre (model units): the origin of the `.glb`. */
  origin: [number, number];
  k: number;
}

/** The smallest budget a part gets. */
export const MIN_PART = 60;

/** The specs of the scene whose bone passes `keep` (a group stays with the children that pass). */
function only(specs: Spec3[], keep: (bone: string | undefined) => boolean, bone?: string): Spec3[] {
  const out: Spec3[] = [];
  for (const s of specs) {
    const own = s.bone ?? bone;
    if (s.type === 'group') { const kids = only(s.children ?? [], keep, own); if (kids.length) out.push({ ...s, children: kids }); }
    else if (keep(own)) out.push(s);
  }
  return out;
}

function bonesOf(specs: Spec3[], bone?: string, out = new Set<string>()): Set<string> {
  for (const s of specs) {
    const own = s.bone ?? bone;
    if (s.type === 'group') bonesOf(s.children ?? [], own, out);
    else if (own !== undefined) out.add(own);
  }
  return out;
}

/** Each part with geometry, as a scene of its own. */
function partGeometry(scene: Scene3D, parts: Articulation): { geometry: Map<string, PartGeometry>; unknown: string[] } {
  const root = parts.joints.find(j => j.parent === undefined)?.name, names = new Set(parts.joints.map(j => j.name)), geometry = new Map<string, PartGeometry>(), k = scene.k;
  const unknown = [...bonesOf(scene.specs)].filter(b => !names.has(b));
  for (const j of parts.joints) {
    const specs = only(scene.specs, b => (b === undefined ? j.name === root : b === j.name));
    if (!specs.length) continue;
    const sub = new Scene3D(scene.dir, { k });
    sub.add(...specs);
    const vs = sub.voxelSet(), field = sceneField(sub, vs);
    if (!field.bounds) continue;
    // the voxels with an empty neighbour (numeric keys: 2^20 a side is far beyond any scene)
    const cells = vs.cells, key = (x: number, y: number, z: number) => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512), filled = new Set(cells.map(c => key(c.v[0], c.v[1], c.v[2]))), surface: V3[] = [];
    for (const { v: [x, y, z] } of cells) {
      if (!filled.has(key(x + 1, y, z)) || !filled.has(key(x - 1, y, z)) || !filled.has(key(x, y + 1, z)) || !filled.has(key(x, y - 1, z)) || !filled.has(key(x, y, z + 1)) || !filled.has(key(x, y, z - 1))) surface.push([(x + 0.5) / k, (y + 0.5) / k, (z + 0.5) / k]);
    }
    geometry.set(j.name, { joint: j.name, field, surface, bounds: field.bounds });
  }
  return { geometry, unknown };
}

/** Each part's share of a budget: its share of the surface voxels, at least `MIN_PART`. */
export function partBudgets(surface: Record<string, number>, budget: number): Record<string, number> {
  const names = Object.keys(surface), total = names.reduce((s, n) => s + surface[n], 0), spare = Math.max(0, budget - MIN_PART * names.length);
  return Object.fromEntries(names.map(n => [n, MIN_PART + Math.floor((spare * surface[n]) / Math.max(1, total))]));
}

/** Mesh every part under its share, lay out one atlas, and bake it once. */
function meshParts(scene: Scene3D, joints: string[], geometry: Map<string, PartGeometry>, budgets: Record<string, number>, o: MeshOptions, from?: Map<string, Contour>): { result: MeshResult; joint: Uint16Array; contours: Map<string, Contour> } {
  const mode = o.mode ?? 'auto', look = o.look ?? 'pbr', texels = o.texels ?? 4, pad = 1 / scene.k;
  const pos: number[] = [], idx: number[] = [], triJoint: number[] = [], partOf: number[] = [], smooth: number[] = [], parts: string[] = [], pi = new Map<string, number>(), fields: SceneField[] = [];
  const at = new Map<string, SceneField>(), contours = new Map<string, Contour>();
  let gn = 0, gh = Infinity;
  for (const name of joints) {
    const g = geometry.get(name);
    if (!g) continue;
    const f = g.field, [x0, y0, z0, x1, y1, z1] = g.bounds;
    // a kit's piece ends exactly on its cell's edge, so nothing shows between two pieces side by side
    const piece = scene.kit?.pieces.find(p => p.name === name), planes = piece && kitEnds(scene.kit!, piece);
    const c: Contour = contourBudget(f.sdf, (x, y, z) => f.normal(x, y, z), [x0 - pad, y0 - pad, z0 - pad, x1 + pad, y1 + pad, z1 + pad], budgets[name], undefined, { sign: f.sign, from: from?.get(name), planes });
    contours.set(name, c);
    gn = Math.max(gn, c.n); gh = Math.min(gh, c.h);
    const ji = joints.indexOf(name), paint: Solid[] = [], key = new Int32Array(c.indices.length / 3), solid = new Map(f.solids.map((x, i) => [x, i]));
    fields[ji] = f;
    for (let t = 0; t < key.length; t++) {
      const s = (paint[t] = paintAt(f, c.positions, c.indices, t));
      // flat triangles of the same paint may join a planar region (A6)
      key[t] = (mode === 'smooth' ? 1 : mode === 'faceted' ? 0 : (s.shade ?? o.shade ?? 'flat') === 'toon' ? 1 : 0) ? -1 : solid.get(s)!;
    }
    const d = decimate(c.positions, c.indices, key, c.h), base = pos.length / 3, P = d.positions, I = d.indices;
    for (let i = 0; i < P.length; i++) pos.push(P[i]);
    for (let t = 0; t < I.length / 3; t++) {
      const s = paint[d.from[t]], label = `${name}:${s.part}`;
      if (!pi.has(label)) { pi.set(label, parts.length); parts.push(label); }
      idx.push(base + I[t * 3], base + I[t * 3 + 1], base + I[t * 3 + 2]); triJoint.push(ji); partOf.push(pi.get(label)!);
      smooth.push(key[d.from[t]] < 0 ? 1 : 0);
    }
  }
  if (!idx.length) throw new Error('mesh: the scene is empty');
  const positions = new Float32Array(pos), indices = new Uint32Array(idx), joint = Uint16Array.from(triJoint);
  // a vertex's smooth normal comes from its own part's field (the layout passes positions only)
  for (let t = 0; t < joint.length; t++) for (let q = 0; q < 3; q++) {
    const v = indices[t * 3 + q], key = `${positions[v * 3]},${positions[v * 3 + 1]},${positions[v * 3 + 2]}`;
    if (!at.has(key)) at.set(key, fields[joint[t]]);
  }
  const uv = timed('uv', () => layoutUvs({ positions, indices, part: Uint16Array.from(partOf), parts, smooth: Uint8Array.from(smooth), normal: p => (at.get(`${p[0]},${p[1]},${p[2]}`) ?? fields[joint[0]]).normal(p[0], p[1], p[2]) }, texels));
  const all = fields.filter(Boolean), combined: SceneField = { ...all[0], solids: all.flatMap(f => f.solids) };
  const textures = timed('bake', () => bakeTextures(uv.mesh, uv.width, uv.height, combined, scene.dir as DirContext, { look, seed: o.seed, fieldOf: t => fields[joint[t]] }));
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], positions[i + a]); hi[a] = Math.max(hi[a], positions[i + a]); }
  const budget = o.budget ?? Object.values(budgets).reduce((s, b) => s + b, 0);
  return {
    result: { mesh: uv.mesh, textures, atlas: [uv.width, uv.height], texels: uv.texels, charts: uv.charts, budget, mode, look, grid: { n: gn, h: gh }, bounds: [lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]] },
    joint, contours,
  };
}

/** Mesh an articulated scene (built in its joint set's bind pose) at each level of detail, and sample the clips. */
export function buildArticulated(scene: Scene3D, o: ArticulatedOptions): ArticulatedModel {
  const pose = scene.parts;
  if (!pose) throw new Error('parts: the scene has no joint pose (build it with ctx.lib.t2.scene3d({ k, parts }) from ctx.lib.rigs.parts3d)');
  if (!pose.bind) throw new Error(`parts: the scene was built in ${pose.state} at t = ${pose.t}, not the bind pose (every joint at 0)`);
  const parts = pose.parts, joints = parts.joints.map(j => j.name), { geometry, unknown } = partGeometry(scene, parts);
  if (!geometry.size) throw new Error('mesh: the scene is empty');
  const surface = Object.fromEntries([...geometry.values()].map(g => [g.joint, g.surface.length])), budget = o.budget ?? 2000, texels = o.texels ?? 4, lods: ArticulatedLod[] = [];
  for (let i = 0; i < Math.max(1, Math.min(4, o.lods ?? 3)); i++) {
    // the first level has the budget asked for (the check fails it when the parts cannot fit); the others never go below 60 a part
    const b = i ? Math.max(MIN_PART * geometry.size, Math.floor(budget / 4 ** i)) : budget;
    if (i && b >= lods[i - 1].budget) break;
    const budgets = partBudgets(surface, b);
    const { result, joint, contours } = meshParts(scene, joints, geometry, budgets, { ...o, budget: b, texels: Math.max(0.5, texels / 2 ** i) }, lods[i - 1]?.contours);
    // a coarser level is not made when the parts cannot fit it (a part's coarsest contour is over its share), or when a
    // part with geometry would vanish from it (a thin part the coarse grid misses)
    if (i && (result.mesh.indices.length / 3 > b || [...geometry.keys()].some(n => !joint.includes(joints.indexOf(n))))) break;
    lods.push({ result, joint, budget: b, budgets, contours });
  }
  const keys = Math.max(2, o.keys ?? 16);
  const clips = timed('clips', () => o.clips.map(c => {
    const times: number[] = [], values: Record<string, number>[] = [];
    for (let j = 0; j < keys; j++) {
      const u = j / (keys - 1);
      times.push(Math.round(u * c.duration * 1e6) / 1e6);
      values.push(parts.pose(c.state, c.loop && j === keys - 1 ? 0 : u).values);
    }
    return { ...c, times, values };
  }));
  const root = parts.joints.find(j => j.parent === undefined)?.name, rb = (root && geometry.get(root)?.bounds) || lods[0].result.bounds;
  return { parts, joints, geometry, unknown, lods, clips, origin: [(rb[0] + rb[3]) / 2, (rb[1] + rb[4]) / 2], k: scene.k };
}

/** One part's triangles of a level as a mesh of their own. */
export function partMesh(lod: ArticulatedLod, j: number): TriMesh {
  const m = lod.result.mesh, map = new Map<number, number>(), idx: number[] = [], keep: number[] = [];
  for (let t = 0; t < lod.joint.length; t++) {
    if (lod.joint[t] !== j) continue;
    keep.push(t);
    for (let q = 0; q < 3; q++) {
      const v = m.indices[t * 3 + q];
      let n = map.get(v);
      if (n === undefined) map.set(v, (n = map.size));
      idx.push(n);
    }
  }
  const vs = [...map.keys()], pick = (A: Float32Array, w: number) => { const out = new Float32Array(vs.length * w); vs.forEach((v, i) => out.set(A.subarray(v * w, v * w + w), i * w)); return out; };
  return {
    positions: pick(m.positions, 3), normals: pick(m.normals, 3), tangents: pick(m.tangents, 4), uvs: pick(m.uvs, 2), indices: Uint32Array.from(idx),
    part: Uint16Array.from(keep.map(t => m.part[t])), parts: m.parts, smooth: Uint8Array.from(keep.map(t => m.smooth[t])),
  };
}

// ---- checks

export interface ArticulatedCheckOptions {
  budget: number;
  metresPerUnit: number;
  height?: number;
}

const outside = (b: Box, p: V3) => Math.hypot(Math.max(b[0] - p[0], 0, p[0] - b[3]), Math.max(b[1] - p[1], 0, p[1] - b[4]), Math.max(b[2] - p[2], 0, p[2] - b[5]));
const moving = (j: JointDef) => j.kind !== 'fixed';

/** The values a joint is swept through: 9 across its limits, or a full turn. */
export function sweepValues(j: JointDef): number[] {
  if (!j.limits) return Array.from({ length: 9 }, (_, i) => i * 40);
  const [a, b] = j.limits;
  return Array.from({ length: 9 }, (_, i) => clampJoint(j, a + ((b - a) * i) / 8));
}

/** The R7a mesh checks (`mesh-closed` per part), then the joint set's. */
export function articulatedChecks(m: ArticulatedModel, o: ArticulatedCheckOptions): MeshCheck[] {
  const lod0 = m.lods[0], r = lod0.result, base = meshChecks(r.mesh, { budget: o.budget, atlas: r.atlas, texels: r.texels, metresPerUnit: o.metresPerUnit, height: o.height });
  const open: string[] = [];
  let edges = 0;
  m.joints.forEach((name, j) => {
    if (!m.geometry.has(name)) return;
    const c = meshChecks(partMesh(lod0, j), { budget: Infinity, atlas: r.atlas, texels: r.texels })[0];
    if (c.status !== 'pass') open.push(`${name}: ${c.detail}`);
    else edges += Number(/(\d+) edges/.exec(c.detail)?.[1] ?? 0);
  });
  const out = base.map(c => (c.id === 'mesh-closed' ? { id: c.id, status: open.length ? 'fail' as const : 'pass' as const, detail: open.length ? open.join('; ') : `every part closed on its own: ${m.geometry.size} parts, ${edges} edges, each matched` } : c));
  const P = m.parts;
  out.push({ id: 'parts-tree', status: P.problems.length ? 'fail' : 'pass', detail: P.problems.length ? P.problems.join('; ') : `${P.joints.length} joints in one tree from ${P.joints.find(j => j.parent === undefined)?.name}` });
  const empty = P.joints.filter(j => moving(j) && !m.geometry.has(j.name)).map(j => j.name);
  out.push({
    id: 'parts-bound', status: m.unknown.length ? 'fail' : empty.length ? 'flag' : 'pass',
    detail: m.unknown.length ? `specs name parts that are not joints: ${m.unknown.join(', ')} (joints: ${m.joints.join(', ')})` : empty.length ? `moving joints with no geometry: ${empty.join(', ')}` : `every spec's part is a joint, and every moving joint has geometry`,
  });
  const far: string[] = [], tol = 1 / m.k;
  for (const j of P.joints) {
    const own = m.geometry.get(j.name), up = j.parent !== undefined ? m.geometry.get(j.parent) : undefined;
    if (!moving(j) || !own) continue;
    const d = Math.min(outside(own.bounds, j.pivot), up ? outside(up.bounds, j.pivot) : Infinity);
    if (d > tol) far.push(`${j.name} (${d.toFixed(2)} units outside)`);
  }
  out.push({ id: 'parts-pivot', status: far.length ? 'flag' : 'pass', detail: far.length ? `pivots outside their part and its parent: ${far.join(', ')}` : 'every moving part turns about a pivot on itself or its parent' });
  const hits = partsSweep(m);
  out.push({ id: 'parts-sweep', status: hits.length ? 'flag' : 'pass', detail: hits.length ? hits.join('; ') : 'no part cuts another through its range' });
  const over = m.lods.filter(l => l.result.mesh.indices.length / 3 > l.budget);
  out.push({ id: 'parts-budget', status: over.length ? 'fail' : 'pass', detail: m.lods.map((l, i) => `LOD${i} ${l.result.mesh.indices.length / 3}/${l.budget}`).join(', ') });
  const turns = P.joints.filter(j => moving(j) && m.geometry.has(j.name)).map(j => j.name);
  out.push({
    id: 'parts-baked-light', status: r.look === 'baked' && turns.length ? 'flag' : 'pass',
    detail: r.look === 'baked' && turns.length ? `light is baked into parts that move (${turns.join(', ')}): it turns with them; use the pbr look` : r.look === 'baked' ? 'baked light, and no part moves' : 'the light is not baked in',
  });
  return out;
}

/**
 * Each moving part swept through its range (the others at 0): where it cuts a part that is not its parent or child by
 * more than half a voxel, either way (a surface voxel of one inside the other's field). Its own children are not moved with it.
 */
export function partsSweep(m: ArticulatedModel): string[] {
  const P = m.parts, half = 0.5 / m.k, out: string[] = [];
  for (const j of P.joints) {
    const g = m.geometry.get(j.name);
    if (!moving(j) || !g) continue;
    for (const q of P.joints) {
      const h = m.geometry.get(q.name);
      if (!h || q.name === j.name || q.name === j.parent || q.parent === j.name) continue;
      const bad: number[] = [];
      for (const v of sweepValues(j)) {
        const M = jointMove(j, v), inv = invertRigid(M), moved = g.surface.map(p => applyRigid(M, p));
        const box: Box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
        for (const p of moved) for (let a = 0; a < 3; a++) { box[a] = Math.min(box[a], p[a]); box[a + 3] = Math.max(box[a + 3], p[a]); }
        if (outside(h.bounds, [(box[0] + box[3]) / 2, (box[1] + box[4]) / 2, (box[2] + box[5]) / 2]) > Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2]) / 2 + half) continue;
        const cut = moved.some(p => outside(h.bounds, p) <= 0 && h.field.sdf(p[0], p[1], p[2]) < -half)
          || h.surface.some(p => outside(box, p) <= 0 && (() => { const b = applyRigid(inv, p); return g.field.sdf(b[0], b[1], b[2]) < -half; })());
        if (cut) bad.push(v);
      }
      if (bad.length) out.push(`${j.name} cuts ${q.name} at ${bad.map(v => `${Math.round(v * 100) / 100}${j.kind === 'slide' ? '' : '°'}`).join(', ')}`);
    }
  }
  return out;
}

// ---- glTF

export interface ArticulatedGlbOptions {
  name?: string;
  metresPerUnit: number;
  /** Switch distances of the levels, metres (default: the model's height × 0, 4, 12, 30). */
  distances?: number[];
  /**
   * A kit (A4d): each piece is a root node at the origin with its meshes about its own origin (its pivot), so the level
   * builder places it on the grid by that origin; the empty root joint is left out, and `extras.artgen.kit` lists the pieces.
   */
  kit?: KitLayout;
  /** Game data (A5): `extras.artgen.game`, each clip's events, and the sockets as nodes under their parts. */
  game?: GameData;
  clipGame?: Record<string, ClipGame>;
  sockets?: SocketNode[];
}

/** artgen's frame → glTF's, as a linear map (x, y, z → x, z, y): a mirror. */
const S = [1, 0, 0, 0, 0, 1, 0, 1, 0];
const mul3 = (A: number[], B: number[]) => { const r = new Array(9).fill(0); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j]; return r; };
const unitOf = (v: V3): V3 => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };

/**
 * A joint as the `.glb` lists it, in glTF's frame: `axis` is the one a positive value turns about right-handed (the
 * y / z swap is a mirror, so a turn's axis also changes sign), or slides along; `pivot`, `radius` and a slide's `limits` in metres.
 */
export function glJoint(j: JointDef, s: number, origin: [number, number]) {
  const a = unitOf(j.axis ?? DEFAULT_AXIS[j.kind]), g: V3 = [a[0], a[2], a[1]], turn = j.kind !== 'slide' && j.kind !== 'fixed';
  const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
  return {
    name: j.name, parent: j.parent ?? null, kind: j.kind, axis: (turn ? g.map(v => -v) : g).map(r6),
    limits: j.limits ? (j.kind === 'slide' ? j.limits.map(v => r6(v * s)) : j.limits) : null, radius: j.radius !== undefined ? r6(j.radius * s) : null,
    pivot: [r6((j.pivot[0] - origin[0]) * s), r6(j.pivot[2] * s), r6((j.pivot[1] - origin[1]) * s)],
  };
}

/** A joint node's local rotation (glTF quaternion) or translation offset (metres) at a value. */
export function glJointValue(j: JointDef, v: number, s: number): { r?: [number, number, number, number]; t?: V3 } {
  if (j.kind === 'fixed') return {};
  const a = unitOf(j.axis ?? DEFAULT_AXIS[j.kind]);
  if (j.kind === 'slide') return { t: [a[0] * v * s, a[2] * v * s, a[1] * v * s] };
  return { r: quatOf(mul3(S, mul3(axisAngle(a, v), S))) };
}

/** `.glb` bytes for an articulated model: a node per joint at its pivot, a mesh node per part and level, a clip per state. */
export function articulatedGlb(m: ArticulatedModel, o: ArticulatedGlbOptions): Uint8Array {
  return glbOf(articulatedDoc(m, o));
}

/** `articulatedGlb`'s file, not yet written. */
export function articulatedDoc(m: ArticulatedModel, o: ArticulatedGlbOptions): GlbDoc {
  const s = o.metresPerUnit, name = o.name ?? 'articulated', kit = o.kit, [cx, cy] = kit ? [0, 0] : m.origin, P = m.parts;
  const G = (p: V3): V3 => [(p[0] - cx) * s, p[2] * s, (p[1] - cy) * s];
  const w = binWriter(), accessors: any[] = [], acc = (a: any) => { accessors.push(a); return accessors.length - 1; };
  // an articulated model hangs under one root node; a kit's pieces are root nodes of their own, each at the origin
  const nodes: any[] = kit ? [] : [{ name, children: [] as number[] }], roots: number[] = kit ? [] : [0], nodeOf = new Map<string, number>(), rest = new Map<string, V3>();
  const piece = (j: JointDef) => !!kit && j.parent === KIT_ROOT;
  for (const j of P.joints) {
    if (kit && j.name === KIT_ROOT) continue;
    const up = j.parent !== undefined ? P.joints.find(x => x.name === j.parent) : undefined, a = G(j.pivot), pa = up ? G(up.pivot) : [0, 0, 0];
    const t: V3 = piece(j) ? [0, 0, 0] : [a[0] - pa[0], a[1] - pa[1], a[2] - pa[2]];
    rest.set(j.name, t);
    nodes.push({ name: j.name, translation: t, children: [] as number[] });
    nodeOf.set(j.name, nodes.length - 1);
    if (piece(j)) roots.push(nodes.length - 1);
  }
  for (const j of P.joints) if (nodeOf.has(j.name) && !piece(j)) (j.parent !== undefined && nodeOf.has(j.parent) ? nodes[nodeOf.get(j.parent)!] : nodes[0]).children.push(nodeOf.get(j.name)!);

  const meshes: any[] = [], materials: any[] = [], images: any[] = [], textures: any[] = [];
  const height = (m.lods[0].result.bounds[5] - Math.min(0, m.lods[0].result.bounds[2])) * s, dists = o.distances ?? [0, 4, 12, 30].map(k => Math.round(k * height * 100) / 100);
  const lodInfo = m.lods.map((l, i) => {
    const r = l.result, first = textures.length;
    for (const img of [r.textures.color, r.textures.normal, r.textures.orm]) { images.push({ bufferView: w.image(img), mimeType: 'image/png' }); textures.push({ sampler: 0, source: images.length - 1 }); }
    materials.push(materialOf(`${name}_LOD${i}`, r.look, first));
    let triangles = 0;
    m.joints.forEach((jn, ji) => {
      const sub = partMesh(l, ji);
      if (!sub.indices.length || !nodeOf.has(jn)) return;
      const pivot = P.joints[ji].pivot, pv = G(pivot), g = glMeshArrays({ ...r, mesh: sub }, s, [cx, cy]), n = g.n;
      // a kit's positions are taken from the pivot before they are scaled, so a face on the cell's edge is written exactly there
      if (kit) for (let v = 0; v < n; v++) g.pos.set([(sub.positions[v * 3] - pivot[0]) * s, (sub.positions[v * 3 + 2] - pivot[2]) * s, (sub.positions[v * 3 + 1] - pivot[1]) * s], v * 3);
      else for (let v = 0; v < n; v++) for (let a = 0; a < 3; a++) g.pos[v * 3 + a] -= pv[a];
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let v = 0; v < n; v++) for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], g.pos[v * 3 + a]); max[a] = Math.max(max[a], g.pos[v * 3 + a]); }
      const attributes = {
        POSITION: acc({ bufferView: w.view(typedBytes(g.pos), ARRAY_BUFFER), componentType: 5126, count: n, type: 'VEC3', min, max }),
        NORMAL: acc({ bufferView: w.view(typedBytes(g.nor), ARRAY_BUFFER), componentType: 5126, count: n, type: 'VEC3' }),
        TANGENT: acc({ bufferView: w.view(typedBytes(g.tan), ARRAY_BUFFER), componentType: 5126, count: n, type: 'VEC4' }),
        TEXCOORD_0: acc({ bufferView: w.view(typedBytes(g.uv), ARRAY_BUFFER), componentType: 5126, count: n, type: 'VEC2' }),
      };
      const indices = acc({ bufferView: w.view(typedBytes(g.idx), ELEMENT_ARRAY_BUFFER), componentType: 5125, count: g.idx.length, type: 'SCALAR' });
      meshes.push({ name: `${jn}_LOD${i}`, primitives: [{ attributes, indices, material: i }] });
      nodes.push({ name: `${jn}_LOD${i}`, mesh: meshes.length - 1 });
      nodes[nodeOf.get(jn)!].children.push(nodes.length - 1);
      triangles += g.idx.length / 3;
    });
    return { name: `_LOD${i}`, triangles, budget: l.budget, texelsPerUnit: r.texels, distance: dists[i] ?? dists[dists.length - 1] };
  });
  for (const n of nodes) if (n.children && !n.children.length) delete n.children;

  const animated = P.joints.filter(moving);
  const animations = m.clips.map(c => {
    const input = acc({ bufferView: w.view(typedBytes(new Float32Array(c.times))), componentType: 5126, count: c.times.length, type: 'SCALAR', min: [Math.fround(c.times[0])], max: [Math.fround(c.times[c.times.length - 1])] });
    const samplers: any[] = [], channels: any[] = [];
    for (const j of animated) {
      const slide = j.kind === 'slide', data = new Float32Array(c.times.length * (slide ? 3 : 4)), t0 = rest.get(j.name)!;
      let prev: number[] | undefined;
      c.values.forEach((vals, k) => {
        const v = glJointValue(j, vals[j.name] ?? 0, s);
        if (slide) data.set([t0[0] + v.t![0], t0[1] + v.t![1], t0[2] + v.t![2]], k * 3);
        else {
          let q = v.r!;
          // keep each key on the same side as the last, so the interpolation takes the short way
          if (prev && q[0] * prev[0] + q[1] * prev[1] + q[2] * prev[2] + q[3] * prev[3] < 0) q = q.map(x => -x) as typeof q;
          data.set(q, k * 4); prev = q;
        }
      });
      samplers.push({ input, interpolation: 'LINEAR', output: acc({ bufferView: w.view(typedBytes(data)), componentType: 5126, count: c.times.length, type: slide ? 'VEC3' : 'VEC4' }) });
      channels.push({ sampler: samplers.length - 1, target: { node: nodeOf.get(j.name)!, path: slide ? 'translation' : 'rotation' } });
    }
    return { name: c.state, samplers, channels };
  }).filter(a => a.channels.length);

  // sockets (A5): empty nodes under their parts (a kit's: under its piece)
  for (const k of o.sockets ?? []) {
    const parent = k.parent !== null && nodeOf.has(k.parent) ? nodes[nodeOf.get(k.parent)!] : nodes[0];
    if (!parent) continue;
    nodes.push(socketNodeJson(k)); (parent.children ??= []).push(nodes.length - 1);
  }
  const lod0 = m.lods[0].result, unlit = lod0.look === 'baked';
  const json = {
    asset: { version: '2.0', generator: 'artgen' }, ...(unlit && { extensionsUsed: ['KHR_materials_unlit'] }),
    scene: 0, scenes: [{ nodes: roots }], nodes, meshes, materials, ...(animations.length && { animations }),
    samplers: [{ magFilter: NEAREST, minFilter: NEAREST, wrapS: CLAMP, wrapT: CLAMP }], textures, images, accessors, bufferViews: w.views,
    buffers: [{ byteLength: 0 }],
    extras: {
      artgen: {
        form: kit ? 'kit' : 'articulated', metresPerUnit: s, look: lod0.look, mode: lod0.mode,
        ...(kit ? { kit: kitInfo(kit, s) } : { parts: P.joints.map(j => glJoint(j, s, m.origin)) }), lods: lodInfo,
        clips: Object.fromEntries(m.clips.map(c => [c.state, { duration: c.duration, loop: c.loop, keys: c.times.length, ...o.clipGame?.[c.state] }])),
        ...(o.game && { game: o.game }),
      },
    },
  };
  return { json, parts: w.parts };
}

/**
 * `extras.artgen.kit` (A4d): the dimensions in metres, and each piece with its kind, its variant, its origin rule, and its
 * leaves as joints in glTF's frame with their pivots from the piece's origin.
 */
export function kitInfo(kit: KitLayout, s: number) {
  return {
    ...kit.dims,
    pieces: kit.pieces.map(p => ({
      name: p.name, kind: p.kind, variant: p.variant, origin: KIT_ORIGINS[p.kind],
      leaves: p.leaves.map(l => glJoint({ ...l, parent: p.name, pivot: [l.pivot[0], l.pivot[1], l.pivot[2] - p.origin[2]] }, s, [p.origin[0], p.origin[1]])),
    })),
  };
}
