---
description: Add asset briefs (art/briefs.yaml) for the art pipeline
argument-hint: [what the game needs]
---
Use the asset-production skill: turn this into briefs with `node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" brief add …` (one per asset, kinds and
animation states, `--height` and `--body` from the description, a `--reads "…"` line saying what must read at game size,
`--layered` for a humanoid the user will want to revise part by part, `pieces: 2` when wings or a shield stand apart from the body), then show `node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" brief list` and settle every
warning `node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" brief lint` prints (materials the kind can't colour) with the user before `make`. Request: $ARGUMENTS
