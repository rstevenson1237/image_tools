// Keeps the hand-written declarations of the released file (soundgen.d.ts) in step with the sources: every type and call must
// be the same in both. `npm run typecheck` fails when they drift.
import type * as D from '../soundgen.d.ts';
import type * as S from './index.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
type All<T extends true[]> = T;
export type Checks = All<[
  Same<D.SoundSpec, S.SoundSpec>, Same<D.TuneSpec, S.TuneSpec>, Same<D.StyleSpec, S.StyleSpec>, Same<D.RenderOptions, S.RenderOptions>, Same<D.TuneOptions, S.TuneOptions>,
  Same<D.SoundResult, S.SoundResult>, Same<D.TuneResult, S.TuneResult>, Same<D.SpecFields, S.SpecFields>, Same<D.Check, S.Check>,
  // optional fields one side lacks do not show above, so the names are compared too
  Same<keyof D.SoundSpec, keyof S.SoundSpec>, Same<keyof D.TuneSpec, keyof S.TuneSpec>, Same<keyof D.LayerSpec, keyof S.LayerSpec>, Same<keyof D.StyleSpec, keyof S.StyleSpec>,
  Same<keyof D.StrikeBlock, keyof S.StrikeBlock>, Same<keyof D.ScatterBlock, keyof S.ScatterBlock>, Same<keyof D.ScrapeBlock, keyof S.ScrapeBlock>,
  Same<keyof D.FlowBlock, keyof S.FlowBlock>, Same<keyof D.ToneBlock, keyof S.ToneBlock>, Same<keyof D.Field, keyof S.Field>,
  Same<typeof import('../soundgen.d.ts'), typeof import('./index.ts')>,
]>;
