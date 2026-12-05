// {{ID}} base.v1 (r1) — template: a rigged 3D-mode quadruped (A4b). One model built along the bones of the shared
// quadruped rig in 3D (`ctx.lib.rigs.body3d`): every state and facing of the sprites is the rig's pose at ctx.t, and
// `artgen rig` skins the mesh of the bind pose (idle, t = 0) to the same bones and exports the clips. A `large` body
// (a dragon, a giant beast) uses this template with the large proportion set. Each part names the `bone` it moves with;
// `P.at(bone, u, fwd, side, up)` places things in the body's own frame. Change the coat freely; keep the parts on their
// bones. Model frame: x right, y forward (the body faces +y), z up, the feet on z = 0; height is the top of the back.
export const meta = { brief: '{{ID}}', pass: 'r1', notes: 'template rigged 3D quadruped', mirror: false };

/** The back's height in model units; the rig's own proportions (body: 'large' picks the large set). */
const H = 10;

/** The bind pose's full height in model units (the head and ears rise above the back): the brief's `height` is the whole figure's, as the mesh's is. */
const TOP = 12.8;

function view(ctx) {
  const [w, h] = ctx.size, tall = Math.min(h * 0.6, ctx.brief.height ? ctx.brief.height * ctx.lib.pxPerMetre : h * 0.45);
  return { renderer: 'raster', view: ctx.brief.view, scale: tall / (2 * TOP), at: [w / 2, Math.round(h * 0.85)], pivot: [0, 0, 0], smooth: 3 };
}

/** The rig's proportions: the hips and shoulders sit on the barrel's underside, so the legs turn at its surface. */
const BUILD = { barrel: 0.36 };

function model(ctx) {
  const plan = ctx.brief.body === 'large' ? 'large' : 'quadruped', rig = ctx.lib.rigs.body3d(plan, { height: H, proportions: BUILD }), P = rig.pose(ctx.state, ctx.t);
  const m = ctx.lib.t2.scene3d({ k: 3, pose: P }), T = { shade: 'toon' }, L = rig.lengths, r = H * 0.3;
  // A skinned joint bends cleanly when the parts meet near it: the barrel ends at the shoulders and hips (an ellipsoid
  // along the spine), and each limb is thinner than half its bone, so the seam stays inside the joint's blend.
  const [cx, cy, cz] = P.along('spine', 0.5);
  m.add({ type: 'ellipsoid', name: 'body', cx, cy, cz, rx: r, ry: L.spine * 0.5, rz: r, mat: 'cloth', bone: 'spine', ...T });
  for (const e of ['F', 'B']) for (const s of ['L', 'R']) {
    const up = L[`leg${e}${s}_up`], lo = L[`leg${e}${s}_lo`];
    m.add({ type: 'capsule', name: 'thigh', a: P.start(`leg${e}${s}_up`), b: P.end(`leg${e}${s}_up`), r: up * 0.28, mat: 'cloth', bone: `leg${e}${s}_up`, ...T });
    m.add({ type: 'capsule', name: 'shin', a: P.start(`leg${e}${s}_lo`), b: P.end(`leg${e}${s}_lo`), r: lo * 0.22, mat: 'leather', bone: `leg${e}${s}_lo`, ...T });
  }
  m.add({ type: 'capsule', name: 'neck', a: P.start('neck'), b: P.end('neck'), r: L.neck * 0.32, mat: 'cloth', bone: 'neck', ...T });
  const [hx, hy, hz] = P.along('head', 0.45), hr = L.head * 0.42;
  m.add({ type: 'ellipsoid', name: 'head', cx: hx, cy: hy, cz: hz, rx: hr * 0.8, ry: hr, rz: hr * 0.8, mat: 'cloth', bone: 'head', ...T });
  m.add({ type: 'capsule', name: 'snout', a: P.along('head', 0.5), b: P.end('head'), r: hr * 0.45, mat: 'skin', bone: 'head', ...T });
  for (const s of [1, -1]) m.add({ type: 'capsule', name: 'ear', a: P.at('head', 0.35, 0, s * hr * 0.5, hr * 0.5), b: P.at('head', 0.25, -hr * 0.2, s * hr * 0.6, hr * 1.25), r: hr * 0.26, mat: 'cloth', bone: 'head', ...T });
  // the tail thick enough to survive the smallest level
  m.add({ type: 'capsule', name: 'tail', a: P.start('tail'), b: P.end('tail'), r: L.tail * 0.18, mat: 'cloth', bone: 'tail', ...T });
  // sockets (A5): the head (a health bar, a bite's effect) and the back (a rider, a saddle), each moving with its bone
  m.socket('head', { bone: 'head', at: P.at('head', 0.45, 0, 0, hr * 0.8), forward: [0, 0, 1] });
  m.socket('back', { bone: 'spine', at: P.at('spine', 0.5, 0, 0, r), forward: [0, 0, 1] });
  return { m, P };
}

/** The 3D-mode scene alone: `artgen mesh` and the generation library build the model from it without drawing the sprite. */
export function scene(ctx) {
  return model(ctx).m;
}

export function render(ctx) {
  return model(ctx).m.render(...ctx.size, { ...view(ctx), facing: ctx.facing });
}

export const anchors = ctx => {
  const { m, P } = model(ctx), o = { ...view(ctx), facing: ctx.facing }, out = {};
  const put = (n, p) => { const a = m.screen(...ctx.size, o, p); if (a) out[n] = a; };
  put('ground', [0, 0, 0]); put('head', P.along('head', 0.45)); put('tail', P.end('tail'));
  return out;
};
