// {{ID}} base.v1 (r1) — template: a 3D-mode vehicle (A4c, docs/BREADTH3D.md §4.4), an articulated model. The brief's
// `vehicle` block picks the layout: `drive` (tracks, wheels, hover or none), `wheels` per side, `turret` and `barrels`
// (0 to 2). The hull is the root joint; the turret turns on it (`yaw`, unlimited), each barrel lifts on the turret
// (`pitch`, −5° to 20°) and each road wheel rolls (`spin`). The scene is built in the bind pose (every joint at 0), each
// part naming its joint in `bone`, and moved into the state's pose with `pose.move`; `artgen mesh` writes
// <id>.parts.glb, a node per joint a game turns. With `parts: false` in the brief it is one static mesh instead. Tracks
// do not move (a texture cannot scroll in a shared atlas); the wheels on them turn. The sprites aim the turret forward.
// Model frame: x right, y forward, z up; the origin is the middle of the hull on the ground.
export const meta = { brief: '{{ID}}', pass: 'r1', notes: 'template 3D vehicle: hull, turret, barrels, road wheels', mirror: false };

/** The brief's layout, with the template's defaults. */
function layout(ctx) {
  const v = ctx.brief.vehicle ?? {}, drive = v.drive ?? 'tracks', turret = v.turret ?? true;
  return { drive, turret, wheels: drive === 'tracks' || drive === 'wheels' ? v.wheels ?? 4 : 0, barrels: turret ? v.barrels ?? 1 : 0, parts: ctx.brief.parts !== false };
}

/** Hull sizes in model units: half width, half length, the hull's floor and top (a hover hull floats a unit up). */
const HULL = { w: 4.6, l: 6.6 };
const lift = L => (L.drive === 'hover' ? 1 : 0);
const hullTop = L => 4.5 + lift(L);
/** The model's top: the turret's hatch, or the hull's top. */
const top = L => (L.turret ? 6.5 : 4.7) + lift(L);

/** Each side's road wheels: names, centres along y, and radius (smaller when there are many). */
function wheelSet(L) {
  if (!L.wheels) return [];
  const n = L.wheels, span = 10, gap = n > 1 ? span / (n - 1) : 0, r = n > 1 ? Math.min(1.5, gap * 0.45) : 1.5, out = [];
  // tracks: the wheels sit on the outside of the track band; wheels: on the hull's side
  const x0 = L.drive === 'tracks' ? HULL.w + 1.7 : HULL.w + 0.1;
  for (const s of ['l', 'r']) for (let i = 0; i < n; i++) out.push({ name: `wheel-${s}${i + 1}`, side: s === 'l' ? 1 : -1, x: s === 'l' ? x0 : -x0, y: span / 2 - i * gap, z: r, r });
  return out;
}
/** A wheel's width: a thin road wheel on a track, a tyre on wheels. */
const wide = L => (L.drive === 'tracks' ? 0.7 : 1.2);
const barrelXs = L => (L.barrels === 2 ? [0.9, -0.9] : L.barrels === 1 ? [0] : []);
const barrelName = (L, i) => (L.barrels === 2 ? (i === 0 ? 'barrel-l' : 'barrel-r') : 'barrel');

/** The joint set: the hull is the root; the turret turns on it, the barrels lift on the turret, the wheels roll. */
export function joints(ctx) {
  const L = layout(ctx), z = lift(L);
  return [
    { name: 'hull', pivot: [0, 0, 1.5 + z], kind: 'fixed' },
    ...(L.turret ? [{ name: 'turret', parent: 'hull', pivot: [0, -0.5, hullTop(L)], kind: 'yaw' }] : []),
    ...barrelXs(L).map((x, i) => ({ name: barrelName(L, i), parent: 'turret', pivot: [x, 2, 5.6 + z], kind: 'pitch', limits: [-5, 20] })),
    ...wheelSet(L).map(w => ({ name: w.name, parent: 'hull', pivot: [w.x + (w.side * wide(L)) / 2, w.y, w.z], kind: 'spin', radius: w.r })),
  ];
}

/** The clips, by state: a shot kicks the barrels up and back down; moving rolls the wheels a full turn. Idle holds still. */
function clipsOf(ctx) {
  const L = layout(ctx);
  return {
    attack: t => Object.fromEntries(barrelXs(L).map((_, i) => [barrelName(L, i), 12 * Math.sin(Math.PI * Math.min(1, t * 1.6))])),
    move: t => Object.fromEntries(wheelSet(L).map(w => [w.name, 360 * t])),
  };
}

