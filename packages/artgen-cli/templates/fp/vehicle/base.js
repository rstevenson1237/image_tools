// {{ID}} base.v1 (r1) — template: a 3D vehicle (A4, docs/BREADTH3D.md §4.4). An articulated model: rigid parts on pivots
// (`ctx.lib.rigs.parts3d`) the game turns, not a skinned mesh, so a strategy game can draw many with one instanced draw per
// part. The hull is the root and never moves; the turret yaws (unlimited), the gun pitches (−5° to 20°), the barrel slides
// back when it fires, and each road wheel spins (its radius is in the file, so the game turns it from ground speed).
// The brief's `vehicle` block picks the layout: drive (tracks, wheels, hover, none), wheels a side, turret, barrels (0–2).
// Every part is built in the bind pose (every joint at 0) with `bone` naming its joint; other states move the parts'
// specs with `pose.move(joint, spec)`. Sizes are metres × 10 (one model unit is 10 cm, `unit: 0.1`), scaled to the brief's
// height, so the .glb is true size whatever size the sprite is drawn at. Change the costume freely; keep each part on its joint.
export const meta = { brief: '{{ID}}', pass: 'r1', notes: 'template 3D vehicle (articulated)', mirror: false };

/** One model unit in metres, and the voxels per unit. */
const UNIT = 0.1, K = 1;

function layout(ctx) {
  const v = { drive: 'tracks', wheels: 6, turret: true, barrels: 1, ...(ctx.brief.vehicle ?? {}) };
  const s = (ctx.brief.height ?? 2.4) / 2.4, u = x => Math.round(x * s * 2) / 2;
  // hull: long along y (the front faces +y, toward the viewer), the running gear below it
  const L = u(64), W = u(34), lift = v.drive === 'hover' ? u(6) : v.drive === 'none' ? 0 : u(5), hullH = u(9), deck = lift + hullH;
  const wheels = v.drive === 'tracks' || v.drive === 'wheels' ? Math.max(1, Math.min(8, v.wheels | 0)) : 0;
  const r = v.drive === 'wheels' ? u(5.5) : u(4), track = u(7);
  const tH = u(9), tR = u(11), pivot = [0, -u(4), deck], gunAt = [0, -u(4) + tR, deck + u(4)];
  const barrels = v.turret ? Math.max(0, Math.min(2, v.barrels | 0)) : 0, bl = u(26), br = u(1.8);
  return { v, s, u, L, W, lift, hullH, deck, wheels, r, track, tH, tR, pivot, gunAt, barrels, bl, br };
}

function articulation(ctx, g) {
  const joints = [{ name: 'hull', pivot: [0, 0, 0], kind: 'fixed' }];
  if (g.v.turret) {
    joints.push({ name: 'turret', parent: 'hull', pivot: g.pivot, kind: 'yaw' });
    if (g.barrels) {
      joints.push({ name: 'gun', parent: 'turret', pivot: g.gunAt, kind: 'pitch', limits: [-5, 20] });
      // the barrel recoils along its own length
      joints.push({ name: 'barrel', parent: 'gun', pivot: g.gunAt, kind: 'slide', axis: [0, 1, 0], limits: [-g.u(4), 0] });
    }
  }
  for (const [side, x] of [['l', -1], ['r', 1]]) for (let i = 0; i < g.wheels; i++) {
    joints.push({ name: `wheel-${side}${i + 1}`, parent: 'hull', pivot: [x * (g.W / 2 + g.track / 2 - g.u(3)), wheelY(g, i), g.r], kind: 'spin', radius: g.r });
  }
  const wheelNames = joints.filter(j => j.kind === 'spin').map(j => j.name);
  return ctx.lib.rigs.parts3d(joints, {
    clips: {
      // moving: the wheels turn a full turn per cycle
      walk: t => Object.fromEntries(wheelNames.map(n => [n, 360 * t])),
      // a shot: the barrel kicks back and returns
      attack: t => (g.barrels ? { barrel: -g.u(4) * Math.max(0, 1 - Math.abs(t - 0.15) / (t < 0.15 ? 0.15 : 0.85)) } : {}),
    },
  });
}

const wheelY = (g, i) => (g.wheels === 1 ? 0 : -g.L / 2 + g.u(8) + ((g.L - g.u(16)) * i) / (g.wheels - 1));

