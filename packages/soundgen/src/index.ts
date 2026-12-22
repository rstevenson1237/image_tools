/**
 * soundgen (docs/SOUNDGEN.md): plain descriptions of sounds and tunes to audio samples. The calls are plain functions that
 * return when done: run them in a worker. The released file is one module with no imports; what it exports is fixed by
 * Part D of the design.
 */
export { renderSound, soundKey } from './sound.ts';
export { renderTune, tuneKey } from './tune.ts';
export { checkSound, checkTune } from './checks.ts';
export { FIELDS } from './fields.ts';
export { GENERATION, VERSION } from './version.ts';
export type {
  Block, BlockBase, Check, Field, Fields, FlowBlock, InstrumentName, LayerResult, LayerSpec, MaterialName, RenderOptions, ScaleName, ScatterBlock,
  ScrapeBlock, SoundResult, SoundSpec, SpecFields, StrikeBlock, StyleSpec, ToneBlock, TuneOptions, TuneResult, TuneSpec, Wave,
} from './types.ts';
