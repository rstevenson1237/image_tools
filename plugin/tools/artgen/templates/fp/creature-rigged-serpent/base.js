// {{ID}} base.v1 (r1) — template: a rigged 3D-mode serpent (A4b). One capsule per `seg` bone of the shared serpent rig in
// 3D (no thicker than a third of a segment, or the skin can't bend at the joints: `skin-stretch`), tapering to the tail, the head on `seg0`: every state and facing of the sprites is the rig's pose at ctx.t, and
// `artgen rig` skins the mesh of the bind pose (idle, t = 0) to the same bones. The 3D rig rears the head by turning
// segments up, so the bones keep their lengths (`clip-lengths`). Model frame: x right, y forward, z up; height is how
// high the head rears.
export const meta = { brief: '{{ID}}', pass: 'r1', notes: 'template rigged 3D serpent', mirror: false };

const H = 6, SEGS = 8;
/** How high the head rears, as a share of H: low enough that the neck curves over two or three segments (a crease the
 * skin has to unbend stretches the mesh, \`skin-stretch\`). */
const BUILD = { rear: 0.6 };

/** The bind pose's full height in model units (the reared head): the brief's `height` is the whole figure's, as the mesh's is. */
const TOP = 5.6;

function view(ctx) {
  const [w, h] = ctx.size, tall = Math.min(h * 0.5, ctx.brief.height ? ctx.brief.height * ctx.lib.pxPerMetre : h * 0.3);
  return { renderer: 'raster', view: ctx.brief.view, scale: tall / (2 * TOP), at: [w / 2, Math.round(h * 0.75)], pivot: [0, 0, 0], smooth: 3 };
}

function model(ctx) {
  const rig = ctx.lib.rigs.body3d('serpent', { height: H, proportions: BUILD }), P = rig.pose(ctx.state, ctx.t);
  const m = ctx.lib.t2.scene3d({ k: 3, pose: P }), T = { shade: 'toon' }, R = rig.lengths.seg0 * 0.3;
  for (let i = 0; i < SEGS; i++) {
    const r = R * (1 - 0.6 * (i / (SEGS - 1)));
    m.add({ type: 'capsule', name: i ? 'coil' : 'neck', a: P.start(`seg${i}`), b: P.end(`seg${i}`), r, mat: i % 2 ? 'cloth' : 'leather', bone: `seg${i}`, ...T });
  }
  const [hx, hy, hz] = P.start('seg0'), hr = R * 1.35;
  m.add({ type: 'ellipsoid', name: 'head', cx: hx, cy: hy, cz: hz + hr * 0.2, rx: hr * 0.85, ry: hr * 1.15, rz: hr * 0.7, mat: 'leather', bone: 'seg0', ...T });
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
  put('ground', [0, 0, 0]); put('head', P.start('seg0')); put('tail', P.end(`seg${SEGS - 1}`));
  return out;
};