/** The scene in a pose: `bind` (every joint at 0) for the model; other states move the parts. */
function model(ctx) {
  const g = layout(ctx), art = articulation(ctx, g), P = art.pose(ctx.state, ctx.t), parts = ctx.brief.parts === false ? undefined : P;
  const m = ctx.lib.t2.scene3d({ k: K, parts, unit: UNIT }), put = (joint, spec) => m.add(P.move(joint, { ...spec, bone: joint }, K));
  const { L, W, lift, hullH, deck, r, track, u } = g;
  // hull: a box with a sloped glacis at the front
  put('hull', { type: 'sdf', name: 'hull', mat: 'accent', bbox: [-W / 2, -L / 2, lift, W / 2, L / 2, deck], fn: (x, y, z) => {
    const box = Math.max(Math.abs(x) - W / 2, Math.abs(y) - L / 2, Math.abs(z - lift - hullH / 2) - hullH / 2);
    return Math.max(box, (y - L / 2 + u(6)) * 0.6 + (z - deck) * 0.8);
  } });
  put('hull', { type: 'slab', name: 'deck-plate', x: -W / 2 + u(3), y: -L / 2 + u(4), z: deck - 1, w: W - u(6), d: u(10), h: 1.2, mat: 'metal' });
  if (g.v.drive === 'tracks') for (const x of [-1, 1]) {
    // a track: a rounded band along each side (static: its texels cannot scroll in a shared atlas)
    const cx = x * (W / 2 + track / 2 - u(3));
    put('hull', { type: 'sdf', name: 'track', mat: 'leather', bbox: [cx - track / 2, -L / 2 - u(2), 0, cx + track / 2, L / 2 + u(2), lift + u(4)], fn: (px, py, pz) => {
      const dy = Math.max(0, Math.abs(py) - (L / 2 - u(4))), d = Math.hypot(dy, pz - u(4.5)) - u(4.5);
      return Math.max(d, Math.abs(px - cx) - track / 2);
    } });
  }
  if (g.v.drive === 'hover') put('hull', { type: 'box', name: 'skirt', x: -W / 2 - 1, y: -L / 2 - 1, z: 0, w: W + 2, d: L + 2, h: lift + 1, mat: 'leather' });
  // road wheels: a disc each, spinning on its axle (x)
  for (const j of art.joints.filter(j => j.kind === 'spin')) {
    const [x, y, z] = j.pivot, side = Math.sign(x), out = side * (track / 2 + u(0.5));
    put(j.name, { type: 'capsule', name: 'wheel', mat: 'metal', a: [x - out * 0.15, y, z], b: [x + out * 0.6, y, z], r: r * 0.85 });
    put(j.name, { type: 'box', name: 'hub', mat: 'leather', x: x + out * 0.6 - 0.5, y: y - u(1), z: z - u(1), w: 1, d: u(2), h: u(2) });
  }
  if (g.v.turret) {
    const [px, py, pz] = g.pivot;
    put('turret', { type: 'sdf', name: 'turret', mat: 'accent', shade: 'toon', bbox: [px - g.tR, py - g.tR, pz, px + g.tR, py + g.tR, pz + g.tH], fn: (x, y, z) => {
      const d = Math.hypot(x - px, (y - py) * 1.05) - g.tR * 0.92;
      return Math.max(d, Math.abs(z - pz - g.tH / 2) - g.tH / 2) - 0.2;
    } });
    put('turret', { type: 'box', name: 'hatch', mat: 'metal', x: px - u(3), y: py - u(4), z: pz + g.tH - 1, w: u(6), d: u(5), h: u(1.5) });
    if (g.barrels) {
      const [gx, gy, gz] = g.gunAt;
      put('gun', { type: 'box', name: 'mantlet', mat: 'metal', x: gx - u(4.5), y: gy - u(3), z: gz - u(2.5), w: u(9), d: u(4), h: u(5) });
      const xs = g.barrels === 2 ? [-u(2.2), u(2.2)] : [0];
      for (const bx of xs) {
        put('barrel', { type: 'capsule', name: 'barrel', mat: 'metal', a: [gx + bx, gy, gz], b: [gx + bx, gy + g.bl, gz], r: g.br });
        put('barrel', { type: 'capsule', name: 'muzzle', mat: 'leather', a: [gx + bx, gy + g.bl - u(3), gz], b: [gx + bx, gy + g.bl, gz], r: g.br * 1.35 });
      }
    }
  }
  return { m, g };
}

function view(ctx, g) {
  const [w, h] = ctx.size, reach = Math.max(g.L + g.u(8), g.W * 1.6) / 2;
  // the whole vehicle fits the frame at every facing (the .glb's size is the unit's, not the sprite's)
  return { renderer: 'raster', view: ctx.brief.view, scale: Math.min(w * 0.42, h * 0.6) / (2 * reach), at: [w / 2, Math.round(h * 0.7)], pivot: [0, 0, 0] };
}

export function render(ctx) {
  const { m, g } = model(ctx);
  return m.render(...ctx.size, { ...view(ctx, g), facing: ctx.facing });
}

export const anchors = ctx => {
  const { m, g } = model(ctx), o = { ...view(ctx, g), facing: ctx.facing }, out = {};
  const put = (n, p) => { const a = m.screen(...ctx.size, o, p); if (a) out[n] = a; };
  if (g.barrels) put('muzzle', [g.gunAt[0], g.gunAt[1] + g.bl, g.gunAt[2]]);
  put('hatch', [g.pivot[0], g.pivot[1], g.deck + (g.v.turret ? g.tH : 0)]);
  return out;
};
