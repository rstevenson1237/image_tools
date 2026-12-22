# I-a — A ship level: the galleon's decks can only be drawn as rectangles cut into rock.

format: dungeon 2
intake: rstevenson1237/image_tools#91
consumer: rstevenson1237/setting_builder at 064c435e2842551a2ae6bc518f9db113f73bcd6d (claude/project-thread-87vsck), reported with `artgen report`
artgen: 0.14.0 (c659e8f), maps 0.14.0

A ship level: the galleon's decks can only be drawn as rectangles cut into rock. There is no way to draw a hull outline the rooms sit inside, or water filling a flooded room (I.2, I.4, I.5 and I.7 are flooded).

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

- 7 rooms, 1 corridor, 6 connections; `check` gives one warning, `outside-bounds` for the way out at the bow.
- Given `hulls: [{ "bow": "n" }]`, `style.rock: "water"`, `flooded` on I-2, I-4, I-5 and I-7, no `bounds`, and `fit`: a ship's outline holds
  every room, those four floors lie under water, and `check` finds nothing (#91).

## Does not yet draw well

- As sent, the file states no hull and no water, so it draws as rooms in rock: the consumer has to set the fields above.
