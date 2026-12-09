# Layered asset modules and size tiers (December 2026, Phase 2)

Phase 2 of the December 2026 artgen design (from the megadungeon critical review). An asset version can be a
**layered module**: named layers the engine composes in a fixed order, so a revision changes one layer and feedback
can name the layer it is about. Small sprites leave out the layers that do not read at their size.

## 1. The module

```js
export const layout = ctx => ({ … });   // optional: geometry shared by the layers and anchors()
export const layers = {
  body(ctx, s, L) { s.add(…) },          // the blockout: torso, limbs, the head's mass
  clothing(ctx, s, L) { … },             // what it wears: coat, belt, hood, armour shapes
  gear(ctx, s, L) { … },                 // held and carried objects
  face(ctx, s, L) { … },                 // eyes, mouth, hair detail — above 40 px only
  decoration(ctx, s, L) { … },           // trim, buckles, marks — above 40 px only
  colour: (ctx, p, L) => p.add('materialNoise', { … }),   // the proc chain: tone, reshade, noise, decals
  outline: (ctx, p, L) => p,
  lighting: (ctx, p, L) => p.add('groundShadow', {}),
};
export const anchors = ctx => { const L = layout(ctx); … };
```

- A module exports `render` or `layers`, not both (with both, `render` wins and `layers` is ignored). An unknown layer
  name is an error.
- The five **shape layers** add specs to one scene. Layer *i* (body 0 … decoration 4) adds `z = i + (spec.z ?? 0)`, so
  each layer draws above the earlier ones and a spec can still move: `z: -3` from gear puts a blade behind the body,
  `z: 1.5` in body puts the near arms above the clothing.
- The three **finish layers** take the proc chain (`ctx.lib.proc(scene)`) and return it. The direction's outer line is
  drawn by the scene as before; `outline` is for extra line work.
- `iso/character-layered/` is the iso walker written this way. A brief gets it with `layered: true`
  (`brief add --layered`). Other kinds and views have no layered template yet: write `export const layers` by hand.

## 2. Layer-scoped revisions

- `artgen feedback <id> --route base --layer gear --note "a shorter blade"` records `layer: gear` on the feedback. The
  step that writes the base it opens says "change only `layers.gear` and copy every other layer and the layout".
- `review` of a layered base lists the layers that drew, the ones the size tier skipped, and the layers that changed
  since the previous base (`changedLayers`, by source text; `layout` counts as one). The review ledger entry keeps
  `layersChanged`. When the feedback named a layer and the version changes others too, the review warns.

## 3. Size tiers and the min-feature check

- Sprites whose larger side is **40 px or less skip the face and decoration layers** (in the review, eyes, mouths and
  specular were "same" in 24 of 30 pairs at 16 to 40 px). A brief's `detailLayers: true | false` overrides it. When the
  face layer is skipped, its anchors (`eye`, `eye2`, `mouth`) are dropped from the cell too, so the character finish
  has nowhere to paint the face back (`tierAnchors`).
- **`min-feature`** (a conformance check, flag only): named scene shapes thinner than the direction's
  `detail.minFeaturePx` at 1x, measured on their mask before occlusion. Until now the value was only printed on the
  direction sheet. Unnamed shapes are not measured; a shape counts once by name, at its thinnest copy.

## 4. Tests

`artgen-core/src/layers.test.ts` (order, z, the tier, errors, `changedLayers`, `min-feature`), `pipeline.test.ts`
(the scoped step) and `artgen-cli/src/layers.test.ts` (the template, review, `feedback --layer`, the warning).

## 5. Not done

- The design's quality test: on six assets, a layered revision should score no lower than a whole-file revision and
  cost no more. It needs maker runs and blind reviewers, not code.
- Layered templates for the other kinds and views. (`iso/character-layered`'s gear layer uses `ctx.lib.attach`.)
- The 40 px line comes from five small sprites and one boss; it may move.
