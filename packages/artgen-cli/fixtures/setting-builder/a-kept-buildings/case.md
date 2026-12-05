# A-a — settlement gen and layout cannot fill round buildings already placed

format: settlement 1
intake: rstevenson1237/image_tools#67
consumer: rstevenson1237/setting_builder at 1bcf69c451f634cbf25a0ffa626b9dfcce854b11 (pull request #122), reported with `artgen report`
artgen: 0.14.0 (c659e8f)

`settlement gen` keeps buildings already placed (origin `tables`) but does not lay its town round them: it draws its own village in the middle, across them (A-1 stands across a generated highway), with inns, fields and a river.

`settlement layout` with buildings fixed by `at` and unkeyed buildings listed in a street's `past` between them collapses the unkeyed ones to the centre and bends the streets through them.

Wanted: a way to line the streets between fixed places with unkeyed buildings of one kind at a share of the frontage (fill round what is placed). The consumer now does this on its own side, lotting each street front from the design's seed, and would drop that for an engine feature.

Also: in a gridded layout two streets that cross are reported as a fault; a crossing should be a junction.

Made by the consumer with:

```sh
node tools/artgen/artgen-maps.js settlement gen --file A.json --kind city --density 0.6 --buildings 80 --streets grid --wall none --seed 3
```

Checked with:

```sh
node tools/artgen/artgen-maps.js settlement check --file settlement.json --json
```

check: ok, 1 warning (`buildings[0]: A-1 stands across roads[2] (a highway)`)
render: ok

## Must go on drawing

- A castle sheet, 139 × 221 cells at 10 ft, over the `Sands` underlay (`Sands.json` here), with eight buildings from the consumer's tables (`origin: tables`): A-1 to A-7 and A-9.
- `settlement gen --kind city --density 0.6 --buildings 80 --streets grid --wall none --seed 3` keeps all eight, and
  `check` then finds no building standing across a road (#67: A-1 stood across a generated highway).

## Does not yet draw well

- Nothing known. (The rest of the report is met in `settlement layout`: a street's `fill` lines it with unkeyed buildings
  round what is placed, and its `crosses` makes a crossing a junction; see `settlement/graph-fill.test.ts` in mapgen.)

The input file is too large to paste here; `settlement.json` here is `setting/region/A/A.a.json` as `python3 tools/maps.py draw` writes it at that commit (before `settlement gen`), and `Sands.json` its underlay (`setting/Sands.json`); its `underlay.map` is changed from `../../Sands.json` to `Sands.json`, so it resolves in the fixture (nothing else). With the consumer's artgen (0.14.0, c659e8f) the gen command above gives check's warning exactly. To reproduce it: in `rstevenson1237/setting_builder` at commit 1bcf69c (before A's design was approved), run `python3 tools/maps.py draw`, which writes `setting/region/A/A.a.json`, then run the `settlement gen` command above on that file. It holds the eight tables-origin buildings A-1 to A-9 (no A-8, drawn as a street) on a 139 by 221 sheet at 10 ft a cell, over the `Sands` terrain underlay.
