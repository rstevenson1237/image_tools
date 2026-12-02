// finish.v2 (f2) on base.v3 — user feedback (pixels): the black wedges under the hands read as holes. Replays finish.v1,
// then turns interior outline pixels (ink with opaque pixels on all four sides, i.e. not the silhouette) into the
// coat's darkest grey, so the cuffs stay separated without punching holes in the coat.
// finish.v1, folded in by artgen export --recipes (it was imported as prev)
const prev = (() => {
// finish.v1 (f) on base.v3 — clean coat singles; knuckle line on each hand (one darker pixel row) so they read as hands.
const base = 'base.v3';
const meta = { notes: 'coat orphans, knuckles' };

function finish(g, ctx) {
  const { px } = ctx.lib, X = v => Math.round((v * g.w) / 32), neck = Math.round(g.h * 0.08 + X(9) + 1);
  px.fix.orphans(g, { ramps: ['metal'] });
  for (const k of [-1, 1]) px.line(g, [Math.round(g.w / 2 + k * X(4) - X(1.2)), neck + X(2)], [Math.round(g.w / 2 + k * X(4) + X(1.2)), neck + X(2)], 'skin.1');
  return g;
}

return { base, meta, finish };
})();
export const base = 'base.v3';
export const meta = { notes: 'finish.v1 + interior ink softened (user feedback)' };

export function finish(g, ctx) {
  g = prev.finish(g, ctx) ?? g;
  const { px } = ctx.lib, ink = px.color('outline'), sets = [];
  const top = Math.round(g.h * 0.4); // below the face: eyes and mouth keep their ink
  for (let y = top; y < g.h; y++) for (let x = 0; x < g.w; x++)
    if (g.get(x, y) === ink && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dy]) => g.alpha(x + dx, y + dy) === 255)) sets.push([x, y]);
  for (const p of sets) px.set(g, p, 'metal.2');
  return g;
}
