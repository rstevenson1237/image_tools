# E-a — a corridor meeting a curved wall leaves a gap in the curve

format: dungeon 2
intake: rstevenson1237/image_tools#62
consumer: rstevenson1237/setting_builder at b2bfb09c45c1428ebc0c22d9f99b1ab0ebe7ec5c (claude/sleepy-cray-rrvyi3), reported with `artgen report`
artgen: 0.14.0 (c659e8f), maps 0.14.0

A corridor meeting a curved wall leaves a gap in the curve. E-15's passage (`r2`) meets the round hub E-2 with no wall arc beside the arch, and the passage from E-2 (`r8`) breaks E-4's rounded end.

Made by the consumer with:

```sh
python3 tools/maps.py draw
```

Checked with:

```sh
node tools/artgen/artgen-maps.js dungeon check --file dungeon.json --json
```

check: ok
render: ok

## Must go on drawing

- 15 rooms (E-2 and E-15 round, E-4 with a rounded end), 11 corridors; `check` finds nothing.
- No corridor keeps a run shorter than half a cell at a port: `r2`'s `via` repeats its ports a hair inside the circles,
  and those points are dropped, so its floor reaches the curve (#62).
- `r8` meets both E-2 and E-4 at a slant: each of its doors has a `span` whose two ends lie on that room's outline (the
  door is drawn across the opening the corridor cuts, so the curve runs up to it on each side).

## Does not yet draw well

- Nothing known.