---
name: settlement-map
description: Make settlement maps for tabletop RPGs with artgen — a hamlet, village, town, city or castle laid out from plain shapes as a referee's reference, generated from a seed or drawn by hand, and each building's floor plan close up. Roads (highway, street, lane, alley, path, track), water (river, stream, canal, moat, pond, lake, sea) with bridges, walls (curtain, stone, palisade, fence, hedge, drystone, ruined, cavern) with towers, gatehouses, gates and drawbridges, buildings (house, inn, smithy, temple, keep, tower, …) with roofs, fields, gardens, woods and squares, trees, and furniture and fixtures in the rooms (beds, tables, hearths, forges, altars, stairs, wells, carts…). Colour or black and white, with a grid; fits a terrain map. Renders SVG and PNG. Use when the user wants a village, town, city, castle, keep, fort, manor, farmstead or market map, a building's interior or floor plan, or wants to change, key or export one.
---

# Settlement maps

A settlement is one file, `art/settlements/<id>/settlement.json`: settings, **roads**, **water**, **walls** (with
towers and gates), **buildings** (each with its **floors**: rooms, doors, windows and furniture), **areas** (fields,
gardens, woods, squares), **trees**, **props** (site fixtures) and an **overlay** of labels and symbols. Every render is
rebuilt from it into `art/settlements/<id>/out/` (gitignored). The user may also open the same file in the image tools
web app (**Settlement Map**), draw on it and save it back: always re-read it (`node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement show <id>`) before
changing it. CLI: `node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement …`; the `artgen` MCP server has the same operations as `settlement_*` tools
(images come back inline).

Two views of one file:
- **site**: the whole settlement, buildings blocked out as roofs (or as outlines, or cut away to their ground floor);
- **plan**: one building's floor close up, with walls, doors, windows, stairs and furniture at true size.

Site coordinates are **cells**, x right and y down: 5 ft for a hamlet, village or castle, 10 ft for a town or city
(`settlement show` says). A building's floors use **plan cells** of 5 ft measured from the footprint's top-left corner
before the building is turned by its `angle`. Anywhere a point is asked for you can also give a cell name (`C4`).

## 1. Ask, then create
Ask only what changes the map: what kind (hamlet, village, town, city, castle) and roughly how big; walled or not
(palisade or stone); what water (a river, a lake, a coast, a moat); a castle in it; whether every building needs a floor
plan now or only the ones the party will enter; colour or black and white. If there is a terrain map of the region,
put the settlement on it. Then one of:
```
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement new <id> --kind village --title "Brookby" [--seed n]           # generated (roads, buildings, fields, trees)
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement new <id> --kind town --wall stone --water river --interiors    # every building with its floors laid out too
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement new <id> --kind castle --water moat                              # curtain wall, gatehouse, keep, hall, chapel, outer bailey
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement new <id> --kind village --map vale --at 12,20                   # on terrain map "vale", its top-left at map units 12,20
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement new <id> --empty --size 60x40                                   # a blank sheet, to draw by hand
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement render <id>                                                     # SVG + PNG; open the PNG and look at it
```
Over a terrain map the map's rivers, lakes and sea become the settlement's water, its forest becomes woods, and roads
keep to gentle slopes; the map is drawn under the sheet. `layers` on the file's `underlay` leaves parts of it out:
`settlement update <id> --underlay '{"map": "../../maps/vale/map.json", "origin": [12,20], "scale": 0.01, "layers": {"rivers": false, "roads": false, "contours": false}}'`.

