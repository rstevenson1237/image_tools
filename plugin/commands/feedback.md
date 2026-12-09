---
description: Give feedback on a finished asset (starts a user iteration that runs autonomously)
argument-hint: <brief id> <what to change>
---
Use the asset-production skill §4: pick the route (`base` for form/proportion/colour, `finish` for pixel-level), record
it with `node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" feedback <id> --route <route> --note "<the user's words>"` (on a layered asset, add `--layer <name>` when the note is
about one part: body, clothing, gear, face, decoration, colour, outline or lighting), then run `node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" make <id>` until the
asset is final again and show it. (A roster note you act on yourself is `--by roster`, never the user's feedback.)
Feedback: $ARGUMENTS
