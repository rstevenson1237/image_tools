# artgen changelog

Releases of the committed install (`artgen-dist`) and its modules, the MCP server, the runtime it vendors, the library package files and the Python client. The map engines (`mapgen`, the `maps` module) have a version line of their own, named in each section.

## 0.17.0 — 2026-12-24

mapgen 0.15.0 → 0.16.0

- **Hex maps**: a terrain map drawn with an icon in every hex, each the closest fit to the ground generated under it (its terrain
  shares and height). `artgen map new --hexes on`, `map hexmap <id> on|off [--set 0304=volcano,0305=auto]`, `map hexes <id>` (every hex
  with its icon, height and ground, over MCP as `map_hexes`), `map hexes --icons`, `map render --hexes on|off`; in the web app's Terrain Map
  too. The icons, their ids and colours are osr-vtt's, with `deep-water` and `beach` added.
- New optional field `hexes: { on, set }` in `map.json`. The terrain map format is still 1, and a map without it draws as before.
- **The same map in every JavaScript engine** (#118): the terrain, dungeon and tile map generators use only maths that gives the same bits
  everywhere, so a seed or a replayed session makes the same map in Node and in each browser. `generateMap`, `generateDungeon`, `layoutDungeon`,
  `floorGrid`, `mapTiles` and `hexMap` are compared between Node and Chromium on every change (`npm run accept:mapgen`). Unrounded heights and
  coordinates can differ from 0.16.0 in their last digits, so a stored hash of them may change; in 80 terrain maps and 47 levels, no terrain, hex,
  tile or room did. Settlements keep the engine's own maths.
- **Kit pieces meet exactly** (#121): the end faces of floors, ceilings, stairs, walls, doorways and arches lie exactly on the cell's edge in a
  `.kit.glb`. They were up to 0.14 mm off, which showed as a dotted line of background between two pieces. A new check, `kit-edges`, reads the
  finished mesh and keeps it so.
- The kit template's post stands 5 mm proud of the walls beside it, so the two no longer flicker (#121). To get this in a kit you already have,
  make the same edit to its `post` in the recipe.
- **Generated kits change.** The bytes of every `.kit.glb` differ from 0.16.0, so `artgen-generate`'s `GENERATION` is now 2. A game's cache of
  generated models and sprites is filled again once. Every other model and sprite keeps its bytes. Run `export --recipes` again after updating.
- **`frame-edge`**, a stage check that flags a sprite cut off by its frame (#117): drawing on the top, left or right border that is not the
  outer line, named by state, facing and frame. `artgen stages` shows it, a score records it, and `artgen sweep` lists the variants it flags and
  marks them `EDGE` on the sheet. It never fails a gate or a sweep, and skips tiles, tilesets, textures, layers and effects.
- The web app's stage view reads the verdicts of the `size` gate, as `artgen stages` does. It showed a size nobody had been asked about as approved.
- The examples now hold a modular kit (`ward-kit`, billboard-crawler) and a prop with 64 variants (`urn`, iso-dungeon) (#122).
- The runtime stays at 1.6.0 and `soundgen` at 0.1.0.

### Commits

- Docs: hex maps, engine-exact maps, the kit acceptance's variants, soundgen's install check
- Kit pieces end exactly on the cell's edge, and posts stand proud of the walls (#121)
- The recorded MCP transcript shows the new frame-edge flag
- A stage check flags sprites cut off by their frame (#117)
- Generated maps are the same in every JavaScript engine (#118)
- The hex icons are osr-vtt's, which takes over from solo_vtt
- maps: hex maps, an icon in every hex as the closest fit to the generated ground

### mapgen 0.16.0

- Generated maps are the same in every JavaScript engine (#118)
- The hex icons are osr-vtt's, which takes over from solo_vtt
- maps: hex maps, an icon in every hex as the closest fit to the generated ground

## 0.16.0 — 2026-12-23

mapgen 0.14.1 → 0.15.0

- **`soundgen` 0.1.0**, a new library with its own version line: sound effects and music from plain data, as one browser-safe module with
  no imports. The same request gives the same samples in Node and in Chromium (docs/SOUNDGEN.md).
- `artgen soundgen <spec.json> --out <dir>` renders a file of sounds and tunes to WAV files, with a frequency picture and checks of each.
- `update` also moves a `soundgen` release URL in your `package.json`.
- New skill `sound-and-music` (art module): writing sound and tune specs, rendering and checking them, and using the library in a game.
- Art output did not change. Map renders did, as listed below.
- Settlements and dungeons over a terrain map (`underlay`): the PNG shows the map. It failed with `unreachable`, or left the map out without
  a word, when the map was much larger than the sheet; `map render --crop` to PNG failed the same way when no river was in the window. The ground
  also sits exactly where `underlay.origin` puts it: on a map of 1-mile cells it could be half a 5 ft square off, in SVG too (#88).
- `--crop` and `--room` to PNG: a level or settlement keeps its rock, grid and gated walls in every window. A window away from the
  top left could lose them, or fail. The SVG looked right, and a render of the whole sheet is unchanged.

**Level maps (issues #89, #91, #92, from setting_builder)**
- A room's label that finds no clear spot at its anchor or by a wall takes the nearest clear spot in the room, then a smaller size,
  then stands beside the room with a leader (#89). Labels that were placed before stay where they were.
- New `hulls`: a ship's outline round the rooms (`{ "bow": "n" }`) or along a `poly`, and `style.rock: "water"` for open water round it
  (#91). `artgen dungeon update --hulls '<json>'`; `check` adds `outside-hull`.
- New `rooms[].flooded` (`dungeon room … --flooded on`): water over a room's floor (#91).
- New `rooms[].fill: "open"`: a room under the sky, with its walls, doors and passages (#92). `yard` is unchanged.
- The legend names locked, secret and barred doors, and open and flooded rooms, so the legend of a file with such a door gains
  entries, and at `--fit` its map may come out a little smaller (#92).
- `dungeon fit` also moves corridor ports, room anchors, exits and doors placed by a point, `bounds` and `areas`; they stayed behind.
- The scale bar's box is wide enough for its note on a narrow map.
- The `dungeon-map` and `dungeon-design` skills cover open-air and flooded rooms, ships, water, and where a crowded room's label goes.
- All new fields are optional: the dungeon format is still 2.

**Passages and shafts (issues #100 to #103, from setting_builder)**
- A natural passage keeps a wall between it and a room it runs past (#100), and between it and another passage beside it (#101). It
  could wander into either, so the floors ran together. A passage with nothing beside it is drawn as before.
- The wall a room shares with a passage that turns off a diagonal beside it has no gap (#102). A corridor's floor in `facts` and
  `check` now ends where it is drawn at such a bend; it reached a little past it.
- `check` reports `corridor-along-wall` for a natural passage too, where `style.sharedWalls` is `"rooms"` or `false`.
- New exit marks and symbols `shaft-up` and `shaft-down`, each with its own legend entry (#103).

**Turned grids (issue #104, from setting_builder)**
- New `grids: [{ "rooms": ["g1", "g2"], "angle": 30 }]`: the grid turns with a group of rooms set at an angle, on their floor only
  (`artgen dungeon update <id> --grids '<json>'`). Optional: a file without it is drawn as before.

**Terrain maps and settlement layouts (issues #108, #109, #111, #112, from setting_builder)**
- A map drawn under a settlement or a dungeon (`underlay`) has shorelines, rivers, roads and contours as wide as the sheet's own lines.
  They were drawn at the map's scale, so a shoreline under a village could be a hundred pixels wide (#108).
- Terrains on a map meet along one shared line, with no strip of a third terrain between them (#109). Every map render changes a
  little along its terrain edges.
- `settlement layout` keeps an `outside` building beyond the wall by the wall's `gap`, and lists it under `faults` where it cannot
  (#111). `settlement check` warns of a building a wall runs through.
- `settlement layout` weighs streets and wall against the `footprint` as well as buildings, and `faults` names each one that leaves it
  and by how much (#112). A graph with an `outside` building or a `footprint` lays out differently from the same seed.
- `underlay.layers` leaves the map's rivers, roads, contours or terrain out: `{"rivers": false}` (#110).
- `settlement check` warns of a building standing in the water of the map under it (#110).
- `map check` says why a requirement is unmet, where the ground shows it (`why` in the JSON, on the next line in the text): the height
  a terrain is found at, a later requirement, a paint edit, an area too small (#110).
- A `rock` requirement with a `height` over the same area stands at that height, down to the waterline (a reef); it came out as sand
  or marsh. `deep` can be required on a map with little or no sea (#110).
- `map facts --at` and `--area` report the position that was read, not one rounded to 0.1 (#110).
- `settlement layout` takes `water` (buildings and walls keep out, streets cross by a bridge), `sees` (no building between two
  places) and `settlements` (several on one sheet, each in its own wall, with streets from gate to gate) (#113).
- A building outside the wall also keeps off the road out of a gate (#113).
- New area kind `beach` (#113).
- The `settlement-map`, `terrain-map` and `dungeon-map` skills cover all of this, and the shaft marks and turned grids above.

### Commits

- settlement layout: water, open sights, a beach and several settlements on a sheet (#113)
- maps: underlay layers and water check, reasons for unmet requirements, low rock and deep water, exact positions in facts (#110)
- maps: terrain edges under a settlement, and layouts that keep to the wall and footprint (#108, #109, #111, #112)
- skills: name the shaft marks and say how to turn a grid (#103, #104)
- maps: a grid that turns with a group of rooms (#104)
- maps: passages keep the walls beside them; shaft exit marks (#100, #101, #102, #103)
- skills: cover soundgen, ships, water, open-air rooms and label placement
- soundgen: run a tone's cutoff as the engine does
- soundgen: start a tone's filter again at each repeat
- maps: a cropped PNG keeps its rock, grid and gated walls
- dungeon: labels in crowded rooms, ship hulls and water, open-air rooms, doors in the legend (#89, #91, #92)
- Map underlays: PNG renders show the map instead of failing or leaving it out (#88)
- soundgen: vibrato is a fraction of the pitch, as in the engine
- soundgen 0.1.0: sound effects and music from plain data (S1 to S3)

### mapgen 0.15.0

- settlement layout: water, open sights, a beach and several settlements on a sheet (#113)
- maps: underlay layers and water check, reasons for unmet requirements, low rock and deep water, exact positions in facts (#110)
- maps: terrain edges under a settlement, and layouts that keep to the wall and footprint (#108, #109, #111, #112)
- maps: a grid that turns with a group of rooms (#104)
- maps: passages keep the walls beside them; shaft exit marks (#100, #101, #102, #103)
- maps: a cropped PNG keeps its rock, grid and gated walls
- dungeon: labels in crowded rooms, ship hulls and water, open-air rooms, doors in the legend (#89, #91, #92)
- Map underlays: PNG renders show the map instead of failing or leaving it out (#88)

## 0.15.0 — 2026-12-09

mapgen 0.14.0 → 0.14.1

**Generation for games (A1–A6)**
- `artgen-generate`, a browser-safe library that builds assets from the recipe bundle at run time (A1, docs/GENERATE.md).
- `export --recipes` (the bundle and typed `recipes.ts`) and `export --models` (each 3D asset's `.glb`) (A2).
- Vary briefs, `artgen sweep`, approval of variants and the library's refusals (A3).
- Articulated models (`.parts.glb`), kits of modular dungeon pieces (`.kit.glb`), rigged creature templates (quadruped,
  flyer, serpent) and vehicle, building and plant kinds with their templates (A4, docs/BREADTH3D.md).
- Game data in the output: collision, clip speed and events, `socket_<name>` nodes, static LODs (A5).
- Speed: decimation, a bucketed field, level reuse, `scene(ctx)`, arrays a worker can transfer (A6).
- Runtime 1.6.0: `articulatedModel` and `staticModel` in the three.js adapter.

**0.14.0 report fixes (#61–#68)**: dungeon renders (arch stubs, curved walls, exit notes, `--fit` legend bands),
settlement cavern walls and layouts round placed buildings, and the shape-gate redraw after a reject (#68).

**Spend (Phase 0 of the December 2026 critical review from megadungeon; issues #79, #80, #81)**
- `review.scoring: "blind-only"` (#79): a fresh reviewer's blind score is a version's only score, for the passes, the final,
  gates, status and `approve`. Those score lines carry `sole: true`; an own score in such a project is kept with
  `advisory: true` and decides nothing. The default (`own+blind`) is unchanged.
- `artgen tokens <ids> --tokens n --phase make|review|blind|roster|other [--agent a] [--version v] [--model m]` (#80): the
  orchestrating agent records what each subagent cost; a spawn over several assets is split evenly. `analytics` adds
  `agentTokens` (per phase and per asset) and costs those assets on them.
- `make --parallel n --per-agent k`: the round grouped into `work.agents` of k assets per maker, reviewer or blind
  reviewer (blind sheets never share an agent with ordinary reviews); `--parallel` then counts subagents. The art-maker
  and art-reviewer agents take a group.
- `status` is faster (#80): the ledger and `briefs.yaml` are parsed once per command, and `finish-stale` is cached in each
  asset's `out/stale.json` under a hash of what the render reads. 150 assets, 3,700 ledger lines: 9.9 s → 0.9 s.
- The CLI waits for stdout to drain before it exits: a `--json` answer over 64 KiB was cut when piped (#80).
- `directions: 2` (#81): two drawn facings, `se` and `ne`; the runtime already shows `sw` and `nw` by mirroring them.
  RotSprite still needs 4, 8 or 16.

**The size gate (Phase 1)**
- New stage `size`, after `shape`, gateable per kind or brief. `init` now gates characters and creatures on `size`
  instead of `shape` (existing configs keep theirs). Under it `base.v1` is a blockout that goes to the user unscored;
  a reject changes v1 itself, an approve opens v2 drawn on it (docs/STAGES.md §14).
- The blockout is built by script: `make` scaffolds base.v1 with `blockout: true` in its meta, the engine draws such a
  module flat (one colour per piece, no outline, shading or procedural layers; `line` and `light` skip), and `make`
  builds its size sheet, so the asset goes to the size gate with no maker. The flag counts on base.v1 only.
- The outline comes last: none on the blockout, the engine's after colour from v2, line work in the finish pass (the
  write-finish step says so; the finish templates carry `px.outline.selout`, off by default).
- The size key is readable (`s1;se:24x14@31p1;…;rig=…`) and matched with a tolerance (height ±10 %, width ±25 %, 1 px
  on the ground row and bones, same pieces), so gear, decoration and the outline never reopen the gate (the #68
  deadlock).
- `artgen lineup [ids] [--anchors n]`: one sheet of every blockout waiting at the size gate beside finished assets,
  with drawn heights against the briefs. `review --stage size`, and PR answers `approve <id> size` / `<id>: size: …`.
- New shape check `shape-connected`: more big pieces than the brief's `pieces` (default 1) fails.

**Layers and size tiers (Phase 2)**
- Layered asset modules (docs/LAYERS.md): `export const layers` (body, clothing, gear, face, decoration, colour,
  outline, lighting) and an optional `layout` instead of `render`; the engine composes them in that order, and a spec's
  `z` moves it within it. New template `iso/character-layered`, picked by a brief's `layered: true`
  (`brief add --layered`).
- `feedback --route base --layer <name>`: the base it opens is written as a change to that layer only; `review` lists the
  layers that drew, those skipped, and those changed since the previous base (`layersChanged` in the ledger), and warns
  when a version changes more than the layer asked for.
- Size tier: sprites of 40 px or less skip the face and decoration layers; a brief's `detailLayers` overrides it. The
  face anchors (`eye`, `eye2`, `mouth`) go with the face layer, so the character finish paints no face there.
- New conformance check `min-feature` (flag): named shapes thinner than the direction's `detail.minFeaturePx` at 1x.
- `brief add --pieces n` (the size gate's `shape-connected`).

**Form primitives and attachments (Phase 3)**
- `ctx.lib.attach(kind, at, { size, angle, sx, behind, mat, trim })`: blade, staff, shield, pouch, quiver, plume, hat
  and an extra head on a rig anchor, scaled to the body, following facings and clips (docs/FORM.md).
- `ctx.lib.form`: `loft` (a body through width sections), `neck`, `membrane` (a scalloped wing web), `cloth` (a panel
  hanging from two points, with flare and sway) and `head` presets (round, long, beast).
- Templates use them (a change of art for new assets): `iso/character-layered` holds its blade and staff with `attach`,
  the iso and top-down flyers draw wings as a `membrane` on two bones, the iso and top-down quadrupeds have a `neck`.
- New scene spec type `smooth` (`{ type: 'smooth', r, shapes }`): a union with the creases filled; `Mask.erode` and
  `Mask.close` in the primitives.

**Reference sheets and the review's leftovers (Phase 4)**
- `artgen refsheet <id> [--version v] [--images …]`: the anchors and the blockout on one ground line at 1x and 3x, the
  brief's new `reads` line (`brief add --reads`) as the title, the reference images; `out/refsheet.png`, read by the
  maker and the blind reviewer alike (docs/REFSHEET.md). `make` builds it for every brief with a `reads` line or
  reference images, rebuilds it when its inputs change, and names it in the work packet (`refsheet`) of each maker step
  and blind re-score.
- `px.outline.selout` and `px.light.rim` are gate-aware: they stop before turning a passing `line` or `light` check
  into a failure (`force: true` for the old behaviour).
- `approve` warns when more than half of four or more approved assets scored exactly `review.approveMin`.

**Docs and skills**: the asset-production and artgen skills, the art-maker and art-reviewer agents, the commands and the
CLAUDE.md section describe the size gate with the scripted blockout, `lineup`, `--per-agent`, `tokens`, `reads` and the
reference sheet, layered briefs and `feedback --layer`, the form primitives and attachments, and the outline order.

The token and quality effects of these changes have not been measured yet (the waves, the test-retest check and the
A/B tests in docs/LAYERS.md, FORM.md and REFSHEET.md come after the release).

### Commits

- Phase 4: artgen refsheet; gate-aware selout and rim; the at-the-bar warning
- Phase 3: attachments on rig anchors and form primitives
- Phase 2: layered asset modules, layer-scoped revisions, the size tier and min-feature
- Phase 1: the size gate — a primitive blockout approved from a lineup before drawing
- Phase 0: skills and agents for --per-agent, blind-only and artgen tokens; changelog; regenerated ops, goldens and example installs
- Phase 0: blind-only scoring (#79), artgen tokens + fast status + whole --json in pipes (#80), make --per-agent, directions: 2 (#81)
- A6: speed (decimation, bucketed field, level reuse, scene(ctx), arrays a worker can transfer)
- A5: test expectations for levels and game data; billboard-crawler art code under 20 lines; no -0 in game data
- A5: game data in the output (collision, clip speed and events, sockets, levels for every form)
- A4c: vehicle, building and plant kinds; fp/vehicle, building, plant and prop templates; _SWAY weights; bench apc, hall, oak, cask
- A4b: accept tests, bench rig hashes, docs and skills for the rigged creatures
- A4b: rigged quadruped, flyer and serpent templates; part-lost check; 3D serpent keeps bone lengths
- settlement layout: streets lined round what is placed (fill), and crossings as junctions (crosses) (#67)
- fixtures: a-kept-buildings' underlay resolves inside the fixture
- dungeon render --fit: a band that cannot fit beside the map moves to its other side, with a warning (#64)
- fixtures: setting_builder's reports #61–#63 and #67, with their facts
- workflow: after a shape reject the gate follows the redraw, not the rejected base (#68)
- settlement gen: lay the town out round buildings already placed (#67, part)
- settlement: a cavern wall, with solid rock beyond it (#66)
- dungeon: a render's measured size counts the exits' marks, so --fit holds (#65)
- dungeon: --fit with a legend band beside the map; no render with no size (#64)
- dungeon: exit notes at print size stay whole, clear of walls, with leaders (#63)
- dungeon: a corridor meeting a curved wall leaves no gap in the curve (#62)
- dungeon: an arch flush with a room wall gets a wall stub, so the passage reads apart (#61)
- A4d: kits of modular dungeon pieces — kit layout, .kit.glb, kit checks, the fp/kit template, the bench crypt kit, the Chromium room test
- buildArticulated: make no lower level a part would vanish from
- parts3d: refuse joint names a glTF loader would rename (spaces, . : / [ ])
- A4a: articulated models (rigid parts on pivots) as .parts.glb
- artgen sweep and reviewed variants: vary briefs, sweep, approval, library refusals (A3)
- artgen export --recipes and --models: the recipe bundle and build-time models (A2)
- artgen-generate: the browser-safe generation library (A1)

### mapgen 0.14.1

- settlement layout: streets lined round what is placed (fill), and crossings as junctions (crosses) (#67)
- dungeon render --fit: a band that cannot fit beside the map moves to its other side, with a warning (#64)
- settlement gen: lay the town out round buildings already placed (#67, part)
- settlement: a cavern wall, with solid rock beyond it (#66)
- dungeon: a render's measured size counts the exits' marks, so --fit holds (#65)
- dungeon: --fit with a legend band beside the map; no render with no size (#64)
- dungeon: exit notes at print size stay whole, clear of walls, with leaders (#63)
- dungeon: a corridor meeting a curved wall leaves no gap in the curve (#62)
- dungeon: an arch flush with a room wall gets a wall stub, so the passage reads apart (#61)
- A4d: kits of modular dungeon pieces — kit layout, .kit.glb, kit checks, the fp/kit template, the bench crypt kit, the Chromium room test

## 0.14.0 — 2026-11-09

mapgen 0.13.0 → 0.14.0

Dungeon format stays at 2: every new key is optional, and a file written for 0.13.0 keeps its meaning.

**Designing levels (from setting_builder's report on `docs/DUNGEON-DESIGN.md`; plan in `docs/DUNGEON-DESIGN.md` §10)**
- `dungeon layout` graphs gain: `pad` (graph and room: rooms pack apart, so every way is a passage long enough for its doors); `at`
  (a room placed exactly) and `via` (a passage drawn as given between placed rooms); `origin` (the frame `over`, `at`, `via` and
  `keepOut` are given in; with no footprint the square centres on the pinned rooms); `hold` (a bearing kept as a rule) and `lines`
  (rooms on one row or column); `spokes` (passages from one room keep apart); `partial` (write the packing that routes most);
  `draw`, `symbols` and `ring` on rooms and `draw` on ways, and the graph's `style` and `legend`, carried into the file.
- The report adds `routed`, `origin`, `places` (each room's corner and centre in the graph's frame), `held`, `gaps` and `partial`.
- `dungeon layout --seeds n [--keep k] [--sheet s.png]`: n seeds laid out, each scored on what `check` finds and on ways left,
  held bearings strayed and detours; the best written, a contact sheet drawn. `dungeon.layoutCandidates`, `scoreLayout`,
  `contactSheetSvg` in code.
- Caves in a layout are routed to their drawn outline (a door used to stand on the box, which `check` found as `way-no-passage`).
- Passages of a layout stay inside a square footprint (they could run round its edge, which `check` found as `outside-bounds`), and
  a room's doors keep a passage's width apart where the wall allows (on a round room's slant they stacked).
- A door off the lattice stands where the passage's own lattice line meets the wall, so a passage meets a round, octagonal or
  polygon room square on; a maze corridor runs in from the room's cell behind its door.
- `check`: `passages-tangle`, two corridors from one room that cross or run together for more than two cells.

**Layouts and designs (R1, R2, R4, R6, R7)**
- Layouts, design patterns that chain together (`artgen schema layout`): parameters, parts with roles and counts, where each
  stands against another, ties, sockets with a bearing and a width, lines and mirrors; `rigid` layouts placed exactly. Bundled:
  `cell-row`, `spine-ring-hub`, `axis-of-halls`, `suite`, `secret-bypass`, `stair-vestibule`, `gatehouse`; a project adds its own in
  `art/dungeons/layouts/`. `dungeon layouts` lists them.
- Designs (`artgen schema design`): the layouts used, the rooms each role holds, rooms and ways of its own, joins between sockets
  and rooms. `dungeon design` expands one to a graph (joined sockets must face one another and match in width; a room whose
  walls are short for its ways grows); `dungeon layout --design` lays it out. New skill: `dungeon-design`.
- Graphs gain `mirrors`, a way's `run` (`passage` or `wall`) and `wallB`, `reach` and `bounds: hull`; the report adds `hull`.
- `dungeon extract`: rooms of a drawn dungeon as a layout. `dungeon trace`: a drawn map's grid, floor cells, walls and rooms as a
  draft dungeon (the measuring half of tracing).
- The packer is faster (the same packings) and keeps labels apart by the label drawn, not the room's id.

**A level laid out from the bottom up (R13)**
- `dungeon layout --design d.json --nested`: each layout laid out alone, then each block (`blocks` in the design) of its pieces,
  then the level of its blocks; pieces turn to face their ways out; the gaps grow, and stuck layouts are laid out again, until
  every way routes. `--seeds` runs the whole tree. `dungeon.layoutNested`, `nestedCandidates` in code.
- The router can cross a passage as a crossroads (`crossings`), take named ways first (`routeFirst`), and keep its doors off
  passages given as they are; a way with `via` may give its `ports`.
- A room grows along its length when its walls are short for its ways (a hall stays a hall).

**Drawing**
- A `{room}` end with `via` leaves the room level with its first bend, square to the wall, not on a slant from the anchor; several
  ends that leave one wall with no `offset` are spread along it. Files that relied on either drawing may draw a little differently.
- `style.palette.rock` colours the hatching too; `palette.paper` and `palette.partition` are new. Light ink puts the title, scale bar
  and legend on the rock's colour. `dark` and `blueprint` keep walls between touching rooms at full weight, in the ink where the
  walls take the rock's colour. A long legend runs in columns instead of shrinking the map.
- A settlement drawn `--theme bw` draws its terrain underlay in black and white too.

**A settlement laid out to a graph (R8)**
- `artgen settlement layout <id> --graph g.json` (MCP `settlement_layout`; `artgen schema settlement-graph`): buildings with their
  sizes (or open areas: a market, square, yard), the streets they line, in order and on a side, each street's ends (a gate, a
  junction with another street, a building's front), gates at a bearing, ties (two buildings' centres a distance apart, one on a
  bearing from the other), a wall round what stands inside (`outside` keeps a building out of it), and spacing as a target:
  `gap` to each building's nearest neighbour, `least`, `setback` from a street. A building that lines a street faces it and
  turns with it; the wall is drawn round the result, each gate where its street meets it, and a road out of each gate.
- The report gives each building's place in the graph's frame, the gaps against the target, each tie against its own, each
  street's length and sharpest turn, the energy by term, and faults (ties a quarter or 45° off, buildings too close or across a
  street, streets that cross or turn past `bend`). Everything it writes has origin `graph`.
- On setting_builder's spike block A.a (nine places 360 to 990 ft from the statues, which `dungeon layout` packed inside 300 ft)
  every place holds its table's bearing and distance; a walled village of fourteen buildings on three streets lays out in about
  2 s, with no faults on five seeds of six.

### Commits

- settlement layout: a settlement laid out to a graph (R8)
- dungeon layout --nested: a level laid out from the bottom up (R13)
- dungeon-design skill; docs for layouts, designs, extract and trace; MCP tool list
- dungeon extract and dungeon trace; layout reach and hull bounds; the packer skips far pairs
- dungeon design: layouts (design patterns) and designs expanded to a layout graph; mirrors, per-way runs, both walls; a faster packer
- dungeon layout --seeds: score candidates, keep the best, contact sheet; spokes; passages stay in the square; doors kept apart; plan for the rest
- dungeon layout: pad, caves by their outline, fixed rooms and given routes, frames with an origin, held bearings and lines, partial packings, draw passthrough; check finds tangled passages
- dungeon: hatch in the rock's colour, readable band in light ink, legend in columns, square passage ends, spread side ends; bw settlement ground

### mapgen 0.14.0

- settlement layout: a settlement laid out to a graph (R8)
- dungeon layout --nested: a level laid out from the bottom up (R13)
- dungeon extract and dungeon trace; layout reach and hull bounds; the packer skips far pairs
- dungeon design: layouts (design patterns) and designs expanded to a layout graph; mirrors, per-way runs, both walls; a faster packer
- dungeon layout --seeds: score candidates, keep the best, contact sheet; spokes; passages stay in the square; doors kept apart; plan for the rest
- dungeon layout: pad, caves by their outline, fixed rooms and given routes, frames with an origin, held bearings and lines, partial packings, draw passthrough; check finds tangled passages
- dungeon: hatch in the rock's colour, readable band in light ink, legend in columns, square passage ends, spread side ends; bw settlement ground

## 0.13.0 — 2026-11-05

mapgen 0.12.0 → 0.13.0

Dungeon format stays at 2: every new key is optional, so a file written for 0.12.0 draws as it did.

**Fixes (issues #44, #45, #49, #52, #56)**
- Room exit notes stay on the room's floor (#44). A note was centred on its mark, so in a room 2 or 4 cells wide it ran across the
  wall onto the rock. It is now moved off the walls and broken into lines when the room is narrower than it, and the mark and its
  note move together to stay inside the room's height, and the room's own label moves off the note (it sat under it, with no
  finding). `check` reports a note that still cannot fit (`note-off-floor`) and a label with no clear spot (`label-overlap`).
- Exits on one wall are spread along it (#45): each gets its own stretch, where two exits on a wall had the same point and drew on
  each other. `check` reports marks drawn on each other (`marks-overlap`).
- Hints where a render-and-diff pass used to be needed (#49, #56). `end-in-room` says a point end is square and reaches half the
  corridor's width past the point, and gives the 0.1 cell hint when the point is on a wall. `offset-moved` reports a corridor whose
  centre line starts more than half a cell from the `offset` given (the offset is the centre line: a width-2 corridor's floor
  reaches a cell each side of it). `junction-at-bend` reports a `{corridor}` end with no `near` that landed on a corner or an end of
  the other corridor, and `through-room` names the junction when the corridor that runs through a room starts at one. `dungeon
  link --from-near x,y` / `--to-near x,y` (the edit op's `from_near` / `to_near`) set `near`, which had no flag.
- Thin shapes (#52): a `poly` room takes its box from its points, however thin; `no-floor` is an error only for an outline with no
  area and a warning below half a square cell; a corridor may be 0.2 wide (a `maze` corridor still needs 0.5).

**Drawing what published maps have (issues #46, #47, #48, #50, #51, #53, #54, #55)**
- Colours (#54): `style.palette` {`rock`, `floor`, `ink`, `grid`, `wall`}. `rockColor` still works. The default is black on white.
- Presets (#50): `style.preset` `dark` or `blueprint` fills the style and grid the file leaves unset; `dungeon style --preset` writes
  its values into the file.
- Numbers (#48): `rooms[].number` can be a key (`15a`, `G.3`), shown as written and outside the numbering of the other rooms;
  `style.numbers: "plain"` draws bold numerals with no badge. One change in behaviour: `--number` given text other than `off`,
  `false`, `no` or `none` is now a key (`--number x` used to hide the number, as any text that was not a number did).
- Walls (#51, #53): `connections[].weight` and `rooms[].partition` set the stroke of the walls between rooms; `connections[].line`
  is `solid`, `dashed` (an illusory wall; the opening stays cut out) or `none`. New `rings`: a dashed or solid circle or polygon
  line over the rock with no floor (`dungeon ring`, the `add_ring` / `remove_ring` edit ops).
- Doors (#46): door kind `double`; `corridors[].midDoors` puts doors in the run itself (`link --mid-doors`, `door --at`), not
  reported by `door-off-wall`; `style.doors: "square"` draws a square with a jamb each side.
- Symbols (#47, #55): `spiral-stair`, `pit-filled`, `pool-filled`, `arch-stair` and `curved-arrow` (`sweep`); `scaleX` and
  `scaleY` for a stair run drawn as one piece; `rooms[].edge: "wavy"` (with `edgeSides`) draws a wavy line along a room's walls.
- `artgen schema dungeon`, `docs/DUNGEON.md` and the dungeon-map skill list the new keys and checks; `dungeon show` lists them.
- Settlement plans draw the `double` door kind as two leaves.

### Commits

- dungeon: a room's label moves off the note of its own exit; settlement plans draw double doors
- artgen dungeon: flags, edit ops, docs and skill for the new dungeon keys
- dungeon: fixes and features for the open issues (#44, #45, #46, #47, #48, #49, #50, #51, #52, #53, #54, #55, #56)

### mapgen 0.13.0

- dungeon: a room's label moves off the note of its own exit; settlement plans draw double doors
- artgen dungeon: flags, edit ops, docs and skill for the new dungeon keys
- dungeon: fixes and features for the open issues (#44, #45, #46, #47, #48, #49, #50, #51, #52, #53, #54, #55, #56)

## 0.12.0 — 2026-11-02

mapgen 0.11.0 → 0.12.0

**Install and feedback (R9 D0, from setting_builder's report 2)**
- The shared text (the `core` and `ui` commands and CLAUDE.md fragments) names the program the repo has: the installer fills
  `{{ARTGEN}}` with `node tools/artgen/artgen.js` when `art` is installed, else `node tools/artgen/artgen-maps.js`. `add art` and
  `remove art` rewrite those files when they are as installed.
- A maps-only install with no `art/` project (`init --with maps --no-scaffold`) gets a CLAUDE.md section for a repo that writes its own
  map files and names them with `--file`. `--claude-md none` leaves CLAUDE.md alone, and later `update`s keep to it.
- `modules.json` and `MANIFEST.json` record the build (the commit) beside the release; `status`, `update` and its `--notes` name both
  builds when the release is the same. A bundle's `--version` already printed it; `report`'s `case.md` and `report.json` now do too.
- `CHANGELOG.md` has an `## Unreleased` section for what is merged between releases. `update --notes` includes it, and
  `scripts/artgen-release.mjs` folds it into the release's section, with the commit subjects under `### Commits`.
- `report --file` writes the bundle to `artgen-feedback/<date>-<id>/` at the repo root (the git top level, else the file's folder), which
  ignores itself, instead of beside the file. `--made-by "<command>"` records the consumer's own command that wrote the file.

**Dungeon geometry out, defects in (R9 D1)**
- `dungeon facts` adds each corridor's drawn `path`; `doors[]`, every door with where it stands, the way through it, its width, what drew it,
  the units behind and ahead of it (`room:<id>`, `corridor:<index>`) and what it stands on (`wall`, `open`, `rock`, or `end` at a point end);
  `floor`, which unit owns each cell, as runs per row; and `adjacent[]`, the units whose cells meet and how far. All of it is read from the
  layout the renderer draws (`floor.ts`).
- Every `dungeon check` finding has a stable `id` (`CHECK_IDS`; `[id]` in the text output). New: `door-off-wall` (a door in open floor or on
  rock), `doors-stacked` (two openings on each other), `rooms-merge` (floor rooms touching while shared walls are off), `corridor-along-wall`
  (a corridor's floor on a room's wall with no wall drawn between them), `way-no-passage` (a corridor between rooms that touch, or a connection
  between rooms that share no wall), `port-outside-room` (a room end whose path starts outside the room) and `reenters-room` (a corridor that
  leaves a room and runs back into it, over the rock between: the notch of an L). `check --errors id,id|all` reports chosen warnings as errors.
- Consumer fixtures `setting-builder/g-level` and `h-level` (packed levels, sent with `artgen report --file … --made-by …` and taken in with
  `npm run intake`): every door on a wall, a path per corridor, and the one `corridor-along-wall` H.a has.
- Settled with tests (report 2, A17): a sync replaces an origin's corridor whole, so no `side` or `offset` is left behind; rooms meeting in a
  partial overlap of their walls get the whole shared stretch as a wall, and corner to corner none; an anticlockwise poly lays out as the
  clockwise one; a connection wider than its wall is drawn whole, and `check` says the wall is too short.

**Walls wherever two floors meet; dungeon format 1 -> 2 (R9 D2)**
- dungeon format 1 -> 2: `style.sharedWalls` defaults to walls between any two units that touch (room and room, room and corridor, corridor
  and corridor), and `true` means that. `"rooms"` is format 1's `true` (between rooms only) and `false` draws none. A wall is left out where a
  floor runs into another (a corridor into its room, two corridors sharing cells) and at a connection's opening. The migration writes what
  format 1 drew: `true` becomes `"rooms"`, and an unset value becomes `"rooms"` when the file has connections or blocks, else `false`. A format
  1 file draws as it did, byte for byte. `rooms-merge` and `corridor-along-wall` report what is left when the walls are off.
- `dungeon style --shared-walls on|rooms|off|auto`; `auto` leaves the default (on).
- The setting-builder dungeon fixtures are migrated to format 2 (`migrated:` in each `case.md`).

**Ports on the wall, doors along it (R9 D3)**
- A corridor end `{room, port: [x, y]}` starts at that point on the room's wall (moved onto the outline when off it) and keeps the room as
  its end, so `facts`, `render --room` and `check` still count it. `dungeon link --from-port x,y --to-port x,y`; the edit op takes
  `from_port`/`to_port`.
- `rooms[].anchor: [x, y]`: where a room's `{room}` corridors start and its badge sits, in place of the centre or a poly's deepest point
  (`dungeon room add|set --anchor x,y|none`).
- A door is set square to the wall where its corridor crosses it (a round room's own curve, else the outline's edge there), not to the path,
  so a slanted run onto a round, octagonal or diagonal wall gets a flush door. A corridor that runs square into a straight wall is unchanged.
- An `auto` corridor between rooms that line up runs straight only where that run starts inside both rooms; for a poly room whose box is not
  its floor it takes the elbow from the anchor instead of starting outside the room.

**Room labels that move and are checked (R9 D4)**
- A room's number and name move, in every render, to the first clear spot inside the room by its north, south, west or east wall when at the
  anchor they would lie on a symbol or another room's label. `rooms[].labelAt` puts them by a wall (`n s w e`), at the anchor (`c`), or at
  `[dx, dy]` cells from it, and they stay there (`dungeon room add|set --label-at`). Overlay labels keep clear of room labels where they are drawn.
- A room label with no clear spot is listed in a render's `--json` `unplaced` (`{room, text}`), and `check` warns `label-overlap` (one room's
  label over another's) or `mark-on-badge` (on a symbol). The Keep's drawing changes only where its labels moved: held at their anchors it
  renders as before, byte for byte.

**Smaller drawing options (R9 D7)**
- `rooms[].exits: [{kind: stairs-up|stairs-down|arrow, side?: n|e|s|w, at?: [x, y], angle?, text?}]`: a way out of the map inside a room,
  its mark a cell in from that wall and turned toward it, its note on the room's side of it. Drawn, placed (under `--fit`) and checked as
  overlay marks; `facts` lists each room's `exits`; a finding points at `rooms[i].exits[j]`. `dungeon room add|set --exits '<json>'`.
- `style.rock: hatch|solid|none` and `style.rockColor` (solid rock in a colour, white floors); `style.partition`, the weight of the walls
  between floors apart from `style.wall` (`dungeon style --rock --rock-color --partition`).
- `corridors[].span`: a corridor's width in the scale unit (10 for a 10 ft passage) in place of `width` in cells (`link --span 10`).
- Rooms: `hexagon` with `orient: flat|pointy`; an octagon's `cut` as a share of its shorter side, exact (unset: 0.3 of it to the half
  cell, as before) (`room add|set --cut --orient`).
- `bounds` (a polygon the rock and the grid are drawn in, its edge drawn) and `areas: [{points, kind: rock|void, label?}]` (rock within a
  level, and voids drawn as open paper with a dashed edge; the label at the middle). `check` warns `outside-bounds` and `in-keep-out` for floor
  outside the bounds or on an area (`dungeon update --bounds x,y,… --areas '<json>'`).
- The settlement overlay takes the `water` label kind, as a terrain map does.

**A router and a layout from a graph (R9 D6)**
- `route: "maze"`: a corridor routed on the lattice of its width (`router.ts`, ported from setting_builder's `route.py`), round the rooms,
  off the other corridors, inside `bounds` and off `areas`; it leaves by its `side`, near its `port`, or by the door nearest the other room,
  and its door stands on the wall. Corridors from one room may join and part but never run beside each other. Where walls are drawn along
  corridors (the default) a passage may run against a wall; otherwise it keeps a lattice cell off. `corridors[].maze: {clearance, bend, seed}`;
  `link --route maze`. A maze corridor no passage fits is drawn as an elbow and `check` warns `maze-no-route`.
- Corridors that leave a room in common may cross or merge with no `corridors-cross` warning: a junction, as the router lays them.
- `artgen dungeon layout --graph g.json` (MCP `dungeon_layout`): rooms (sizes in cells, shapes, turns, `against`, `over`) and ways (bearing to
  keep, the wall named, doors) packed in a footprint (a square or a polygon, with keep-out polygons) at a target fill, annealed from a seed
  and kept only where every way is a door through a shared wall or a routed passage within `detour` (`graph.ts`, ported from `pack.py`).
  Writes a format 2 file: connections and corridors with ports and bends, the footprint as `bounds`, keep-out as rock `areas`. On setting_builder's
  ten packed levels every way routes with none past its detour, at 1 to 10 s a block on one core (`pack.py` took about 30 s on four); with the
  footprint unset the rooms reach 55% of the square, against 36 to 43% in the setting's brief.
- Consumer fixture `setting-builder/layout`: the ten graphs and G laid out.

**A schema and a reference (R9 D5)**
- `artgen schema dungeon|map|settlement|graph`: the file's JSON Schema (draft 2020-12), every key with a line; `--keys` lists every key
  path with its line, `--checks` the ids `dungeon check` gives. In the maps-only bundle and over MCP (`schema`). A test runs each validator
  over a full file through a recording proxy and fails on any key it reads that the schema does not declare.
- `docs/DUNGEON.md`: units and angle conventions, each shape's outline (the octagon's cut, the hexagon, the circle's 64 sides), how a
  corridor's ends start (`side` and `offset`, the snap to the corridor's width, `port`), the anchor, label placement, walls between floors,
  maze corridors and layouts, the ground, and what `facts` and `check` read; the key and check lists are written by `npm run gen:ops`.
- The `dungeon-map` skill: `dungeon layout`, `--route maze`, ports, anchors, label placement, room exits, rock, bounds and areas, check ids,
  `--errors`, `facts` and `schema`.

### Commits

- R9: the Dungeon Map tool takes the new route and room shapes; the router's route type is exported as RoutedWay
- R9 D5: artgen schema for dungeon, map, settlement and graph; docs/DUNGEON.md; the dungeon-map skill updated
- R9 D6: a lattice router (route: maze) and dungeon layout from a graph
- R9 D7: room exits, solid rock, partition weight, corridor span, hexagons and octagon cuts, bounds and keep-out areas
- R9 D4: room labels move off symbols and other labels, labelAt holds them, check and render --json report the ones with no spot
- R9 D3: MCP transcript golden (the edit tool's description names ports and anchors)
- R9 D3: corridor ports on the wall, room anchors, doors set along the wall
- R9 D2: walls wherever two floors meet; sharedWalls on by default; dungeon format 2 with a migration
- R9 D1: dungeon facts give paths, doors and what they stand between, the owner grid and adjacency; check ids and seven new checks
- R9 D0: the installer names the program a repo has; files layout; builds recorded; Unreleased changelog; report bundles at the repo root
- R8: web UI consolidation - stage view, metrics dashboard, registry-built forms, shared shortcuts
- R7c: docs/TILEMAPS.md, the plan and the map skills updated; the examples reinstalled
- R7c: artgen dungeon|map|settlement export and artgen tileset; npm run accept:tilemap
- R7c: tile grids, tilesets, Tiled and LDtk writers; view modules completed
- R7b: docs/RIGS3D.md, the plan and skills updated; fixes from the full run
- R7b: riggedModel in the three.js runtime (1.5.0), a rigged warden walking in the three.js example, accept:rig
- R7b: artgen rig, the rigged 3D template, a rigged bench asset
- R7b: body rigs in 3D, skinning, rigged meshes with clips and LODs, the skinned .glb
- R7a: skills for meshes and the converters; reinstall the example games
- R7a: the 3D orbit view in Asset Lab (voxels or mesh), with an acceptance step
- R7a: `artgen mesh`, `turntable` (MCP tool), `convert` and `extrude`; generated docs and Python methods
- R7a: true 3D meshes from Scene3D (distance field, dual contouring under a budget, UV charts, baked textures, .glb in and out, mesh checks, orbit camera, voxelising)
- R6 review: a rejected silhouette never stays the best base or the final; shape-pivot fails only against a placeholder file
- R6d: RotSprite (scale2x, rotsprite, rotateNormals), rotated assets with the rotation stage key and checks, `artgen rotate`, `brief add --rotate`, example reinstall
- R6c: lit sprites in Pixi (light model, pixiLitAdapter, accept:lit), runtime 1.4.0, the swamp lantern, example reinstall
- R6c: decals as a procedural layer, Grid and Cell decal masks, the decal stage key and decal-inside check
- R6b: shared body rigs, ctx.lib.rigs, the rig stage and the 12 character and creature templates on them
- R6a: placeholder, stages, stage approve and reject, export --placeholders, review --stage shape, brief add --gates
- R6a: stage keys, shape checks, the placeholder and stage gates in the pass machine; runtime 1.3.0
- R5b: the image tools join the pipeline (artgen-imagekit, no OpenCV)
- R5 review: re-approve after a map direction change, map approval in the UI acceptance
- R5: docs, skills and the installed example toolsets
- R5: Asset Review lists maps, dungeons and settlements
- R5: generator metrics, the data sheet and references on review sheets
- R5: versions, review, approval and the map direction for maps, dungeons and settlements
- R5: the artgen-workflow package (ledger, status, analytics moved; versions, diffs, subjects, metrics, data sheet)
- Give the frontier river fixture test the same timeout as its siblings (it timed out at 5 s on CI)
- R4: feedback loop — report, upstream, metrics, intake, review on the pull request, consumer CI
- R3: modular install, bundled review UI (artgen ui), update pull requests, library packages
- R2 step 3: art operations on the registry; generated MCP tools, Python methods and docs; parity test
- R2 step 2: map, dungeon and settlement operations on the registry
- R2 step 1: CLI and MCP transcripts, MCP schema snapshot
- R1: split artgen-core into primitives, scene and mapgen packages; shared map-editor shell
- artgen-release: safe to run again; finish a release made by hand

### mapgen 0.12.0

- R9: the Dungeon Map tool takes the new route and room shapes; the router's route type is exported as RoutedWay
- R9 D5: artgen schema for dungeon, map, settlement and graph; docs/DUNGEON.md; the dungeon-map skill updated
- R9 D6: a lattice router (route: maze) and dungeon layout from a graph
- R9 D7: room exits, solid rock, partition weight, corridor span, hexagons and octagon cuts, bounds and keep-out areas
- R9 D4: room labels move off symbols and other labels, labelAt holds them, check and render --json report the ones with no spot
- R9 D3: corridor ports on the wall, room anchors, doors set along the wall
- R9 D2: walls wherever two floors meet; sharedWalls on by default; dungeon format 2 with a migration
- R9 D1: dungeon facts give paths, doors and what they stand between, the owner grid and adjacency; check ids and seven new checks
- R8: web UI consolidation - stage view, metrics dashboard, registry-built forms, shared shortcuts
- R7c: artgen dungeon|map|settlement export and artgen tileset; npm run accept:tilemap
- R7c: tile grids, tilesets, Tiled and LDtk writers; view modules completed
- R6d: RotSprite (scale2x, rotsprite, rotateNormals), rotated assets with the rotation stage key and checks, `artgen rotate`, `brief add --rotate`, example reinstall
- R6c: decals as a procedural layer, Grid and Cell decal masks, the decal stage key and decal-inside check
- R6a: stage keys, shape checks, the placeholder and stage gates in the pass machine; runtime 1.3.0
- R5b: the image tools join the pipeline (artgen-imagekit, no OpenCV)
- R5 review: re-approve after a map direction change, map approval in the UI acceptance
- R5: Asset Review lists maps, dungeons and settlements
- R5: generator metrics, the data sheet and references on review sheets
- R5: versions, review, approval and the map direction for maps, dungeons and settlements
- R5: the artgen-workflow package (ledger, status, analytics moved; versions, diffs, subjects, metrics, data sheet)
- R4: feedback loop — report, upstream, metrics, intake, review on the pull request, consumer CI
- R3: modular install, bundled review UI (artgen ui), update pull requests, library packages
- R2 step 3: art operations on the registry; generated MCP tools, Python methods and docs; parity test
- R2 step 2: map, dungeon and settlement operations on the registry
- R1: split artgen-core into primitives, scene and mapgen packages; shared map-editor shell

## 0.11.0 — 2026-10-25

Settlement maps (villages, towns, cities and castles, with each building's floor plans) join terrain maps and
dungeons; the map and dungeon engines become usable alone by a consumer (path mode, a maps-only bundle, format
versions, facts, checks, requirements, crops and page-sized text); dungeons gain underlays, walls, dense layouts,
blocks, links and exits.

Reads: **map format 1**, **dungeon format 1**, **settlement format 1**. `artgen formats --json` prints
`{"map": 1, "dungeon": 1, "settlement": 1}`.

**Settlement maps** (new: `art/settlements/<id>/settlement.json`, settlement format 1)
- A third map engine beside terrain maps and dungeons: hamlets, villages, towns, cities and castles laid out from plain
  shapes as a referee's reference, in colour or black and white. The file holds roads (`highway street lane alley path
  track`), water (`river stream canal moat` lines, `pond lake sea` areas; bridges are drawn where roads cross water),
  walls (`curtain stone palisade fence hedge drystone ruined`) with round or square towers at the corners or every N
  cells and gates (`gatehouse gate postern opening`, with an optional drawbridge over a moat), buildings (19 kinds from
  house to keep; `rect L T circle octagon poly`, turned by `angle`; `gable hip flat battlement cone thatch none`
  roofs), areas (`field garden orchard wood scrub marsh graveyard market square yard paddock rubble`; woods and
  orchards fill with trees), trees and boulders, site props, labels and symbols, and an optional terrain-map `underlay`.
- Each building can hold its floors (`level` 0 ground, 1 up, -1 cellar): rooms and connections as in a dungeon, doors
  and windows in the outer wall, and furniture and fixtures from a registry of 56 kinds drawn at true size (beds,
  tables, benches, chests, hearths, ovens, forges, anvils, altars, pews, thrones, stairs up and down, spiral stairs,
  ladders, trapdoors, wells, fountains, stalls, carts, …; `artgen settlement fixtures`).
- Two views of one file: the **site** (buildings as roofs, as outlines, or cut away to their ground floor) and a
  building's **plan** (one floor at 5 ft a cell with its own grid, walls, doors, windows, furniture, room names, a
  title naming the building and floor, a scale bar, a compass turned with the building and a legend of the furniture).
- The generator lays a settlement out from a seed and `gen` (`buildings density streets wall water trees fields market
  castle interiors`): through roads routed round water and up gentle slopes to a market square, lanes and alleys, a
  town wall with gates where the roads cross it, a castle (curtain wall, gatehouse, keep, hall, chapel, barracks, moat
  and outer bailey), buildings along the streets with the inn, temple, smithy and mill at fitting spots, gardens,
  fields, a graveyard and a wood, trees and props. With `interiors` (or `settlement interior <id> <building>`) every
  building gets its floors: rooms by what the building is, a door on the side facing the road, windows, stairs at the
  same spot on every floor and furniture by room. Over a terrain map the map's rivers, lakes, sea and forest become the
  settlement's water and woods. Entries without `origin: "gen"` are kept when it runs again.
- CLI: `artgen settlement new|gen|building|interior|floor|room|connect|disconnect|door|window|fixture|prop|road|water|
  wall|area|tree|grid|style|label|symbol|overlay|check|facts|render|show|list|fixtures|symbols`, `--file` path mode,
  and in the maps-only bundle. `render --view site|plan --building b3 --floor 1 --buildings roofs|outline|interior
  --theme color|bw|both --plans`. `check` lists file errors with their JSON paths and drawing warnings (buildings on
  each other, in water or across a road, furniture outside its building, stairs that meet nothing).
- MCP: `settlement_list`, `settlement_get`, `settlement_new`, `settlement_update`, `settlement_generate`,
  `settlement_edit` (one op vocabulary with the CLI and the web tool), `settlement_check`, `settlement_facts`,
  `settlement_render` (the PNG inline). Skill `settlement-map`, command `/artgen-settlement`.
- Web: the **Settlement Map** tool in the image tools edits the same file.
- The dungeon underlay now takes any sheet (an internal signature; dungeon files and renders are unchanged).

**File format versions** (`map.json`, `dungeon.json`)
- The `version` in the file is read, no longer overwritten. A file without one reads as 1; a file at an older version is
  migrated on read; a file at a newer version is refused, with an error naming both versions
  (`map is format version 2; this artgen reads map format 1 and older`).
- The rule is the animation contract's: additions (an optional field, an enum value) extend a format and keep its
  version, and a consumer ignores what it does not know. Removing or renaming a field, changing a field's meaning, unit
  or default, or making a field required is a break. A break bumps the version in the same change, with a migration
  from the previous version (`packages/artgen-core/src/format.ts`), the consumer fixtures migrated with it and a line
  here (`map format 1 -> 2: …`).
- `artgen formats [--json]` reports both versions. Every `--json` result of a `map` or `dungeon` command carries the
  `version` of its format. A result that was a bare list (`map list`, `map symbols`, `dungeon list`, `dungeon symbols`
  and the room, link, door, label, symbol, overlay and grid commands) is now `{ "version": 1, "items": [...] }`.

**Consumer fixtures** (`packages/artgen-cli/fixtures/<consumer>/<case>/`, run by `npm test -w artgen-cli`)
- `setting-builder/`: `warren` (a dungeon block: five rooms, an exit, two traps), `ravine` (a 1-mile gorge map at 10
  yards a square) and `keep` (thirteen buildings, hatching off). Each holds the file as the consumer's converter wrote
  it and a `case.md` with the consumer's commit, the exact command, the facts it must go on drawing and what it does
  not yet draw well. The tests parse each at the format version its `case.md` states, render it to SVG and PNG in each
  theme, check the render is the same twice, and check its facts. They check structure, never pixels.

**Map and dungeon engines usable alone** (for consumers that build maps and nothing else)
- **Path mode.** Every `map` and `dungeon` command takes `--file <path>` in place of an id and then needs no project.
  `new --file` creates the file (its id is the file name, `F.a.json` → `F-a`, unless one is given); renders go to
  `--out`, which defaults to the file's folder, named after the file (`F.a.json` → `F.a.svg`, or `F.a.color.svg` for a
  map). Ids keep working inside a project.
- **A whole file in one call.** A consumer writes the JSON itself at a format version `formats --json` reports, then
  calls `artgen dungeon check --file F.a.json --json`, `dungeon fit --file …` and `map render --file … --format svg`.
  `dungeon check` lists every error with its JSON path (`{"version", "file", "ok", "errors": [{"path", "message"}]}`)
  and exits 1 when there are any; a file that is not JSON, or at a newer version, is reported the same way. A room that
  is too small or off-grid is now reported per field (`rooms[4].w: at least 1 cell`, was `rooms[4]: x, y and w, h ≥ 1`).
  `map check` is below, with the map requirements (A2).
- **A maps-only bundle.** `maps/artgen-maps.js` holds `map`, `dungeon` and `formats` and nothing that loads the
  pixel-art pipeline: 169 KB (172,981 bytes), against 947 KB (969,759 bytes) for `tools/artgen/artgen.js`. It is built
  beside the full bundle and published on `artgen-dist` under `maps/`, with `VERSION`, `package.json` (keeps it ESM),
  `fonts/` and `resvg.wasm` as separate files. SVG renders without `resvg.wasm`; a PNG render without it fails, naming
  the missing file. Fonts are optional: without them SVG labels use the renderer's CSS font list and a PNG leaves the
  text out (with a note). `artgen-maps.js --version` prints the release and the commit it was built from
  (`0.10.0 (64198fc)`).
- **Installing it at a commit.** A consumer copies `maps/` from `artgen-dist` at a sha into its own `tools/artgen/` and
  commits it; nothing runs at install (`<sha>` is a commit of the `artgen-dist` branch; record it where artgen is pinned):

  ```sh
  git clone -q --filter=blob:none --no-checkout https://github.com/rstevenson1237/image_tools.git /tmp/artgen-dist-src
  git -C /tmp/artgen-dist-src checkout -q <sha> -- maps
  mkdir -p tools/artgen && cp -r /tmp/artgen-dist-src/maps/. tools/artgen/
  node tools/artgen/artgen-maps.js --version && node tools/artgen/artgen-maps.js formats --json
  ```

**Consumer fixtures** (add)
- `setting-builder/shrine-crypts` (M's crypt block written whole as `dungeon.json`, run through `fit`: five rooms, four
  joining corridors with a secret door at M.8, three labelled exits) and `bad-file` (`warren` with a corridor to a room
  that does not exist and a room 0 cells wide: `check` exits 1 naming `rooms[4].w` and `corridors[5].to.room`).
  `warren` also runs in path mode with no project.

**Crop and fit renders** (`map render`, `dungeon render`; for a consumer that prints a sheet whole and cuts maps from it)
- `--crop x,y,w,h` renders a window on the full sheet. The coordinates are map units (cells, for a dungeon), the same as
  `--at`; on a map, `--crop x,y,w,h cells` (written `…,46cells`) gives them in grid cells. The window is cut from the full
  render, so the terrain, rivers, roads, contours, symbols and labels inside it are the full sheet's own drawing,
  nothing is regenerated for it, and a label or symbol the window edge cuts is drawn clipped, not moved. A window
  past the sheet is cut to it; one wholly outside is an error.
- `--room id [--margin n]` on `dungeon render` crops round a room, its doors and the first `n` cells (default 2) of each
  corridor that leaves it. `id` is the room's id or its label's first word (`F.3` for `F.3 The Hall`). Repeat `--room`
  to crop round all of them (`--room A.9 --room A.13`). `--room` and `--crop` are exclusive.
- `--fit WxH[mm|px]` picks the `ppu` that fits the crop, or the whole map, in the box with its aspect kept (px when no
  unit). With `mm` the SVG's `width` and `height` are in millimetres (96 px to the inch), so one side is exactly the
  box's (`--fit 180x260mm` on the 16 x 184 ravine: 260 mm tall, 22.61 mm wide). `--fit` and `--ppu` are exclusive.
- Furniture follows the crop: the legend, scale bar, compass and title sit inside the window's frame, and the scale bar
  is sized to the window. Grid lines and grid coordinates, and room numbers, stay the full sheet's: a square on a region
  map has the name it has on the sheet.
- `--json` of a render adds `crop` (the window drawn, in map units; the whole sheet when none was given), `ppu` (the
  one used), and `svg` (`{width, height, unit}`, as written in the SVG); `size` stays the render in pixels. The SVG's
  `viewBox` is the window in sheet pixels, so a crop and the full render share coordinates. A render with none of the new
  flags is unchanged, byte for byte.
- Tests: `src/crop.test.ts` on the `ravine` (16 x 46 crop round E.2, `--fit 180x260mm` whole), `warren` (`--room F.3
  --margin 2`) and `keep-flat` (`--room A.9 --room A.13`) fixtures; a crop's sheet layers are compared with the full
  render's as SVG text.

**Facts read back from a map** (`artgen map facts`, `artgen dungeon facts`; both take `--file` or an id, and `--json`)
- `artgen map facts --file … [--at x,y …] [--area x,y,x,y,…] [--above river|lowest] [--radius n]`. For each `--at` point (map
  units, or a cell name such as `C4`): the terrain, the height in `topo.unit`, the slope (the gradient in `topo.unit` per
  `scale.unit`, and a band: flat, gentle, steep, cliff) and the nearest river and road with their distance. For each
  `--area` (a rectangle `x0,y0,x1,y1`, or an outline of three or more x,y pairs): the share of each terrain, the lowest
  and highest ground, and the rivers and roads that cross it with where each enters and leaves (null when it starts or
  ends inside). With neither: the rivers drawn by edits and the roads as point lists, the rivers the generator traced
  (`generatedRivers`) apart from them, the hilltops and hollows with their heights, and each terrain's share. `--above
  river` adds each point's height over the nearest river; `--above lowest` its height over the lowest ground within
  `--radius` (map units, default 5).
- `artgen dungeon facts --file …`: each room's box in cells and in the scale unit, its shape, number and doors; each
  corridor's ends, doors and length; each exit (a corridor end at a point) with its point and the nearest map edge; the
  overlapping room pairs with the cells they share; the rooms no corridor reaches.
- Positions are coordinates, never bearings; lengths and distances come in map units (`map`) and in the scale unit
  (`scale`). Every result carries `version` and a `rules` block with the numbers below.
- **Rounding, which is part of the format.** The same file gives byte-identical `--json`. Heights, and heights above a
  reference, are the nearest whole multiple of `topo.interval`. Terrain shares are whole percent, adding to exactly 100
  (largest remainder; a terrain that rounds to 0% is left out; equal shares go in the order of the terrain list).
  Positions, lengths and distances are rounded to 0.1 map unit, and a scale-unit value is that rounded value times
  `scale.perCell`, to 0.1. A change to any of these changes what a consumer reads, so it is a format change: it bumps
  the map or dungeon format version, with a line here.
- The thresholds are stated in the same way: a slope is the height change across a 1-unit window, as rise over run in one
  unit (`topo.unit` and `scale.unit` must both be lengths artgen knows: in, ft, yd, mi, m, km; otherwise the band is
  null), flat below 0.05, gentle below 0.2, steep below 0.6, cliff from there. A hilltop or hollow is a summit that
  stands at least 2 `topo.interval`s clear of the saddle that joins it to higher (or lower) ground; a hollow is on dry
  ground. A river or road is listed as a point list thinned to within 0.25 map unit of its line. `--above lowest` counts
  water as 0.
- A map's rivers now say where they came from (`source`: `generated` or `edit`) in the engine's field; nothing in
  `map.json` changes.

**Map requirements and `map check`** (artgen A2; `require` is an optional field, so map format 1 and its version are unchanged)
- `require` in `map.json`: a list of what the ground must be, each entry an `id` the consumer chooses (letters, digits, `-`,
  `.`, `_`; unique) and a `kind`:
  - `terrain`: `area` (a shape, as an edit takes it: `{circle}`, `{poly}` or `{stroke, width}`), a `terrain` and the `share`
    (0 to 1) of the area it needs: `{"id": "C-ground", "kind": "terrain", "area": {"poly": […]}, "terrain": "forest", "share": 0.8}`.
  - `height`: `area`, `low` and `high` in `topo.unit` above the waterline (`high` at most `topo.maxElevation`) and an
    optional `share` (default 0.9) of the area that must stand between them.
  - `path`: `path` `"stream"` or `"road"`, `points` (x,y pairs) and a `tolerance` in map units (default 1): every point
    must lie within it of the line. A stream may carry `width` and `delta`, as a `river` edit does.
  - `clear`: `area`, which no *generated* river may enter. The streams and roads the file asks for, and its edits, are the
    consumer's own and may cross it.
  - Every entry may carry `blend` (map units; default `gen.feature`), the distance outside its area over which it fades.
- **Generation shapes the ground to the requirements; it does not paint.** Nothing is overwritten after the readability pass.
  Each requirement is felt in full inside its area and fades over its `blend` outside it, with an edge that wanders on noise,
  so a wood has a wood's edge and not the polygon's. A `terrain` pulls moisture and height towards what the generator
  classifies as that terrain (forest: wet, low-lying; marsh: wettest and lowest; rock: high) and the generator classifies as it
  always did. A `height` raises or lowers the field before classification, so the contours follow: a rise has a crown, and a
  wall rises away from the way it faces. A terrain and a height over the same ground take the part of the terrain's band
  inside the height's; where they do not meet the stated height wins and the terrain is named unmet. A `stream` carves its
  valley (a bed that never climbs, walls rising over a few squares) and is a river with `source` `required`; a `road` is routed
  through its points on a least-cost path that prefers gentle slope and avoids water, and keeps to every point. Generated rivers
  stay out of every `clear` area (a river that would enter it ends short of it). `gen.rivers` is still a count, and at 0 only
  the streams the file requires exist.
- `artgen map check <id>|--file … [--json]` lists every requirement with what it measured and whether it is met, and exits 1
  when any is unmet or the file has format errors. A line is `id kind what measured op needed met|unmet`, for example
  `C-forest terrain forest 0.71 < 0.80 unmet` or `B-road-clear clear rivers 0.00 <= 0.00 met`. `--json` gives
  `{version, file, ok, errors: [{path, message}], requirements: [{id, kind, what, measured, needed, op, met, text}], unmet: [ids]}`;
  `measured` is null when there is nothing to measure (a path that was not drawn). A terrain share is read as `map facts` reads
  an area: whole percent of the samples inside it. A file with format errors, found as `dungeon check` finds them (each with its JSON path;
  not JSON; a newer version), is not generated from. A map with no `require` is `ok`.
- **Fixed by seed.** The same file gives the same field and the same answer; artgen never reseeds. A consumer that reseeds does so
  knowing which requirement failed. Where two requirements cannot both be had, the later one wins the ground and the earlier is named.
- A map with no `require` generates exactly as before (tested against the hashes of three maps from before this change).
- `map facts` lists a required stream with the drawn rivers (`features.rivers`), with `source` `required`.
- Cases: `frontier` (the Frontier at 200 yards a square, 106 x 141, nine requirements, all met at its seed; no generated river
  enters `B-road-clear`; C's forest edge has no run of more than 4 squares along a row or column), `frontier-unmet` (C also
  needs rock at 0.9: `check` exits 1 naming `C-ground` alone) and `ravine` rebuilt with `require` in place of the hand
  `paint`, `elevate` and `river` edits (rock walls of 30 to 40 ft, a stream up the path, `gen.rivers` 0; the walls'
  contours run along the gorge). The Frontier's areas were placed in artgen from the brief's outline: see its `case.md`.

**Symbols, and sizes against the page** (artgen A6, A7; every addition is optional, so map format 1 and dungeon format 1 and their versions are unchanged)
- New symbols, each in `map symbols` or `dungeon symbols`, drawn, and in the legend when used:
  - Map `cave-mouth`: an opening in a cliff line, facing its `angle`; and map `gate`: a break in a wall line. A map symbol gains
    `angle` (degrees clockwise from east, as a dungeon symbol's), and `map symbol --angle`.
  - Dungeon `stairs-up` and `stairs-down` (a wedge that widens the way it climbs, a solid arrow; a wedge that narrows the way it
    falls, dashed treads and an open arrow), each pointing its `angle`; `curtain`, along a room edge or across a passage; `dais`, a
    raised floor drawn by its outline; and `gate` (the map's), which a wall's gate uses. Plain `stairs` stays.
  - Legends: a map's legend lists `cave-mouth` and `gate` when used. A dungeon has a `legend` layer, off unless the file says
    `"legend": true` (`dungeon style --legend on`), listing every symbol the overlay uses; so a file that does not ask for it renders as before.
- **Page scale.** `map render` and `dungeon render` take `--page-scale <px per mm>`, and `--fit` sets it (the SVG is 96 px to the inch).
  Label sizes, symbol sizes and stroke widths are then set on the page, not by the square: place labels 9 pt, notes 7 pt, regions
  12 pt, water 8 pt; dungeon names 9 pt, notes 7 pt, areas 12 pt, room numbers 8 pt, room names 8 pt; symbols 5 mm. A label's `size` is a
  multiple of its kind's default, and a symbol's `scale` of 5 mm. Furniture (the legend, scale bar, compass, title) and the terrain's
  stroke widths follow the page too. Without a page scale sizes follow `ppu` as before and every existing file renders byte for byte as it did.
- **Labels kept off one another.** With a page scale, a label that would overlap another label, a symbol (or a room's badge and name, on a
  dungeon) moves to the nearest free side of its anchor (right, left, above, below, the diagonals, then further out), staying on the sheet.
  `--json` of a render adds `pageScale` and `unplaced` (`[{index, text}]`: the labels that found no free spot; they stay where they were).
- Cases: `ravine` (the cave mouths are `cave-mouth`, angled across the gorge; labels lost their half `size`), `frontier` (A is a `castle`),
  `shrine-crypts` (M.6 `stairs-up` toward M.2, M.13 `stairs-down` toward L.5), `keep` (A.10 has a `dais`).

**Underlay, walls, towers, gates and room fills** (artgen A5; `underlay`, `walls`, room `fill` and `legend` are optional fields in `dungeon.json`)
- `underlay`: `{ "map": "map.json", "origin": [x, y], "scale": 0.5 }` (+ optional `theme`: `color` default, or `bw`). `map` is a map file, its path
  from the dungeon file's folder; `origin` is the map unit at the dungeon's top-left corner and `scale` the map units in one cell (a 5 ft
  cell on a 10 ft sheet: 0.5). The render draws the map's terrain, rivers, contours and roads under the rooms, cropped to the dungeon's
  extent (and so cut by `--crop` like everything else); the map's own legend, title, compass, scale bar, grid, labels and symbols are off and the
  dungeon's are kept. The engine reads no files: `renderDungeonSvg` takes the parsed map as `underlay: { map }`, and the CLI reads it.
  `dungeon check` reports a map file that is not there. With `hatch: none` the underlay shows between the rooms, not white.
- `walls`: a list of `{ id?, rooms | poly, thickness?, inset?, towers?, gates? }`. A wall follows the convex hull of the footprints of
  `rooms` (ids) moved out by `inset` cells (default 1), or `poly` (x,y pairs) as given; `thickness` is in cells (default 1). `towers`:
  `{ shape: round|square, size?: 3, at?: "corners" | [vertex indices] }`. `gates`: `{ at: [x, y], kind: gate|postern, room?, width? }`: the
  point is snapped onto the wall; a `gate` (2 cells wide) has a tower each side, a `postern` (1 cell) none; the wall is cut at each and the
  `gate` symbol set into the cut, turned along the wall. New layer `enclosure`.
- Room `fill`: `floor` (as now, the default), `building` (roofed: a plain tone, a ridge, thin walls; layer `buildings`), `yard` (open ground:
  no walls, no fill, the underlay showing through) or `cellar` (a dashed outline drawn above everything else; layer `cellars`). Only `floor`
  rooms take the hatching and the grid. New layers: `underlay`, `buildings`, `enclosure`, `cellars`, `legend`.
- `dungeon facts` gains `walls` when the file has them: each wall's corners, towers (with where each stands and why), gates (point, wall angle,
  width, the room it opens into, its towers) and whether each room's footprint is inside it. Files without walls give the facts they gave.
- Cases: `keep` is now the upper level (A.1 to A.11: A.8 a yard, the rest buildings, an underlay of a 66 x 54 square map at 10 ft with a rise, a
  wood and a road to A.1, one wall with round towers at the corners, a gate at A.1 and a postern at A.2, and a dais); `keep-cellars` (A.12 and A.13 as
  cellars over the same underlay); and `keep-flat`, the first drawing of all thirteen rooms, kept as it was for its overlap and crop facts.
  The upper rooms were nudged by hand (A.4 one cell west) until setting_builder T4.6 sets each building's place with its footprint.

**Hand edits kept across regeneration** (artgen A8; `origin` is an optional string, so the format versions are unchanged)
- `origin` on every entry: a map's `edits`, `require`, labels and symbols; a dungeon's rooms, corridors, walls, labels and symbols. An entry
  with none is a hand entry. `--origin` on the per-change commands (`map edit`, `map label`, `map symbol`, `dungeon room add`, `link`, `label`,
  `symbol`).
- `artgen map sync <id>|--file target.json --from new.json --origin tables` and `artgen dungeon sync …`: every entry of that origin in the
  target is replaced by the entries of `new.json` (each of which must carry that origin, or the sync is refused); every other entry is kept,
  in order, after the generated ones, so a hand `elevate` still shapes ground made from requirements and a hand `x` is applied last.
  A room keeps its id across a sync when `new.json` gives the same id. A file with no `origin` anywhere is all hand entries, and a sync
  of an origin that is on neither side leaves it unchanged. `--json` is `{version, origin, lists: {name: {removed, added, kept}}, conflicts}`.
- **Conflicts are reported, never resolved silently** (exit 0; the report is the finding):
  - `dropped`: a kept entry (a corridor, a wall) that refers to a room the sync removed is dropped.
  - `overridden`: a hand edit to a field of a generated room. `room move` and `room set` on a room that has an origin record the fields in
    `hand` (`["x"]`); the sync keeps the table's value and reports the hand one (`entry`, `field`, `hand`, `table`). A hand value equal to
    the table's is not a conflict.
  - `inside-room`, `over-mark`: a hand label or symbol that now lies inside a room, or within 0.75 cell of another mark, where it did not
    before the sync.
- Cases: `ravine` (marks, road and requirements `origin: tables`, two hand `elevate`s that a sync keeps after them), `warren` (every entry
  `tables`, a hand `web` in F.3, F.4's `x` moved by hand) and `shrine-crypts` (a hand label that a resized M.8 covers).

**Dungeon maps: denser layouts, links, exits and checks** (every addition is an optional field, so dungeon format 1 and its version are unchanged)
- **Grid as size, dimension and sub-grid.** `artgen dungeon grid <id> --size 10 [--unit ft] [--sub on|off] [--show on|off]`
  (the shorthands `10`, `5`, `10+5` and `none` still work); MCP `dungeon_update` takes `grid_size`, `grid_unit`, `sub_grid`
  and `show_grid`; the Dungeon Map tool has three controls in place of the grid menu. The file still keeps `grid.size` in
  squares: a size must be a whole number of squares, and the sub-grid (a line at every square) needs a grid of two or more.
- **Drawing checks.** `artgen dungeon check` goes on past the file's own errors to what draws wrongly: a room outline that
  crosses itself or has no floor (errors), and rooms laid over each other, a room off the sheet, a corridor that runs
  through a room it does not join or across another corridor with no junction, a corridor that never leaves its room (so
  its door is not drawn), an exit that ends inside a room, a repeated bend or corner, a label or symbol off the sheet, a
  symbol under a room number and labels on labels (warnings). `--json` adds `warnings: [{path, message}]`; only errors
  make it exit 1. The commands that change rooms, corridors and marks print the first five warnings. MCP `dungeon_check`;
  the Dungeon Map tool lists them under **Problems**, and a click shows the room or place.
- **Links.** A label and a room may carry `href`: an `http(s)` address, a path relative to the map (`level-2.svg#M.14`)
  or an `#anchor`; any other scheme (`javascript:`, `data:`, `file:`) is refused. The SVG wraps the label, or the room's
  number and name, in a link; the PNG draws them as before. `dungeon label … --href URL`, `room add|set … --href URL`
  (`--href none` removes it); MCP `add_labels[].href`, `add_room`/`set_room` `href`; link fields in the Dungeon Map tool.
- **Furniture beside the map.** `furniture: {place: over|outside|auto, side?: bottom|right}` sets where the title, scale
  bar, compass and legend go: `over` the map in its corners (the default, as before), `outside` in a band below or right
  of the map, or `auto`: in the band only when its corner would cover a room, corridor, wall, badge or mark. The band
  wraps at the map's edge, the map gets a thin frame, and the render grows by the band (`render --json` reports the
  whole size; `--fit` fits map and band on the page). `dungeon style … --furniture outside [--furniture-side right]`;
  MCP `dungeon_update` `furniture`; a menu in the Dungeon Map tool.
- **Corridors.** A room end may name the wall it leaves by (`{room, side: n|e|s|w, offset?}`), so several corridors leave
  one room by different walls, each square to its wall (a Z or an L between two walls). An end may join another
  corridor (`{corridor: id, near?}`): a T or a cross on its centre line; corridors take an optional `id` for this, a
  ring of joins is refused, and `facts` reports `joins`. `route: around` runs along the grid round the rooms in the way.
  `curve: smooth` draws a curve through the ends and bends. `style: natural` draws a passage with rough, uneven walls
  (seeded by `seed`, else its id). `dungeon link … --from-side e --to-side n --route around --curve smooth --style
  natural --id main`, `link <id> corridor:main r3`; the same fields on MCP `link`; the Corridor tool meets rooms at the
  centre or the wall clicked, joins a corridor when one is clicked, and sets route, curve and walls. Removing a room or
  corridor removes the corridors that join it. Rooms and passages that overlap now always fill as one floor, whichever
  way their outlines run (an odd-shaped room drawn anticlockwise over another used to leave a hole).
- **Exits off the map.** A point end may carry `exit: {text, href?, fade?}`: the corridor fades to white over its last
  `fade` cells (default 3) before the sheet's edge (or before the point, when it lies on the sheet), and a white box with
  a black border at the edge holds the note, wrapped to stay narrow, linked when `href` is set. A new `exits` layer
  (`--layers exits=off`). `dungeon link <id> r4 41,12 --exit "To the river caves" [--exit-href …] [--fade 2]`; one-room
  exits take a note after the door (`--exits n:door:Up to the keep`); MCP `link` `exit`, `dungeon_new` exits `text`;
  `facts` reports each exit's `text` and `href`; an exit-note field per corridor in the Dungeon Map tool.
- **Rooms that share a wall.** With `style.sharedWalls`, floor rooms that touch keep the wall between them (walls are
  drawn by stroking every floor and filling every floor over it, so it vanished). It is on by default only in a file with
  `connections` or `blocks`, so a file without them renders byte for byte as before, its touching rooms one floor;
  `dungeon style --shared-walls on|off|auto`. New optional `connections: [{a, b, at?, kind?,
  width?}]`: a door (any door kind) or an `open` gap in the wall two rooms share, no corridor needed; `at` picks the
  place on the wall (default: the middle of its longest stretch, on the grid). `facts` lists each room's `connections`
  and counts them as reaching it; `check` warns about a connection between rooms that share no wall, or one wider than
  the wall. `dungeon connect <id> r3 r4 [--kind secret|open] [--at x,y] [--width 2]`, `disconnect <id> <i>`; MCP `connect`
  and `disconnect` ops; a **Connect** tool (click the shared wall; click again for the next kind) and a connections list
  in the Dungeon Map tool. Removing a room removes its connections.
- **Blocks.** New optional `blocks: [{id, shape: rect|octagon|circle|poly, x, y, w, h, points?, split: {mode:
  bsp|rows|cols|grid|cuts, min?, cuts?, seed?}, doors?}]`: one shape split into rooms that share walls, joined by
  connections (a tree so every room is reached, plus a share `doors` of the rest; some secret, some open). `bsp` cuts
  at random whole cells down to rooms about `min` across; `rows`, `cols` and `grid` cut evenly; `cuts` at the lines
  given. A non-rectangular block (a hexagon, a circle) is cut to its outline, its small corners joined to a neighbour.
  The rooms (`<block>-1`, `<block>-2`, …) and connections are written with `origin: "block:<id>"`: ordinary rooms to
  move, rename or key; splitting again replaces them where they stood, keeps every other room in its place (so room
  numbers hold), and reports the corridors it drops. `dungeon block <id> add hex --at 2,2 --size 18x16 --split grid
  --min 4`, `block <id> split <bid> [--seed n]`, `block <id> rm <bid>`; a block id in `link` stands for its room nearest
  the other end. MCP `add_block`, `split_block`, `remove_block`; the Room tool's **split into rooms** option and a
  Blocks list (split again, remove) in the Dungeon Map tool.
- **Dense and block layouts from the generator.** `gen.layout`: `scatter` (the default, as before), `dense` (rooms
  packed side by side, each set against one already placed where it shares the most wall, joined through their shared
  walls by doors and openings; `gen.density` is the share of the sheet to fill, default 0.5) or `blocks` (a few blocks,
  rectangles or with `gen.round` an octagon or hexagon, each split into rooms, joined wall to wall by corridors that go
  round the rest). `gen.loops` sets the extra connections, `gen.doors` the share that are doors rather than openings.
  A scatter generation clears connections and blocks. `dungeon gen <id> --layout dense --density 0.6`; MCP `gen.layout`
  and `gen.density`; a layout menu in the Dungeon Map tool's generator.

**Limits**
- A map may be up to 200 squares a side (was 120), so a 1-mile gorge fits at 10 yards a square. Raising a limit
  extends map format 1: files that were valid stay valid.

## 0.10.0 — 2026-10-18

Two new map tools for tabletop RPGs, and the fixes from the first production run: 70 assets in megadungeon, 371
scored passes on 0.9.0.

**Terrain maps** (`/artgen-map`, `artgen map …`, MCP `map_*`, the image tools' **Terrain Map**)
- A regional hex-crawl map or a local battle map generated from a seed, shaped with ordered edits: paint terrain,
  raise and lower ground, rivers and roads. Topographic contours, shaded terrain (water, marsh, sand, desert,
  grassland, scrub, forest, rock, snow), a square or hex grid, labels and symbols, legend, scale bar and compass.
- Rivers are smooth water ribbons that widen from source to mouth, with a filled flare where they meet the water.
- Renders in colour and in black and white, as SVG and PNG. Label fonts (SIL OFL) ship in `tools/artgen/fonts/`.

**Dungeon maps** (`/artgen-dungeon`, `artgen dungeon …`, MCP `dungeon_*`, the image tools' **Dungeon Map**)
- One room (rectangle, circle, octagon, cave or any polygon, with exits) or a complex of rooms and corridors with doors
  (secret, locked, portcullis, arch), generated from a seed or laid out by hand.
- Black and white with hatched rock and thick walls, a 10 ft grid with an optional 5 ft sub-grid, room numbers, labels
  and symbols (stairs, pillars, statues, altars, chests, traps, pits, pools…). SVG and PNG.

**Production fixes**
- The final is the best version, not the newest. Approval and export used the last finish even when an earlier
  version scored higher; about 15 of 70 assets shipped below their best. Gate-passing versions come first, then the
  best blind score, then the best own score. `status` and the gallery show `final≠best` when a higher score lost.
- The analytics budget suggestion now reports a finishing pass that loses. It judged the last finish per asset and
  never counted finish regressions; it now uses the first finish (mean ≤ 0, or at least 30 % of assets regressed) and
  gives its share of the tokens. When every kind is under the minimum, the batch is judged as a whole.
- Heights fail. An upright character or creature more than 15 % off its brief height fails the gate
  (`review.heightFail`); props, low bodies and first-person billboards still only flag. The roster and the gate
  measure height the same way: the tallest frame of the first state.
- `feedback --by roster` (MCP `by: "roster"`) lets the agent start a revision from a roster note. It is recorded as
  the agent's (an `x` pass within `review.rosterRevisions`), never as the user's.

**New defaults** (in every project's config; a version the user already approved stays final, so updating reopens no
finished asset)
- `review.finish: "auto"`. The finishing pass runs only when the base's review names a finish-level problem
  (outline, banding, clusters, jaggies, stray pixels) or the base scores at least `approveMin`. In megadungeon it
  averaged −0.06, regressed 30 % of assets and used about a third of the tokens. `"always"` restores the old behaviour.
- The blind re-score chooses and gates the final. A blind miss gets its own revision budget
  (`review.blindRevisions: 1`), so a gate revision no longer uses it up.
- A roster after v1 (`review.earlyRoster`). `make` holds every v2 until each non-tile asset has a scored v1 and a
  `roster --stage v1` review is recorded; its notes go into each asset's v2 step. The final roster runs before the
  gallery (`make` names it).
- The gallery labels assets under `approveMin` **BELOW BAR**, and the skills ask about them separately at approval.
- The roster pages past 26 assets in one call (`roster-lineup-N.png`, labels AA, AB…).
- `review.sheetDetail: { "r1": "low" }`. A low-detail sheet shows the first facing at 3× beside the previous version
  only, for about half the image tokens. `review --detail low|full` overrides it.

**Briefs and templates**
- Material lint: `brief add` warns, and `brief lint` / MCP `brief_lint` list, materials a brief names that its kind's
  ramps leave out (a lute on a character without wood, steel on a creature without metal, lava on a tile without glow).
- An iso walker template (`iso/character-walk`). Iso characters no longer start from the top-down walker.
- Body rigs, top-down and iso: `--body quadruped | serpent | flyer | large`. Each has four facings, a walk, a `ground`
  anchor and face anchors for the face-first finish.

**Cost and robustness**
- Review tiers: `models.reviewEarly` (r1 and r2), `models.blind` and `models.roster`. The skills recommend a cheaper
  reviewer early and the strong model for revisions, blind scores and the roster. Analytics reports Δ per 1k tokens
  per tier.
- `score --agent-tokens-in <n>` (MCP `agent_tokens_in`) records the context each maker and reviewer read, and
  analytics counts it in the cost.
- `make --wave <n>` keeps only n assets in flight. A version that was written but never reviewed comes back as a
  `resume` maker packet, so a respawned maker continues it instead of starting over.
- `fix.jaggies` leaves an iso tile's 2:1 diamond rim alone.
- `review --scene`: the sprite at game zoom on the background, a floor, and in front of a wall.
- The image tools' project engine follows the same pass logic, so the web app and the CLI pick the same final.

## 0.9.0 — 2026-10-10

First tagged release, and the first build actually published to the `artgen-dist` branch (see the last entry).

- MCP server: the full tool set — `finish`, `make` (with the parallel round), `gallery`, `feedback`, `approve` (the
  user's call only: needs `user_approved`), `texture`, `fx`, `export`, `restyle`, `analytics` join the direction and
  pipeline tools; asset arguments take a brief id; `direction` takes a bench name; quick looks write under
  `art/sheets/`.
- Parallel make: `artgen make --parallel <n>` returns a round of maker packets (one subagent per asset, each owning its
  `art/assets/<kind>/<id>/`) and the main agent's review steps; new `art-maker` subagent; the asset-production skill
  and `/artgen-make` describe the rounds.
- Analytics v2: `artgen analytics --across <roots> [--apply]` pools ledgers across projects and recommends revision
  passes and image-token caps per kind, model/effort per stage, with evidence and confidence; `--apply` merges the
  config patch.
- New projects: `artgen init` writes per-kind revision passes from those recommendations (textures 2, props 4).
  Existing projects keep their config.
- Runtime 1.2.1: the three.js adapters keep translucent shadow pixels (alpha cut-out 0.5 → 0.02); `loadPack` warns when a
  pack carries unapproved drafts (`onDrafts`).
- Export: `assets.ts` prefixes pack URLs with Vite's `BASE_URL`, so games served from a sub-path (GitHub Pages) load.
- CLI: `--help` describes the tool and lists every command; unknown commands say so; `texture` / `fx` explain an
  unlocked direction.
- Skills and commands no longer cite the design docs; the `artgen` skill defines every rule number the others use.
- Python client (`python/artgen`): `Artgen(project).render / review / texture / fx / export / …` over the CLI's
  `--json`, returning dicts and Pillow images; quickstart notebook.
- Release automation: `scripts/artgen-release.mjs` (version bump in lockstep, changelog), the `artgen-release`
  workflow (tag `artgen-v<version>` → tests → `artgen-dist` branch + `artgen-dist-v<version>` tag → GitHub release),
  optional npm publish of the runtime.
- Fixed: the publish step failed on the first publish (no `artgen-dist` branch yet), so no earlier build ever reached
  the branch and `npx …#artgen-dist init` could not work until this release.

## Before 0.9.0 (untagged builds, never published)

- 0.8.0 — breadth: views, voxel raster/toon, normal maps, textures and tiles, effects and animation, first-person;
  runtime 1.2.0 (sub-frames, additive blend, lit billboards).
- 0.7.0 — the image tools' Art Direction / Asset Review / Asset Lab: skills explain their ledger lines and locks.
- 0.6.0 — independent review (blind re-scores, roster review, real-world heights, silhouettes); 0.6.1 — effect briefs
  name a drawable object.
- 0.5.0 — per-frame anchors in packs, frozen animation contracts, held frames, face-first character finish.
- 0.4.0 — the runtime: Pixi.js / three.js / Canvas 2D adapters, `export --runtime`.
- 0.3.0 — production: asset-production skill and commands.
- 0.2.0 — the committed install and the art direction workflow.
