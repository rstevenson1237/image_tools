---
name: sound-and-music
description: Make game sound effects and music with artgen's soundgen — hits, footsteps, doors, debris, wind, rain, blips, alarms and looping layered tunes, written as plain data (no recordings, no audio files in the repo) and rendered to samples while the game loads. Use when the user wants a sound, a sound effect, ambience or music for a game, wants to change one, or wants to wire the soundgen library into game code.
---

# Sound effects and music

A sound or a tune is a **spec**: plain data that `soundgen` turns into samples. The same spec, seed and variant give the same samples in
Node and in every browser. The user listens to WAV files from the CLI; the game renders from the same spec with the library.

**You can't hear.** The checks and the picture find faults, not taste. Never say a sound is good: say what you made and what the
checks found, give the user the files, and change what they name.

## 1. Write the spec file, render, look

```json
{ "style": { "key": "D", "scale": "minor", "brightness": 0.5 },
  "sounds": {
    "sword-hit": { "variants": 6, "blocks": [
      { "kind": "strike", "material": "metal", "pitch": 620 },
      { "kind": "scatter", "material": "metal", "count": 12, "over": 0.15, "gain": 0.3 } ] },
    "coin-pickup": { "level": -18, "blocks": [
      { "kind": "tone", "wave": "square", "pitch": 988, "attack": 0.002, "decay": 0.08, "cutoff": 5000 },
      { "kind": "tone", "wave": "square", "pitch": 1319, "attack": 0.002, "decay": 0.3, "cutoff": 5000, "delay": 0.08 } ] },
    "wind-loop": { "loop": 6, "level": -22, "blocks": [
      { "kind": "flow", "length": 6, "low": 180, "high": 900, "sway": 0.8, "sway-rate": 0.17 } ] } },
  "tunes": {
    "deep-hall": { "tempo": 84, "bars": 8, "chords": "i VI iv v", "layers": [
      { "id": "pad", "from": "calm", "instrument": "pad", "octave": 3 },
      { "id": "lute", "from": "explore", "instrument": "pluck", "pattern": "x.xx.x.x", "notes": "scale" },
      { "id": "drums", "from": "fight", "instrument": "drum", "pattern": "x..xx..x" } ] } } }
```
```
node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" soundgen sounds.json --out /tmp/sounds     # needs no art project; exit 1 when a check fails
```
It writes `<id>.<variant>.wav`, for a tune `<id>.<layer>.wav` and `<id>.mix.wav`, an `<id>.png` for each, and `report.json`. Don't commit the WAV
files: the spec is the source. The seed of each entry is the FNV-1a 32-bit hash of its id, so **renaming an entry changes how it sounds**.

Open the picture: the waveform, and under it frequency (40 Hz to 16 kHz, upward) against time. Metal shows long level lines, wood stops
short, gravel is many thin columns, a slide is a slope. An unknown field or a value out of range is an error that names the field.

## 2. Sounds

A sound has `blocks` (1 to 32, played together), `variants` (default 1; give 4 to 6 to anything heard often), `loop` (seconds; 0 for a sound that ends) and
`level` (dB over the loudest 50 ms, default -14). At most 30 seconds. Every block has `kind`, `delay` (s), `gain` (1) and `vary` (0 to 1, default 0.3: how much variants differ).

| Kind | For | Fields (defaults) |
|---|---|---|
| `strike` | one blow on a body | `material`, `size` (1), `pitch` (Hz; 0 takes it from the size), `force` (1), `damp` (1, multiplies the ring) |
| `scatter` | debris, coins, gravel | `material`, `count` (30), `over` (0.3 s), `size` (0.1), `spread` (0.5), `force` (0.5), `fall` (0.5) |
| `scrape` | a creak, a drag | `material`, `length` (1 s), `size` (0.4), `rate` (40) and `peak` (110) blows a second, `force` (0.5) |
| `flow` | wind, fire, water, a whoosh | `length` (1 s), `low` (200) and `high` (800) Hz, `sway` (0.5), `sway-rate` (0.3 Hz), `attack` (0.05), `decay` (0.3) |
| `tone` | blips, lasers, alarms | `wave` (`sine square triangle saw noise`), `pitch` (440 Hz), `slide` (0), `attack` (0.01), `hold` (0), `decay` (0.2), `cutoff` (0), `vibrato` (0), `vibrato-rate` (6), `repeat` (1), `gap` (0) |

