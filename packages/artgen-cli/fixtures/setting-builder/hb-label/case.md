format: dungeon 2
intake: rstevenson1237/image_tools#89
consumer: rstevenson1237/setting_builder at 82e8a76a65a935aa0fb65ca64f4de149e8c931d3 (claude/compassionate-euler-qo26re), reported with `artgen report`
artgen: 0.14.1 (a32fa50)

At print size the code of room HB-12 (a 6 by 4 cell rect at 4,24, label 'HB.12') is not drawn: render --fit 110x150mm --json lists it under unplaced, with no warning. The same file at --fit 880x680px places every label. A room's code is its key on a printed map, so a label that cannot fit inside a small room would be better drawn smaller, or outside the room with a leader (as exit notes now are), than left off. HB-12 also holds a trap and two chest symbols, which may leave no room for the label. Same in 0.14.0 and 0.15.0. Follows rstevenson1237/image_tools#63, whose fix left H.15 unplaced at this size: here the room holds symbols, not a stair note. This file is the one the PDF renders: furniture.side bottom, as the consumer sets it for this fit. Reproduce: artgen dungeon render --file dungeon.json --format svg --fit 110x150mm --json --out <dir>

Made by the consumer with:

```sh
python3 tools/maps.py draw (block map), then maps.fitted(file, '110x150mm') for the PDF render
```

Checked with:

```sh
node tools/artgen/artgen-maps.js dungeon check --file dungeon.json --json
```

check: ok
render: ok

## Must go on drawing

- 14 rooms, 4 corridors, 9 connections; `check` finds nothing.
- At `--fit 110x150mm` every room's label is placed: HB.12's, between a trap and two chests, whole inside its room and off all three (#89).
- The legend names the locked door between HB-8 and HB-9 (#92).

## Does not yet draw well

- Nothing known.
