# HA-a — Open-air rooms on a pyramid's top: HA.1, HA.3 and HA.5 are terraces, HA.4 a court

format: dungeon 2
intake: rstevenson1237/image_tools#92
consumer: rstevenson1237/setting_builder at 064c435e2842551a2ae6bc518f9db113f73bcd6d (claude/project-thread-87vsck), reported with `artgen report`
artgen: 0.14.0 (c659e8f), maps 0.14.0

Open-air rooms on a pyramid's top: HA.1, HA.3 and HA.5 are terraces, HA.4 a court and HA.8 a roofless shrine. A dungeon room has no open-air look. fill=yard draws it as bare rock with no walls, so it reads as solid. Locked doors (kind locked) get a distinct glyph but no legend entry.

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

- 10 rooms, 7 corridors, 5 connections; `check` gives one warning, `outside-bounds` for the way out.
- Given `fill: "open"` on HA-1, HA-3, HA-4, HA-5 and HA-8, those rooms keep their walls, doors and passages, and draw as paler, flecked
  ground with an entry in the legend (#92).

## Does not yet draw well

- As sent, the file does not say which rooms are open, so all draw as indoor rooms: the consumer has to set `fill`.