function model(ctx) {
  const L = layout(ctx), z = lift(L), k = 2, parts = ctx.lib.rigs.parts3d(joints(ctx), { clips: clipsOf(ctx) }), pose = parts.pose(ctx.state, ctx.t);
  // the model's real size: `unit` metres per model unit, so its top is the brief's height whatever the sprite's scale
  const m = ctx.lib.t2.scene3d({ k, unit: (ctx.brief.height ?? 2.4) / top(L), ...(L.parts && { parts: pose }) }), add = s => m.add(pose.move(s, k)), z0 = 1 + z, z1 = hullTop(L);
  // the hull: a box sloped at the front and back, a skirt and a marking
  add({ type: 'sdf', name: 'hull', mat: 'cloth', bbox: [-HULL.w - 0.4, -HULL.l - 0.4, z0, HULL.w + 0.4, HULL.l + 0.4, z1], fn: (x, y, zz) => {
    const mid = (z0 + z1) / 2, dx = Math.abs(x) - HULL.w, dy = Math.abs(y) - HULL.l + Math.max(0, zz - mid) * 0.6, dz = Math.abs(zz - mid) - (z1 - z0) / 2;
    return Math.min(Math.max(dx, dy, dz), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)) - 0.2;
  } });
  add({ type: 'slab', name: 'skirt', x: -HULL.w - 0.4, y: -HULL.l - 0.4, z: z0, w: 2 * HULL.w + 0.8, d: 2 * HULL.l + 0.8, h: 1, mat: 'leather' });
  add({ type: 'slab', name: 'star', x: -1, y: -5, z: z1 - 0.5, w: 2, d: 2, h: 0.6, mat: 'accent' });
  if (L.drive === 'tracks') for (const s of [1, -1]) add({ type: 'box', name: 'track', x: s > 0 ? HULL.w + 0.4 : -HULL.w - 1.6, y: -6.5, z: 0, w: 1.2, d: 13, h: 2.6, mat: 'leather' });
  if (L.drive === 'hover') add({ type: 'ellipsoid', name: 'cushion', cx: 0, cy: 0, cz: 1, rx: HULL.w + 0.3, ry: HULL.l + 0.3, rz: 1, mat: 'leather' });
  if (L.turret) {
    // the turret and its hatch turn together; the barrels hang from its front
    add({ type: 'group', name: 'turret', bone: 'turret', children: [
      { type: 'ellipsoid', cx: 0, cy: -0.5, cz: 4.6 + z, rx: 3.2, ry: 3.6, rz: 1.8, mat: 'cloth' },
      { type: 'box', name: 'hatch', x: -1, y: -2, z: 6.1 + z, w: 2, d: 2, h: 0.4, mat: 'metal' },
    ] });
    barrelXs(L).forEach((x, i) => {
      const bone = barrelName(L, i), r = L.barrels === 2 ? 0.6 : 0.7;
      add({ type: 'capsule', name: 'barrel', a: [x, 2, 5.6 + z], b: [x, 9, 5.6 + z], r, mat: 'metal', bone });
      add({ type: 'capsule', name: 'muzzle', a: [x, 8.4, 5.6 + z], b: [x, 9.2, 5.6 + z], r: r + 0.2, mat: 'metal', bone });
    });
  }
  // sockets (A5), declared in the bind pose: a muzzle at each barrel's end (a flash, a shell), the hatch on the turret (a crew)
  barrelXs(L).forEach((x, i) => m.socket(L.barrels === 2 ? (i === 0 ? 'muzzle-l' : 'muzzle-r') : 'muzzle', { bone: barrelName(L, i), at: [x, 9.2, 5.6 + z], forward: [0, 1, 0] }));
  if (L.turret) m.socket('hatch', { bone: 'turret', at: [0, -1, 6.5 + z], forward: [0, 0, 1] });
  for (const w of wheelSet(L)) {
    // a disc: on tracks a thin road wheel on the band's face, on wheels a tyre; a bolt off its centre shows it turn
    const rx = wide(L) / 2, cx = w.x + w.side * rx;
    add({ type: 'ellipsoid', name: 'wheel', cx, cy: w.y, cz: w.z, rx, ry: w.r, rz: w.r, mat: 'leather', bone: w.name });
    add({ type: 'slab', name: 'bolt', x: w.side > 0 ? cx : cx - 1, y: w.y + 0.2, z: w.z + w.r * 0.33, w: 1, d: 0.9, h: 0.9, mat: L.drive === 'tracks' ? 'metal' : 'accent', bone: w.name });
  }
  return { m, L };
}

/**
 * The sprite: drawn at the brief's `height` when the whole vehicle fits the frame at that size, else as large as fits (a
 * model unit is 2 × scale pixels; the hull and barrels reach about 10 units from the origin).
 */
function view(ctx, L) {
  const [w, h] = ctx.size, real = ((ctx.brief.height ?? 2.4) * ctx.lib.pxPerMetre) / (2 * top(L));
  return { renderer: 'raster', view: ctx.brief.view, scale: Math.min(real, Math.min(w, h) / 44), at: [w / 2, Math.round(h * 0.62)], pivot: [0, 0, 0] };
}

/** The 3D-mode scene alone: `artgen mesh` and the generation library build the model from it without drawing the sprite. */
export function scene(ctx) {
  return model(ctx).m;
}

export function render(ctx) {
  const { m, L } = model(ctx);
  return m.render(...ctx.size, { ...view(ctx, L), facing: ctx.facing });
}
