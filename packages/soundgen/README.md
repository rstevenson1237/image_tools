# soundgen

Sound effects and music from plain data ([docs/SOUNDGEN.md](../../docs/SOUNDGEN.md)). A game passes a description of a sound
or a tune and a seed, and gets samples back. The released file is one ES module with no imports: no Node built-ins, no page
objects, no Web Audio, no file or network access. The same request gives the same samples in Node and in every browser.

```ts
// inside a module worker
import { renderSound, renderTune, soundKey } from 'soundgen';

const hit = renderSound(
  { variants: 4, blocks: [{ kind: 'strike', material: 'metal', pitch: 620 }, { kind: 'scatter', material: 'glass', gain: 0.3 }] },
  { brightness: 0.6 }, { seed: 7, variant: 2 });
postMessage(hit, [hit.samples.buffer]);              // mono Float32Array, hit.rate samples a second

const tune = renderTune({ tempo: 84, chords: 'i VI iv v', layers: [
  { id: 'pad', from: 'calm', instrument: 'pad', octave: 3 },
  { id: 'lute', from: 'explore', instrument: 'pluck', pattern: 'x.xx.x.x', notes: 'scale' } ] }, { key: 'D', scale: 'minor' });
tune.layers;                                          // the same length each, and each joins end to start
```

- A sound is one or more blocks: `strike`, `scatter`, `scrape`, `flow` and `tone`. The first three hit a body made of `metal`, `wood`,
  `stone`, `glass`, `bone`, `cloth`, `flesh`, `dirt` or `ice`.
- `FIELDS` holds every field of every spec as data: its type, default, range and one line of help. A bad value or an unknown
  field throws an error that names it.
- `soundKey` and `tuneKey` give the cache key of a request without rendering it. `GENERATION` is part of the key and rises only
  when the samples for an unchanged request can change.
- `checkSound` and `checkTune` find faults: silence, clipping, a wrong level, an offset, a bad end or seam, variants too alike.

To hear a file of sounds: `artgen soundgen <spec.json> --out <dir>` writes WAV files, a frequency picture of each and the checks.

`bench/` is the set the tests render. `bench/hashes.json` holds the hashes of its samples; `SOUNDGEN_WRITE_BENCH=1 npm test` writes them
again, which after a release needs a rise of `GENERATION`. `npm run accept:soundgen` (from the repo root) checks them in Chromium.
