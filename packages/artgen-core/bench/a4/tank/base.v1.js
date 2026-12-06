// tank base.v1 (r1) — an articulated vehicle (A4a): rigid parts on pivots declared with `ctx.lib.rigs.parts3d`. The scene
// is built in the bind pose (every joint at 0), each part naming its joint in `bone`, and moved into the state's pose with
// `pose.move`; `artgen mesh` meshes each part of the bind pose on its own and writes tank.parts.glb, a node per joint that
// a game turns (the turret aims, the wheels roll), with the clips below. Model frame: x right, y forward, z up.
export const meta = { brief: 'tank', pass: 'r1', notes: 'hull, turret on a yaw, barrel on a pitch, four wheels that spin', mirror: false };

const WHEELS = ['fl', 'fr', 'bl', 'br'];
const wheelAt = w => [w[1] === 'l' ? 5 : -5, w[0] === 'f' ? 4.5 : -4.5];

/** The joint set: the hull is the root; the turret turns on it, the barrel lifts on the turret, the wheels roll. */
export const joints = () => [
  { name: 'hull', pivot: [0, 0, 1.5], kind: 'fixed' },
  { name: 'turret', parent: 'hull', pivot: [0, -0.5, 4.5], kind: 'yaw' },
  { name: 'barrel', parent: 'turret', pivot: [0, 2, 5.6], kind: 'pitch', limits: [-6, 20] },
  ...WHEELS.map(w => ({ name: `wheel-${w}`, parent: 'hull', pivot: [wheelAt(w)[0] + (w[1] === 'l' ? 0.6 : -0.6), wheelAt(w)[1], 1.5], kind: 'spin', radius: 1.5 })),
];

/** The clips, by state: a shot kicks the barrel up and back down; moving rolls the wheels a full turn. Idle holds still. */
export const clips = {
  attack: t => ({ barrel: 12 * Math.sin(Math.PI * Math.min(1, t * 1.6)) }),
  move: t => Object.fromEntries(WHEELS.map(w => [`wheel-${w}`, 360 * t])),
};

function model(ctx) {
  const parts = ctx.lib.rigs.parts3d(joints(), { clips }), pose = parts.pose(ctx.state, ctx.t), k = 2;
  const m = ctx.lib.t2.scene3d({ k, parts: pose }), add = s => m.add(pose.move(s, k));
  // the hull: a sloped box with a dark skirt and a hatch decal
  add({ type: 'sdf', name: 'hull', mat: 'cloth', bbox: [-5, -7, 1, 5, 7, 4.5], fn: (x, y, z) => {
    const dx = Math.abs(x) - 4.6, dy = Math.abs(y) - 6.6 + Math.max(0, z - 3) * 0.6, dz = Math.abs(z - 3) - 1.5;
    return Math.min(Math.max(dx, dy, dz), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)) - 0.2;
  } });
  add({ type: 'slab', name: 'skirt', x: -5, y: -7, z: 1, w: 10, d: 14, h: 1, mat: 'leather' });
  add({ type: 'slab', name: 'star', x: -1, y: -5, z: 4, w: 2, d: 2, h: 0.6, mat: 'accent' });
  // the turret and its hatch turn together; the barrel hangs from the turret's front
  add({ type: 'group', name: 'turret', bone: 'turret', children: [
    { type: 'ellipsoid', cx: 0, cy: -0.5, cz: 4.6, rx: 3.2, ry: 3.6, rz: 1.8, mat: 'cloth' },
    { type: 'box', name: 'hatch', x: -1, y: -2, z: 6.1, w: 2, d: 2, h: 0.4, mat: 'metal' },
  ] });
  add({ type: 'capsule', name: 'barrel', a: [0, 2, 5.6], b: [0, 9, 5.6], r: 0.5, mat: 'metal', bone: 'barrel' });
  add({ type: 'capsule', name: 'muzzle', a: [0, 8.4, 5.6], b: [0, 9.2, 5.6], r: 0.7, mat: 'metal', bone: 'barrel' });
  for (const w of WHEELS) {
    const [x, y] = wheelAt(w), out = w[1] === 'l' ? 1 : -1;
    add({ type: 'capsule', name: 'wheel', a: [x, y, 1.5], b: [x + out * 1.2, y, 1.5], r: 1.5, mat: 'leather', bone: `wheel-${w}` });
    // a bolt off the hub's centre, so a turning wheel shows it turns
    add({ type: 'slab', name: 'bolt', x: out > 0 ? x + 1.4 : x - 3, y: y + 0.2, z: 2, w: 1.6, d: 0.9, h: 0.9, mat: 'accent', bone: `wheel-${w}` });
  }
  return m;
}

function view(ctx) {
  const [w, h] = ctx.size;
  return { renderer: 'raster', view: ctx.brief.view, scale: w / 30, at: [w / 2, Math.round(h * 0.72)], pivot: [0, 0, 0] };
}

/** The 3D-mode scene alone: the model is built from it without drawing the sprite (A6). */
export function scene(ctx) {
  return model(ctx);
}

export function render(ctx) {
  return model(ctx).render(...ctx.size, { ...view(ctx), facing: ctx.facing });
}
