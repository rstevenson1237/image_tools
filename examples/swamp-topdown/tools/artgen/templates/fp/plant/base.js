// {{ID}} base.v1 (r1) — template: a 3D-mode plant (A4c, docs/BREADTH3D.md §4.6), a static mesh with a wind weight on
// every vertex. The brief's `plant.form` picks the family: `tree` (a trunk of tapering capsules, branches and leaf
// clusters as noisy ellipsoids), `bush` (leaf clusters only), `grass` (a clump of blades) or `rock` (a noisy stone, no
// wind). Leaves are solid geometry, so the model keeps one opaque material and the pixel-art look. Each part's `sway`
// is its stiffness (trunk 0.2, branches 0.6, leaves 1): `artgen mesh` writes the weight per vertex as `_SWAY` (its
// height above the ground as a share of the plant's, times the stiffness), and the game's vertex shader adds the wind
// (three.js reads it as `_sway`). artgen does not animate plants. The shape's parameters (trunk height, lean, branches,
// crown size, turn) are declared, so a brief's `vary` gives a forest of different trees from one recipe. The model is
// HEIGHT units tall at the defaults and the brief's `height` metres (default by form). Model frame: x right, y toward
// the viewer, z up; the origin is the root on the ground.
export const meta = { brief: '{{ID}}', pass: 'r1', notes: 'template 3D plant: tree, bush, grass or rock, with sway weights', mirror: false };

export const params = {
  trunk: { type: 'range', min: 0.92, max: 1.08, default: 1 },
  lean: { type: 'range', min: -10, max: 10, default: 0 },
  branches: { type: 'range', min: 2, max: 5, step: 1, default: 3 },
  crown: { type: 'range', min: 0.9, max: 1.1, default: 1 },
  turn: { type: 'range', min: 0, max: 360, default: 0 },
};

/** Model units at the defaults; and each form's height in metres when the brief gives none. */
const HEIGHT = 12, METRES = { tree: 4, bush: 1, grass: 0.4, rock: 0.8 };
const RAD = Math.PI / 180;

/** A smooth noise in [-1, 1] from a position and a seed (a few crossed sines). */
const noise = (x, y, z, s) => (Math.sin(x * 1.7 + s) * Math.cos(y * 1.3 + 2 * s) + Math.sin(z * 1.9 + 3 * s) * Math.cos((x + y) * 1.1 + s)) / 2;

/** A leaf cluster or a stone: an ellipsoid with a noisy surface, as a distance function in a box. */
function lumpy(name, c, r, bump, seed, extra) {
  const [cx, cy, cz] = c, [rx, ry, rz] = r, pad = bump + 0.5;
  return {
    type: 'sdf', name, bbox: [cx - rx - pad, cy - ry - pad, cz - rz - pad, cx + rx + pad, cy + ry + pad, cz + rz + pad], shade: 'toon', ...extra,
    fn: (x, y, z) => {
      const qx = (x - cx) / rx, qy = (y - cy) / ry, qz = (z - cz) / rz, k = Math.hypot(qx, qy, qz);
      return (k - 1) * Math.min(rx, ry, rz) - bump * noise(x, y, z, seed);
    },
  };
}

