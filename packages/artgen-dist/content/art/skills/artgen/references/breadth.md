# Breadth: views, voxels, meshes, textures, effects, animation, first-person

Everything here goes through the same pipeline (base v1–v3 → finish → user) and the same gate. Pick the template for
the view and kind (`artgen new <id> --kind … --view …`, or `make` from a brief) and adapt it.

## Views and voxel
- Views: `topdown`, `iso`, `oblique` (top + front face), `stack` (z-slices), `side` (+ parallax `layer` kind), `fp`.
  The review sheet shows each in its context: iso floor, oblique room, side scroll strip, stack turned through 8
  angles, parallax layers scrolled, first-person corridor.
- Each view is a module (`VIEW_MODULES`): projection, anchor and sort, probe templates, review context, its checks, the
  runtime helpers, and how a map is laid out for it (Tiled orthogonal, or isometric for `iso`). `free` (the perspective
  orbit camera) is the module for meshes: no brief names it; any 3D-mode asset reaches it with `artgen mesh` or `rig`.
- 3D mode: `ctx.lib.t2.scene3d({ k })` + `box / ellipsoid / capsule / slab / sdf / cells` and booleans, rendered with
  `m.render(w, h, { renderer: 'raster', view: 'iso'|'topdown'|'oblique'|'side'|'billboard', facing: ctx.facing,
  scale, at })`. `shade: 'toon'` for organic parts. Any of 4/8/16 facings from one model (`meta.mirror: false`).
  `m.screen(w, h, opts, [x, y, z])` projects a model point → anchor that follows every facing.
- Normal maps travel with every cell (2D `normal` shading and the voxel normal buffer) and export beside the atlas
  (`pack.json` `normals`); `artgen voxel <asset>` writes `.vox` + greedy-meshed `.glb`.

## True 3D meshes, the free camera and converters
- `artgen mesh <asset>` turns the same 3D-mode scene into a true 3D mesh: `out/<id>.mesh.glb` (smooth or faceted triangles
  under a budget, UVs, colour / normal / roughness textures baked from the palette, nearest sampling) and
  `out/<id>-turntable.png` (8 views with the perspective camera). It prints the mesh checks (`mesh-closed`, `mesh-budget`,
  `mesh-scale`, `uv-bounds`, `uv-overlap`, `texel-density`) and exits 1 when one fails. Budgets by kind (character 4000,
  prop 1500, tile 500); a brief's `mesh: { budget, mode: auto|smooth|faceted, texels, look: pbr|baked }` sets its own.
- The mesh follows the voxel rules: `toon` parts get smooth normals, `flat` parts facets; slabs colour the mesh as they
  colour the voxels; `grain: 0–1` on a spec moves texels one ramp step (a 3D noise layer); `rough` / `metal` override the
  material's (metal 0.35 / 1, stone 0.9, cloth 0.95, …).
- `artgen turntable <asset> [--source mesh|voxel]` — the model from fixed angles, for review (also an MCP tool). Asset Lab
  shows any 3D-mode version in 3D (voxels or mesh): drag to turn it.
- In the game: three.js `GLTFLoader` loads the `.mesh.glb` as it is (textures already nearest-filtered).
- Converters: `artgen convert <file.glb|file.vox> --asset <id>` voxelises an outside model at the direction's scale (a
  `.glb` at its own size in metres or `--height m`; a `.vox` fitted to the frame), snaps its colours to the kind's ramps
  and writes the asset's next `base.vN.js` (the voxels inline, read by `ctx.lib.t2.vox`); the ledger records the source.
  `artgen extrude <image.png|asset> --depth px --asset <id>` stands a picture up as a slab (signs, weapons, flat props).
  Without `--asset` both write a `.vox` (or `--to mesh` a mesh `.glb`). Shape and decorate the result in the next pass.

