/**
 * Rigid parts on pivots (A4a, docs/BREADTH3D.md §4.2): the articulated counterpart of `body3d`. A recipe declares its
 * joints (a tank's hull, turret, barrel and wheels; a chest's lid; a door's leaf), builds its 3D-mode scene in the bind
 * pose (every joint at 0) with each spec naming its part in `bone`, and draws its other states by moving each part's
 * points with `pose.place` (or whole specs with `pose.move`). `artgen mesh` meshes each part on its own and exports a
 * node per joint that a game turns itself; the clips turn the same joints.
 *
 *   frame    artgen's model frame and units: x right, y forward (toward the viewer), z up
 *   values   degrees for yaw, pitch, roll, spin and hinge (right-handed about the axis); model units for slide
 *   defaults axes: yaw z, pitch x, roll y, spin x, hinge z, slide z. Only yaw and spin may be unlimited
 */
import type { Spec3 } from '../t2/scene3d.ts';
import { moveSpec } from '../t2/rigid.ts';
import type { V3 } from './rig3d.ts';

export type JointKind = 'fixed' | 'yaw' | 'pitch' | 'roll' | 'spin' | 'hinge' | 'slide';
export const JOINT_KINDS: readonly JointKind[] = ['fixed', 'yaw', 'pitch', 'roll', 'spin', 'hinge', 'slide'];

export interface JointDef {
  /** The part's name, as specs name it in `bone`: 'hull', 'turret', 'barrel', 'wheel-fl', 'lid'. */
  name: string;
  /** Undefined for the root part, which never moves. */
  parent?: string;
  /** The pivot in model units, in the bind pose. */
  pivot: V3;
  /** How the game may move it. 'fixed' only groups geometry. */
  kind: JointKind;
  /** A unit vector in the model frame (default by kind). */
  axis?: V3;
  /** Degrees (model units for 'slide'). Absent means unlimited, which only 'yaw' and 'spin' may be. */
  limits?: [number, number];
  /** spin: the wheel's radius in model units, so a game can turn it from ground speed. */
  radius?: number;
}

/** A clip moves joints over t in [0, 1): degrees, or model units for 'slide'. */
export type JointClip = (t: number) => Record<string, number>;

/** A rigid transform: row-major 3×3 rotation `R` and translation `t` (p ↦ R·p + t). */
export interface Rigid { R: number[]; t: V3 }

export interface PartsPose {
  /** The articulation this pose came from, and the state and t asked for. */
  parts: Articulation;
  state: string;
  t: number;
  /** Each joint's value (clamped to its limits). */
  values: Record<string, number>;
  /** Where the transform of a part takes points of the bind pose. */
  matrix(joint: string): Rigid;
  /** A point of a part in the bind pose, moved into this pose. */
  place(joint: string, p: V3): V3;
  /** A spec moved into this pose, each part by the joint its `bone` names (`k`: the scene's, for imported cells). The bind pose returns the spec itself. */
  move(spec: Spec3, k?: number): Spec3;
  /** True when every joint is at 0: the pose a model is meshed in. */
  bind: boolean;
}

export interface Articulation {
  /** The joints, parents first where the tree allows it. */
  joints: JointDef[];
  /** Faults in the joint tree (a missing parent, a cycle, no root or more than one): the `parts-tree` check reports them. */
  problems: string[];
  /** The states that have a clip. */
  clips: string[];
  /** The joint values for a state at t from its clip (a state without one holds every joint at 0), over `values`. */
  pose(state: string, t: number, o?: { values?: Record<string, number> }): PartsPose;
  /** Every joint at 0. */
  bind(): PartsPose;
}

export const DEFAULT_AXIS: Record<JointKind, V3> = { fixed: [0, 0, 1], yaw: [0, 0, 1], pitch: [1, 0, 0], roll: [0, 1, 0], spin: [1, 0, 0], hinge: [0, 0, 1], slide: [0, 0, 1] };

