/**
 * Game data in a model (A5, docs/BREADTH3D.md §5): what an engine's view side reads from a `.glb` at load, and what the
 * content build copies for variant 0. Pure: every number is measured from the model as built (the mesh, the skin, the
 * rig's clips, the joints), never declared, so it is right for any recipe.
 *
 *   collision   one shape in metres in glTF's frame, fitted per form (§5.3); a kit has a list of boxes per piece
 *   clips       a locomotion clip's ground `speed` (the feet do not slide at 1×) and named `events` (§5.4)
 *   sockets     named points that move with a bone or part (§5.5): empty nodes `socket_<name>` in the file
 *
 * Frames: artgen's model frame is x right, y forward, z up, in model units; glTF's is x, y up, z forward, in metres.
 */
import type { BodyRig3D } from '../anim/rig3d.ts';
import type { JointDef } from '../anim/parts3d.ts';
import type { SceneSocket, V3 } from '../t2/scene3d.ts';
import type { TriMesh } from './uv.ts';

export type Collision =
  | { shape: 'capsule'; radius: number; height: number; centre: V3 }
  | { shape: 'box'; size: V3; centre: V3 }
  | { shape: 'cylinder'; radius: number; height: number; centre: V3 }
  | { shape: 'hull'; points: V3[] }
  | { shape: 'none' };
export type CollisionShape = Collision['shape'];
export const COLLISION_SHAPES: CollisionShape[] = ['capsule', 'box', 'cylinder', 'hull', 'none'];

/** A kit piece's boxes: the piece's own (about its origin), and each leaf's on its hinge part (about that part's node). */
export type PieceCollision = (Collision & { part?: string })[];

export interface ClipGame {
  /** Locomotion clips only: the ground speed, metres a second, at which the feet do not slide when the clip plays at 1×. */
  speed?: number;
  /** Named moments, seconds from the clip's start. */
  events?: Record<string, number>;
}

export interface GameSocket { name: string; parent: string | null }

/** `extras.artgen.game` and `ModelResult.info.game`. */
export interface GameData {
  collision: Collision;
  sockets: GameSocket[];
  /** Kits: each piece's boxes. */
  pieces?: Record<string, PieceCollision>;
}

/** A socket as the writer places it: its parent node's name (null: the model's root), and its local translation and rotation in glTF's frame. */
export interface SocketNode extends GameSocket { t: V3; r: [number, number, number, number] }

/** What a brief may say (`game` block): a shape in place of the fitted one, and events as shares of their clip. */
export interface GameOverrides {
  collision?: CollisionShape;
  events?: Record<string, Record<string, number>>;
}

/** Rounded to a micro-unit, never -0 (JSON writes it as 0, so a value read back would differ). */
const r6 = (v: number) => Math.round(v * 1e6) / 1e6 + 0;
const v6 = (p: number[]): V3 => [r6(p[0]), r6(p[1]), r6(p[2])];

// ---- fitting shapes (points in glTF's frame, metres)

function bounds(pts: V3[]): { lo: V3; hi: V3 } {
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]); }
  return { lo, hi };
}

export function boxFit(pts: V3[]): Collision {
  if (!pts.length) return { shape: 'none' };
  const { lo, hi } = bounds(pts);
  return { shape: 'box', size: v6([hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]]), centre: v6([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]) };
}

/** An upright cylinder round the points' box centre, as tall as they are and wide enough for every one. */
export function cylinderFit(pts: V3[]): Collision {
  if (!pts.length) return { shape: 'none' };
  const { lo, hi } = bounds(pts), cx = (lo[0] + hi[0]) / 2, cz = (lo[2] + hi[2]) / 2;
  const radius = Math.max(...pts.map(p => Math.hypot(p[0] - cx, p[2] - cz)));
  return { shape: 'cylinder', radius: r6(radius), height: r6(hi[1] - lo[1]), centre: v6([cx, (lo[1] + hi[1]) / 2, cz]) };
}

/**
 * A tree (§5.3): an upright cylinder round the trunk, its axis and radius from the trunk's lowest quarter (where units
 * meet it, so a leaning trunk is not widened by its top), from the ground to `top` (the tree's height: the crown's top
 * is a steadier measure than where the leaves hide the trunk).
 */
