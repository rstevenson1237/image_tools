// finish.v2 — hand edit imported from ../../../refs/skeleton-knight-edited.png (artgen import-edit, SPEC §6.6):
// 3 pixels in 1 cells, as colour tokens so the edit survives a restyle. Replays finish.v1 first.
// finish.v1, folded in by artgen export --recipes (it was imported as prev)
const prev = (() => {
// finish.v1 (f) on base.v2 — keep the eye glints, light the helm's lit edge, a glint on the sword tip (anchor).
const base = 'base.v2';
const meta = { notes: 'protect eyes, helm rim, blade glint' };

function finish(g, ctx) {
  const { px } = ctx.lib, red = px.color('accent.0');
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.get(x, y) === red) ctx.protect([x, y]);
  px.fix.orphans(g, { ramps: ['metal'] });
  px.light.rim(g, { ramps: ['metal'], region: [0, 0, g.w, Math.round(g.h * 0.3)] });
  px.fx.glint(g, ctx.at('blade'), 'metal.0');
  return g;
}

return { base, meta, finish };
})();
export const base = 'base.v2';
export const meta = { notes: 'hand edit (import-edit)' };

const EDITS = {
  'idle/s/0': [[12,3,"outline"],[13,3,"outline"],[5,12,"accent.1"]],
};

export function finish(g, ctx) {
  g = prev.finish(g, ctx) ?? g;
  for (const [x, y, t] of EDITS[`${ctx.state}/${ctx.facing}/${ctx.frame}`] ?? []) {
    if (t === null) g.clear(x, y); else ctx.lib.px.set(g, [x, y], t);
  }
  return g;
}