export const IDENTITY: Rigid = { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };

/** Rotation by `deg` degrees about a unit axis (right-handed), row-major. */
export function axisAngle(axis: V3, deg: number): number[] {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), C = 1 - c, [x, y, z] = axis;
  return [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C];
}

export const applyRigid = (m: Rigid, p: V3): V3 => [
  m.R[0] * p[0] + m.R[1] * p[1] + m.R[2] * p[2] + m.t[0], m.R[3] * p[0] + m.R[4] * p[1] + m.R[5] * p[2] + m.t[1], m.R[6] * p[0] + m.R[7] * p[1] + m.R[8] * p[2] + m.t[2],
];

/** a ∘ b: first b, then a. */
export function composeRigid(a: Rigid, b: Rigid): Rigid {
  const R = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) R[i * 3 + j] += a.R[i * 3 + k] * b.R[k * 3 + j];
  return { R, t: applyRigid(a, b.t) };
}

export function invertRigid(m: Rigid): Rigid {
  const R = [m.R[0], m.R[3], m.R[6], m.R[1], m.R[4], m.R[7], m.R[2], m.R[5], m.R[8]];
  const t = applyRigid({ R, t: [0, 0, 0] }, m.t);
  return { R, t: [-t[0], -t[1], -t[2]] };
}

export const isIdentity = (m: Rigid, eps = 1e-12): boolean => m.R.every((v, i) => Math.abs(v - IDENTITY.R[i]) <= eps) && m.t.every(v => Math.abs(v) <= eps);

const unit = (v: V3): V3 => { const l = Math.hypot(v[0], v[1], v[2]); if (!(l > 1e-12)) throw new Error('rigs.parts3d: an axis must not be zero'); return [v[0] / l, v[1] / l, v[2] / l]; };

/** A joint's own move at a value: a turn about its axis through its pivot, or a shift along its axis. */
export function jointMove(j: JointDef, v: number): Rigid {
  if (j.kind === 'fixed' || v === 0) return IDENTITY;
  const ax = unit(j.axis ?? DEFAULT_AXIS[j.kind]);
  if (j.kind === 'slide') return { R: IDENTITY.R, t: [ax[0] * v, ax[1] * v, ax[2] * v] };
  const R = axisAngle(ax, v), p = j.pivot, rp = applyRigid({ R, t: [0, 0, 0] }, p);
  return { R, t: [p[0] - rp[0], p[1] - rp[1], p[2] - rp[2]] };
}

/** A value clamped to a joint's limits (unlimited joints keep it). */
export const clampJoint = (j: JointDef, v: number): number => (j.kind === 'fixed' ? 0 : j.limits ? Math.max(Math.min(j.limits[0], j.limits[1]), Math.min(Math.max(j.limits[0], j.limits[1]), v)) : v);

/** The joints in tree order (parents first) and the faults of the tree. Joints in a cycle or under a missing parent go last, unmoved by their parents. */
function treeOf(joints: JointDef[]): { order: JointDef[]; problems: string[] } {
  const problems: string[] = [], by = new Map<string, JointDef>();
  for (const j of joints) { if (by.has(j.name)) problems.push(`two joints are named ${j.name}`); by.set(j.name, j); }
  const roots = joints.filter(j => j.parent === undefined);
  if (roots.length !== 1) problems.push(roots.length ? `${roots.length} roots (${roots.map(r => r.name).join(', ')}): one part must be the root, the rest under it` : 'no root: one part must have no parent');
  for (const j of joints) if (j.parent !== undefined && !by.has(j.parent)) problems.push(`${j.name} names a missing parent ${j.parent}`);
  const order: JointDef[] = [], placed = new Set<string>();
  let grew = true;
  while (grew) {
    grew = false;
    for (const j of joints) if (!placed.has(j.name) && (j.parent === undefined || placed.has(j.parent))) { order.push(j); placed.add(j.name); grew = true; }
  }
  const stuck = joints.filter(j => !placed.has(j.name));
  const cycle = stuck.filter(j => j.parent !== undefined && by.has(j.parent));
  if (cycle.length) problems.push(`a cycle: ${cycle.map(j => `${j.name} → ${j.parent}`).join(', ')}`);
  return { order: [...order, ...stuck], problems };
}