## Rigged and animated meshes (`artgen rig`)
- A rigged figure is a 3D-mode model built along the shared body rig in 3D: `const rig = ctx.lib.rigs.body3d('biped', {
  height, proportions }), P = rig.pose(ctx.state, ctx.t)`, then `ctx.lib.t2.scene3d({ k, pose: P })` and parts along the bones,
  each with its `bone`: `{ type: 'capsule', a: P.start('armL_up'), b: P.end('armL_up'), r, mat, bone: 'armL_up' }`;
  `P.at(bone, u, fwd, side, up)` places things in the body's frame (eyes, keys, a held item). Model frame: x right on
  screen, y toward the viewer (the body's forward), z up, the feet on z = 0, the body's right at −x. Start from the
  template `fp/character-rigged` (brief `rigged: true`); it draws in the brief's view at the brief's `height`.
- Rigged creatures (A4b): `brief add <id> --kind creature --rigged --body quadruped|large|flyer|serpent` starts from
  `fp/creature-rigged-quadruped` (`large` too, with the large proportions), `-flyer` or `-serpent`, built the same way
  along `body3d('quadruped' | 'large' | 'flyer' | 'serpent', …)`. A quadruped's height is the top of its back, a
  serpent's how high its head rears; a flyer hovers over its shadow (the origin) and its wings are membranes over the wing
  bones. Keep a part that meets a joint thinner than about half the shorter bone (the body as an ellipsoid that ends at
  the hips and shoulders, slim limbs), or `skin-stretch` flags it: the skin blends only that far across a joint.
- The sprites are the rig's poses (every state, facing and frame); `artgen rig <id> [--lods n] [--keys n] [--out dir]`
  meshes the bind pose (idle, t = 0) under the budget, skins it to the bones (a vertex follows the bone of the part it lies
  on, blended across each joint), samples each brief state as a clip as long as the sprite's (a one-frame state: 2 s) and
  adds levels of detail (a quarter of the budget each): `out/<id>.rigged.glb` and `out/<id>-clips.png` (a row per clip).
- Its checks: the mesh checks on LOD0, then `skin-weights`, `skin-bound` (fails on a bone the rig hasn't; flags parts
  without one), `clip-lengths`, `skin-stretch`, `part-lost` (a named part the mesh drops: fails on LOD0, flags a later level; make it thicker than `ctx.lib.meshCell(budget, extent)`, the mesh's grid cell, or hide it inside another part) and `lod-budget`. **`skin-stretch` flags parts that touch in the bind pose
  but move apart** (a hand against the hip, a long coat skirt over swinging thighs, a prop at the hip where the hand hangs):
  the mesh bridges them and the bridge tears when they part. Leave a gap of half a unit or more between parts on
  different bones, or end a skirt near the hip joints.
- In the game: the runtime's `riggedModel(new GLTFLoader(), url)` (three adapter) plays the clips by state and picks the
  level of detail by distance; any glTF viewer reads the file (skin, `AnimationClip`s named by state, nearest-sampled textures).
- For the game's build, `artgen export --models` writes every 3D asset's model at once (rigged, articulated or static, the same bytes
  as `rig` and `mesh`) and lists them in `assets.ts` as `Models`; `artgen export --recipes` bundles the recipes for generating
  variants while a level loads (the asset-production skill, *Export*). Keep base and finish modules free of `import`:
  everything comes through `ctx.lib`. Only variant 0 may be generated in a game until a brief's `vary` block is swept and
  approved (`artgen sweep <id>`, then `artgen approve <id>`: the asset-production skill, *Variants a game generates*), so
  declare the parameters a variant should change in `export const params`, as ranges, toggles, choices and swaps.

## Articulated models: rigid parts on pivots (`artgen mesh` → `.parts.glb`)
- For things whose parts turn or slide rigidly (a tank's turret, barrel and wheels; a chest's lid; a door; a drawbridge),
  declare the joints, not a body rig: `const parts = ctx.lib.rigs.parts3d([{ name: 'hull', pivot: [0, 0, 1.5], kind: 'fixed' },
  { name: 'turret', parent: 'hull', pivot, kind: 'yaw' }, { name: 'barrel', parent: 'turret', pivot, kind: 'pitch', limits: [-6, 20] },
  { name: 'wheel-fl', parent: 'hull', pivot, kind: 'spin', radius: 1.5 }], { clips: { attack: t => ({ barrel: 12 * Math.sin(Math.PI * t) }) } })`.
  Kinds: fixed, yaw (z), pitch (x), roll (y), spin (x, needs `radius`), hinge (z), slide (z, model units); `axis` overrides.
  Only yaw and spin may go without `limits` (degrees). One joint is the root (no parent) and never moves.
- Build the parts **in the bind pose** (every joint at 0) with `bone` naming each one's joint (none is the root), and move
  them into the state's pose: `const pose = parts.pose(ctx.state, ctx.t), m = ctx.lib.t2.scene3d({ k, parts: pose });
  m.add(pose.move(spec, k))`. `pose.move` turns a part by any angle (it becomes an `sdf` spec; `ctx.lib.t2.rigidSpec(spec,
  pose.matrix(joint))` does it by hand); `pose.place(joint, p)` moves a point (an anchor). A state without a clip holds
  every joint at 0, so idle at t = 0 must be the bind pose. Template: the bench tank `bench/a4/tank`.
- `artgen mesh <id> [--lods n] [--keys n]` meshes each part of the bind pose on its own (paint stays in its part), lays out
  one atlas and writes `out/<id>.parts.glb`: a node per joint at its pivot, a mesh node per part and level
  (`<joint>_LOD<n>`), one clip per state that has one. Checks beyond the mesh checks: `parts-tree`, `parts-bound` (a
  spec's `bone` that is not a joint fails), `parts-pivot`, `parts-sweep` (**flags a part that cuts another as it moves
  through its range**: a barrel that dips into the hull; raise the pivot, shorten the part or narrow the limits),
  `parts-budget` and `parts-baked-light` (light baked into a turning part turns with it: use the pbr look).
- In the game: the runtime's `articulatedModel(new GLTFLoader(), url)` (three adapter): `set('turret', deg)` aims (clamped,
  held over the clip until `release`), `play(state)`, `update(dtMs, camera)`, and `parts[name]` is the node, for
  instancing. A slide's values are metres in the game; turns are degrees.

## Kits: modular dungeon pieces (`artgen mesh` → `.kit.glb`)
- For a level built from pieces on a grid (a crypt, a sewer, a keep), brief one `kind: kit` asset, not a brief per piece:
  `brief add crypt-kit --kind kit`, then give it a `kit` block in `art/briefs.yaml`: `kit: { cell: 2, height: 3, wall: 0.4,
  floor: 0.2, pieces: [floor, wall, post, doorway, door, doorway-double, door-double, arch, stairs-down, ceiling],
  variants: { floor: 3, wall: 3 } }` (metres; pieces from the fixed list, which also has `portcullis` and `stairs-up`;
  without a block the template's crypt). A kit must use the pbr look: `mesh.look: baked` is refused.
- It starts from the template `fp/kit`: every piece built side by side in one scene with `bone` naming its piece
  (`ctx.lib.kit.layout(ctx.brief.kit, { unit, k, origin, leaves, clips })`, then `ctx.lib.t2.scene3d({ k, kit: layout })`),
  a door's leaf a `hinge` joint under its piece (`door_leaf`, `door-double_l`/`_r`), a portcullis's gate a `slide`. Its
  sprite is a sample room, which is what the review scores. **Change the costume, not the dimensions or the ends**: every
  wall, doorway and arch ends in the shared `profile`, every floor and stair edge in the shared slab; `kit-seams` fails
  when two joining pieces' ends differ by more than half a voxel, and flags when the material along a seam differs on
  more than 10 % of it. `kit-edges` fails when a piece's end faces in the finished mesh stop short of the cell's edge, so
  the shared `profile` and slab must span the whole cell. Keep the post's core a few millimetres proud of the walls
  (`PROUD` in the template): faces in one plane flicker. The cell must be a whole number of voxels (`cell / unit × k`): the layout refuses one that is not
  and names a cell and a `k` that would be.
- `artgen mesh <id>` writes `out/<id>.kit.glb`: each piece (`floor`, `floor_2`, `wall`, …) a root node at the origin, its
  meshes about the piece's own origin (a floor at its cell's centre, top at y = 0; a wall at its edge's midpoint, room side
  +z; a post at its corner; stairs going down or up toward −z), one material for the whole kit, `extras.artgen.kit` with
  the dimensions and each piece's kind, variant, origin rule and leaves. Checks beyond the parts checks: `kit-pieces`,
  `kit-look`, `kit-cell`, `kit-seams`, `kit-edges`.
- In the game: clone a piece's node per grid cell (or one `InstancedMesh` per piece), turned in quarter turns about y;
  pick a variant by a hash of the cell. `RecipeEntry.kit` in the recipe bundle lists the dimensions and pieces, so a
  level can be planned without generating.

## Vehicles, buildings, plants and 3D props (A4c)
- `brief add <id> --kind vehicle` starts from `fp/vehicle`, an articulated model (`artgen mesh` → `<id>.parts.glb`): a
  hull (root), a turret (`yaw`, unlimited), its barrels (`pitch`, −5° to 20°) and road wheels (`spin`, with `radius`). The
  brief's `vehicle: { drive: tracks|wheels|hover|none, wheels: 2..8 per side, turret: true, barrels: 0..2 }` picks the
  layout; `parts: false` makes one static mesh. Tracks do not move (the wheels on them turn). The scene's `unit` makes
  the model the brief's `height` in metres whatever the sprite's scale.
- `brief add <id> --kind building --footprint 3x2` starts from `fp/building`, a static mesh that fills `footprint × cell`
  metres exactly: `building: { footprint: [w, d], cell: 2, storeys: 1..3, roof: gable|hip|flat|dome, door: n|e|s|w }`.
  Keep every part inside the footprint (eaves flush with it, walls half a unit in). The recipe's `stage` parameter draws
  `site`, `frame`, `done` (default) or `ruin`: allow them with `vary: { variants: 1, open: { stage: [site, frame, done, ruin] } }`,
  sweep, approve, and a game asks for each stage with `params: { stage }`.
- `brief add <id> --kind plant --form tree|bush|grass|rock` starts from `fp/plant`. Give a part `sway` (wind stiffness,
  inherited: trunk 0.2, branches 0.6, leaves 1) and the mesh gets `_SWAY` per vertex (height share × stiffness, 0 at the
  ground); the game's vertex shader adds the wind (`_sway` in three.js). Leaves are solid geometry. The shape's params
  (trunk, lean, branches, crown, turn) are declared, so `vary` gives a forest from one recipe. Budget 1500; brief a grass
  clump's `mesh.budget` near 200.
- A 3D prop in the fp view starts from `fp/prop` (a barrel); its comments list the spec fields a prop uses (`mat`, `grain`,
  `rough`, `metal`, `sway`, `bone`). A chest with a lid or a lever is articulated: `ctx.lib.rigs.parts3d` with a `hinge`
  joint and an `open` state, as the vehicle template does.

## Game data in the models (A5)
- Every model carries game data for the engine's view side: `extras.artgen.game` in the `.glb` (a `collision` shape and the
  `sockets`), each clip's `speed` and `events` in `extras.artgen.clips`, and the same in `ModelResult.info`, in the
  recipe bundle (`RecipeEntry.model.game`) and in `assets.ts` (`Models`). **The simulation never reads a generated
  model**: it takes these numbers from the content build, which copies them from the bundle (variant 0, in Node).
- Collision, in metres in glTF's frame, fitted to the mesh as built: a biped's upright capsule (the rig's height, the
  torso's radius, arms left out); a quadruped's or serpent's box (tail left out); a flyer's capsule round body and head;
  a vehicle's root part's box; a building's box; a static prop's box, cylinder or hull, whichever volume is nearest the
  mesh's (box first, then cylinder, within 10 %); a tree's trunk cylinder, as tall as the tree (grass none); a kit's boxes
  per piece (`game.pieces`: a doorway two boxes and a lintel, a door's leaf a box with `part`). A brief can ask for
  another shape: `game: { collision: capsule|box|cylinder|hull|none }`.
- Speed and events are measured: a walk clip's `speed` is the ground speed (m/s) at which its planted feet do not slide
  (play the clip at actual speed ÷ clip speed); `footL`/`footR` (`foot0`–`foot3`) when each foot comes down; an attack's
  `hit` when the striking hand (head) reaches furthest; an articulated attack's `fire`, an `open` clip's `open`. Move or
  add one as a share of the clip: `game: { events: { attack: { hit: 0.4 } } }`.
- Sockets: `m.socket(name, { bone, at, forward })` in the scene (bind pose, model units; `forward` default +y) becomes an
  empty node `socket_<name>` under its bone or part, its +z along `forward`; the runtime's `modelSocket(object, name)`
  finds it (a sword in the hand). The templates declare `hand`, `hand-l`, `head`, `back` (biped), `head`, `back`
  (quadruped), `muzzle` per barrel and `hatch` (vehicle), `entrance`, `rally`, `roof` (building). A socket on a bone the
  model lacks fails `game-sockets`.
- Static meshes, articulated models and kits now have levels of detail like rigged ones (3 by default, a quarter of the
  budget each, `mesh.lods: 1` for one): `<id>_LOD<n>` under the root; the runtime's `staticModel(loader, url)` picks one
  by distance. A coarser level that would lose a thin part (a floor slab) is not made.
- Variants: the sweep compares each variant's game data with variant 0's and fails a collision size over 15 % off (two
  voxels always hold), a speed or event over 10 %. A recipe whose `height` parameter scales the whole model declares it:
  `vary: { variants: 16, scales: { height: [collision, speed] } }`, and the sweep compares after scaling (the engine
  scales by the content's value). Only `height` may scale game data.

## Faster models (A6)
- Give a 3D recipe `export function scene(ctx)` returning its `Scene3D` (the templates do: `return model(ctx)` or
  `model(ctx).m`). The model path then builds from it without drawing a sprite, when the scene has a real size
  (`unit`); a scene that takes its metres per unit from the drawing is still drawn. A recipe without `scene` works as
  before.
- Flat faces (`flat` shaded parts, or the `faceted` mode) are decimated: a box is 12 triangles, and the budget is spent
  on curved parts. Smooth parts keep every triangle. Textures are baked from the true surface, so nothing is lost.
- In a game, generate for display with `generateModelArrays(recipe, dir, request)`: typed arrays and raw RGBA textures
  (one set per material), each in its own buffer, sent with `postMessage(arrays, transferList(arrays))`; the main
  thread builds geometry with no parsing. `arraysToGlb(arrays)` gives the same bytes as `generateModel(...).glb` (cache
  them), and `glbToArrays(glb)` reads a cached file back. `ModelResult.ms` breaks the time into `scene`, `field`,
  `contour`, `decimate`, `uv`, `bake`, `skin`, `clips`, `encode`.

## Textures and tiles
- `ctx.lib.tex.material(name, { size: ctx.size, scale, seed, ramps, range, params })` — `artgen texture --list`:
  stone cobble wood metal grass dirt sand snow water lava tech carpet brick. Seamless, palette-exact, with a normal map.
- Autotiles (`brief autotile: wang16|blob47`), iso floor / block tiles, WFC, L-systems: see the tileset templates.
- Gate flags for tiles: `seam`, `repetition` (visible grid), border contrast; `review.periodic: true` for designed
  repeats (bricks, panels).
- Tilesets for a level editor: once a tile asset is exported in a pack, `artgen tileset <asset> --pack
  public/assets/main/pack.json` writes it for Tiled (`.tsj`, or `--xml` for `.tsx`; an autotile set becomes a wang set,
  so Tiled's terrain brush paints with it) and LDtk (`.ldtk`), on a small sample map. The map commands bind tiles the same
  way (`artgen dungeon export <id> --pack … --tiles floor=<asset>`). The view's `tile-shape` check refuses tiles that do
  not fit its cell: square for top-down, a 2:1 diamond (or taller) for iso.

## Effects
- Particles: `ctx.lib.fx.particles(layers, { w, h, t: ctx.t, duration: ctx.duration })`. Presets:
  `ctx.lib.fx.preset('explosion'|'smoke'|'fire'|'sparks'|'magic'|'heal'|'muzzle'|'impact'|'splash'|'dust'|'trail',
  { w, h, duration, origin, angle, scale, colors })`. Quick look: `artgen fx <preset> --size 32 --frames 8`.
- Emitter fields: `count`, `mode: 'burst'|'stream'` (streams loop seamlessly), `origin`, `area`, `path`, `angle`
  (degrees, 0 = down, 180 = up), `spread`, `speed` px/s, `life` ms, `delay`, `drag`, `gravity` (negative = rising),
  `turbulence`, `swirl`, `size [birth, death]`, `shape: disc|pixel|streak|diamond|plus|ring`, `streak` seconds,
  `streakPath` (tail follows the flown path), `head`, `band [from, to]` of the colour run, `curve` (> 1 stays hot
  longer), `blob` (merge the layer into one banded shape: flames, smoke, fireballs), `heat`.
- Flames: `ctx.lib.fx.flame({ w, h, t: ctx.t, base, width, height, cells, lick })` — a noise-licked teardrop that loops
  seamlessly; draw embers on it with `fx.draw(g, fx.simulate(layers, …))`, then `fx.line(g)`.
- Palette cycling: `ctx.lib.fx.cycle(g, ['glow', 'accent'], Math.round(ctx.t * n))`.
- Briefs: `kind: effect`, an `object` (a drawable thing, no colour words), `blend: add` for light (the runtime draws it
  additively). Effects keep inside their frame; the gate's `fill` check flags solid blobs (a disc of the lightest
  colour) — break shapes up, darker body under a small hot core.

## Animation
- Time: `ctx.t` (0–1 over displayed frames), `ctx.ms` / `ctx.duration` (real time, from fps or `durations`),
  `ctx.logical` / `ctx.sub`.
- Tracks: `ctx.lib.anim.track([[0, a], [0.5, b]], t)`, `blend({ 0: poseA, 0.4: poseB }, t)`, `ease`, `pingpong`.
- Body rigs (R6b): `const rig = ctx.lib.rigs.body('biped', ctx, { height }); const p = rig.pose(ctx.state, ctx.t)` gives a skeleton with idle, walk, attack and hurt clips, foot IK and the facing's projection; `rig.anchors(p)` has ground/head/hand/tail/muzzle. Plans: biped, quadruped (`large`), flyer, serpent, turret.
- Pose rig — animate intent, not limbs: `const r = ctx.lib.anim.rig({ root: [x, y], bones: { spine: { len: 9, angle:
  180 }, arm: { parent: 'spine', at: 0.9, len: 5 }, fore: { parent: 'arm', len: 5 }, … } })`, then
  `const p = r.pose({ spine: 6 }, { ik: { fore: { target: handXY, bend: -1 }, shin: { target: footXY, bend: 1 } } })`;
  draw capsules from `p.start(b)` to `p.end(b)`; `p.along(b, u, side)` for attachment points. Angles in degrees,
  0 = down, 180 = up, relative to the parent.
- Spring chains for hair, cloth, tails: `const c = ctx.lib.anim.spring({ n, len, stiffness, damping, gravity, wind,
  seed })`; `c.at(ctx.ms, ms => ({ pos: worldXY(ms), angle }), { warm })` returns points relative to the root. Drive
  the root in world space (a walker's shoulder moves at walking speed) and the chain trails; a `stop` state that
  replays the walk before 0 ms keeps it swinging after the body halts.
- Trails: `ctx.lib.anim.sweep(t => tipAt(t), t, span, n)` → points for a `tube` behind the blade.
- Attacks: ≥ 4 logical frames (anticipation, swing, contact, recovery) and one held contact frame:
  `anims: { attack: { frames: 5, durations: [120, 90, 60, 220, 140] } }`; export `hand` / `tip` anchors.
- Sub-frames: `anims.walk.sub: 2` renders two display frames per logical frame (smoothing). The animation contract
  (R13) counts logical frames; the runtime maps them (`sprite.frame` stays logical).
- Gate flags: `frames` (feet jumping, colour drift, loop seam), `attack`. Review sheets add an onion-skin row; `artgen
  anim <asset>` writes GIF + APNG previews per state.

## First-person
- Kinds in `view: fp`: `texture` with `surface: wall|floor|ceiling` (64 or 128 px, from `fp/texture`), skies as
  `kind: layer` (`ctx.lib.tex.sky({ w, h, ramp, clouds, stars, ridge })`), 8-direction billboards from one voxel model
  (`fp/character`: raster `billboard` camera), `viewmodel` (`fp/viewmodel`: weapon + hand on the bottom edge, `idle` +
  `fire` with a drawn flash and a held kick), effects (`fp/effect`).
- The review sheet (and Asset Review's "in the game") shows each in a raycaster corridor: textures on their surface,
  billboards standing in the corridor, the view-model over the bottom of the screen.
- Lit billboards: export keeps the normal maps; in three.js load with `loadPack(url, threeLitAdapter(), { normals:
  true })` and add lights — the sprite is shaded by them.