Materials: `metal wood stone glass bone ice cloth flesh dirt`. Twice the `size` sounds an octave lower; more `force` is brighter as well as louder.
For a steady loop, give `flow` a `length` (or `scatter` an `over`) as long as the `loop`: it then goes round with no start or end.

**How a `tone` is worked out**, so a spec and an engine that has its own synthesiser agree:
- `slide` is the Hz added by the end of the tone. `vibrato` is a **fraction of the pitch** (0 to 1), not Hz; only `vibrato-rate` is in Hz. The pitch, slide
  included, is multiplied by `1 + vibrato * sin(2π * vibrato-rate * t)`: `pitch` 620 with `vibrato` 0.04 swings about 25 Hz each way.
- `cutoff` is a one-pole low-pass on the raw wave, **before** the envelope and volume: `filtered += alpha * (wave - filtered)`, with
  `alpha = 1 - exp(-2π * cutoff / rate)`, or 1 when `cutoff` is 0.
- The envelope rises over `attack`, holds, then falls as `(1 - x)²` over `decay`.
- `repeat` plays it again after `gap` seconds of silence. Each repeat starts afresh: `t`, slide, vibrato, envelope, wave phase and filter. Only the
  random stream of `wave: "noise"` runs on, so each repeat has different noise.

## 3. Tunes

A tune loops: `tempo` (90), `beats` a bar (4), `bars` (8), `chords` (one a bar, roman numerals, lower case for minor), `level` (-18) and 1 to 8 `layers`; at most
60 seconds. A layer has an `id`, an `instrument` (`pad pluck bass bell lead drone drum shaker`), a `pattern` (one bar of equal steps: `x` a note, `X` louder, `.` a
rest), `notes` (`root`, `chord`, `scale`, or degrees such as `1 3 5 . 8`), `octave` (4 holds middle C), `gain`, and `pan` and `from`, which soundgen passes
through for the game to use.
All layers have the same length and stay in step, so a game starts them together and fades each in at its `from` intensity. Balance them with `gain`.

`style` belongs to the whole file, so a game sounds like one place: `brightness` (0.5), `roughness` (0.3), `ring` (1), and for tunes `key`, `scale` (`major minor dorian
phrygian lydian mixolydian harmonic-minor minor-pentatonic major-pentatonic`) and `echo` (0.3). Sounds stay dry: the game adds the echo of a place.

## 4. When a check fails

| Check | What to do |
|---|---|
| `variants` (two are too alike) | raise `vary` on the main block, or ask for fewer variants |
| `level` (a flag) | the peak limit held it down: a short, sharp sound can't be that loud. Lower `level`, or add a longer block |
| `silent` | the band, `gain` or `level` is too low |
| `seam` (a loop jumps) | make the block as long as the loop, or let it end well inside it |
| `clipped`, `offset`, `ends` | not a spec fault as a rule: `node "${CLAUDE_PLUGIN_ROOT}/tools/artgen/artgen.js" report` it |

Then give the user the WAV files and the picture, and ask which to change. In a cloud session attach the files, since a path there is no use to them.

## 5. In the game

`soundgen` is one browser-safe ES module with no dependencies and its own version line. Install it from the package file on an artgen release
(`https://github.com/rstevenson1237/image_tools/releases/download/artgen-v<artgen version>/soundgen-<its version>.tgz`); `artgen update` moves that URL.
```ts
// in a module worker: a short sound takes milliseconds, a long tune up to about half a second
import { renderSound, renderTune, soundKey } from 'soundgen';
const hit = renderSound(spec, style, { seed, variant });   // { samples: Float32Array (mono), rate }
const tune = renderTune(tuneSpec, style, { seed });        // { layers: [{ id, from, pan, samples }], rate }
```
- Seed with the FNV-1a 32-bit hash of the id, as the CLI does, or the game will not play what the user approved (`sword-hit` gives 1022581974).
- `soundKey` and `tuneKey` give a cache key without rendering. It changes when the request or soundgen's `GENERATION` does.
- Pick a variant for each play, never the same one twice running. Copy the samples into an `AudioBuffer`; apply `pan` and fades yourself.
- `FIELDS` lists every field with its type, default, range and a line of help: build editors and validators from it. `checkSound` and `checkTune` run the checks.
