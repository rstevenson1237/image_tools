# H-a — stair notes collide at print size, and room labels go unplaced

format: dungeon 2
intake: rstevenson1237/image_tools#63
consumer: rstevenson1237/setting_builder at b2bfb09c45c1428ebc0c22d9f99b1ab0ebe7ec5c (claude/sleepy-cray-rrvyi3), reported with `artgen report`
artgen: 0.14.0 (c659e8f), maps 0.14.0

At `--fit 110x150mm` the stair notes collide. In H-1, "Up to G.19" and "Up to B.10" lie over the stair glyph and the wall, and "Down to I.1" is split across H-4 and H-12. In the same build, the room labels F.1 and G.1 go unplaced at the site fit (`render --json` lists them as `unplaced`).

Made by the consumer with:

```sh
python3 tools/maps.py draw --fit 110x150mm
```

Checked with:

```sh
node tools/artgen/artgen-maps.js dungeon check --file dungeon.json --json
```

check: ok
render: ok

## Must go on drawing

- 20 rooms, 10 corridors; `check` finds nothing.
- At `--fit 110x150mm` the exit notes of H-1 (`Up to G.19`, `Up to B.10`) and H-12 (`Down to I.1`) are each one whole line,
  placed off every other room's floor with a leader to its stair; H.1 and H.12 keep their own labels (#63).

## Does not yet draw well

- H.15's label is not placed at `--fit 110x150mm` (it was not before #63 either).
- At this size H-1 (2 × 4 cells, about 4 × 8 mm) is smaller than its two 5 mm stair marks, which overlap each other.
- F.1 and G.1 (levels F and G, not in this file) are reported unplaced by the consumer's own draw step.