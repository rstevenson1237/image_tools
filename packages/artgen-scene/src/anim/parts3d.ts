/**
 * Articulated models (A4a, docs/BREADTH3D.md §4.2): rigid parts on named pivots, the counterpart of `body3d` for things
 * that are not skinned (a turret, a barrel, a wheel, a chest lid, a door leaf). A recipe declares the joints, builds its
 * scene in the bind pose (every joint at 0) with `ctx.lib.t2.scene3d({ k, parts: pose })`, names each spec's part with
 * `bone`, and draws other states by moving each part's specs with `pose.place` / `pose.move`.
 *
 *   frame     artgen model units: x right, y forward (toward the viewer), z up
 *   kinds     fixed (groups geometry, never moves), yaw, pitch, roll, spin, hinge (degrees about an axis through the pivot),
 *             slide (model units along an axis)
 *   axes      defaults: yaw z, pitch x, roll y, spin x, hinge z, slide z; a positive angle turns right-handed about the axis
 *   clips     a state's clip gives joint values over t in [0, 1); a state without one holds every joint at 0
 */
import type { V3 } from '../t2/scene3d.ts';
import { applyRigid, axisRotation, compose, IDENTITY, isIdentity, rigidSpec, type Rigid } from '../t2/rigid.ts';

export type { Rigid };

export type JointKind = 'fixed' | 'yaw' | 'pitch' | 'roll' | 'spin' | 'hinge' | 'slide';
export const JOINT_KINDS: readonly JointKind[] = ['fixed', 'yaw', 'pitch', 'roll', 'spin', 'hinge', 'slide'];

/** The default axis of each joint kind, in the model frame. */
export const JOINT_AXES: Record<JointKind, V3> = { fixed: [0, 0, 1], yaw: [0, 0, 1], pitch: [1, 0, 0], roll: [0, 1, 0], spin: [1, 0, 0], hinge: [0, 0, 1], slide: [0, 0, 1] };

export interface JointDef {
  /** e.g. 'hull', 'turret', 'barrel', 'wheel-fl', 'lid'. */
  name: string;
  /** Undefined for the root part, which never moves. */
  parent?: string;
  /** The pivot point in model units, in the model frame. */
  pivot: V3;
  kind: JointKind;
  /** A unit vector in the model frame (default by kind). */
  axis?: V3;
  /** Degrees (model units for `slide`). Absent means unlimited, which only `yaw` and `spin` may be. */
  limits?: [number, number];
  /** spin only: the wheel's radius in model units, so a game can turn it from ground speed. */
  radius?: number;
}

/** A clip moves joints over t in [0, 1): degrees, or model units for `slide`. */
export type JointClip = (t: number) => Record<string, number>;

export interface PartsPose {
  articulation: Articulation;
  state: string;
  t: number;
  /** Each joint's value. */
  values: Record<string, number>;
  /** Move a point of `joint`'s part from the bind pose into this pose. */
  place(joint: string, p: V3): V3;
  /** `joint`'s part's transform from the bind pose into this pose. */
  matrix(joint: string): Rigid;
  /** A spec of `joint`'s part moved into this pose (the spec itself in the bind pose, or when the part does not move). */
  move<S extends { bone?: string }>(joint: string, spec: S, k?: number): S;
  /** Every joint at 0. */
  bind: boolean;
}

export interface Articulation {
  /** Parents first. */
  joints: JointDef[];
  /** The root joint's name (the first without a parent). */
  root: string;
  /** The states that have clips. */
  clips: Record<string, JointClip>;
  /** Problems with the joint tree (a missing parent, a cycle, more than one root); empty when it holds. */
  issues: string[];
  /** The joint values for a state at t, from the clips, with overrides. */
  pose(state: string, t: number, o?: { values?: Record<string, number> }): PartsPose;
  bind(): PartsPose;
}

