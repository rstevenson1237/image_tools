# Form primitives and attachments (December 2026, Phase 3)

Phase 3 of the December 2026 artgen design. In the megadungeon review, below-bar notes asked for form: silhouette
and bulk (35 of 100 notes), cloth (33), taper or join (28), neck (25), wing membrane (22). All three makers on the
form-limited assets said "could not do, form". These builders return scene specs (`Spec`), so they shade, outline,
lint and layer like any other shape.

## 1. Attachments: `ctx.lib.attach(kind, at, o)`

`kind` is `blade`, `staff`, `shield`, `pouch`, `quiver`, `plume`, `hat` or `head` (an extra head). `at` is an anchor
point, usually from the rig: `const a = rig.anchors(pose); s.add(ctx.lib.attach('blade', a.hand, { size, angle }))`.
The rig moves its anchors with the facing and the clip, so the object follows them with no extra code.

| Option | Meaning |
| --- | --- |
| `size` | The body's drawn height in px (default 30). Every dimension scales with it. |
| `angle` | Degrees, 0 = up, 90 = toward +x: a blade's or staff's direction, a quiver's lean. |
| `sx` | The facing's side, -1 or 1: where a shield, plume or snout points. |
| `behind` | Sets `z: -5`: behind the body (from the back, in the far hand). In a layered module that is below the body layer. |
| `mat`, `trim` | Materials. Defaults by kind (blade metal, staff wood with a glow orb, pouch leather…; trim `accent`). |

Each attachment is a named group with an underlay, so it may extend the outline and `min-feature` names it.

## 2. Form: `ctx.lib.form`

- **`{ type: 'smooth', r, shapes }`** (a scene spec type): the union of `shapes` with creases narrower than about
  `2r` px filled (a morphological closing, `Mask.close`), so a limb meets the torso and a neck the shoulders without a
  notch. Nothing far from a crease changes.
- **`loft(sections, { cx })`**: a body through width sections `{ y, w, cx? }`, top to bottom, with a smooth outline
  (Catmull-Rom). A torso is three or four sections: shoulders, chest, waist, hips.
- **`neck(top, base, { w, w1 })`**: a column from the head to the chest that widens into the chest (a smooth union of a
  tapered capsule and a shoulder ellipse).
- **`membrane(root, tips, { sag })`**: a wing web from the root through the bone tips; the trailing edge between
  neighbouring tips is pulled toward the root by `sag` (0 to 0.6) of their distance.
- **`cloth(a, b, length, { flare, sway, sag })`**: a panel hanging from two points (a cape from the shoulders, a
  tabard from the belt): `flare` widens the hem, `sway` moves it sideways (`Math.sin(2π·ctx.t)·k` animates it), `sag`
  curves it.
- **`head(preset, cx, top, h, { w, sx })`**: `round`, `long` (an egg with a narrow chin) or `beast` (a skull with a
  snout toward `sx`).

## 3. Not here

- The review's `formShadow` layer is the game repository's, not artgen's; the plugin has no such layer to rebuild.
- Templates that use them (0.15.0, a change of art): `iso/character-layered` holds its blade and staff with `attach`
  on the hand anchor; the iso and top-down flyers draw each wing as a `membrane` under two bone capsules; the iso and
  top-down quadrupeds join head and body with a `neck`. The other templates still hand-build their shapes.
- The design's quality test: on the form-limited assets (Eshkal, Old Mawkin, kobold, lizard), the new set should
  reach the shipped art's blind score at no more tokens. It needs maker runs and blind reviewers.

## 4. Tests

`artgen-core/src/form.test.ts`: `Mask.erode` and `close`, the smooth union, each form builder, the head presets,
every attachment kind, angle, scale and `behind`, and the `ctx.lib` bindings.