export function trunkFit(trunk: V3[], top: number): Collision {
  if (!trunk.length) return { shape: 'none' };
  const { lo, hi } = bounds(trunk), base = trunk.filter(p => p[1] <= lo[1] + (hi[1] - lo[1]) / 4), c = cylinderFit(base);
  return c.shape === 'cylinder' ? { ...c, height: r6(top - lo[1]), centre: v6([c.centre[0], (lo[1] + top) / 2, c.centre[2]]) } : c;
}

/** An upright capsule: `radius` given (or wide enough for every point), as tall as the points (at least 2 radii). */
export function capsuleFit(pts: V3[], o: { radius?: number; height?: number; axis?: [number, number] } = {}): Collision {
  if (!pts.length) return { shape: 'none' };
  const { lo, hi } = bounds(pts), [cx, cz] = o.axis ?? [(lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2];
  const radius = o.radius ?? Math.max(...pts.map(p => Math.hypot(p[0] - cx, p[2] - cz))), y0 = o.height !== undefined ? 0 : lo[1], height = Math.max(2 * radius, o.height ?? hi[1] - lo[1]);
  return { shape: 'capsule', radius: r6(radius), height: r6(height), centre: v6([cx, y0 + height / 2, cz]) };
}

/** Directions spread over the sphere (a Fibonacci lattice). */
const directions = (n: number): V3[] => Array.from({ length: n }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * Math.PI * (3 - Math.sqrt(5));
  return [Math.cos(a) * r, y, Math.sin(a) * r] as V3;
});

/** A convex hull of at most `max` of the points: the furthest point along each of `max` directions. */
export function hullFit(pts: V3[], max = 32): Collision {
  if (!pts.length) return { shape: 'none' };
  const out: V3[] = [], seen = new Set<number>();
  for (const d of directions(max)) {
    let best = 0, bv = -Infinity;
    pts.forEach((p, i) => { const v = p[0] * d[0] + p[1] * d[1] + p[2] * d[2]; if (v > bv) { bv = v; best = i; } });
    if (!seen.has(best)) { seen.add(best); out.push(v6(pts[best])); }
  }
  return { shape: 'hull', points: out };
}

/** The planes of the convex hull of a few points (each with every point on its inner side), for a volume by sampling. */
function hullPlanes(pts: V3[]): { n: V3; d: number }[] {
  const planes: { n: V3; d: number }[] = [], eps = 1e-9;
  const scale = Math.max(1e-9, ...pts.flatMap(p => p.map(Math.abs)));
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) for (let k = j + 1; k < pts.length; k++) {
    const a = pts[i], b = pts[j], c = pts[k], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    if (l < 1e-12 * scale * scale) continue;
    n = [n[0] / l, n[1] / l, n[2] / l];
    let d = n[0] * a[0] + n[1] * a[1] + n[2] * a[2], pos = 0, neg = 0;
    for (const p of pts) { const s = p[0] * n[0] + p[1] * n[1] + p[2] * n[2] - d; if (s > eps * scale) pos++; else if (s < -eps * scale) neg++; }
    if (pos && neg) continue;
    if (pos) { n = [-n[0], -n[1], -n[2]]; d = -d; }
    if (!planes.some(q => Math.abs(q.n[0] - n[0]) + Math.abs(q.n[1] - n[1]) + Math.abs(q.n[2] - n[2]) < 1e-6 && Math.abs(q.d - d) < 1e-6 * scale)) planes.push({ n, d });
  }
  return planes;
}

/** A shape's volume (m³); a hull's by sampling its box on a 24³ grid. */
export function collisionVolume(c: Collision): number {
  if (c.shape === 'box') return c.size[0] * c.size[1] * c.size[2];
  if (c.shape === 'cylinder') return Math.PI * c.radius * c.radius * c.height;
  if (c.shape === 'capsule') return Math.PI * c.radius * c.radius * (c.height - 2 * c.radius) + (4 / 3) * Math.PI * c.radius ** 3;
  if (c.shape === 'none') return 0;
  const planes = hullPlanes(c.points), { lo, hi } = bounds(c.points), N = 24;
  let inside = 0;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) {
    const p = [lo[0] + ((i + 0.5) / N) * (hi[0] - lo[0]), lo[1] + ((j + 0.5) / N) * (hi[1] - lo[1]), lo[2] + ((k + 0.5) / N) * (hi[2] - lo[2])];
    if (planes.every(q => q.n[0] * p[0] + q.n[1] * p[1] + q.n[2] * p[2] <= q.d + 1e-12)) inside++;
  }
  return (inside / N ** 3) * (hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2]);
}

