# artgen templates

Starting points for `artgen new` (asset sources) and the art-direction probe set (`artgen direction candidates`). Each
`<view>/<kind>/` holds `brief.json` (defaults) and `base.js` (copied as `base.v1.js`); `finish.js` is the
finishing-pass template (`artgen finish`); characters and creatures start from `finish-character.js` instead, which
paints the face (eyes, mouth, per-state expression) at the base's `eye`/`eye2`/`mouth` anchors after the clean-up ops. Templates only use role ramps (`skin`, `hair`, `cloth`, `leather`,
`metal`, `wood`, `stone`, `dirt`, `grass`, `accent`, `glow`) and draw in coordinates relative to `ctx.size`, so they
render under every generated direction at any size. Views without a template for a kind fall back to `topdown`.

`<view>/character-walk/` is the walker: facings s, se, e, ne, n (west ones are mirrored by the engine) and a walk
cycle over `ctx.t`, in `topdown/` and `iso/` (the iso one stands on a 2:1 ground shadow and is reviewed on the iso
floor). `artgen make` starts characters and creatures that have more than one facing or a walk animation from
it; other brief kinds without a template of their own borrow a related one (creature → character, tileset/texture →
tile, viewmodel/ui-icon → prop).

`iso/character-layered/` is the same walker as a layered module (docs/LAYERS.md): `export const layers` with body,
clothing, gear, face, decoration, colour and lighting, composed by the engine in that order, and `layout` shared with
`anchors`. A brief gets it with `layered: true` (`brief add --layered`); a revision can then change one layer
(`feedback --layer gear`). Sprites of 40 px or less skip the face and decoration layers.

The character and creature templates are built on the shared body rigs (`ctx.lib.rigs.body(plan, ctx, { height })`, from
`artgen-scene/src/anim/rigs.ts`: plans biped, quadruped (and `large`), flyer, serpent, turret). The rig owns the skeleton,
the clips (idle, walk, attack, hurt; flyers beat their wings in every state), foot IK and the facing's projection; a template
only draws primitives along its bones (`pose.start/end/at`) and must not change bone lengths between cells (the `rig-lengths`
stage check). They compute their geometry once in `layout(ctx)`, shared by `render` and `anchors`, so the
anchors land on the drawn pixels: `head`, `hand` (exported in `pack.json`, for effects and held props) and the face
anchors `eye`, `eye2`, `mouth` (only on facings where the face is visible).

Body rigs (`<view>/creature-<body>/`, topdown and iso) for shapes the humanoid walker doesn't cover. A brief picks one
with `body` (`brief add --body quadruped`): `quadruped` (wolf, rat, lizard, kobold on all fours), `serpent` (snake, eel,
naga tail), `flyer` (bat, wasp, bird; hovers over its ground shadow and beats its wings on every state) and `large`
(dragon, giant beast; brief it on a large frame with its real height). Each computes its geometry in `layout(ctx)`,
draws four facings and a walk, and exports `ground` (where it stands), `head` and the face anchors. Low bodies
(quadruped, serpent, flyer) are seen along their length, so the height check only flags them.

`fp/character-rigged/` is the rigged 3D figure (R7b, `docs/RIGS3D.md`): a 3D-mode biped built along the same rig in 3D
(`ctx.lib.rigs.body3d('biped', { height })`, every part with its `bone`, the pose passed to `ctx.lib.t2.scene3d({ k, pose })`).
It draws in the brief's own view at the brief's `height`, so it serves any view; briefs with `rigged: true` start from it,
and `artgen rig <id>` exports the skinned `.glb` with a clip per state.

`fp/creature-rigged-quadruped/`, `fp/creature-rigged-flyer/` and `fp/creature-rigged-serpent/` are the rigged 3D
creatures (A4b, `docs/BREADTH3D.md` §4.3): built like `character-rigged` along `body3d` of their plan, every part on a
bone. A brief with `rigged: true` and `body` quadruped, large (the quadruped template with the large proportions), flyer
or serpent starts from the matching one. The quadruped's body is an ellipsoid along the spine that ends at the hips and
shoulders, so its slim legs bend cleanly; the flyer's wings are membranes over the wing bones' capsules, as thick as
1.5 of the mesh's grid cells (`ctx.lib.meshCell`); the serpent is a capsule per segment, tapering to the tail.

`fp/vehicle/`, `fp/building/`, `fp/plant/` and `fp/prop/` are the 3D models of A4c (`docs/BREADTH3D.md` §4.4 to §4.8),
each built once in 3D mode and drawn in the brief's own view; briefs of kind vehicle, building and plant start from
theirs in any view, and a prop in the fp view from `fp/prop`. The vehicle is an articulated model (hull, turret, barrels,
road wheels; its layout from the brief's `vehicle` block). The building fills its `building.footprint × cell` metres
exactly and draws its `stage` parameter as a site, a frame, done or a ruin. The plant (`plant.form` tree, bush, grass or
rock) gives each part a `sway` stiffness, so its mesh carries a `_SWAY` weight per vertex. The prop is a barrel whose
comments list the spec fields a prop uses.

The 3D templates declare their standard sockets (A5, `docs/BREADTH3D.md` §5.5) with `m.socket(name, { bone, at, forward })`:
the rigged biped its `hand` (right), `hand-l`, `head` and `back`; the quadruped its `head` and `back`; the vehicle a
`muzzle` at each barrel's end (`muzzle-l`, `muzzle-r` for two) and the `hatch` on the turret; the building its `entrance`
(on the ground at the door's side of the footprint, facing out), `rally` (a cell further out) and `roof`. Keep them when
you change the costume: a game hangs things on them by name.