/** A joint's axis as a unit vector (its own, else its kind's default). */
export function jointAxis(j: JointDef): V3 {
  const a = j.axis ?? JOINT_AXES[j.kind] ?? [0, 0, 1], l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

/** One joint's own move at a value, about its pivot (bind frame). */
export function jointMove(j: JointDef, v: number): Rigid {
  if (!v || j.kind === 'fixed') return IDENTITY;
  const a = jointAxis(j);
  if (j.kind === 'slide') return [1, 0, 0, a[0] * v, 0, 1, 0, a[1] * v, 0, 0, 1, a[2] * v];
  const R = axisRotation(a, v), p = j.pivot;
  // x' = R(x − p) + p
  const t = [0, 1, 2].map(i => p[i] - (R[i * 3] * p[0] + R[i * 3 + 1] * p[1] + R[i * 3 + 2] * p[2]));
  return [R[0], R[1], R[2], t[0], R[3], R[4], R[5], t[1], R[6], R[7], R[8], t[2]];
}

/** The problems with a joint tree: duplicate names, a parent that is not a joint, a cycle, no root or more than one. */
export function partsTreeIssues(joints: JointDef[]): string[] {
  const out: string[] = [], names = new Set<string>(), by = new Map(joints.map(j => [j.name, j]));
  for (const j of joints) { if (names.has(j.name)) out.push(`joint ${j.name} is declared twice`); names.add(j.name); }
  for (const j of joints) if (j.parent !== undefined && !by.has(j.parent)) out.push(`joint ${j.name} names a missing parent ${j.parent}`);
  const roots = joints.filter(j => j.parent === undefined);
  if (!roots.length) out.push('no root joint (one joint must have no parent)');
  else if (roots.length > 1) out.push(`more than one root: ${roots.map(j => j.name).join(', ')}`);
  for (const j of joints) {
    const seen = new Set<string>();
    for (let c: JointDef | undefined = j; c; c = c.parent === undefined ? undefined : by.get(c.parent)) {
      if (seen.has(c.name)) { out.push(`the tree has a cycle through ${j.name}`); break; }
      seen.add(c.name);
    }
  }
  for (const j of joints) {
    if (!(JOINT_KINDS as readonly string[]).includes(j.kind)) out.push(`joint ${j.name}: kind must be one of ${JOINT_KINDS.join(', ')}`);
    if (!j.limits && j.kind !== 'yaw' && j.kind !== 'spin' && j.kind !== 'fixed') out.push(`joint ${j.name}: a ${j.kind} joint needs limits (only yaw and spin may be unlimited)`);
  }
  if (joints.find(j => j.parent === undefined && j.kind !== 'fixed')) out.push(`the root joint ${roots[0].name} never moves: make it fixed`);
  return [...new Set(out)];
}

/** Joints with each parent before its children (a joint in a broken tree keeps its place). */
function parentsFirst(joints: JointDef[]): JointDef[] {
  const by = new Map(joints.map(j => [j.name, j])), out: JointDef[] = [], done = new Set<string>();
  const visit = (j: JointDef, depth: number) => {
    if (done.has(j.name) || depth > joints.length) return;
    const p = j.parent === undefined ? undefined : by.get(j.parent);
    if (p) visit(p, depth + 1);
    if (!done.has(j.name)) { done.add(j.name); out.push(j); }
  };
  joints.forEach(j => visit(j, 0));
  return out;
}

/** The world transform of every joint for a set of values (a cycle stops where it closes). */
export function jointMatrices(joints: JointDef[], values: Record<string, number>): Record<string, Rigid> {
  const by = new Map(joints.map(j => [j.name, j])), out: Record<string, Rigid> = {};
  const of = (j: JointDef, seen: Set<string>): Rigid => {
    if (out[j.name]) return out[j.name];
    const own = jointMove(j, values[j.name] ?? 0), p = j.parent === undefined || seen.has(j.name) ? undefined : by.get(j.parent);
    seen.add(j.name);
    return (out[j.name] = p ? compose(of(p, seen), own) : own);
  };
  for (const j of joints) of(j, new Set());
  return out;
}

/** `ctx.lib.rigs.parts3d`: rigid parts on pivots, in model units and the model frame. */
export function parts3d(joints: JointDef[], o: { clips?: Record<string, JointClip> } = {}): Articulation {
  if (!Array.isArray(joints) || !joints.length) throw new Error('rigs.parts3d: give at least one joint');
  for (const j of joints) {
    if (typeof j?.name !== 'string' || !j.name) throw new Error('rigs.parts3d: every joint needs a name');
    if (!Array.isArray(j.pivot) || j.pivot.length !== 3 || !j.pivot.every(Number.isFinite)) throw new Error(`rigs.parts3d: joint ${j.name} needs a pivot [x, y, z]`);
  }
  const list = parentsFirst(joints.map(j => ({ ...j, pivot: [...j.pivot] as V3 }))), clips = o.clips ?? {}, issues = partsTreeIssues(list);
  const root = (list.find(j => j.parent === undefined) ?? list[0]).name;
  const self: Articulation = {
    joints: list, root, clips, issues,
    pose(state, t, ov) {
      const values: Record<string, number> = Object.fromEntries(list.map(j => [j.name, 0]));
      const clip = clips[state];
      if (clip) for (const [k, v] of Object.entries(clip(t))) if (k in values && Number.isFinite(v)) values[k] = v;
      for (const [k, v] of Object.entries(ov?.values ?? {})) if (k in values && Number.isFinite(v)) values[k] = v;
      const M = jointMatrices(list, values), known = (n: string) => { if (!M[n]) throw new Error(`parts: no joint ${n} (joints: ${list.map(j => j.name).join(', ')})`); return M[n]; };
      const pose: PartsPose = {
        articulation: self, state, t, values, bind: list.every(j => !values[j.name]) && !ov?.values,
        place: (n, p) => applyRigid(known(n), p),
        matrix: n => [...known(n)],
        move(n, spec, k = 1) {
          const m = known(n);
          return (isIdentity(m) ? spec : rigidSpec(spec as never, m, k)) as typeof spec;
        },
      };
      return pose;
    },
    bind: () => self.pose('bind', 0),
  };
  return self;
}
