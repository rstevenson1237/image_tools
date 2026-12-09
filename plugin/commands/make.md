---
description: Run the art pipeline autonomously over the briefs (v1–v3 + finish per asset) until every asset is final
argument-hint: [brief ids | all]
---
Use the asset-production skill and run the autonomous loop with `node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" make $ARGUMENTS`: do each step it names
(adapt templates, review + score through the art-reviewer subagent, revisions, finishing pass) and call it again, without
asking the user, until nothing is left. With three or more assets in the pipeline, run parallel rounds instead
(`node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" make $ARGUMENTS --parallel 4 --per-agent 3`, with `--wave 10` for big batches: each art-maker subagent takes the
packets of one agent group, reviews stay with you — see the skill). Hand each maker and blind reviewer the `refsheet` its packet names.
Under a size gate `make` builds every v1 blockout itself; when assets wait at `stage-gate size`, show the user `node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" lineup` and record
their answers (`stage approve|reject <id> size`) before going on. Check spend with `node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" tokens`. When `make` holds assets for the v1 roster, run it (`node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" roster --stage
v1`, a fresh art-reviewer, `roster record`) and go on. After a pause, just call `make` again: it resumes from the
ledger. Then the final roster review, then show the gallery (`node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" gallery`).
