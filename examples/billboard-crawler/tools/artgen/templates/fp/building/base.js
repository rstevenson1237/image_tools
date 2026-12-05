// {{ID}} base.v1 (r1) — template: a 3D-mode building (A4c, docs/BREADTH3D.md §4.5), a static mesh. The brief's `building`
// block gives its `footprint` in grid cells and the `cell` in metres (default 2): the model fills `footprint × cell`
// metres exactly (the scene's `unit` fixes the metres per model unit), so a game's placement grid and the model agree.
// `storeys` (1 to 3), `roof` (gable, hip, flat or dome) and `door` (the side it is on: n, e, s or w) shape it. The
// parameter `stage` draws it as a building `site`, its timber `frame`, `done` (the default) or a `ruin`: a brief allows
// them with `vary: { variants: 1, open: { stage: [site, frame, done, ruin] } }`, and a game asks for each stage as its own
// request (`params: { stage: 'frame' }`). Everything stays inside the footprint: the eaves end flush with it and the
// walls stand half a unit in. Model frame: x right (east), y toward the viewer (south), z up; the origin is the
// footprint's centre on the ground.
export const meta = { brief: '{{ID}}', pass: 'r1', notes: 'template 3D building: footprint in cells, storeys, roof, door, build stages', mirror: false };

/** The build stage (a fixed parameter a game may set: `vary.open.stage`). */
export const params = { stage: 'done' };

/** Model units per grid cell, and voxels per unit. */
const U = 4, K = 2;

function plan(ctx) {
  const b = ctx.brief.building ?? {}, [fw, fd] = b.footprint ?? [3, 2], cell = b.cell ?? 2, storeys = b.storeys ?? 1;
  const W = fw * U, D = fd * U, S = 1.5 * U, wallTop = 0.5 + storeys * S, roof = b.roof ?? 'gable', rise = roof === 'flat' ? 0.6 : roof === 'dome' ? Math.min(W, D) / 3 : 0.35 * Math.min(W, D);
  return { W, D, S, storeys, wallTop, roof, rise, door: b.door ?? 's', cell, unit: cell / U, stage: ctx.params.stage ?? 'done' };
}

/** A whole number from a cell's coordinates, for the ruin's broken wall tops. */
const hash = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** The roof over the walls as a distance function: it fills the footprint at the eaves and rises `rise` to the top. */
function roofSpec(p, z0) {
  const { W, D, roof, rise } = p, hx = W / 2, hy = D / 2, along = W >= D;
  if (roof === 'flat') return { type: 'group', name: 'roof', children: [
    { type: 'box', x: -hx, y: -hy, z: z0, w: W, d: D, h: rise, mat: 'stone' },
    // a parapet round the edge
    ...[[-hx, -hy, W, 0.6], [-hx, hy - 0.6, W, 0.6]].map(([x, y, w, d]) => ({ type: 'box', x, y, z: z0 + rise, w, d, h: 0.8, mat: 'stone' })),
    ...[[-hx, -hy + 0.6, 0.6, D - 1.2], [hx - 0.6, -hy + 0.6, 0.6, D - 1.2]].map(([x, y, w, d]) => ({ type: 'box', x, y, z: z0 + rise, w, d, h: 0.8, mat: 'stone' })),
  ] };
  if (roof === 'dome') return { type: 'ellipsoid', name: 'roof', cx: 0, cy: 0, cz: z0, rx: hx - 0.5, ry: hy - 0.5, rz: rise, mat: 'stone', shade: 'toon' };
  // gable: the ridge along the longer side; hip: sloped on all four sides
  return { type: 'sdf', name: 'roof', mat: 'stone', bbox: [-hx, -hy, z0, hx, hy, z0 + rise], fn: (x, y, z) => {
    const ax = Math.abs(x) / hx, ay = Math.abs(y) / hy, slope = roof === 'hip' ? Math.max(ax, ay) : along ? ay : ax;
    const top = z0 + rise * (1 - slope), inside = Math.max(Math.abs(x) - hx, Math.abs(y) - hy, z0 - z);
    return Math.max(inside, (z - top) * 0.7);
  } };
}

