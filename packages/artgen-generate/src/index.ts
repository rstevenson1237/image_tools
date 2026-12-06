/**
 * artgen-generate (A1, docs/GENERATE.md): artgen's recipes generated in a game, while a level loads. One call for models
 * and one for sprites, plain functions that return when done (run them in a worker), and the cache key of a request.
 * The released file is one ES module with no imports: no Node built-ins, no page objects, no file or network access.
 * The caller loads the recipe's module with `import()` and passes it in.
 */
export { generateModel, generateModelArrays, glbToArrays, arraysToGlb, transferList } from './model.ts';
export { generateSprites } from './sprites.ts';
export { requestKey, directionHash } from './key.ts';
export { VERSION, GENERATION } from './version.ts';
export type {
  Check, GenerateRequest, LoadedRecipe, ModelArrays, ArrayMesh, ArrayNode, ArrayTextures, ArrayClip, ViewSource, ModelOptions, ModelKit, ModelPart, ModelResult, RecipeEntry, SpritesOptions, SpritesResult, VariantApproval,
  AssetModule, BriefEntry, FinishModule, ModelForm, MeshLook, MeshMode, ParamSpec, AtlasImage, PackManifest,
} from './types.ts';
export type { Direction } from 'artgen-core/generate';