/** A closed mesh's volume (m³) from its triangles, the points already in glTF's frame. */
export function meshVolume(pts: V3[], indices: ArrayLike<number>): number {
  let v = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const a = pts[indices[t]], b = pts[indices[t + 1]], c = pts[indices[t + 2]];
    v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return Math.abs(v);
}

/**
 * A static prop's shape (§5.3): a box, an upright cylinder and a hull fitted to the mesh; the one whose volume is closest
 * to the mesh's own wins, preferring the box and then the cylinder when it is within 10 % of the best.
 */
export function propFit(pts: V3[], indices: ArrayLike<number>): Collision {
  const target = meshVolume(pts, indices), fits = [boxFit(pts), cylinderFit(pts), hullFit(pts)];
  const off = fits.map(f => Math.abs(collisionVolume(f) - target) / Math.max(1e-12, target)), best = Math.min(...off);
  return fits[off.findIndex(o => o <= best + 0.1)];
}

/** The positions of a mesh in glTF's frame, metres, about `origin` (x, y in model units). */
export const glPoints = (positions: ArrayLike<number>, s: number, origin: [number, number] = [0, 0]): V3[] =>
  Array.from({ length: positions.length / 3 }, (_, i) => [(positions[i * 3] - origin[0]) * s, positions[i * 3 + 2] * s, (positions[i * 3 + 1] - origin[1]) * s] as V3);

/** The points of the triangles whose index in `select` passes (a part's, a joint's). */
function trianglePoints(pts: V3[], indices: ArrayLike<number>, keep: (t: number) => boolean): V3[] {
  const used = new Set<number>();
  for (let t = 0; t < indices.length / 3; t++) if (keep(t)) for (let k = 0; k < 3; k++) used.add(indices[t * 3 + k]);
  return [...used].map(i => pts[i]);
}

// ---- collision by form

const TORSO = new Set(['spine', 'hip', 'neck', 'head', 'legL_up', 'legL_lo', 'legR_up', 'legR_lo']);

/**
 * A rigged model's shape in the bind pose, over its first level (§5.3): a biped's upright capsule as tall as its rig
 * (radius the 80th percentile of the torso and legs' distance from the vertical axis, arms left out); a quadruped's,
 * a large body's or a serpent's box (tail left out); a flyer's capsule round its body and head (wings left out).
 */
export function riggedCollision(o: { rig: BodyRig3D; mesh: TriMesh; owner: ArrayLike<number>; bones: string[]; metresPerUnit: number }): Collision {
  const s = o.metresPerUnit, pts = glPoints(o.mesh.positions, s), by = (keep: (b: string) => boolean) => pts.filter((_, i) => keep(o.bones[o.owner[i]]));
  if (o.rig.plan === 'biped') {
    const d = by(b => TORSO.has(b)).map(p => Math.hypot(p[0], p[2])).sort((a, b) => a - b), radius = d.length ? d[Math.min(d.length - 1, Math.floor(0.8 * d.length))] : 0;
    return capsuleFit(pts, { radius, height: o.rig.height * s, axis: [0, 0] });
  }
  if (o.rig.plan === 'flyer') return capsuleFit(by(b => b === 'body' || b === 'head'));
  return boxFit(by(b => b !== 'tail'));
}

/** An articulated model's shape: the root part's box (moving parts are left out, because a turret turns). */
export function rootCollision(pts: V3[], indices: ArrayLike<number>, joint: ArrayLike<number>, root: number): Collision {
  return boxFit(trianglePoints(pts, indices, t => joint[t] === root));
}

/**
 * A kit piece's boxes about its origin: one box, or where the piece has an opening at the floor (a doorway, an arch),
 * a box for each side and one for the lintel over it. `along` is the axis the wall runs along (0 x, 2 z in glTF).
 */
