# The generation library, the recipe bundle and reviewed variants (A1–A3)

Status: A1 built, 2026-12-01 (§9 has what was built, where it differs from this design, and what is not done). A2 and
A3 are not built yet. This note is Part B of the handoff for artgen packages A1 to A6, which is the engine repo's
design `docs/design/A1-A3-artgen-generation.md` (`rstevenson1237/display_engine`, version 1 of 2026-11-15) with its
sections renumbered; where the two differ, the engine repo's copy wins. Part C (A4 to A6) becomes `BREADTH3D.md` when A4
starts. A1 to A6 are built in order on one line of work and shipped as **one** artgen release: no release is tagged
between packages (the handoff's S6.5 and E3).

**Checked against the source.** The design was written at `c659e8f` (artgen 0.14.0), and A1 was built on that same
commit. Every claim in §3 was read again there: `renderAsset` and `AssetModule` in `artgen-core/src/render.ts` (lines
308 and 78), `resolveParams` in `artgen-scene/src/t2/params.ts` (line 34), `buildPack` (`w2/pack.ts` line 201),
`applyFinish` (`finish.ts` line 360), the steps in `artgen-cli/src/mesh.ts` (`scene3dOf` line 28, the bind brief line
66, `metresPerUnit` line 42, the 2-second rule line 72, `settingsOf` line 90), and the `yaml` import of
`w2/briefs.ts` (line 5). One addition: `render.ts` also imports the SVG rasteriser's glue (`@resvg/resvg-wasm`), so it is
in the bundle; see §9.

## 1. Summary

A game should be able to ship an artgen *recipe* (the small JavaScript module that draws an asset) and turn it into a
model or sprites while a level loads. Today only artgen's command line can do that, and only to files.

The test in §2 shows it already works in a browser worker with no change to artgen's code, only to how it is
packaged. So the work is mostly packaging and a stable interface. This note fixes five things:

1. **One library, `artgen-generate`.** It is a single browser-safe file with one call for models and one for sprites.
   It does no file or network access.
2. **The output is the file format artgen already writes.** A model comes back as the bytes of a `.glb` file (the
   binary form of glTF, the 3D format artgen exports). Sprites come back as a pack. The game loads them with the code
   it already uses for build-time assets.
3. **A recipe bundle.** `artgen export --recipes` writes the recipes, the art direction and their data in a form the
   library reads.
4. **A request has a key.** The same key always means the same bytes, so the game can cache results.
5. **Variants are numbered and approved by count.** An asset approved for 64 variants means variant numbers 1 to 64
   have each passed the checks. The game picks a number. It never invents parameter values.

**What you do with it.** In `image_tools`, build A1, then A2, then A3, each to the accept list in its section. In the engine
repo, build the artgen part of E7 from §7 once A1 and A2 are released. Robert decided on 2026-12-01 that A1 to
A6 ship together as one artgen release, so in practice that is when the whole release lands.

**Qualifications.**

- Models were tested end to end. Sprites were not: the pieces exist in `artgen-core`, but nobody has run them at load
  time, and their cost is unknown.
- All timings are from one machine with software drawing. Treat them as rough sizes, not budgets.
- Node and Chromium did not always produce identical bytes for the same request (§2). The promise in
  §4.5 is therefore per JavaScript engine, and §7.2 keeps the game's rules independent of generated assets.

## 2. What was tested

A throwaway project bundled `artgen-core` from the `image_tools` source with esbuild, and called it as a library.

| Test | Result |
|---|---|
| Six real recipes from the example games, generated in Node with no files written | All six worked. The warden came out rigged with 3 levels of detail and 4 clips. Five props came out as static meshes. Every mesh and skin check passed |
| The same request twice, in Node | Byte-identical `.glb` output for the warden and for two barrel variants |
| The same request in Node 22 and in Chromium | The two barrel variants were byte-identical. The warden was not. The likely cause is trigonometry in the rig, which may differ in the last digit between engine versions. It was not investigated further |
| The library's bytes against the warden file committed in the example game | Different. This shows nothing either way: the test re-implemented the command line's steps, and the file is from an earlier release. Accept step 3 in §4.7 is the real test |
| Variant numbers 0, 1 and 2 of recipes that declare parameters | Different meshes for the barrel and the rubble. The chest and pillar gave two distinct results across the three numbers |
| The library in a browser worker, in headless Chromium | The warden generated in 550 ms, was written as `.glb` bytes in 81 ms, and was parsed by three.js in 43 ms. Four barrel variants took 37 to 62 ms each to generate |
| The page while the worker ran | The longest gap between frames was 31 ms |
| Loading the result with artgen's existing runtime | `riggedModel` from `artgen-runtime` 1.5.0 played the generated warden unchanged. It was given a loader that parses bytes in place of one that fetches a file |
| Size of the library | 272 KB minified, 103 KB compressed with gzip, for the model path |

Time to generate in Node, for scale: the warden took about 0.98 s (0.09 s to draw the bind cell, 0.89 s to mesh, skin
and sample). Props took 41 to 134 ms each.

## 3. What artgen has today, and what has to move

### 3.1 The pieces that exist

| Piece | Where | State |
|---|---|---|
| Draw a recipe over its states, facings and frames | `renderAsset` in [`artgen-core/src/render.ts` line 308](https://github.com/rstevenson1237/image_tools/blob/c659e8f/packages/artgen-core/src/render.ts#L308) | Browser-safe |
| The recipe contract: `meta`, `params`, `render`, `anchors` | `AssetModule` in [`render.ts` line 78](https://github.com/rstevenson1237/image_tools/blob/c659e8f/packages/artgen-core/src/render.ts#L78) | Browser-safe |
| Turn a variant number into parameter values | `resolveParams` in [`artgen-scene/src/t2/params.ts` line 34](https://github.com/rstevenson1237/image_tools/blob/c659e8f/packages/artgen-scene/src/t2/params.ts#L34) | Browser-safe |
| Mesh, skin, sample clips, write `.glb` | `buildMesh`, `buildRigged`, `meshGlb`, `riggedGlb` in `artgen-scene/src/mesh/` | Browser-safe, released |
| Pack sprite frames into atlases | `buildPack` in [`artgen-core/src/w2/pack.ts` line 201](https://github.com/rstevenson1237/image_tools/blob/c659e8f/packages/artgen-core/src/w2/pack.ts#L201) | Browser-safe, not released |
| Apply a finish pass to sprites | `applyFinish` in [`artgen-core/src/finish.ts` line 360](https://github.com/rstevenson1237/image_tools/blob/c659e8f/packages/artgen-core/src/finish.ts#L360) | Browser-safe, not released |

### 3.2 Four things in the way

1. **`artgen-core` is not released as a library.** Recipes need it, because it builds the `ctx.lib` they draw with.
2. **The steps from recipe to model live in the command line**, in
   [`artgen-cli/src/mesh.ts`](https://github.com/rstevenson1237/image_tools/blob/c659e8f/packages/artgen-cli/src/mesh.ts),
   mixed with file writing. They are: finding the 3D scene of the bind cell (`scene3dOf`, line 28, and the bind brief
   at line 66), the scale in metres (`metresPerUnit`, line 42), the clip lengths, including the rule that a
   one-frame state lasts 2 seconds (line 72), and the mesh settings from the brief (`settingsOf`, line 90).
3. **The 3D scene is only reachable by drawing a sprite.** A recipe's `render` returns a picture and builds its
   `Scene3D` on the way. The model path draws the bind cell's picture and throws it away. That cost 93 ms of the
   warden's time in Node.
4. **`artgen-core` imports `yaml`** for reading briefs
   ([`w2/briefs.ts` line 5](https://github.com/rstevenson1237/image_tools/blob/c659e8f/packages/artgen-core/src/w2/briefs.ts#L5)).
   A bundle that reaches it drags in a Node-style package. The generation path does not need it.

A1 removes the first, second and fourth. The third is left as it is and listed in §8.

## 4. A1: the generation library

### 4.1 The package

- **Name:** `artgen-generate`, in `packages/artgen-generate`.
- **Form:** one ES module with no dependencies and no imports, built by bundling. It is attached to each release as
  `artgen-generate-<version>.tgz`, like the other library packages.
- **Limits:** no Node built-ins, no page objects (`window`, `document`), no `yaml`, no file or network access. It may
  use `performance.now` only for the timings it reports.
- **Size budget:** 350 KB minified for the model path and 500 KB with sprites. A test fails the build above that.
- **Version constants:** `VERSION` is the artgen release. `GENERATION` is a whole number that goes up only when the
  bytes produced for an unchanged request can change.

### 4.2 The calls

```ts
/** One recipe as the bundle lists it (§5.2), with its module loaded by the caller. */
export interface LoadedRecipe { entry: RecipeEntry; module: AssetModule; finish?: FinishModule }

/** What to generate. Every field is optional. */
export interface GenerateRequest {
  /** 0 is the recipe's defaults. A number above 0 samples every declared parameter from that number. */
  variant?: number;
  /** Fixed values for named parameters. These win over the variant's sampled values. */
  params?: Record<string, unknown>;
  /** Seed for noise the recipe draws from `ctx.rng`, and for texture grain. Default 1. */
  seed?: number;
}

/** Mesh settings. Each defaults to the brief's `mesh` block, then to artgen's default for the asset kind. */
export interface ModelOptions { budget?: number; mode?: MeshMode; texels?: number; look?: MeshLook; lods?: number; keys?: number }

export interface ModelResult {
  /** The bytes `artgen mesh` or `artgen rig` would write for the same request. */
  glb: Uint8Array;
  rigged: boolean;
  /** The same data the file carries in `extras.artgen`, so the caller need not parse the file to read it. */
  info: { metresPerUnit: number; height: number; bounds: [number, number, number, number, number, number];
          lods: { triangles: number; budget: number; distance: number }[];
          clips: Record<string, { duration: number; loop: boolean }> };
  checks: Check[];
  key: string;
  ms: { scene: number; build: number; encode: number };
}

export interface SpritesResult {
  /** A pack holding this one asset, as `createPack` in `artgen-runtime` takes it. */
  manifest: PackManifest;
  atlases: AtlasImage[];
  normals?: AtlasImage[];
  key: string;
}

export function generateModel(recipe: LoadedRecipe, direction: Direction, request?: GenerateRequest, options?: ModelOptions): ModelResult;
export function generateSprites(recipe: LoadedRecipe, direction: Direction, request?: GenerateRequest, options?: { normals?: boolean }): SpritesResult;

/** The cache key for a request. Needs only the bundle's data, not the loaded module. */
export function requestKey(entry: RecipeEntry, directionHash: string, what: 'model' | 'sprites', request?: GenerateRequest, options?: object): string;
```

Rules for the calls:

- **They are plain functions that return when done.** A model takes from 40 ms to about a second. The caller runs them
  in a worker. The library contains no worker code.
- **The caller loads the recipe module** with `import()`, because loading differs between Node, a worker and a
  bundler. The library never loads anything.
- **`generateModel` uses the latest base version of the recipe.** A finish pass changes sprite pixels and has no
  effect on a model. This matches `artgen mesh` and `artgen rig` today.
- **`generateSprites` applies the finish pass** when the bundle lists one, so the sprites match what was approved.
- **A rigged recipe gives a rigged model.** A recipe is rigged when its bind-cell scene carries a pose, as
  `artgen rig` decides today.

### 4.3 Why the output is `.glb` bytes

The alternative was raw vertex arrays. The file bytes were chosen for four reasons:

- The game loads a generated model with exactly the code that loads a build-time file, including `riggedModel`.
- The bytes can go straight into a browser cache.
- One set of expected hashes covers the command line and the library, because they produce the same bytes.
- There is no second format to version.

The cost was measured: writing and parsing added 124 ms to the warden's 550 ms, and 13 to 33 ms to a barrel. If that
proves too much, a raw-array result can be added later without changing this one.

### 4.4 The key

`requestKey` returns 16 hexadecimal digits: the FNV-1a 64-bit hash of these parts, joined by a zero byte.

1. `GENERATION`
2. `'model'` or `'sprites'`
3. the entry's `sourceHash`
4. the direction's hash
5. the variant number
6. the `params` overrides as JSON with keys sorted
7. the seed
8. the options as JSON with keys sorted, after defaults are filled in

Two requests with the same key produce the same bytes. A new artgen release that leaves `GENERATION` alone keeps
every cached result valid.

### 4.5 What the library promises

- **Repeatable.** The same key gives byte-identical output on the same JavaScript engine.
- **Same as the command line.** For the same recipe and settings, `generateModel` returns the bytes `artgen rig` or
  `artgen mesh` writes. A1 achieves this by making the command line call the library.
- **Not promised:** identical bytes across JavaScript engines, or across versions of one engine. The test in section
  2 found a rigged model that differed between Node 22 and Chromium, while props matched. So expected hashes are
  checked in Node only, a cache belongs to one browser, and nothing may compare generated bytes between machines.

### 4.6 What moves

| From `artgen-cli/src/mesh.ts` | To |
|---|---|
| Finding the bind cell's scene (`scene3dOf`, and the bind brief in `rigExport`) | `artgen-core`, as `modelScene(module, direction, brief, request)` |
| `metresPerUnit` | `artgen-scene`, beside `pxPerMetre` |
| Clip lengths from the brief's states, with the 2-second rule | `artgen-core`, as `clipSpecs(brief, direction)` |
| `settingsOf` | `artgen-core`, as `meshSettings(brief, options)` |

After the move, `rigExport` and `meshExport` call `generateModel` and write its bytes. Their outputs must not change:
the existing bench hashes guard this.

The `artgen-generate` bundle's entry imports only what the two calls need. It must not reach `w2/briefs.ts`.

### 4.7 Accept for A1

1. `npm run check`, `npm test`, `check:packages`, `test:packages`, the boundary lint, the bench hashes and the
   consumer fixtures stay green. No existing output changes.
2. A bundle test: the built file has no `node:` import, no `yaml`, no `require`, and is under the size budget.
3. For every 3D-mode bench asset, `generateModel` returns exactly the bytes `artgen mesh` or `artgen rig` writes.
4. `requestKey` is stable: a stored table of requests and keys does not change.
5. A headless Chromium test runs the library in a worker, generates the bench rigged hero and one prop, and loads
   both through `artgen-runtime`. It generates each twice and requires identical bytes within the browser. It also
   records whether the bytes match Node's, without requiring it.
6. `generateSprites` on one bench sprite asset gives a pack that `createPack` loads, with the same frames as
   `artgen export` gives for that asset alone. Its time is recorded in this note.

## 5. A2: exporting recipes and models

### 5.1 The command

`artgen export --recipes` writes a bundle the library can read. It is added to the existing `export` operation.

```text
public/assets/recipes/
  recipes.json                       the bundle (§5.2)
  modules/<id>.<hash8>.js            each recipe's module, copied unchanged
  modules/<id>.finish.<hash8>.js     its finish module, when it has one
src/art/recipes.ts                   typed ids, and each recipe's parameter names
```

- Paths come from `art/artgen.config.json`, under a new `export.recipeDir` and `export.recipesTs`.
- Only approved assets are written. `--include-drafts` adds the rest, with their status in the bundle, as the pack
  export does today.
- **A recipe module must have no `import` statement.** Recipes get everything through `ctx.lib`, and the two checked
  for this note have none. The export refuses a module that imports, and says which line.
- File names carry the first 8 digits of the source hash, so a changed recipe has a new address and old caches
  cannot serve it.

### 5.2 The bundle

```ts
export interface RecipeBundle {
  format: 1;
  generator: string;                 // the artgen release that wrote it
  generation: number;                // GENERATION of that release
  direction: Direction;              // the locked art direction, in full
  directionHash: string;
  recipes: Record<string, RecipeEntry>;
}

export interface RecipeEntry {
  id: string;
  kind: string;
  brief: Brief;                      // as JSON
  module: string;                    // path relative to recipes.json
  finish?: string;
  version: string;                   // for example 'base.v3'
  sourceHash: string;                // over the module and the finish
  status: 'approved' | 'final' | 'draft';
  can: ('model' | 'rigged' | 'sprites')[];
  params: Record<string, ParamSpec>; // the declared parameters and their ranges
  vary?: VariantApproval;            // §6.3. Absent until A3
  /** For variant 0, so a game can know sizes and clip lengths without generating. Present when `can` has a model. */
  model?: { height: number; bounds: [number, number, number, number, number, number];
            clips: Record<string, { duration: number; loop: boolean }>; lods: number[] };
}
```

### 5.3 Models in the build-time export

`artgen export --models` does at build time what the plan's `art:sync` script works around today:

- For every asset whose latest base builds a 3D scene, write `<id>.rigged.glb` or `<id>.mesh.glb` to
  `export.modelDir`, by calling `generateModel` with variant 0.
- Add a `Models` object to the generated `src/art/assets.ts`, with each model's id, address, whether it is rigged,
  its clips with lengths, its height, its bounds and its levels of detail.

### 5.4 Accept for A2

1. The three example games export recipes. Each bundle validates against a published JSON schema
   (`artgen schema recipes`).
2. For each exported recipe, loading it from the bundle and calling `generateModel` gives the same bytes as
   `artgen rig` or `artgen mesh` in that game.
3. A recipe with an `import` statement is refused, with its line.
4. `--models` writes a model per 3D asset in the billboard-crawler example. The example's `main.ts` then loads the
   warden through `Models.warden` in place of a hand-written path.
5. Running the export twice writes identical files.
6. The operation appears in the operation registry, `OPERATIONS.md` and the Python client, as other operations do.

## 6. A3: reviewed variants

### 6.1 The problem

artgen's promise is that a person approves each asset. A variant generated while a game loads has never been seen by
anyone. A3 keeps the promise by approving a *counted set* of variants, each of which has passed the automated checks.

This works because of how artgen already samples. Variant number *n* fixes every declared parameter, from a hash of
the parameter's name and *n* (`resolveParams`, cited in §3.1). So "variants 1 to 64" is a finite list of exact
assets. It can be generated, checked and looked at.

### 6.2 What a brief declares

```yaml
- id: barrel
  kind: prop
  vary:
    variants: 64            # variant numbers 1..64 may be used by a game
    open:                   # parameters a game may set itself, and the values allowed
      height: { min: 0.8, max: 1.2 }
      lid: [ true, false ]
```

- `variants` is how many variant numbers a game may use.
- `open` lists parameters a game may pass in `params`. Use it for a value the game's rules decide, such as a
  character's height, so that the model matches the game's own data. A parameter not listed in `open` may not be
  overridden by a game.
- A brief with no `vary` allows variant 0 only. That is every brief today.

### 6.3 The sweep and the approval

`artgen sweep <asset> [--sample 16] [--sheet out.png]`:

1. Generates every variant from 1 to `variants`. For each `open` parameter it also generates the lowest, the highest
   and one middle value, on a sample of variants.
2. Runs the mesh and skin checks on each, and the sprite checks where the asset has sprites.
3. Reports each failure with its variant number and parameter values.
4. Draws a contact sheet of `--sample` variants, always including the ones nearest the extremes of each parameter.
5. Exits with status 1 if any variant fails a check.

`artgen approve <asset>` then records the approval of the set. It refuses unless the latest sweep passed for the
current source hash and direction version. The approval goes in the ledger and is exported in the bundle:

```ts
export interface VariantApproval {
  variants: number;
  open: Record<string, { min: number; max: number } | unknown[]>;
  sourceHash: string;        // the approval lapses when the recipe changes
  direction: number;         // and when the direction version changes
  swept: number;             // how many variants the sweep generated
}
```

### 6.4 What the library enforces

`generateModel` and `generateSprites` check the request against the entry:

| Request | Without `vary` | With `vary` |
|---|---|---|
| Variant 0, no overrides | Allowed | Allowed |
| Variant 1 to `variants` | Refused | Allowed |
| A variant above `variants` | Refused | Refused |
| An override of an `open` parameter, inside its allowed values | Refused | Allowed |
| Any other override | Refused | Refused |

A refusal throws an error that names the asset, the request and the limit. Passing `{ unreviewed: true }` in the
options turns a refusal into a console warning. That switch is for development. A game's release build must not set it.

### 6.5 Accept for A3

1. A brief's `vary` block validates, and `brief add --vary 64` writes one.
2. `artgen sweep` on a bench prop with two parameters generates every variant, and its sheet shows the extremes.
3. A recipe built to fail a check at one variant makes the sweep exit 1 and name that variant.
4. `artgen approve` refuses after the recipe changes, until the sweep is run again.
5. Each row of the table in §6.4 has a test.
6. The Asset Review tool shows the sweep sheet beside the asset. This may be a follow-up if the web work is large.

## 7. The engine side, in phase E7

### 7.1 How a content file asks for a generated asset

```kdl
prefab "barrel" {
    art-model "barrel" bake="load" vary=#true
}

prefab "warden" {
    art-model "warden" bake="load" vary=#true {
        param "height" 1.8
    }
    character-body radius=0.3 height=1.8
}
```

| Property | Meaning |
|---|---|
| `bake="build"` (the default) | Use the file written by `artgen export --models`. Variant 0 only |
| `bake="load"` | Generate while the level loads |
| `vary=#true` | Pick a variant number from the entity's seed: `1 + (seed mod variants)`. Without it the variant is 0 |
| `param "<name>" <value>` | An override for an `open` parameter |

The entity's seed is `Origin.seed` from the data contract. It is fixed when the entity is created and saved with it,
so an entity keeps its look across save and load.

### 7.2 The simulation never depends on a generated asset

This rule protects repeatability. A generated mesh can differ between machines (§2 found one that did), and it
arrives late.

- Collider sizes, heights and speeds come from content files, never from a generated model's bounds.
- Clip lengths come from the bundle's `model.clips`, which describe variant 0 and are the same for every variant of a
  recipe, because clips come from the brief's states.
- When a parameter matters to the rules, such as height, the content file states it once and passes it to the recipe
  as an `open` parameter, as the warden above does.
- Until a model arrives, the entity shows a greybox shape of the content's size. Play does not wait for art after the
  level's loading screen ends.

### 7.3 The worker pool and the cache

1. When a level loads, the engine collects every `bake="load"` request and works out each key with `requestKey`.
2. It looks each key up in the cache. Hits are loaded at once.
3. Misses are sent to a pool of module workers. The pool has one worker fewer than the processor's cores, at least 1
   and at most 4. Each worker imports `artgen-generate`, imports the recipe module, calls the library, and transfers
   the bytes back.
4. Results are parsed on the main thread with three.js's loader, spread across frames, and written to the cache.
5. The loading screen shows progress by request count.

| Part | Choice |
|---|---|
| Message to a worker | `{ key, recipe id, what, request, options }` |
| Message from a worker | `{ key, bytes, info, checks, ms }`, or `{ key, error }` |
| Cache | The browser's Cache Storage, one entry per key, under a cache named for the bundle's `generation` |
| Cache limit | 200 MB, oldest entries removed first. The number is a starting point for E7 to tune |
| A failed request | A greybox shape, a console error naming the recipe and request, and no retry in that session |
| Identical requests | Generated once and shared by every entity that asked |

### 7.4 Accept for the artgen part of E7

1. Twenty entities from one varied prefab load with at least ten distinct models.
2. Reloading the page generates nothing and reads every model from the cache.
3. Saving and restoring a game gives each entity the same variant as before.
4. A request the library refuses shows a greybox shape and one clear error.
5. No frame takes longer than 50 ms while generation runs.
6. Generation in the browser and the build-time file for variant 0 show the same model.

## 8. Order of work and open points

**Order.** A1, then A2, then A3. The engine's E7 can start before any of them, on its own generators and on dungeons
from `artgen-mapgen`. The artgen part of E7 needs A1 and A2. `vary=#true` needs A3, and until then the engine sets
`unreviewed` in development builds only.

**Open points**, none of which blocks the work:

| Point | Where it is decided |
|---|---|
| Sprite generation cost at load time is unknown | A1 accept step 6 measures it |
| The model path draws a sprite it throws away | Settled in A6: an optional `scene(ctx)` export on a recipe, used when its scene has a real size (`BREADTH3D.md` §14). Recipes without it keep working |
| Why the rigged model differs between Node and Chromium, and whether it can be made identical | A1 accept step 5 records it. Making it identical is optional, and would mean replacing the engine's trigonometry in the rig code |
| How big a sweep can be before it needs sampling | A3 build: generate all up to 256, sample above |
| Recipes are code, so a mod that ships a recipe runs code | Out of scope. Version 1 loads only the game's own bundle |

## 9. Built: A1 (2026-12-01)

- **The package** `packages/artgen-generate`: `src/model.ts` (`generateModel`, and `modelBuild`, which also keeps the
  scene, the first level and the rigged model for the command line), `src/sprites.ts` (`generateSprites`), `src/key.ts`
  (`requestKey`, `directionHash`, FNV-1a 64), `src/version.ts` (`VERSION`, `GENERATION`, 1 then and 2 since artgen 0.17.0, when
  kits changed), `src/types.ts` (the
  request, option, result and bundle-entry types of §4.2 and §5.2). `src/index.ts` is the whole library and
  `src/models.ts` the model path alone. `build.mjs` bundles both with esbuild into one minified ES module each, and
  `artgen-generate.d.ts` is their declarations, written by hand because the file is a bundle
  (`src/declarations.check.ts` fails the type check when they drift from the sources).
- **What moved** (§4.6), with the command line's files unchanged:
  - `artgen-core/src/model.ts`: `modelScene(module, direction, brief, request, { form, cell, label })`,
    `clipSpecs(brief, direction)`, `meshSettings(brief, options)`, `bindBrief`, `firstCell`.
  - `artgen-scene`: `metresPerUnit` beside `pxPerMetre` in `direction.ts`.
  - `renderAsset` takes `cells`: only those cells are drawn, each exactly as in a full render. The model path draws one
    cell, not the whole brief.
  - `artgen-core/generate` (`src/generate.ts`) is the browser-safe part of artgen-core the library is built from. It
    reaches nothing that imports `yaml`.
  - `rigExport`, `meshExport` and `scene3dOf` in `artgen-cli/src/mesh.ts` call the library (`modelBuild`, and
    `modelScene` for the voxel exports), so the command line and the library cannot drift apart.
- **Boundaries:** a `generate` layer, which may use artgen (only through `artgen-core/generate`, never the facade),
  scene, workflow, primitives and the runtime. Interfaces may use it.
- **Release packaging:** `pack-libs.mjs` packs `artgen-generate-<version>.tgz` (the bundle, the model path as
  `artgen-generate/models`, the declarations; no dependencies), and the distribution's `packages.json` lists it. It
  ships with the single A1 to A6 release; nothing was tagged.
- **Registered:** nothing new. A1 adds no operation, brief field or skill step, so the operation registry,
  `OPERATIONS.md`, the Python client, `artgen schema` and the skills are unchanged. `npm run accept:generate` is new.

**Accept (§4.7):**

1. The guards pass: `npm run check`, `npm test`, `check:packages`, `test:packages`, the strict boundary lint, the web
   build, the bench golden hashes and the consumer fixtures (against `build.mjs --no-ui`). No existing output changed:
   every `.glb`, turntable and clip strip that `artgen mesh` and `artgen rig` write for the 3D-mode bench assets was
   hashed before and after the move, and is identical.
2. `generate.test.ts` (artgen-generate) bundles the library and checks it has no `import`, `require`, `node:` built-in,
   `yaml` or page object, and is under budget: **177 KB** minified (72 KB gzipped) for everything, **164 KB** (66 KB)
   for the model path, against 500 KB and 350 KB. It also imports the bundle in Node and checks it gives the sources'
   bytes.
3. `generate.test.ts` (artgen-cli): for the eight 3D-mode bench assets, `generateModel` returns exactly the bytes of
   `artgen mesh` (seven static models, and the rigged hero as a static mesh) and of `artgen rig` (the rigged hero). Those
   bytes are also committed as `bench/models.json`: the sha256 of each file the command line wrote before A1.
4. `key.test.ts`: a stored table of twelve requests and their keys (`src/keys.json`), the published FNV-1a test vectors,
   and that writing out the defaults or reordering `params` keeps a key while every part of §4.4 changes it.
5. `npm run accept:generate`: headless Chromium runs the bundle in a module worker, generates the rigged bench hero and
   `pipeline/isochest` twice each, and loads them through three's GLTFLoader, the hero with `riggedModel`. Each gives
   identical bytes twice in the browser. Recorded:

   | Asset | In the worker (first, second run) | Draw, mesh, write | three.js parse | Bytes match Node's |
   |---|---|---|---|---|
   | `r7/rigged-hero` (rigged, 3 levels, 4 clips, 394 KB) | 803 ms, 633 ms | 53, 508, 240 ms | 37 ms | **No** (as in §2) |
   | `pipeline/isochest` (static, 224 KB) | 96 ms, 64 ms | 5, 65, 26 ms | 9 ms | Yes |

   The keys match Node's. The longest gap between the page's frames while the worker ran was 26 ms. Node took 942 ms
   and 94 ms for the same two.
6. `generate.test.ts` (artgen-generate) loads `generateSprites` of the finished bench skeleton (8 facings, idle and
   walk, 40 frames) with `createPack`. The artgen-cli test checks its frames, states, facings and anchors against what
   `artgen export` packs for that asset alone (its render of the final version, packed with `buildPack`), pixel for
   pixel. **Time:** about 0.9 s in Node for the skeleton, the first call in the process; sprites cost more than the
   model path's one cell because every cell is drawn and finished.

**Tests** (before → after): artgen-generate 0 → 10, artgen-cli 382 → 385, the repo's own (`npm test`) 125 → 126 (the
boundary lint's `generate` layer); artgen-dist stays at 77 with its library test widened to the seventh package file
(unpacked, imported in Node, and type-checked by a consumer with the library check on). The other packages are unchanged.

**Where the build differs from the design:**

- `ModelOptions` has three more optional fields, which the command line needs to keep its output: `form`
  (`static` or `rigged`; `artgen mesh` meshes a rigged recipe as a static model), `cell` (`artgen mesh --cell`) and
  `scale` (`--scale`). They enter the key only when set.
- `requestKey` fills in `lods` (3) and `keys` (16) for every model, static ones included, so one rule serves both
  forms. Sprite options fill in `normals: true`.
- The library also exports `directionHash(direction)`, since A1 has no bundle to read a direction hash from. A2 should
  write the same function's value into `recipes.json`.
- `ModelResult.info.bounds` are metres in glTF's frame (y up), from the first level's position bounds in the file.
  A static model's one level has distance 0.
- `SpritesResult.atlases` hold the atlas pixels as `artgen-runtime`'s `AtlasImage` (`createPack` takes them as decoded
  images). The pack's `generator` is `artgen <VERSION>`.

**Not done, and open points:**

- **The key does not cover the brief**, beyond the mesh settings it fills in. A brief's states, frame counts and
  height change a rigged model's clips and checks, yet §4.4 hashes only the entry's `sourceHash` (A2 defines it as
  "over the module and the finish"). Recommendation for A2: let `sourceHash` cover the brief as exported too, so a
  changed brief gets a new key without changing the key algorithm.
- Recipes that draw through `ctx.lib.svg` need the SVG rasteriser, which the library does not start (it would need its
  `.wasm` file). Only three old bench assets (`bench/assets/ship`, `isospider`, `tank`) do; no template does.
- The model path still draws the bind cell's picture and throws it away (§3.2 item 3; settled for A6 by the `scene(ctx)`
  export).
- Why the rigged hero's bytes differ between Node and Chromium was not looked into (§8). The prop matched.

## 10. Built: A2 (2026-12-02)

- **The command.** `artgen export --recipes` and `artgen export --models` are two new flags of the `export` operation
  (`recipes` and `models` in MCP and the Python client). Given either, `export` writes only that, unless `--pack` names
  packs too, so `art:sync` can run `export --models` without touching the packs. `packages/artgen-cli/src/recipes.ts`
  holds both: `exportRecipes`, `recipeEntry`, `foldFinish`, `importLines`, `recipesTs`, `exportModels`, `modelsTs`.
- **Paths** (§5.1): `export.recipeDir` (default `public/assets/recipes`), `export.recipesTs` (default
  `src/art/recipes.ts`) and `export.modelDir` (default `public/assets/models`) in `art/artgen.config.json`. They are
  optional in `ProjectConfig` and left out of `DEFAULT_CONFIG`, so `artgen init` and existing config files are unchanged.
- **The bundle** (§5.2) is `recipes.json` with `format: 1`, `generator` (`artgen <version>`), `generation`
  (`GENERATION`), the locked `direction` in full and its `directionHash` (artgen-generate's `directionHash`, so a game's
  `requestKey(entry, bundle.directionHash, …)` equals the key `generateModel` returns). Each entry is the `RecipeEntry`
  of §5.2, the type A1 declared. Modules are written as `modules/<id>.<hash8>.js` and `modules/<id>.finish.<hash8>.js`;
  module files an earlier export wrote and this one does not list are removed.
- **`recipes.ts`** exports `RecipeBundle` (the bundle's address, behind Vite's `BASE_URL` like `Packs`), `RecipeFormat`
  (format, generation, direction hash), `Recipes` (each recipe's id, kind, status, `can` and parameter names), and the
  types `RecipeId` and `ParamOf<K>`.
- **Models** (§5.3): `--models` writes `<id>.rigged.glb` or `<id>.mesh.glb` for every asset whose latest base builds a
  3D scene, by calling `generateModel` with variant 0 and no options, and `models.json` beside them. `assets.ts` gains
  `Models` (id, `url`, `rigged`, clips, height, bounds, level distances) and the types `ModelId` and `ClipOf<K>`.
  `assetsTs(packs, models?)` in artgen-core writes it; without models its output is unchanged.
- **`artgen schema recipes`** prints the bundle's JSON Schema (`RECIPES_SCHEMA` in `artgen-workflow/src/recipes.ts`, which
  the maps-only bundle may carry), and `--keys` lists its keys. `validateJson` there checks a value against the part of
  JSON Schema artgen's schemas use; the repo has no JSON Schema validator to depend on.
- **The examples** export their bundles: `public/assets/recipes/` and `src/art/recipes.ts` in all three (10 approved
  recipes each). iso-dungeon's chest, barrel, pillar, brazier and rubble are 3D-mode props, so their entries carry
  `model`. billboard-crawler also exports `--models`: its `main.ts` loads the warden through `Models.warden.url`, and
  `warden.rigged.glb` is rewritten with today's `artgen rig` bytes (the committed file was from R7b, before later changes
  to the rig output). The exports were run with the built distribution (`npm run fixtures:install`, which also carried
  the updated skills into the examples).
- **Registered:** the two flags in the operation registry, so `docs/OPERATIONS.md`, the Python client and the web forms
  are regenerated (`npm run gen:ops`); `recipes` as a kind of `schema`; the asset-production skill (*Export*: models and
  recipes for a 3D game) and the artgen skill's `references/breadth.md`. No brief field is new.

**Accept (§5.4):**

1. All three example games export recipes, and each bundle validates against `artgen schema recipes`
   (`recipes.test.ts`, which also requires the committed bundle to be exactly what the export writes now).
2. For every recipe with a model, `generateModel` on the module loaded from the bundle, with the bundle's direction,
   gives the bytes `artgen mesh` (iso-dungeon's five props) or `artgen rig` writes for that version. The warden is not
   approved, so the test exports billboard-crawler with `--include-drafts` and checks it against `artgen rig`; it also
   checks each entry's `model` against the result and the key against `requestKey` on the bundle's data alone.
3. A base module with an `import` is refused with its file and line (`…/warden/base.v3.js:74: a recipe module may not
   import …`), and nothing is written.
4. `--models` in billboard-crawler writes `warden.rigged.glb` with the bytes of `artgen rig warden`, leaves the pack
   alone, and writes the committed `assets.ts`; `main.ts` loads `Models.warden.url`, and `npm run accept:rig` passes on it.
   A later `export` of the packs alone keeps `Models` listed.
5. Exporting recipes and models twice writes identical files.
6. The `export` operation's new flags are in the registry, `OPERATIONS.md` and the Python client.

**Where the build differs from the design:**

- **Finishes that replay an earlier finish.** artgen writes a finish made from feedback or `import-edit` as
  `import * as prev from './finish.vN.js'`, and seven approved finishes in the examples are written that way, so refusing
  every import would have failed accept 1. The export folds such an import in: the earlier finish's source goes into a
  function in place of the import line, its `export` keywords dropped, returning its exports as `prev`. Every bundled
  module still has no import. Any other import, in a base or a finish, is refused with its line, and so is a replayed
  finish that exports anything but declarations. The folded finish gives the final's pixels exactly (tested on
  billboard-crawler's linoleum).
- **`sourceHash` covers the brief** (A1's open point): it is the hash of the base module, the folded finish and the
  brief's JSON with keys sorted. A changed brief (states, frame counts, height) gets a new hash, so new file names and
  new keys, without changing the key algorithm.
- **Which version.** An approved asset's entry is its approved final: the base it binds to as `module` and `version`,
  and the finish as `finish`. A draft (`--include-drafts`) with no final is its latest base. `--models` uses the latest
  base, as §5.3 and `artgen rig` do; for an approved asset whose final binds an older base the two can differ.
- **`status`:** `approved` for approved and exported assets, `final` for finished ones awaiting approval, `draft` for
  the rest (in the pipeline, in revision, stale). Briefs with no base are never written.
- **`can`** always has `sprites`; a recipe whose first cell builds a 3D-mode scene adds `model`, and `rigged` when its
  model comes out rigged. `model.lods` is each level's switch distance in metres (one level, at 0, for a static model).
- **`--models` writes every 3D asset, approved or not,** as §5.3 says and as the billboard-crawler's README already
  noted for the warden.
- **`models.json`** in the model folder is new: it records what `--models` wrote, so that a plain `export` later still
  lists `Models` in `assets.ts`, and so that models a later run no longer writes are removed.
- Neither flag writes ledger entries, so they never move an asset's status.

**Tests** (before → after): artgen-cli 385 → 396 (`recipes.test.ts`); the repo's own and the other packages unchanged in
count; artgen-dist's fixture test now checks that the warden is loaded through `Models.warden.url` and listed in
`assets.ts`.

**Not done, and open points:**

- **The engine's `art:sync`** can now be `artgen export --models` plus `--recipes`; that change is the engine's.
- `export --recipes` loads and draws each recipe's first cell to learn whether it builds a 3D scene, and generates
  variant 0's model for those that do: about a second for a rigged figure. Recipes with `ctx.lib.svg` work here (the
  command line starts the rasteriser), though the library itself does not start it (A1's open point).
- A recipe whose first cell builds no 3D scene while other cells do is listed as sprites only.

## 11. Built: A3 (2026-12-02)

- **The brief's `vary` block** (§6.2): `vary: { variants, open }` in `BriefEntry`, checked by `varyIssues` in
  `artgen-core/src/w2/briefs.ts` (`variants` a whole number from 1; each `open` value `{ min, max }` or a non-empty list).
  `artgen brief add <id> … --vary 64 [--open height=0.8..1.2,lid=true|false]` writes one; an `--open` list item is JSON
  where it parses (`true`, `2`), else text (`oak`).
- **`artgen sweep <asset> [--sample 16] [--sheet out.png] [--all]`** (§6.3), in `packages/artgen-cli/src/sweep.ts`
  (`sweepAsset`), as the `sweep` operation. It checks the version the bundle would export (the final, with the base it
  binds; else the latest base) and hashes it exactly as `export --recipes` does (`recipeSources`), so an approval names
  the entry's `sourceHash`. For each run it renders the version at that variant, with the overrides (`renderVersion` takes
  `params` now), and runs the sprite gate; when the recipe builds a 3D scene it also builds the model through the
  library (`modelBuild`, which does not enforce) and runs the mesh or skin checks. A run that throws is a failure of what
  it was making. Each failure is reported with its variant number, the overrides and every declared parameter's value.
  The contact sheet (`art/sheets/sweep-<id>.png`; a bench asset's `out/<id>-sweep.png`) holds the failures first, then
  the variants with the least and greatest value of each range parameter and each open parameter's lowest and highest
  value, labelled, then a spread of the rest up to `--sample`. Exit 1 on any failure. A run whose sprite is cut off by its
  frame (the `frame-edge` stage check, #117) is listed in `edges` with its values and marked `EDGE` on the sheet; that is a flag
  and does not fail the sweep. A project asset's sweep is logged
  as a `sweep` ledger entry (`passed`, not `pass`, which the ledger already uses for the pipeline pass); a bench asset's
  only with `--ledger`.
- **`artgen approve <asset>`**: when the brief has `vary`, approval needs a passing sweep (`sweepHolds`): the latest
  `sweep` entry must have passed, for the recipe's current source hash and the locked direction's id and version. A final
  asset is approved with its variants, in one step that refuses before writing anything; an asset already approved (or
  exported) gets only its variants approved. The `vary` ledger entry carries `variants`, `open`, `sourceHash`,
  `direction` and `swept`, and the sheet is kept as `art/sheets/approved/<id>-<version>-variants.png`.
- **The bundle**: `export --recipes` writes an entry's `vary` (the `VariantApproval` of §6.3) from the latest `vary`
  entry whose source hash and direction match the entry as exported (`varyApproval`). A changed recipe, brief or direction
  leaves it out. The schema already had the field, so `format` stays 1.
- **The library** (§6.4) checks each request in `generateModel` and `generateSprites` (`src/vary.ts`): variant 0 with no
  overrides always; variants 1 to `variants` and overrides of `open` parameters inside their values (a range inclusive,
  a list by value) only with `vary`; everything else is refused with `<id>: <request> refused: <why and the limit>`.
  `{ unreviewed: true }` in the options warns on the console instead. It is not part of the key.
- **Asset Review** shows the sweep sheet beside the asset (a *Variant sweep* panel above the final), when the asset has
  one (accept 6).
- **Registered:** the `sweep` operation and `brief add`'s `vary` and `open` in the operation registry, so
  `docs/OPERATIONS.md`, the Python client and the web forms are regenerated; `approve`'s description; `sweep` and `vary`
  as ledger types; the asset-production skill (*Variants a game generates*) and the artgen skill's `references/breadth.md`.
  `artgen schema` has no brief schema to add the field to (it covers maps and the recipe bundle), so the brief field is
  documented in the skill and checked by `validateBrief`.

**Accept (§6.5):**

1. `sweep.test.ts`: `validateBrief` takes a good `vary` block and names each fault of a bad one; `brief add --vary 64
   --open …` writes the block, `--open` without `--vary` is refused.
2. `sweep.test.ts`: on a copy of iso-dungeon's approved barrel (two parameters: `bulge`, a range, and `hoops`, a choice)
   with `vary: { variants: 64, open: { bulge } }`, the sweep generates all 64 variants plus bulge's three values on four of
   them (76 runs, sprites and model, about 4 s), passes, and its sheet holds the variants with the least and greatest
   bulge and `bulge=0.05` and `bulge=0.2`. Approving records the set; `export --recipes` writes it into the barrel's entry
   and no other; the module loaded from the bundle generates variant 64 with `bulge: 0.2`, and variant 65 or a `hoops`
   override is refused.
3. `sweep.test.ts`: a recipe with a 32-way choice parameter that draws an oversized crate at one value, swept over 24
   variants, exits 1 and names the one variant with that value, its values and the failing check (`sprites line`); its
   logged sweep makes approval refuse, naming the variant.
4. `sweep.test.ts`: approve refuses with no sweep; after a sweep it approves; after an edit to the base the final binds
   it refuses ("the recipe or its brief changed since the last sweep"), and the next bundle drops the lapsed approval; a
   change to the `vary` block itself also refuses; swept again, it approves the asset (whose final changed) and its
   variants together.
5. `vary.test.ts` (artgen-generate): a test for each row of the table in §6.4, with and without `vary`, for
   `generateModel` and `generateSprites`, plus the out-of-range override, a variant that is not a whole number, a lapsed
   approval and `unreviewed`.
6. Asset Review shows the sweep sheet beside the asset.

**Tests** (before → after): artgen-generate 10 → 21 (`vary.test.ts`), artgen-cli 396 → 402 (`sweep.test.ts`); the
repo's own and the other packages unchanged in count.

**Where the build differs from the design:**

- **Approval lapses in the library too.** Beyond the table, the library treats an entry's `vary` as absent when its
  `sourceHash` is not the entry's or its `direction` is not the direction passed in, and says so in the refusal. The export
  never writes such an entry; the check guards a bundle edited by hand or a mismatched direction.
- **Sweep size** (§8's open point): every variant up to 256; above that, 256 spread evenly from 1 to `variants` (both
  ends included), recorded as `swept` in the approval, unless `--all`. Each open parameter's three values are tried on four
  of the swept variants, spread from the first to the last.
- **`approve` approves the variants with the asset**, rather than in a separate command, as §6.3's wording allows.
- `open` names must be parameters the recipe declares (in `export const params`, as a spec or a plain value); the sweep
  refuses others. It does not require an open range to lie inside a declared range, since a game's value (a height in
  metres) need not be on the recipe's scale.

**Not done, and open points:**

- No example game declares `vary` yet, so their bundles carry no approval; a game opts in per brief.
- The sheet shows each run's first cell (the first state and facing); a model's turntable is not drawn for each variant.
