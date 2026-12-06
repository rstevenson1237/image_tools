// {{ID}} base.v1 (r1) — template: a rigged 3D-mode flyer (A4b). Body, head and tail along the shared flyer rig in 3D, and
// each wing a thin membrane along `wing` and `wing_tip` over the wing bones' capsules: every state and facing of the
// sprites is the rig's pose at ctx.t (the wings beat in every state), and `artgen rig` skins the mesh of the bind pose
// (idle, t = 0, hovering) to the same bones. The membranes are 1.5 cells of `ctx.lib.meshCell(budget, span)` thick, so
// they keep their weight as the mesh budget changes; `part-lost` fails a part the mesh drops (meshed under too small a
// budget, the head and tail go first). The origin is the shadow's centre on the ground; the body floats at the plan's
// hover height. Model frame: x right, y forward, z up.
export const meta = { brief: '{{ID}}', pass: 'r1', notes: 'template rigged 3D flyer', mirror: false };

const H = 6;
/** The wings root on the body's side (wingSep about the body's radius), so the shoulders turn on the surface. */
const BUILD = { wingSep: 0.24 };

/** The bind pose's full height in model units (the hovering body, wings level): the brief's `height` is the whole figure's, as the mesh's is. */
const TOP = 4.6;

function view(ctx) {
  const [w, h] = ctx.size, tall = Math.min(h * 0.4, ctx.brief.height ? ctx.brief.height * ctx.lib.pxPerMetre : h * 0.3);
  return { renderer: 'raster', view: ctx.brief.view, scale: tall / (2 * TOP), at: [w / 2, Math.round(h * 0.9)], pivot: [0, 0, 0], smooth: 3 };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };

/** A flat membrane along a bone: up to `chord` wide toward the back (−y), `thick` thick, as a distance function in a box. */
function membrane(a, b, chord, thick, ends = [1, 0.5]) {
  const d = unit(sub(b, a)), n = unit(cross(d, [0, 1, 0])), len = Math.hypot(...sub(b, a)), back = unit(cross(n, d));
  const pad = chord + thick, lo = [0, 1, 2].map(i => Math.min(a[i], b[i]) - pad), hi = [0, 1, 2].map(i => Math.max(a[i], b[i]) + pad);
  return {
    type: 'sdf', bbox: [...lo, ...hi],
    fn: (x, y, z) => {
      const p = sub([x, y, z], a), u = dot(p, d), v = dot(p, back), w = dot(p, n);
      // a rounded plate: along the bone 0..len, across 0..chord (its width at each end given by `ends`), thin through
      const k = Math.max(0, Math.min(1, u / len)), c = chord * (ends[0] + (ends[1] - ends[0]) * k);
      const du = Math.max(-u, u - len, 0), dv = Math.max(Math.abs(v - c / 2) - c / 2, 0);
      return Math.max(Math.hypot(du, dv), Math.abs(w) - thick / 2) - 0.0;
    },
  };
}

function model(ctx) {
  const rig = ctx.lib.rigs.body3d('flyer', { height: H, proportions: BUILD }), P = rig.pose(ctx.state, ctx.t), L = rig.lengths;
  const m = ctx.lib.t2.scene3d({ k: 3, pose: P }), T = { shade: 'toon' };
  const span = 2 * (L.wingL + L.wingL_tip), budget = ctx.brief.mesh?.budget ?? 4000, thick = Math.max(0.5, 1.5 * ctx.lib.meshCell(budget, span));
  const bodyR = L.body * 0.3;
  // the body ends at the neck joint (an ellipsoid along the body bone), so the head turns on a clean seam
  const [bx, by, bz] = P.along('body', 0.5);
  m.add({ type: 'ellipsoid', name: 'body', cx: bx, cy: by, cz: bz, rx: bodyR, ry: L.body * 0.5, rz: bodyR, mat: 'cloth', bone: 'body', ...T });
  const [hx, hy, hz] = P.along('head', 0.55), hr = L.head * 0.42;
  m.add({ type: 'ellipsoid', name: 'head', cx: hx, cy: hy, cz: hz, rx: hr, ry: hr * 1.1, rz: hr, mat: 'cloth', bone: 'head', ...T });
  m.add({ type: 'capsule', name: 'tail', a: P.start('tail'), b: P.end('tail'), r: bodyR * 0.6, mat: 'cloth', bone: 'tail', ...T });
  // the membranes narrow to the wrist, so the two meet near the joint and the skin bends there cleanly
  for (const s of ['L', 'R']) for (const [bone, chord, ends] of [[`wing${s}`, L.wingL * 0.8, [0.45, 0.25]], [`wing${s}_tip`, L.wingL * 0.8, [0.2, 0.6]]]) {
    m.add({ type: 'capsule', name: 'wingbone', a: P.start(bone), b: P.end(bone), r: Math.max(0.35, thick * 0.6), mat: 'leather', bone, ...T });
    m.add({ ...membrane(P.start(bone), P.end(bone), chord, thick, ends), name: 'membrane', mat: 'leather', bone, ...T });
  }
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
  put('ground', [0, 0, 0]); put('head', P.along('head', 0.5));
  return out;
};
