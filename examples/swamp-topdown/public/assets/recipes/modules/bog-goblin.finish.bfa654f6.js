// finish.v2 (f2) on base.v3 — user feedback (pixels): the rust was a square patch. Replays finish.v1, then breaks the
// patch into a ragged edge: alternate rust pixels go back to steel, and rust creeps along the blade's lower edge.
// finish.v1, folded in by artgen export --recipes (it was imported as prev)
const prev = (() => {
// finish.v1 (f) on base.v3 — clean the speckle the torso noise leaves on the skin, keep the eye pixels, a glint on
// the cleaver's top corner and a lit edge on the ears.
const base = 'base.v3';
const meta = { notes: 'skin orphans, cleaver glint, ear rim' };

function finish(g, ctx) {
  const { px } = ctx.lib, eye = px.color('accent.0');
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.get(x, y) === eye) ctx.protect([x, y]);
  px.fix.orphans(g, { ramps: ['cloth'] });
  px.fix.jaggies(g, { ramps: ['cloth'] });
  const [w, h] = [g.w, g.h];
  px.fx.glint(g, [Math.round(w / 2 - (w * 11.5) / 32), Math.round(h * 0.77 - (w * 8) / 32)], 'metal.0');
  return g;
}

return { base, meta, finish };
})();
export const base = 'base.v3';
export const meta = { notes: 'finish.v1 + ragged rust (user feedback)' };

export function finish(g, ctx) {
  g = prev.finish(g, ctx) ?? g;
  const { px } = ctx.lib, rust = px.color('accent.2'), steel = [px.color('metal.0'), px.color('metal.1'), px.color('metal.2')];
  const sets = [];
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const c = g.get(x, y);
    if (c === rust && (x + y) % 2 === 0) sets.push([x, y, 'metal.1']);
    // steel pixel sitting on the blade's edge (non-steel below): rust it every other pixel
    if (steel.includes(c) && !steel.includes(g.get(x, y + 1)) && g.get(x, y + 1) !== rust && x % 2 === 1) sets.push([x, y, 'accent.2']);
  }
  for (const [x, y, t] of sets) px.set(g, [x, y], t);
  return g;
}
