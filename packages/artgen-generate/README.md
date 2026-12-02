# artgen-generate

artgen's generation library (A1, [docs/GENERATE.md](../../docs/GENERATE.md)): a game turns an artgen recipe into a
model or sprites while a level loads, in a background worker. The released file is one ES module with no imports: no
Node built-ins, no page objects, no file or network access.

```ts
// inside a module worker
import { generateModel, requestKey, directionHash } from 'artgen-generate';

const module = await import(recipeUrl);                       // the caller loads the recipe module
const r = generateModel({ entry, module }, direction, { variant: 3 });
postMessage({ key: r.key, bytes: r.glb, info: r.info }, [r.glb.buffer]);
```

- `generateModel(recipe, direction, request?, options?)` returns the bytes of the `.glb` that `artgen mesh` (a static
  model) or `artgen rig` (a rigged one) writes for the same recipe and settings, the data the file carries (`info`), the
  checks, the cache key and the time each step took. A rigged recipe gives a rigged model.
- `generateSprites(recipe, direction, request?, options?)` returns a pack of the one asset, finished when the recipe has
  a finish module, as `createPack` in `artgen-runtime` takes it.
- `requestKey(entry, directionHash, 'model' | 'sprites', request?, options?)` is the cache key: the same key gives the
  same bytes on one JavaScript engine. It needs only the bundle's data.
- `VERSION` is the artgen release; `GENERATION` rises only when the bytes for an unchanged request can change.

`artgen-generate/models` is the model path alone. Bytes are not promised to match between JavaScript engines (a rigged
model differs between Node and Chromium), so a cache belongs to one browser.
