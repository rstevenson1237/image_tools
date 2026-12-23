## Art pipeline (artgen)
- Game art lives in `art/`: `direction.json` (the locked style bible), `briefs.yaml`, `assets/` (asset sources as
  code), `anchors/`, `ledger.jsonl`. Renders under `out/` are rebuilt from sources.
- Use the **art-direction** skill (`/artgen-direction`) to set or change the art direction, the **asset-production**
  skill (`/artgen-brief`, `/artgen-make`, `/artgen-review`, `/artgen-feedback`, `/artgen-approve`, `/artgen-export`,
  `/artgen-restyle`) to produce, show, approve and export assets, the **artgen** skill for authoring sprite, prop, tile
  or effect sources; the **art-reviewer** subagent scores versions, **art-maker** subagents write one asset each in a
  parallel `make` round.
- Game code reads art through the vendored runtime in `src/art/runtime/` (`export --runtime`; never edit it by hand
  unless you mean to keep a local fork) and the typed ids in `src/art/assets.ts` (generated — don't edit).
- The pipeline runs autonomously: don't ask the user between passes; they see finished assets and approve or give
  feedback. Only the user approves (`artgen approve`).
- The user may also work in the **image tools** web app (Art Direction, Asset Review, Asset Lab), which opens this
  repo's `art/` and writes the same files: ledger lines with `"via": "image-tools"` are the user's own approvals and
  feedback (feedback may pin a `region` / `cell`), drafts land in `art/candidates/`, and a direction locked there bumps
  the version — run `/artgen-restyle`. Re-read files every run; `node tools/artgen/artgen.js status` shows where things stand.
- Gates: `artgen init` gates the **size** of characters and creatures (`review.gates`; a brief's `gates` replace them). `make` then builds v1 as a
  flat blockout by script (no maker) and the pipeline waits for the user's `artgen stage approve|reject <id> size` (show them `artgen lineup`)
  before v2 is drawn on it; older projects may gate the exact `shape` instead. `artgen placeholder <id>` and `artgen export --placeholders` put a
  stand-in in the game from day one. `artgen stages <id>` shows what the user has approved.
- Spend: run parallel rounds with `--per-agent 3` (one subagent takes three assets), give briefs a `reads` line so makers and blind reviewers get
  the reference sheet `make` builds, and check spend with `artgen tokens`. Layered briefs (`--layered`) take feedback on one layer (`--layer gear`).
- Sound effects and music are plain data too: the **sound-and-music** skill writes the specs, `node tools/artgen/artgen.js soundgen <spec.json> --out <dir>` renders
  WAV files, pictures and checks, and the game makes the same samples with the `soundgen` library. You can't hear them: the user judges by listening.
- Never hard-code palette colours, the outline colour, light or sizes in asset code: read them from `ctx.dir` (R11).
- Never edit a version that has a score; write the next `base.vN.js` / `finish.vM.js` (R10).
- CLI: `node tools/artgen/artgen.js <command>` (no npm install needed); the `artgen` MCP server exposes the same tools (images come back
  inline). Python scripts can use the `artgen` client (`python/artgen` in the artgen repo), which calls this CLI.
