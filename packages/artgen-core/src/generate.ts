/**
 * The browser-safe part of artgen-core that the generation library (`artgen-generate`, docs/GENERATE.md) is built from:
 * drawing a recipe, its finish pass, packing sprites, and the steps from a recipe to a model. Unlike the facade
 * (`index.ts`) it reaches nothing that reads briefs from YAML, files or the network: a bundle of it stays a plain module.
 */
export { renderAsset, FACINGS, type AssetModule, type Brief, type RenderResult, type RenderOptions } from './render.ts';
export { applyFinish, type FinishModule } from './finish.ts';
export { buildPack, type PackInput, type PackManifest, type BuiltPack } from './w2/pack.ts';
export type { BriefEntry } from './w2/briefs.ts';
export { modelScene, clipSpecs, meshSettings, bindBrief, firstCell, type ModelForm, type ModelScene, type ModelSceneOptions, type ModelSceneRequest, type MeshSettings } from './model.ts';
export type { Direction } from 'artgen-scene/direction.ts';
