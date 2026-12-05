// Keeps the hand-written declarations of the released file (artgen-generate.d.ts) in step with the sources: a call's
// options and request as declared must be what the sources take, and a result as the sources make it must be what is
// declared. `npm run typecheck` fails when they drift.
import type * as D from '../artgen-generate.d.ts';
import type * as S from './index.ts';

type Fits<T extends U, U> = T;
export type Checks = [
  Fits<D.GenerateRequest, S.GenerateRequest>, Fits<S.GenerateRequest, D.GenerateRequest>,
  Fits<D.ModelOptions, S.ModelOptions>, Fits<S.ModelOptions, D.ModelOptions>,
  Fits<D.SpritesOptions, S.SpritesOptions>, Fits<S.SpritesOptions, D.SpritesOptions>,
  Fits<S.ModelResult, D.ModelResult>, Fits<S.SpritesResult, D.SpritesResult>, Fits<S.Check, D.Check>,
  Fits<S.VariantApproval, D.VariantApproval>, Fits<S.ModelArrays, D.ModelArrays>, Fits<D.ModelArrays, S.ModelArrays>, Fits<S.ModelForm, D.ModelForm>, Fits<S.ModelPart, D.ModelPart>, Fits<S.ModelKit, D.ModelKit>,
];
export type Calls = [Fits<keyof typeof import('./index.ts'), 'generateModel' | 'generateSprites' | 'requestKey' | 'directionHash' | 'VERSION' | 'GENERATION' | 'generateModelArrays' | 'glbToArrays' | 'arraysToGlb' | 'transferList'>];
