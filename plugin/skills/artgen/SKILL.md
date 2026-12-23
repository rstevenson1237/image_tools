---
name: artgen
description: Pixel and voxel game art with the artgen pipeline in this repo (art/ folder). Use for any work on game sprites, props, tiles, effects, animations, textures or first-person assets — writing or revising asset sources (base.vN.js, finish.vM.js), rendering, reviewing, scoring, and the conformance gate. For producing a batch of assets from briefs, the user's approvals, export and restyle, use the asset-production skill; for setting or changing the art direction itself, the art-direction skill; for sound effects and music, the sound-and-music skill.
---

# artgen — the asset pipeline

Every asset is **code**: a plain ESM module that draws with T2+ primitives and reads every colour, size, line and
light setting from the locked art direction (`art/direction.json`, handed to the module as `ctx.dir`). The CLI renders,
checks and records; you write the sources and judge the sheets.

CLI: `node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" <command>` (Node 20+, no npm install). Add `--json` for machine-readable output. The `artgen` MCP
server exposes the same tools and returns images directly: `direction_get`, `direction_tile`, `pass_status`, `render`,
`review`, `conformance`, `score`, `finish`, `make`, `status`, `gallery`, `feedback`, `approve`, `texture`, `fx`,
`export`, `restyle`, `analytics` (asset arguments: a brief id or a directory inside `art/`). Briefs, the autonomous run
(`make`), the gallery, approvals, feedback, export and restyle are in the **asset-production** skill.

## Before writing anything
1. `node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" direction show` — there must be a **locked** direction. If not, use the art-direction skill first.
2. Read `art/direction.json`: ramps (by role: `skin hair cloth leather metal wood stone dirt grass accent glow`),
   `scale` (frame size per kind), `line`, `shading`, `camera.view`, `rules`. Look at `art/direction.png` and the
   anchors in `art/anchors/` — new assets must sit beside them.

## One pipeline for every asset (R1)

| Stage | What you do | File |
|---|---|---|
| S1 base | T2+ primitive scene from the brief + direction tokens | `base.vN.js` |
| S2 procedural | `ctx.lib.proc(scene).add(...)` layers: noise, patterns, rim light, AO, shadows, dither, decals (marks on a part) | same file |
| v1–v3 revisions | v1 first build, then v2, v3 — each rendered, reviewed, scored; revise from the **best** so far (R12) | `base.v1..v3.js` |
| F finish | one direct-pixel pass on the best base, stored as ops (R2) — in projects only when the review names a finish-level problem or the base clears the bar (`review.finish: auto`) | `finish.v1.js` |
| U user | the user approves or gives feedback → `base.vN+1` (form/colour) or `finish.vM+1` (pixels) | |

The loop — let the state machine decide each step:
```
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" brief add <id> --kind character|creature|prop|tile|effect …  # then `make` scaffolds base.v1.js from a template
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" new <id> --kind … [--size key|WxH] [--states idle,walk]     # an asset outside briefs.yaml (brief.json + base.v1.js)
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" pass next <assetDir>          # write-base / review / write-finish / ready, and why
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" review <assetDir>             # sheet: best so far, v(n−1), v(n) — checker, scaled, in context; open the PNG
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" score <assetDir> base.v2 6.5 --note "what works, what to fix next"
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" finish <assetDir>             # finish.vM.js from the template, bound to the best base
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" pass status <assetDir>
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" render <assetDir> [--version v] [--stages]   # --stages dumps every stage (R8) when something looks wrong
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" variants <assetDir> --n 8     # seeded variants from the param schema
```
Scoring: delegate to the **art-reviewer** subagent (fresh eyes, scores against the direction and anchors) when the
asset matters; otherwise score yourself with the rubric in `references/review.md`. The conformance gate must pass
before an asset is shown to the user as finished.

## Rules
Other artgen skills, agents and CLI messages cite these by number.
- **R1** one pipeline for every asset: base → procedural → revisions → finish → user review (the table above).
- **R2** the finishing pass runs once per base version and is stored as ops, not pixels, so it re-applies after re-renders.
- **R6** the conformance gate and a review sheet come before the user sees an asset; only the user approves.
- **R8** every stage is inspectable: `render --stages` dumps them when something looks wrong.
- **R13** an asset's animation contract (`art/contracts/<id>.json`: states, frame counts, durations, loop, facings,
  anchor names) is frozen at its first export and may only grow; game code indexes it.
- **R14** no asset is judged only by its maker: every score names its reviewer, and a fresh reviewer blind re-scores
  each final before the user sees it.