### From a list of places: `settlement layout`
When the places are already decided (a table of buildings with sizes, which street each stands on, how far and which
way they lie from one another, the gates), write them as a graph and lay it out, in place of `settlement new`:
```
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" schema settlement-graph --keys                                   # every key of the graph, with its line
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement layout <id> --graph town.json [--seed n] [--tries 8]  # writes the settlement; the report says what it held
```
```json
{ "kind": "village", "buildings": [{"id": "inn", "kind": "inn", "w": 8, "h": 6}, {"id": "h1", "w": 4, "h": 4}, {"id": "temple", "kind": "temple", "w": 8, "h": 12, "turns": true}, {"id": "market", "kind": "market", "w": 12, "h": 10}],
  "streets": [{"id": "high", "from": {"gate": "north"}, "to": {"gate": "south"}, "past": ["inn", "h1", "market"], "label": "High Street"},
              {"id": "lane", "kind": "lane", "from": {"street": "high"}, "past": [{"id": "temple", "side": "left"}]}],
  "gates": [{"id": "north", "bearing": 0, "kind": "gatehouse"}, {"id": "south", "bearing": 180}],
  "ties": [{"a": "market", "b": "temple", "distance": 18}], "wall": {"kind": "palisade", "gap": 3}, "spacing": {"gap": 2, "setback": 1} }
```
- A **building** is `w` cells along its front and `h` back from it; an area kind (`market`, `square`, `yard`, `garden`…)
  is drawn as open ground. `at` fixes one in place (its top-left, in the graph's frame); `outside` stands it beyond the wall, by at least the wall's `gap`.
- A **street** runs past its buildings in order (`past`), each on a side (alternating, or `{id, side: left|right}`),
  facing it and turned with it; it starts and ends at a gate, on another street, or at a building. A building lines
  the first street that names it. `crosses: ["other"]` lets it cross that street at a junction (a grid of streets).
  `fill: {"kind": "house", "share": 0.6}` lines it with unkeyed buildings round what is placed: lots along both sides
  (or `side: left|right`) at that share of its frontage, `w` × `h` cells each (default the kind's size), left empty
  where one would crowd a building or stand across a street.
- **Ties** hold two buildings' centres `distance` cells apart, b on `bearing` (degrees from north) from a: places a
  table gives by bearing and distance. **Spacing** is a target: `gap` to each building's nearest neighbour, `least`
  closer than which is a fault, `setback` from a street's edge.
- **Water** is written as the settlement file's own, in the graph's frame: `"water": [{"kind": "river", "points": [-90,0, 100,8], "width": 8}]`.
  Buildings and walls keep out of it, and a street that crosses it gets a bridge.
- **Sights**: `"sees": [{"from": "watch-house", "to": "landing"}]` keeps buildings off the line between two places (buildings,
  open areas or gates). A wall is not counted.
- **Several settlements** on one sheet: `"settlements": [{"id": "west", "at": {"x": -45, "y": 0}, "buildings": […], "streets": […],
  "gates": […], "wall": {…}}, …]`, with ids unique over the sheet. `at` is about where its middle lies. The graph's own `buildings`
  and `streets` are then what lies between them: `{"kind": "lane", "from": {"gate": "west-gate"}, "to": {"gate": "east-gate"}, "past": []}`.
- The **wall** is drawn round what stands inside it, each **gate** at its bearing where its street meets the wall, and
  a road out of each gate to the sheet's edge.

The report lists each building's place in the graph's frame (`places`, with `origin` on the sheet), the gaps, each tie
against its target, each street, the energy by term and the **faults**: ties a quarter off or 45° off, buildings
too close or across a street, an `outside` building the wall reaches, whatever leaves the `footprint` (a side in cells or a
polygon that buildings, streets and wall stay on), what stands in water or in the way of a sight, streets that cross (not named in `crosses`) or turn past `bend`; each street with a
`fill` says how many it `filled`. With faults, try other seeds or more `--tries`,
loosen what cannot all hold, or fix the rest by hand (everything it writes has origin `graph`).

## 2. Shape the layout
Big changes with the generator, then fix things one by one. Render and look after each round.
```
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement gen <id> --seed 7                                    # another layout, same settings
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement gen <id> --buildings 40 --density 0.8 --streets radial --wall palisade --water lake --trees 0.6 --fields 0.3 --market on --castle off
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement building <id> add inn --at 20,14 --size 8x6 --label "The Drowned Rat" --angle 15
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement building <id> add temple --at 30,8 --size 8x12 --shape T --roof hip
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement building <id> add tower --at 4,4 --size 5x5 --shape circle            # roof: cone; a keep: --roof battlement
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement building <id> move b3 --at 22,18 | set b3 --kind shop --stories 2 | rm b3
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement road <id> add street --points 0,20,30,18,60,22 --curve smooth --label "Mill Road"
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement water <id> add river --points 40,0,38,30,44,60 --width 6             # lines: river stream canal moat; areas: pond lake sea
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement wall <id> add stone --points 5,5,55,5,55,45,5,45 --closed --towers round --tower-every 12
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement wall <id> gate 0 --at 5,25 --kind gatehouse --drawbridge              # gatehouse | gate | postern | opening
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement area <id> add field --points 60,30,78,30,78,44,60,44 --label Barley      # field garden orchard wood scrub marsh graveyard market square yard paddock rubble beach
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement tree <id> scatter tree --area 0,0,20,0,20,12,0,12 --count 25 | tree <id> add boulder --at 12,30
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement prop <id> add well --at 28,22 | prop <id> add cart --at 24,20 --angle 90
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement road|water|wall|area|tree|prop <id> rm <index>                        # indices from settlement show
```
Generating again replaces everything the generator wrote (origin `gen`) and keeps what was added by hand: if the user
wants "the same village but …", edit — don't regenerate. Bridges are drawn on their own where a road crosses water.
Wall kinds: `curtain` (a castle's thick, crenellated wall), `stone` (a town wall), `palisade`, `fence`, `hedge`,
`drystone` (a field wall), `ruined`, `cavern` (an underground settlement's rough rock edge: closed round the settlement,
everything beyond it is drawn as solid rock).

## 3. Floor plans
```
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement interior <id> b3 [--stories 2] [--seed n]      # lay its floors out: rooms by what the building is, doors, windows, stairs, furniture
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement render <id> --building b3 [--floor 1]           # the plan of one floor (0 ground, 1 up, -1 cellar)
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement room <id> b3 add rect --at 0,0 --size 6x4 --label Kitchen [--level 0]
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement connect <id> b3 f0r1 f0r2 [--kind door|secret|locked|portcullis|arch|open]
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement door <id> b3 --at 3,8 | window <id> b3 --at 0,2 [--width 1]   # in the outer wall
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement fixture <id> b3 add bed --at 1,1.5 [--angle 90] [--size 1x2] [--level 1] | fixture <id> b3 rm 4
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement fixtures                                       # every furniture and fixture kind, with its true size
```
Fixtures are placed by their centre and drawn at the kind's true size unless `--size` says otherwise. Stairs climb
toward their angle; put `stairs-up` on one floor and `stairs-down` at the same spot on the next (`spiral-stairs` in a
tower). `settlement check` warns when stairs meet nothing.

## 4. Grid, labels and look
```
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement grid <id> 10 [--sub on] | grid <id> none
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement style <id> --title "Brookby" --legend on --compass on --ground dirt [--furniture auto]
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement label <id> "Old Bridge" --at 40,24 --kind note | label <id> "MARKET" --at 30,20 --kind area
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement symbol <id> skull --at 12,8          # node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement symbols lists the kinds
```
Buildings are numbered in file order on a badge (`building set b3 --number off` hides one, `--number 12` sets it).

## 5. Render and hand over
```
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement render <id> [--theme color|bw|both] [--buildings roofs|outline|interior] [--ppu 24] [--fit 280x200mm] [--crop x,y,w,h] [--layers grid=off,numbers=off]
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement render <id> --plans                  # the site and every floor of every building
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement facts <id>                           # buildings, walls, roads, water and areas as numbers (a key for the adventure text)
```
`--buildings interior` shows every building cut away to its ground floor on the site (good for a castle bailey);
`roofs` blocks them out (good for a town). Give the user the file paths and show the PNG.

### For a game or a level editor
```
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement export <id> [--to tiled|ldtk|both] [--xml] [--pack public/assets/main/pack.json --tiles ground=…,road=…]
```
Writes Tiled and LDtk files of the site, the tile sheet and a preview: each cell is the topmost thing on it (building,
wall, bridge, road, water, an area by kind, ground); buildings (outline, kind, number, name), roads, water, walls,
towers, gates, areas, trees and props are objects. Floor plans are not in it: export one as a dungeon if a game needs
it.

## Check, then look
`node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement check <id>` after every round: errors must be fixed; each warning (buildings on each other, in
water (the water of the map under the sheet too), across a road or across a wall, a gate far from its wall, furniture outside its building or on other furniture, stairs that
meet nothing) is most likely a mistake.

## 6. Brief, versions, review, and the user's approval
A settlement goes through the same steps as a pixel asset: write what it is for, record each round as a version, review it, show it to the user, and let them decide. **Only the user approves**: never run `approve` yourself (over MCP it needs `user_approved`, and only after they said so in this conversation).
```
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement brief <id> --text "what it is for, in the user's words" --refs refs/coast.png   # before you generate; references are PNGs under art/
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement version <id> --note "what this round changes"   # a frozen copy (settlement.v1.json, v2, …); refused when nothing changed
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement review <id>        # the render, the one-page data sheet and the references on one sheet
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement review <id> --score 7 --note "labels read" --reviewer art-reviewer   # the same, and logs a score for the version
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement diff <id> v1 v2   # what changed between two versions (no versions named: the latest one against the file now)
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement status             # in-pipeline, revision, final (waiting for the user), approved, stale; with one id also its history
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement approve <id> --note "the user's words"    # only after the user said so
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" settlement feedback <id> --note "the user's words"   # they want changes: rework, version again, review again
```
Look at the review sheet before you show it: labels can be read, symbols don't overlap, the legend matches what is drawn, buildings stand clear of roads and water, and each floor plan's doors and stairs line up. The checks it lists must not fail (an approval is refused while one does); warnings are the user's to weigh. A fresh reviewer subagent scores better than the maker (`--reviewer`). Then show the user the sheet (or point them to **Asset Review** in `node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" ui`, where the versions sit side by side) and ask: approve, or what to change. A map edited after its approval is `stale` until a new version is recorded and approved.

The **map direction** (`art/map-direction.json`) fixes the theme of each kind of map and the symbols a kind may use, for review sheets and checks: `node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" map direction --theme map=bw,settlement=color --symbols dungeon=altar,statue`, then `--lock` once the user agrees (locking moves its version up, so maps approved under the old one are `stale`). It never changes what `settlement render` draws.

## Readability rules (check every render)
- **Read at a glance.** Clear streets, buildings squared to them, open space round the important places.
- **Number what matters** (the inn, the temple, the smith, the keep); a long list of houses can go unnumbered.
- **Few props and symbols** on the site; furniture belongs in the floor plans.
- Don't hand-edit the SVG: change `settlement.json` (or use the commands) and re-render.
