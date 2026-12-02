// finish.v2 — hand edit imported from ../../../refs/wheelchair-edited.png (artgen import-edit, SPEC §6.6):
// 3 pixels in 1 cells, as colour tokens so the edit survives a restyle. Replays finish.v1 first.
// finish.v1, folded in by artgen export --recipes (it was imported as prev)
const prev = (() => {
// finish.v1 (f) on base.v3 — a lit arc on the tyre's upper-left (moonlight) and the hub glint.
const base = 'base.v3';
const meta = { notes: 'tyre rim light' };

function finish(g, ctx) {
  const { px } = ctx.lib, X = v => Math.round((v * g.w) / 32), Y = v => Math.round((v * g.h) / 32);
  px.light.rim(g, { ramps: ['metal'], region: [X(4), Y(14), X(9), Y(9)] });
  px.set(g, [X(12), Y(22)], 'metal.0');
  return g;
}

return { base, meta, finish };
})();
export const base = 'base.v3';
export const meta = { notes: 'hand edit (import-edit)' };

const EDITS = {
  'idle/s/0': [[7,7,"wood.2"],[25,26,"accent.2"],[26,26,"accent.2"]],
};

export function finish(g, ctx) {
  g = prev.finish(g, ctx) ?? g;
  for (const [x, y, t] of EDITS[`${ctx.state}/${ctx.facing}/${ctx.frame}`] ?? []) {
    if (t === null) g.clear(x, y); else ctx.lib.px.set(g, [x, y], t);
  }
  return g;
}