- **R10** never edit a version that has a score; write the next version (`base.v3.js` from `base.v2.js` + header comment saying what changed).
- **R11** no colour literals in sources — `pal.<ramp>`, `mat: 'metal'`, tokens like `'accent.0'` / `'outline'`. The gate fails on hex.
- **R12** revise from the best-scoring version, not the latest (`pass next` names it).
- **R4** no strokes; outlines come from the direction's line pass and `underlay` ink.
- **R5** iso/voxel decoration is a surface `slab`, never a solid poking into another solid.
- **R7** always look at the review sheet image before scoring; compare v(n) with v(n−1) and the anchors.
- **R3/R9** renders are deterministic: seeded RNG (`ctx.rng`), no platform AA, palette-exact output.
- Coordinates relative to `ctx.size` keep an asset valid when the direction's scale changes.

## Pitfalls (from artgen's benchmark runs)
- `shade: 'normal'` on long thin parts gives blotchy bands; use `flat`/`cyl` for limbs, straps, cloaks — keep `normal` for masses.
- `bevel` on tubes leaves orphan pixels; `cyl` with `axis` reads better.
- A group's `underlay` doesn't separate siblings: give each limb its own underlay.
- Mirrored copies get their own underlay (`mirrorX`), so a mirrored hood gets an ink seam on the axis — draw symmetric masses once.
- Adding detail or params often regresses a version (R12 catches it); change one thing per revision and say what.
- The finishing pass adds ~+0.5 when a pixel-level problem is left (faces, hair tips, line weight) and ~0 on a clean
  base. It does not fix a weak silhouette — that is a base revision. Generic clean-up (`fix.orphans`, `jaggies`,
  `corners`) rarely changes T2+ output (its speckle is material noise, which reads as texture): write ops that target
  what the review named (an edge to light, a notch, a highlight run). On the example games, revisions added +1.27 on
  average and finishing +0.13.
- In the first production run (70 assets) the finishing pass averaged −0.06 and regressed 30 % of assets for a third of
  the tokens, so projects now finish only on a finish-level note (outline, banding, clusters, jaggies, stray pixels) or
  a base over `approveMin`, and the final is the best-scoring version — a finish that loses ships its base.
- `fix.jaggies` leaves an iso tile's diamond rim alone: its 2:1 stair is the edge, not a jaggy.
- Style-tile probes run a short pipeline (v1 + finish), roughly a point below a fully revised asset.
- Turning figures (`--directions 8`) start from the walker template (top-down or iso): `ctx.facing` → yaw, `ctx.t`
  drives the walk. Draw s, se, e, ne, n; west facings are mirrors. Check every facing row on the sheet, not just the first.
- Bodies the humanoid walker doesn't cover start from a rig (brief `body`): `creature-quadruped`, `-serpent`,
  `-flyer`, `-large`, each with `layout(ctx)`, four facings, a walk and a `ground` anchor. The walker and these rigs call
  `ctx.lib.rigs.body('biped'|'quadruped'|'large'|'serpent'|'flyer'|'turret', ctx, { height })` and draw along `pose.start/end/at(bone, u, fwd, side, up)`; bone lengths are fixed per asset. Keep the rig's proportions
  relative to the brief's `height`: an upright character or creature more than 15 % off its height fails the gate in
  a project (`review.heightFail`); low bodies (quadruped, serpent, flyer) and first-person billboards only flag.
- Form and held objects: `ctx.lib.form` (`loft`, `neck`, `membrane`, `cloth`, `head(preset)`) and the `smooth` spec join
  shapes without notches; `ctx.lib.attach(kind, anchor, { size, angle, sx, behind })` puts a blade, staff, shield, pouch,
  quiver, plume, hat or extra head on a rig anchor so it follows facings and animation (`references/t2.md`, docs/FORM.md).
- Layered modules (`export const layers`, brief `layered`): body, clothing, gear, face, decoration (shape layers, in that
  order, one scene) then colour, outline, lighting (finish layers on the proc chain); 40 px and smaller sprites skip face
  and decoration and lose the face anchors. A revision changes one layer and copies the rest.
- The blockout: `blockout: true` in a base.v1's meta draws it flat (one colour per piece, no outline, shading or proc
  layers) for the size gate; it counts on base.v1 only. Never draw the outline as shapes: the engine adds it last.
- Markings and variation: the `detail` procedural layer stamps a seeded mask template (Bollinger-style) onto a part;
  pass `seed: ctx.variant` so every variant gets its own markings.

## References
- `references/t2.md` — T2+ primitives, shading, groups, 3D mode, procedural layers, params (read before writing a base).
- `references/finishing.md` — finishing ops (`px.fix/fx/light/outline/patch`), anchors, `finish-stale`.
- `references/review.md` — review sheet anatomy, 0–10 rubric, what to write in a score note.
- `references/direction.md` — direction.json fields and colour tokens.
- `references/breadth.md` — views and voxel models, true 3D meshes and converters (`mesh`, `turntable`, `convert`,
  `extrude`), textures and tiles, effects (particles, flames, cycling), animation (pose rig with IK, spring chains,
  attacks, sub-frames) and first-person assets (walls, skies, billboards, view-models, lit billboards).
