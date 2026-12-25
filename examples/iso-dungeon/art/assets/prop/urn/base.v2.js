// urn base.v2 (r2) — v1 larger in its frame, with a narrow neck under a wide lid, a knob that shows, a straighter foot that
// takes the light, and the band above the shoulder (review: v1 read as a helmet). v1: a burial urn turned on a wheel: one radial profile (foot, belly, shoulder, neck, lip) as an sdf, with
// a painted band and a lid. Its parameters vary the shape inside the same frame, so every variant fits: the foot and
// the height stay, and the belly, the shoulder, the neck, the clay, the band and the lid change.
export const meta = { brief: 'urn', pass: 'r2', notes: 'radial profile sdf, slab band', mirror: false };

export const params = {
  belly: { type: 'range', min: 0.94, max: 1.08, default: 1 },
  shoulder: { type: 'range', min: 4.6, max: 6.4, default: 5.6 },
  neck: { type: 'range', min: 0.32, max: 0.42, default: 0.36 },
  clay: { type: 'swap', options: ['stone', 'leather', 'wood'], default: 'stone' },
  band: { type: 'choice', options: ['one', 'two', 'none'], default: 'one' },
  lid: { type: 'toggle', default: true },
};

/** Voxels per model unit (finer than a pixel, so the round sides stay round), and metres per unit: it stands 1.3 m tall. */
const K = 3, UNIT = 0.08;

function model(ctx) {
  const P = ctx.params, m = ctx.lib.t2.scene3d({ k: K, unit: UNIT }), R = 5 * P.belly, N = 5 * P.neck;
  // an open urn has a taller neck, so with or without its lid it stands about as tall (its collision holds for every variant)
  const H = P.lid ? 13.5 : 14.8;
  // the profile, foot to lip: [height, radius], joined by smooth steps
  const line = [[0, 3.6], [1.6, 3.1], [P.shoulder, R], [P.shoulder + 1.5, R * 0.94], [P.shoulder + 4, N], [H - 0.8, N], [H, N + 0.8]];
  const radius = z => {
    const i = Math.max(0, line.findIndex(([h], j) => j === line.length - 1 || z < line[j + 1][0])), [z0, r0] = line[i], [z1, r1] = line[Math.min(i + 1, line.length - 1)];
    const t = z1 > z0 ? Math.min(1, Math.max(0, (z - z0) / (z1 - z0))) : 0;
    return r0 + (r1 - r0) * t * t * (3 - 2 * t);
  };
  m.add({ type: 'sdf', name: 'urn', mat: P.clay, shade: 'toon', bbox: [-6, -6, 0, 6, 6, H], fn: (x, y, z) => { const a = Math.hypot(x, y), body = (a - radius(z)) * 0.7; return P.lid ? body : Math.max(body, Math.min(N - 0.4 - a, z - H + 1.2)); } });
  for (const z of P.band === 'two' ? [P.shoulder - 1.5, P.shoulder + 1.5] : P.band === 'one' ? [P.shoulder + 1] : []) m.add({ type: 'slab', name: 'band', x: -6, y: -6, z, w: 12, d: 12, h: 1, mat: 'accent' });
  if (P.lid) {
    m.add({ type: 'sdf', name: 'lid', mat: P.clay, shade: 'toon', bbox: [-6, -6, H, 6, 6, H + 1.7], fn: (x, y, z) => Math.hypot(x, y, (z - H) * 1.9) - N - 1.4 });
    m.add({ type: 'ellipsoid', name: 'knob', cx: 0, cy: 0, cz: H + 2.2, rx: 0.9, mat: P.clay, shade: 'toon' });
  }
  return m;
}

/** The 3D-mode scene alone: `artgen mesh` and the generation library build the model from it without drawing the sprite. */
export function scene(ctx) {
  return model(ctx);
}

export function render(ctx) {
  const [w, h] = ctx.size;
  // drawn by the raster renderer: 1.7 px a unit, standing on the tile's centre
  return model(ctx).render(w, h, { renderer: 'raster', view: 'iso', scale: 1.7 / K, at: [w / 2, h - 6], pivot: [0, 0, 0] });
}
