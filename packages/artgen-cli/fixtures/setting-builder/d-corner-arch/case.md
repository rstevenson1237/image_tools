# D-a — a 10 ft corridor leaving a room at its corner reads as part of the room

format: dungeon 2
intake: rstevenson1237/image_tools#61
consumer: rstevenson1237/setting_builder at b2bfb09c45c1428ebc0c22d9f99b1ab0ebe7ec5c (claude/sleepy-cray-rrvyi3), reported with `artgen report`
artgen: 0.14.0 (c659e8f), maps 0.14.0

A 10 ft corridor that leaves a room at its corner (corridor `r14`, D-3 to D-4, port 20,19) runs flush with the room's south wall. The arch spans the whole opening, so no wall line or post parts the passage from the room, and the two floors read as one. A post or a short wall stub, or an arch narrower than its corridor, would part them.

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

- 12 rooms, labelled D.1 to D.12 by id, numbers off; 7 corridors (`r6`, `r7`, `r8`, `r13`–`r16`), 5 connections;
  `check` finds nothing.
- Corridor `r14` (D-3 to D-4, ports 20,19 and 26,19) runs flush with both rooms' south walls: each of its arches knows its
  south end is flush (`doors[].flush`: `[false, true]` at D-3, `[true, false]` at D-4), and an arch at a flush end is drawn
  with a stub of wall along its line (#61).

## Does not yet draw well

- Nothing known.