/** Where the door is, as a point on the wall's outer face and the direction along the wall. */
function doorAt(p) {
  const e = 0.5, hx = p.W / 2 - e, hy = p.D / 2 - e;
  return { s: { x: 0, y: hy, along: 'x' }, n: { x: 0, y: -hy, along: 'x' }, e: { x: hx, y: 0, along: 'y' }, w: { x: -hx, y: 0, along: 'y' } }[p.door];
}

function model(ctx) {
  const p = plan(ctx), m = ctx.lib.t2.scene3d({ k: K, unit: p.unit }), { W, D, S, storeys, wallTop } = p, e = 0.5, hx = W / 2, hy = D / 2;
  // the footing fills the footprint at every stage
  m.add({ type: 'box', name: 'footing', x: -hx, y: -hy, z: 0, w: W, d: D, h: 0.5, mat: 'stone' });
  // sockets (A5), the same at every stage: the entrance on the ground at the door's side of the footprint, facing out; the
  // rally point a cell further out; the roof's top (a flag, smoke, a health bar)
  const out = { s: [0, 1], n: [0, -1], e: [1, 0], w: [-1, 0] }[p.door], edge = out[0] ? hx : hy;
  m.socket('entrance', { at: [out[0] * edge, out[1] * edge, 0], forward: [out[0], out[1], 0] });
  m.socket('rally', { at: [out[0] * (edge + U), out[1] * (edge + U), 0], forward: [out[0], out[1], 0] });
  m.socket('roof', { at: [0, 0, wallTop + p.rise], forward: [0, 0, 1] });
  if (p.stage === 'site') {
    // a cleared site: the footing, stakes at the corners and a stack of timber
    for (const [x, y] of [[-hx + 0.6, -hy + 0.6], [hx - 0.6, -hy + 0.6], [-hx + 0.6, hy - 0.6], [hx - 0.6, hy - 0.6]]) m.add({ type: 'box', name: 'stake', x: x - 0.3, y: y - 0.3, z: 0.5, w: 0.6, d: 0.6, h: 1.5, mat: 'wood' });
    for (let i = 0; i < 3; i++) m.add({ type: 'box', name: 'timber', x: -hx / 2, y: -0.6 + i * 0.05, z: 0.5 + i * 0.6, w: hx, d: 1.2, h: 0.6, mat: 'wood' });
    return { m, p };
  }
  if (p.stage === 'frame') {
    // the timber frame: posts at the corners and along the walls, a beam round each storey, the ridge beam
    const xs = [-hx + e, ...Array.from({ length: Math.max(0, Math.round(W / U) - 1) }, (_, i) => -hx + (i + 1) * U), hx - e];
    const ys = [-hy + e, ...Array.from({ length: Math.max(0, Math.round(D / U) - 1) }, (_, i) => -hy + (i + 1) * U), hy - e];
    const posts = new Set();
    for (const x of xs) for (const y of [ys[0], ys[ys.length - 1]]) posts.add(`${x},${y}`);
    for (const y of ys) for (const x of [xs[0], xs[xs.length - 1]]) posts.add(`${x},${y}`);
    for (const k of posts) { const [x, y] = k.split(',').map(Number); m.add({ type: 'box', name: 'post', x: x - 0.4, y: y - 0.4, z: 0.5, w: 0.8, d: 0.8, h: wallTop - 0.5, mat: 'wood' }); }
    for (let s = 1; s <= storeys; s++) {
      const z = 0.5 + s * S - 0.6;
      m.add({ type: 'box', name: 'beam', x: -hx + e - 0.4, y: -hy + e - 0.4, z, w: W - 2 * e + 0.8, d: 0.8, h: 0.6, mat: 'wood' });
      m.add({ type: 'box', name: 'beam', x: -hx + e - 0.4, y: hy - e - 0.4, z, w: W - 2 * e + 0.8, d: 0.8, h: 0.6, mat: 'wood' });
      m.add({ type: 'box', name: 'beam', x: -hx + e - 0.4, y: -hy + e, z, w: 0.8, d: D - 2 * e, h: 0.6, mat: 'wood' });
      m.add({ type: 'box', name: 'beam', x: hx - e - 0.4, y: -hy + e, z, w: 0.8, d: D - 2 * e, h: 0.6, mat: 'wood' });
    }
    return { m, p };
  }
  const ruin = p.stage === 'ruin';
  // the walls: stone below, timber above; a ruin's are broken off at uneven heights and it has no roof
  const wallBox = [-hx + e, -hy + e, 0.5, hx - e, hy - e, wallTop];
  if (ruin) {
    m.add({ type: 'sdf', name: 'walls', mat: 'stone', bbox: wallBox, fn: (x, y, z) => {
      const shell = Math.max(Math.abs(x) - (hx - e), Math.abs(y) - (hy - e), 0.5 - z), hollow = Math.max(Math.abs(x) - (hx - e - 1), Math.abs(y) - (hy - e - 1));
      const top = 0.5 + S * (0.35 + 0.5 * hash(Math.floor((x + hx) / 1.5), Math.floor((y + hy) / 1.5)));
      return Math.max(shell, -hollow, z - top);
    } });
    // fallen stone, inside the footprint and on the footing
    for (const [x, y, r] of [[-hx / 2, hy - e - 1.5, 1.2], [hx / 2, -hy / 3, 1]]) m.add({ type: 'ellipsoid', name: 'rubble', cx: x, cy: y, cz: 0.5, rx: Math.min(r * 1.4, hx / 2 - 0.2), ry: r, rz: Math.min(r * 0.6, 0.5), mat: 'stone', shade: 'toon' });
    return { m, p };
  }
  m.add({ type: 'box', name: 'walls', x: wallBox[0], y: wallBox[1], z: 0.5, w: W - 2 * e, d: D - 2 * e, h: S, mat: 'stone' });
  if (storeys > 1) m.add({ type: 'box', name: 'upper', x: wallBox[0], y: wallBox[1], z: 0.5 + S, w: W - 2 * e, d: D - 2 * e, h: wallTop - 0.5 - S, mat: 'wood' });
  for (let s = 1; s < storeys; s++) m.add({ type: 'slab', name: 'band', x: -hx, y: -hy, z: 0.5 + s * S - 0.3, w: W, d: D, h: 0.6, mat: 'leather' });
  // the door, and a window each storey on every wall between the corners
  const d = doorAt(p), dw = 1.6, dh = 2.6;
  m.add({ type: 'slab', name: 'door', x: d.along === 'x' ? d.x - dw / 2 : d.x - 0.5, y: d.along === 'x' ? d.y - 0.5 : d.y - dw / 2, z: 0.5, w: d.along === 'x' ? dw : 1, d: d.along === 'x' ? 1 : dw, h: dh, mat: 'leather' });
  for (let s = 0; s < storeys; s++) {
    const z = 0.5 + s * S + S * 0.45;
    for (let i = 0; i < Math.round(W / U); i++) {
      const x = -hx + (i + 0.5) * U;
      for (const y of [-hy + e, hy - e]) if (!(s === 0 && d.along === 'x' && Math.abs(y - d.y) < 0.1 && Math.abs(x - d.x) < U / 2)) m.add({ type: 'slab', name: 'window', x: x - 0.6, y: y - 0.5, z, w: 1.2, d: 1, h: 1.2, mat: 'accent' });
    }
    for (let i = 0; i < Math.round(D / U); i++) {
      const y = -hy + (i + 0.5) * U;
      for (const x of [-hx + e, hx - e]) if (!(s === 0 && d.along === 'y' && Math.abs(x - d.x) < 0.1 && Math.abs(y - d.y) < U / 2)) m.add({ type: 'slab', name: 'window', x: x - 0.5, y: y - 0.6, z, w: 1, d: 1.2, h: 1.2, mat: 'accent' });
    }
  }
  m.add(roofSpec(p, wallTop));
  return { m, p };
}

/** The whole building inside the frame, the footprint's centre low in it. */
function view(ctx, p) {
  const [w, h] = ctx.size, reach = Math.max(p.W, p.D, p.wallTop + p.rise);
  return { renderer: 'raster', view: ctx.brief.view, scale: Math.min(w, h) / (2 * 1.7 * reach), at: [w / 2, Math.round(h * 0.7)], pivot: [0, 0, 0], shadowShape: 'footprint' };
}

/** The 3D-mode scene alone: `artgen mesh` and the generation library build the model from it without drawing the sprite. */
export function scene(ctx) {
  return model(ctx).m;
}

export function render(ctx) {
  const { m, p } = model(ctx);
  return m.render(...ctx.size, { ...view(ctx, p), facing: ctx.facing });
}