export function pieceBoxes(pts: V3[]): Collision[] {
  if (!pts.length) return [];
  const { lo, hi } = bounds(pts), tall = hi[1] - lo[1], along = hi[0] - lo[0] >= hi[2] - lo[2] ? 0 : 2;
  const low = pts.filter(p => p[1] < lo[1] + 0.3 * tall).map(p => p[along]).sort((a, b) => a - b);
  let gap = 0, g0 = 0, g1 = 0;
  for (let i = 1; i < low.length; i++) if (low[i] - low[i - 1] > gap) { gap = low[i] - low[i - 1]; g0 = low[i - 1]; g1 = low[i]; }
  if (gap < 0.15 * (hi[along] - lo[along]) || tall < (hi[along] - lo[along]) * 0.2) return [boxFit(pts)];
  const left = pts.filter(p => p[along] <= g0 + 1e-6), right = pts.filter(p => p[along] >= g1 - 1e-6), over = pts.filter(p => p[along] > g0 + 1e-6 && p[along] < g1 - 1e-6);
  // the lintel starts where the opening's top is: the lowest point over the gap
  const top = over.length ? Math.min(...over.map(p => p[1])) : hi[1], lintel = pts.filter(p => p[along] >= g0 - 1e-6 && p[along] <= g1 + 1e-6 && p[1] >= top - 1e-6);
  return [left, right, lintel].filter(x => x.length).map(boxFit);
}

// ---- clips: speed and events

/** The bones whose ends (a serpent: whose starts) touch the ground as it moves, by plan; and their event names. */
const FEET: Record<string, { bones: string[]; end: 'a' | 'b'; names?: string[] }> = {
  biped: { bones: ['legL_lo', 'legR_lo'], end: 'b', names: ['footL', 'footR'] },
  quadruped: { bones: ['legFL_lo', 'legFR_lo', 'legBL_lo', 'legBR_lo'], end: 'b', names: ['foot0', 'foot1', 'foot2', 'foot3'] },
  serpent: { bones: ['seg0', 'seg1', 'seg2', 'seg3', 'seg4', 'seg5', 'seg6', 'seg7'], end: 'a' },
};
/** The end that strikes in an attack, by plan: the striking hand, the head, a serpent's head. */
const STRIKER: Record<string, [string, 'a' | 'b']> = { biped: ['armR_lo', 'b'], quadruped: ['head', 'b'], flyer: ['head', 'b'], serpent: ['seg0', 'a'] };
/** Samples a clip is measured at. */
export const CLIP_SAMPLES = 64;

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };

/**
 * A rigged clip's speed and events (§5.4), sampled at 64 points. A foot is planted while it is within 2 % of the body's
 * height of the ground; while it is, its speed backwards relative to the body (the root bone's start) is the speed the
 * body must move at for it not to slide, and the clip's `speed` is the median over every planted sample. A flyer has no
 * planted feet: its `walk` (flight) speed is `flyerSpeed` body lengths a second. Each moment a foot comes down is an
 * event (`footL`, `footR`; `foot0` to `foot3`), and an attack's `hit` is the sample where the striking end reaches
 * furthest forward.
 */
export function riggedClipGame(rig: BodyRig3D, state: string, duration: number, loop: boolean, s: number, o: { flyerSpeed?: number } = {}): ClipGame {
  const n = CLIP_SAMPLES, plan = rig.plan, H = rig.height, root = rig.bones[0], out: ClipGame = {}, events: Record<string, number> = {};
  const u = (j: number) => (loop ? j / n : j / (n - 1)), poses = Array.from({ length: n }, (_, j) => rig.pose(state, u(j)).bones), dt = duration * (loop ? 1 / n : 1 / (n - 1));
  const feet = FEET[plan], walking = ['walk', 'run', 'move', 'fly'].includes(state);
  if (feet) {
    const speeds: number[] = [], planted = (p: (typeof poses)[number], b: string) => p[b][feet.end][2] < 0.02 * H;
    feet.bones.forEach((b, fi) => {
      if (!poses[0][b]) return;
      for (let j = 0; j < n; j++) {
        const k = j + 1;
        if (k >= n && !loop) break;
        const p = poses[j], q = poses[k % n];
        if (planted(p, b) && planted(q, b)) speeds.push(-((q[b][feet.end][1] - q[root].a[1]) - (p[b][feet.end][1] - p[root].a[1])) / dt);
        // a foot comes down
        const prev = poses[(j - 1 + n) % n];
        if (feet.names && (j > 0 || loop) && planted(p, b) && !planted(prev, b) && events[feet.names[fi]] === undefined) events[feet.names[fi]] = r6(u(j) * duration);
      }
    });
    const v = median(speeds);
    if (walking && speeds.length && v > 0.05 * H) out.speed = r6(v * s);
  } else if (plan === 'flyer' && walking) out.speed = r6((o.flyerSpeed ?? 3) * (rig.lengths.body ?? H) * s);
  if (!walking) for (const k of Object.keys(events)) delete events[k];
  const striker = STRIKER[plan];
  if (state === 'attack' && striker && poses[0][striker[0]]) {
    let best = 0, by = -Infinity;
    poses.forEach((p, j) => { const y = p[striker[0]][striker[1]][1]; if (y > by + 1e-9) { by = y; best = j; } });
    events.hit = r6(u(best) * duration);
  }
  if (Object.keys(events).length) out.events = events;
  return out;
}