function model(ctx) {
  const form = ctx.brief.plant?.form ?? 'tree', p = ctx.params, unit = (ctx.brief.height ?? METRES[form]) / HEIGHT;
  const m = ctx.lib.t2.scene3d({ k: 2, unit });
  if (form === 'rock') {
    m.add(lumpy('rock', [0, 0, 5.6], [7 * p.crown, 6 * p.crown, 5.6 * p.trunk], 0.8, p.turn, { mat: 'stone' }));
    return m;
  }
  if (form === 'grass') {
    // blades round the root, leaning out; stiff at the root (the weight rises with height)
    const n = 5 + p.branches * 2;
    for (let i = 0; i < n; i++) {
      const a = (p.turn + (i * 360) / n) * RAD, out = 2 + (i % 3), tall = HEIGHT * p.trunk * (0.7 + 0.3 * ((i * 7) % 5) / 4);
      const base = [Math.cos(a) * 0.8, Math.sin(a) * 0.8, 0], tip = [Math.cos(a) * out, Math.sin(a) * out, tall];
      m.add({ type: 'capsule', name: 'blade', a: base, b: [(base[0] + tip[0]) / 2, (base[1] + tip[1]) / 2, tall / 2], r: 0.55, mat: 'grass', sway: 1, shade: 'toon' });
      m.add({ type: 'capsule', name: 'blade', a: [(base[0] + tip[0]) / 2, (base[1] + tip[1]) / 2, tall / 2], b: tip, r: 0.4, mat: 'grass', sway: 1, shade: 'toon' });
    }
    return m;
  }
  if (form === 'bush') {
    const n = 2 + p.branches;
    m.add(lumpy('leaves', [0, 0, 6.2 * p.trunk], [5 * p.crown, 5 * p.crown, 5.2 * p.trunk], 0.7, p.turn, { mat: 'grass', sway: 1 }));
    for (let i = 0; i < n; i++) {
      const a = (p.turn + (i * 360) / n) * RAD;
      m.add(lumpy('leaves', [Math.cos(a) * 4.5 * p.crown, Math.sin(a) * 4.5 * p.crown, 4], [3.2 * p.crown, 3.2 * p.crown, 3.5], 0.6, p.turn + i, { mat: 'grass', sway: 1 }));
    }
    return m;
  }
  // a tree: the trunk in three tapering pieces, leaning; branches from its upper half; a leaf cluster on each and on top
  const T = 7 * p.trunk, lean = p.lean * RAD, at = h => [Math.sin(lean) * h, 0, Math.cos(lean) * h];
  const radii = [0.9, 0.7, 0.5];
  for (let i = 0; i < 3; i++) m.add({ type: 'capsule', name: 'trunk', a: at((T * i) / 3), b: at((T * (i + 1)) / 3), r: radii[i], mat: 'wood', sway: 0.2, shade: 'toon' });
  const crown = 3 * p.crown, nb = Math.round(p.branches);
  m.add(lumpy('leaves', at(T + crown * 0.5), [crown * 1.25, crown * 1.25, crown * 0.8], 0.7, p.turn, { mat: 'grass', sway: 1 }));
  for (let i = 0; i < nb; i++) {
    const a = (p.turn + (i * 360) / nb) * RAD, h = T * (0.6 + 0.25 * (i % 2)), root = at(h), reach = 3.8 * p.crown;
    const end = [root[0] + Math.cos(a) * reach, root[1] + Math.sin(a) * reach, root[2] + 2];
    m.add({ type: 'capsule', name: 'branch', a: root, b: end, r: 0.45, mat: 'wood', sway: 0.6, shade: 'toon' });
    m.add(lumpy('leaves', end, [crown * 0.7, crown * 0.7, crown * 0.55], 0.5, p.turn + i, { mat: 'grass', sway: 1 }));
  }
  return m;
}

/** The plant inside the frame: as tall as the frame allows at its real height, root low in the frame. */
function view(ctx) {
  const [w, h] = ctx.size, form = ctx.brief.plant?.form ?? 'tree', real = ((ctx.brief.height ?? METRES[form]) * ctx.lib.pxPerMetre) / (2 * HEIGHT);
  return { renderer: 'raster', view: ctx.brief.view, scale: Math.min(real, (h * 0.8) / (2 * HEIGHT * 1.3), w / (2 * 22)), at: [w / 2, Math.round(h * 0.88)], pivot: [0, 0, 0], smooth: 3 };
}

/** The 3D-mode scene alone: `artgen mesh` and the generation library build the model from it without drawing the sprite. */
export function scene(ctx) {
  return model(ctx);
}

export function render(ctx) {
  return model(ctx).render(...ctx.size, { ...view(ctx), facing: ctx.facing });
}
