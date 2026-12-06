// {{ID}} base.v1 (r1) — template: a 3D-mode prop (A4c, docs/BREADTH3D.md §4.8), a barrel. Built once in 3D, it draws in
// the brief's own view at the brief's `height` (default 0.9 m), and `artgen mesh` writes <id>.mesh.glb from the same
// scene. The spec fields a prop uses:
//   mat     the material (a direction ramp or name), inherited by a group's children
//   grain   share of texels (0–1) the mesh's grain noise moves one ramp step: wood and stone read as pixel art
//   rough, metal   the mesh's roughness and metal (0–1) in place of the material's
//   sway    wind stiffness 0–1 (a hanging sign, a banner): the mesh gets a `_SWAY` weight per vertex (see fp/plant)
//   bone    the joint a part moves with, in an articulated prop: a chest with a lid, a lever or a cupboard declares its
//           joints with `ctx.lib.rigs.parts3d` (the lid a `hinge` with limits, an `open` state's clip turning it), builds
//           the scene with `ctx.lib.t2.scene3d({ k, parts: pose })` in the bind pose and moves each part with
//           `pose.move(spec, k)`; `artgen mesh` then writes <id>.parts.glb, a node per joint (see fp/vehicle)
// Model frame: x right, y toward the viewer, z up; the origin is the middle of the base on the ground.
export const meta = { brief: '{{ID}}', pass: 'r1', notes: 'template 3D prop: a barrel (staves, hoops, lid)', mirror: false };

/** Model units tall; the scene's `unit` makes that the brief's height in metres. */
const HEIGHT = 12, K = 2;

/** A barrel's staves: a cylinder bulging to `bulge` at mid-height, as a distance function in a box. */
function staves(r, h, bulge) {
  const R = r + bulge;
  return {
    type: 'sdf', name: 'staves', mat: 'wood', grain: 0.3, shade: 'toon', bbox: [-R, -R, 0, R, R, h],
    fn: (x, y, z) => {
      const u = Math.max(0, Math.min(1, z / h)), rr = r + bulge * Math.sin(Math.PI * u);
      return Math.max(Math.hypot(x, y) - rr, -z, z - h);
    },
  };
}

function model(ctx) {
  const m = ctx.lib.t2.scene3d({ k: K, unit: (ctx.brief.height ?? 0.9) / HEIGHT }), r = 4, bulge = 0.8;
  m.add(staves(r, HEIGHT, bulge));
  // iron hoops near the ends and either side of the middle (they paint the staves; a slab only recolours)
  for (const z of [1, 3.6, HEIGHT - 4.6, HEIGHT - 2]) m.add({ type: 'slab', name: 'hoop', x: -r - bulge - 0.5, y: -r - bulge - 0.5, z, w: 2 * (r + bulge + 0.5), d: 2 * (r + bulge + 0.5), h: 0.8, mat: 'metal' });
  // the lid, a little sunk, and its bung
  m.add({ type: 'slab', name: 'lid', x: -r, y: -r, z: HEIGHT - 0.5, w: 2 * r, d: 2 * r, h: 0.5, mat: 'leather' });
  m.add({ type: 'slab', name: 'bung', x: 1, y: -0.5, z: HEIGHT - 0.5, w: 1, d: 1, h: 0.5, mat: 'metal' });
  return m;
}

/** The prop at its real height when it fits the frame, else as large as fits; the base low in the frame. */
function view(ctx) {
  const [w, h] = ctx.size, real = ((ctx.brief.height ?? 0.9) * ctx.lib.pxPerMetre) / (2 * HEIGHT);
  return { renderer: 'raster', view: ctx.brief.view, scale: Math.min(real, (h * 0.75) / (2 * HEIGHT * 1.2), w / (2 * 14)), at: [w / 2, Math.round(h * 0.85)], pivot: [0, 0, 0], smooth: 3 };
}

/** The 3D-mode scene alone: `artgen mesh` and the generation library build the model from it without drawing the sprite. */
export function scene(ctx) {
  return model(ctx);
}

export function render(ctx) {
  return model(ctx).render(...ctx.size, { ...view(ctx), facing: ctx.facing });
}