/**
 * An articulated clip's game data: an attack's `fire` where the first joint starts to move (the barrel's recoil), an
 * `open` clip's `open` where the joint that moves most reaches 90 % of its travel, and a moving clip's `speed` from its
 * wheels (a `spin` joint with a radius rolls its circumference each turn), metres a second.
 */
export function articulatedClipGame(state: string, times: number[], values: Record<string, number>[], joints: JointDef[], s = 1): ClipGame {
  const moving = joints.filter(j => j.kind !== 'fixed').map(j => j.name), v0 = values[0] ?? {};
  const dev = (k: number, j: string) => Math.abs((values[k]?.[j] ?? 0) - (v0[j] ?? 0));
  if (['move', 'walk', 'run'].includes(state)) {
    const speeds: number[] = [];
    for (const j of joints) if (j.kind === 'spin' && j.radius) for (let k = 1; k < values.length; k++) {
      const dt = times[k] - times[k - 1];
      if (dt > 0) speeds.push((Math.abs((values[k][j.name] ?? 0) - (values[k - 1][j.name] ?? 0)) * Math.PI / 180) * j.radius * s / dt);
    }
    const v = median(speeds);
    return v > 0 ? { speed: r6(v) } : {};
  }
  if (state === 'attack') {
    const k = values.findIndex((_, i) => moving.some(j => dev(i, j) > 1e-6));
    return k > 0 ? { events: { fire: r6(times[k - 1]) } } : {};
  }
  if (state === 'open') {
    let most = '', travel = 0;
    for (const j of moving) for (let k = 0; k < values.length; k++) if (dev(k, j) > travel) { travel = dev(k, j); most = j; }
    if (!most) return {};
    const k = values.findIndex((_, i) => dev(i, most) >= 0.9 * travel);
    return { events: { open: r6(times[k]) } };
  }
  return {};
}

/** A brief's events (shares of the clip) over the measured ones, in seconds. */
export function withEventOverrides(clips: Record<string, ClipGame>, durations: Record<string, number>, over: GameOverrides['events'] = {}): Record<string, ClipGame> {
  const out = { ...clips };
  for (const [state, ev] of Object.entries(over)) {
    if (durations[state] === undefined) continue;
    out[state] = { ...out[state], events: { ...out[state]?.events, ...Object.fromEntries(Object.entries(ev).map(([k, f]) => [k, r6(f * durations[state])])) } };
  }
  return out;
}

// ---- sockets

/** The rotation taking local +z to `f` (glTF's frame). */
export function quatToward(f: V3): [number, number, number, number] {
  if (f[2] < -1 + 1e-9) return [1, 0, 0, 0];
  const q = [-f[1], f[0], 0, 1 + f[2]], l = Math.hypot(...q);
  return q.map(v => r6(v / l)) as [number, number, number, number];
}

/**
 * The scene's sockets as nodes: each under its bone's (part's) node, placed from that node's origin. `nodeAt` gives a
 * bone's node origin in model units (null: no such bone); the root's origin is `origin` (x, y) on the ground.
 */
