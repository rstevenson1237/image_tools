/**
 * `generateSprites` (docs/GENERATE.md §4.2): a recipe drawn over its brief's states, facings and frames, its finish pass
 * applied, and packed as a pack of this one asset, the way `artgen export` packs it.
 */
import { applyFinish, buildPack, renderAsset, type Direction } from 'artgen-core/generate';
import type { Grid } from 'artgen-primitives/lib/grid.ts';
import { RUNTIME_VERSION, type AtlasImage, type PackManifest } from 'artgen-runtime';
import { directionHash, requestKey, spriteDefaults } from './key.ts';
import type { GenerateRequest, LoadedRecipe, SpritesOptions, SpritesResult } from './types.ts';
import { enforce } from './vary.ts';
import { VERSION } from './version.ts';

const image = (g: Grid, index: number, name: string): AtlasImage => ({ name, index, width: g.w, height: g.h, data: g.d });

/** Generate sprites: every cell of the brief, finished, as one asset's pack. A request beyond the variant approval is refused (§6.4). */
export function generateSprites(recipe: LoadedRecipe, direction: Direction, request: GenerateRequest = {}, options: SpritesOptions = {}): SpritesResult {
  enforce(recipe.entry, direction, request, options.unreviewed);
  const { entry } = recipe, brief = entry.brief, o = spriteDefaults(options);
  let render = renderAsset(recipe.module, { dir: direction, brief, variant: request.variant ?? 0, params: request.params ?? {}, seed: request.seed ?? 1 });
  if (recipe.finish) render = applyFinish(render, recipe.finish, direction).render;
  const built = buildPack(entry.id, direction, [{ brief, view: brief.view ?? direction.camera.view, renders: [render], version: entry.version, sourceHash: entry.sourceHash }], { generator: `artgen ${VERSION}`, runtime: RUNTIME_VERSION });
  const manifest = built.manifest as unknown as PackManifest;
  if (!o.normals && manifest.normals) {
    delete manifest.normals;
    for (const a of Object.values(manifest.assets)) delete a.normals;
  }
  return {
    manifest, atlases: built.atlases.map((g, i) => image(g, i, manifest.atlases[i])),
    ...(o.normals && built.normals && manifest.normals && { normals: built.normals.map((g, i) => image(g, i, manifest.normals![i])) }),
    key: requestKey(entry, directionHash(direction), 'sprites', request, options),
  };
}