/**
 * `ctx.lib.rigs.parts3d(joints, { clips })`: rigid parts on pivots. Kinds other than yaw and spin need `limits`; a
 * spin joint needs a `radius`. Tree faults (a missing parent, a cycle, two roots) do not throw: the `parts-tree` check
 * reports them, and such a joint is moved by its own value only.
 */
export function parts3d(joints: JointDef[], o: { clips?: Record<string, JointClip> } = {}): Articulation {
  for (const j of joints) {
    // three.js's GLTFLoader strips these from node names (and the animation tracks name nodes by them)
    if (typeof j.name !== 'string' || !j.name || /[\s.:/[\]]/.test(j.name)) throw new Error(`rigs.parts3d ${JSON.stringify(j.name)}: a joint name may not be empty or hold spaces or . : / [ ] (glTF loaders rename such nodes); use - or _`);
    if (!JOINT_KINDS.includes(j.kind)) throw new Error(`rigs.parts3d ${j.name}: kind must be one of ${JOINT_KINDS.join(', ')}`);
    if (!(Array.isArray(j.pivot) && j.pivot.length === 3 && j.pivot.every(Number.isFinite))) throw new Error(`rigs.parts3d ${j.name}: pivot must be [x, y, z] in model units`);
    if (j.kind !== 'fixed' && j.kind !== 'yaw' && j.kind !== 'spin' && !j.limits) throw new Error(`rigs.parts3d ${j.name}: a ${j.kind} joint needs limits [min, max] (${j.kind === 'slide' ? 'model units' : 'degrees'}); only yaw and spin may be unlimited`);
    if (j.kind === 'spin' && !(typeof j.radius === 'number' && j.radius > 0)) throw new Error(`rigs.parts3d ${j.name}: a spin joint needs its radius (model units), so a game can turn it from ground speed`);
    if (j.axis) unit(j.axis);
  }
  const { order, problems } = treeOf(joints), by = new Map(order.map(j => [j.name, j])), clips = o.clips ?? {};
  const self: Articulation = {
    joints: order, problems, clips: Object.keys(clips),
    pose(state, t, ov = {}) {
      const values: Record<string, number> = {}, raw = { ...(clips[state]?.(t) ?? {}), ...(ov.values ?? {}) };
      for (const k of Object.keys(raw)) if (!by.has(k)) throw new Error(`rigs.parts3d: ${state} moves ${k}, which is not a joint (${order.map(j => j.name).join(', ')})`);
      for (const j of order) values[j.name] = clampJoint(j, raw[j.name] ?? 0);
      const mats = new Map<string, Rigid>();
      const matrix = (name: string, seen: string[] = []): Rigid => {
        const hit = mats.get(name);
        if (hit) return hit;
        const j = by.get(name);
        if (!j) throw new Error(`rigs.parts3d: no part ${name} (${order.map(x => x.name).join(', ')})`);
        const up = j.parent !== undefined && by.has(j.parent) && !seen.includes(j.parent) ? matrix(j.parent, [...seen, name]) : IDENTITY;
        const m = composeRigid(up, jointMove(j, values[name]));
        mats.set(name, m);
        return m;
      };
      const pose: PartsPose = {
        parts: self, state, t, values, matrix: n => matrix(n), place: (n, p) => applyRigid(matrix(n), p),
        move: (spec, k) => moveSpec(spec, pose, k), bind: order.every(j => values[j.name] === 0),
      };
      return pose;
    },
    bind: () => self.pose('bind', 0, { values: {} }),
  };
  return self;
}