export function socketNodes(sockets: SceneSocket[], s: number, origin: [number, number], nodeAt: (bone: string) => V3 | null): { nodes: SocketNode[]; unknown: string[] } {
  const nodes: SocketNode[] = [], unknown: string[] = [];
  const G = (p: V3): V3 => [(p[0] - origin[0]) * s, p[2] * s, (p[1] - origin[1]) * s];
  for (const k of sockets) {
    const at = k.bone !== undefined ? nodeAt(k.bone) : null;
    if (k.bone !== undefined && !at) { unknown.push(`${k.name} (${k.bone})`); continue; }
    const p = G(k.at), base: V3 = at ? G(at) : [0, 0, 0];
    nodes.push({ name: k.name, parent: k.bone ?? null, t: v6([p[0] - base[0], p[1] - base[1], p[2] - base[2]]), r: quatToward([k.forward[0], k.forward[2], k.forward[1]]) });
  }
  return { nodes, unknown };
}

/** The node a socket becomes in a `.glb`. */
export const socketNodeJson = (k: SocketNode) => ({ name: `socket_${k.name}`, translation: k.t, ...(k.r[3] !== 1 && { rotation: k.r }) });

// ---- the sweep's comparison (§5.2)

/** A collision shape's dimensions, by name: what the sweep compares (a hull: its extent along x, y and z). */
export function collisionDims(c: Collision): Record<string, number> {
  switch (c.shape) {
    case 'capsule': case 'cylinder': return { radius: c.radius, height: c.height };
    case 'box': return { x: c.size[0], y: c.size[1], z: c.size[2] };
    case 'hull': {
      const ext = (k: number) => Math.max(...c.points.map(p => p[k])) - Math.min(...c.points.map(p => p[k]));
      return { x: ext(0), y: ext(1), z: ext(2) };
    }
    default: return {};
  }
}

/** How far a variant's game data may stray from variant 0's: a collision dimension 15 %, a speed 10 %, an event 10 % of its clip. */
export const GAME_TOLERANCE = { collision: 0.15, speed: 0.1, event: 0.1 } as const;

/**
 * Where a variant's game data strays from variant 0's beyond `GAME_TOLERANCE` (§5.2); empty when it holds. `ratio` is
 * the variant's `height` parameter over variant 0's, applied to what `scales` names (collision sizes, speeds) first.
 * `voxel` (metres) is the finest step a model's surface can take: either end of a size can move a voxel, so a collision
 * size within two voxels of variant 0's holds whatever its share (a trunk a few voxels wide does not fail on one).
 */
export function gameDrift(
  base: { game: GameData; clips: Record<string, ClipGame & { duration: number }> },
  run: { game: GameData; clips: Record<string, ClipGame & { duration: number }> },
  o: { ratio?: number; scales?: ('collision' | 'speed')[]; voxel?: number } = {},
): string[] {
  const out: string[] = [], r = o.ratio ?? 1, k = (w: 'collision' | 'speed') => (o.scales?.includes(w) ? r : 1);
  const pct = (x: number) => `${Math.round(x * 100)} %`;
  const a = base.game.collision, b = run.game.collision;
  if (a.shape !== b.shape) out.push(`collision is a ${b.shape}, variant 0's a ${a.shape}`);
  else {
    const da = collisionDims(a), db = collisionDims(b);
    for (const [n, x] of Object.entries(da)) {
      const want = x * k('collision'), off = want > 0 ? Math.abs(db[n] - want) / want : 0;
      if (off > GAME_TOLERANCE.collision && Math.abs(db[n] - want) > 2 * (o.voxel ?? 0) + 1e-9) out.push(`collision ${n} ${db[n].toFixed(3)} m is ${pct(off)} off ${want.toFixed(3)} m`);
    }
  }
  for (const [state, ca] of Object.entries(base.clips)) {
    const cb = run.clips[state];
    if (!cb) continue;
    if (ca.speed !== undefined) {
      const want = ca.speed * k('speed'), off = cb.speed === undefined ? 1 : Math.abs(cb.speed - want) / want;
      if (off > GAME_TOLERANCE.speed) out.push(`${state} speed ${cb.speed?.toFixed(3) ?? 'none'} m/s is ${pct(off)} off ${want.toFixed(3)}`);
    }
    for (const [e, t] of Object.entries(ca.events ?? {})) {
      const u = cb.events?.[e], off = u === undefined ? 1 : Math.abs(u - t) / Math.max(1e-9, ca.duration);
      if (off > GAME_TOLERANCE.event) out.push(`${state} ${e} ${u === undefined ? 'missing' : `at ${u.toFixed(3)} s is ${pct(off)} of the clip off ${t.toFixed(3)} s`}`);
    }
  }
  return out;
}
