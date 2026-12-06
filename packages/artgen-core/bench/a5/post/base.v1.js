// post base.v1 (r1) — A5 benchmark: a wooden hitching post with an iron cap and ring. Its `height` parameter (0.8 to 1.2)
// scales the whole post, so every variant is the same post at another size: its collision box scales with `height`, which
// the sweep allows only when the brief says so (`vary.scales: { height: [collision] }`, docs/BREADTH3D.md §5.2).
// Model frame: x right, y toward the viewer, z up; the origin is the middle of the base on the ground.
export const meta = { brief: 'post', pass: 'r1', notes: 'A5 bench: a post scaled by its height parameter', mirror: false };

/** The size, a share of the brief's height: each variant samples it. */
export const params = { height: { type: 'range', min: 0.8, max: 1.2 } };

/** Model units tall at height 1; the scene's `unit` makes that the brief's height times the parameter, in metres. */
const HEIGHT = 12, K = 2;

function model(ctx) {
  const m = ctx.lib.t2.scene3d({ k: K, unit: ((ctx.brief.height ?? 1.2) * (ctx.params.height ?? 1)) / HEIGHT });
  m.add({ type: 'box', name: 'foot', x: -2, y: -2, z: 0, w: 4, d: 4, h: 1, mat: 'stone' });
  m.add({ type: 'box', name: 'post', x: -1.2, y: -1.2, z: 1, w: 2.4, d: 2.4, h: HEIGHT - 2, mat: 'wood', grain: 0.3 });
  m.add({ type: 'box', name: 'cap', x: -1.6, y: -1.6, z: HEIGHT - 1, w: 3.2, d: 3.2, h: 1, mat: 'metal' });
  m.add({ type: 'slab', name: 'ring', x: -1.4, y: 1.0, z: HEIGHT - 4, w: 2.8, d: 0.6, h: 0.8, mat: 'metal' });
  m.socket('top', { at: [0, 0, HEIGHT], forward: [0, 0, 1] });
  return m;
}

/** The post at the same scale for every variant (a taller one is drawn taller), the base low in the frame. */
function view(ctx) {
  const [w, h] = ctx.size;
  return { renderer: 'raster', view: ctx.brief.view, scale: (h * 0.7) / (2 * HEIGHT * 1.2) * (ctx.params.height ?? 1), at: [w / 2, Math.round(h * 0.9)], pivot: [0, 0, 0], smooth: 3 };
}

/** The 3D-mode scene alone: the model is built from it without drawing the sprite (A6). */
export function scene(ctx) {
  return model(ctx);
}

export function render(ctx) {
  return model(ctx).render(...ctx.size, { ...view(ctx), facing: ctx.facing });
}
