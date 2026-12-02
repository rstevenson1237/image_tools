// finish.v2 — hand edit imported from ../../../refs/sunk-crate-edited.png (artgen import-edit, SPEC §6.6):
// 6 pixels in 1 cells, as colour tokens so the edit survives a restyle. Replays finish.v1 first.
// finish.v1, folded in by artgen export --recipes (it was imported as prev)
const prev = (() => {
// finish.v1 (f) on base.v3 — a lit edge where the lid meets the front face (they merged), clean plank orphans.
const base = 'base.v3';
const meta = { notes: 'lid front edge, orphans' };

function finish(g, ctx) {
  const { px } = ctx.lib, X = v => Math.round((v * g.w) / 32), y = Math.round((13 * g.h) / 32) - 1;
  px.fix.orphans(g, { ramps: ['wood', 'leather'] });
  px.line(g, [X(6) + 1, y], [X(26) - 2, y], 'wood.0');
  return g;
}

return { base, meta, finish };
})();
export const base = 'base.v3';
export const meta = { notes: 'hand edit (import-edit)' };

const EDITS = {
  'idle/s/0': [[16,10,"metal.0"],[16,12,"metal.0"],[16,14,"metal.0"],[6,16,"grass.0"],[5,17,"grass.0"],[6,17,"grass.0"]],
};

export function finish(g, ctx) {
  g = prev.finish(g, ctx) ?? g;
  for (const [x, y, t] of EDITS[`${ctx.state}/${ctx.facing}/${ctx.frame}`] ?? []) {
    if (t === null) g.clear(x, y); else ctx.lib.px.set(g, [x, y], t);
  }
  return g;
}
