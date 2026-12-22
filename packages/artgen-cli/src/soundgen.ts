/**
 * `artgen soundgen` (docs/SOUNDGEN.md C.2): a file of sounds and tunes rendered to WAV files to listen to, a picture of each
 * to inspect, and the automatic checks. The sound itself is made by the soundgen package; this file reads, writes and draws.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { drawText, fnv1a32, Grid } from 'artgen-primitives';
import { GENERATION, renderSound, renderTune, type Check, type SoundSpec, type StyleSpec, type TuneSpec } from 'soundgen';
import { checkRendered, type Part } from 'soundgen/checks.ts';
import { FIELDS } from 'soundgen/fields.ts';
import { fft } from 'soundgen/fft.ts';
import { mixOf } from 'soundgen/tune.ts';
import { writeGrid } from './node.ts';

export interface SoundFile { style?: StyleSpec; sounds?: Record<string, SoundSpec>; tunes?: Record<string, TuneSpec> }
export interface SoundEntry { id: string; what: 'sound' | 'tune'; seed: number; seconds: number; files: string[]; checks: Check[] }
export interface SoundReport { generation: number; rate: number; ok: boolean; entries: SoundEntry[] }

/** 16-bit mono WAV: each sample rounded to a whole number of 32767ths. */
export function wav(samples: ArrayLike<number>, rate: number): Buffer {
  const n = samples.length, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(samples[i] * 32767), 44 + i * 2);
  return b;
}

const LEFT = 34, TOP = 12, WIDE = 800, WAVE = 100, GAP = 14, TALL = 320, BOTTOM = 14, LOW = 40, HIGH = 16000, RANGE = 80, WINDOW = 4096;
/** Dark blue through red to pale yellow, for 0 (quiet) to 1 (loud). */
const heat = (v: number): [number, number, number] => {
  const stops = [[8, 8, 24], [60, 20, 110], [180, 45, 90], [245, 130, 40], [255, 245, 190]], x = Math.max(0, Math.min(1, v)) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x)), t = x - i;
  return [0, 1, 2].map(k => stops[i][k] + (stops[i + 1][k] - stops[i][k]) * t) as [number, number, number];
};

/**
 * The picture a session inspects a sound by: the waveform above, and below it how loud each frequency is, with time across
 * and 40 Hz to 16 kHz upward on a log scale. Brightness covers the 80 dB under the loudest point.
 */
export function soundPicture(samples: ArrayLike<number>, rate: number, title: string): Grid {
  const g = new Grid(LEFT + WIDE + 6, TOP + WAVE + GAP + TALL + BOTTOM), n = samples.length, seconds = n / rate, base = TOP + WAVE + GAP;
  const dot = (x: number, y: number, r: number, gr: number, b: number) => { const i = (y * g.w + x) * 4; g.d[i] = r; g.d[i + 1] = gr; g.d[i + 2] = b; g.d[i + 3] = 255; };
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) dot(x, y, 16, 16, 28);
  drawText(g, LEFT, 3, `${title}  ${seconds.toFixed(2)} s`, '#d8d8e8');
  // the waveform: the highest and lowest sample of each column, at full scale
  for (let x = 0; x < WIDE; x++) {
    let lo = 0, hi = 0;
    for (let i = Math.floor((x * n) / WIDE), end = Math.max(i + 1, Math.floor(((x + 1) * n) / WIDE)); i < end && i < n; i++) { lo = Math.min(lo, samples[i]); hi = Math.max(hi, samples[i]); }
    const at = (v: number) => TOP + Math.max(0, Math.min(WAVE - 1, Math.round(((1 - v) / 2) * (WAVE - 1))));
    for (let y = at(hi); y <= at(lo); y++) dot(LEFT + x, y, 120, 190, 235);
  }
  // the frequencies: one transform a column, each row the loudest bin it covers
  const run = fft(WINDOW), re = new Float64Array(WINDOW), im = new Float64Array(WINDOW), power = new Float64Array(WIDE * TALL), bin = rate / WINDOW;
  const hzAt = (row: number) => LOW * (HIGH / LOW) ** (row / TALL);
  let top = 0;
  // a short sound would smear over a long window, so the window follows the length
  const window = Math.max(512, Math.min(WINDOW, 2 ** Math.round(Math.log2(Math.max(1, n / 12)))));
  for (let x = 0; x < WIDE; x++) {
    const from = Math.round(((x + 0.5) * n) / WIDE - window / 2);
    re.fill(0); im.fill(0);
    for (let i = 0; i < window; i++) re[i] = (samples[from + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / window));
    run(re, im);
    for (let row = 0; row < TALL; row++) {
      const a = Math.round(hzAt(row) / bin), b = Math.max(a, Math.round(hzAt(row + 1) / bin) - 1);
      let v = 0;
      for (let k = a; k <= b && k < WINDOW / 2; k++) v = Math.max(v, re[k] ** 2 + im[k] ** 2);
      power[row * WIDE + x] = v; top = Math.max(top, v);
    }
  }
  for (let row = 0; row < TALL; row++) for (let x = 0; x < WIDE; x++) { const v = power[row * WIDE + x]; dot(LEFT + x, base + TALL - 1 - row, ...heat(v > 0 && top > 0 ? 1 + (10 * Math.log10(v / top)) / RANGE : 0)); }
  for (const [hz, label] of [[50, '50'], [100, '100'], [200, '200'], [500, '500'], [1000, '1K'], [2000, '2K'], [5000, '5K'], [10000, '10K']] as const) {
    const y = base + TALL - 1 - Math.round((Math.log(hz / LOW) / Math.log(HIGH / LOW)) * TALL);
    drawText(g, LEFT - 6 - label.length * 4, y - 2, label, '#a8a8c0');
    for (let x = LEFT - 4; x < LEFT; x++) dot(x, y, 168, 168, 192);
  }
  const step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10].find(s => seconds / s <= 10) ?? 20;
  for (let k = 0; k * step <= seconds; k++) {
    const x = LEFT + Math.min(WIDE - 1, Math.round(((k * step) / seconds) * WIDE)), label = `${+(k * step).toFixed(2)}`;
    for (let y = base + TALL; y < base + TALL + 3; y++) dot(x, y, 168, 168, 192);
    drawText(g, Math.min(x, g.w - label.length * 4 - 1), base + TALL + 5, label, '#a8a8c0');
  }
  return g;
}

/** Read and check the outline of a sound file; each spec is checked by the library when it renders. */
export function readSoundFile(file: string): SoundFile {
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Error(`soundgen: cannot read ${file}: ${e instanceof Error ? e.message : e}`); }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`soundgen: ${file}: expected { "style", "sounds", "tunes" }`);
  const f = raw as SoundFile, unknown = Object.keys(f).filter(k => !['style', 'sounds', 'tunes'].includes(k));
  if (unknown.length) throw new Error(`soundgen: ${file}: unknown field ${unknown[0]}; allowed: style, sounds, tunes`);
  for (const k of ['sounds', 'tunes'] as const) if (f[k] !== undefined && (!f[k] || typeof f[k] !== 'object' || Array.isArray(f[k]))) throw new Error(`soundgen: ${file}: ${k} must be an object of id to spec`);
  const ids = [...Object.keys(f.sounds ?? {}), ...Object.keys(f.tunes ?? {})];
  if (!ids.length) throw new Error(`soundgen: ${file} has no sounds and no tunes`);
  for (const id of ids) {
    if (!/^[A-Za-z0-9_][A-Za-z0-9_-]*$/.test(id)) throw new Error(`soundgen: id ${JSON.stringify(id)}: letters, digits, dashes and underscores (it names files)`);
    if (id === 'report') throw new Error('soundgen: id "report" is taken by report.json');
  }
  const both = Object.keys(f.sounds ?? {}).find(id => Object.hasOwn(f.tunes ?? {}, id));
  if (both) throw new Error(`soundgen: ${both} is both a sound and a tune; their files would have the same names`);
  return f;
}

/** Render every entry of a sound file into `out`: WAV files, a picture each and `report.json`. */
export function exportSounds(file: string, out: string): SoundReport {
  const { style, sounds = {}, tunes = {} } = readSoundFile(file), rate = FIELDS.options.rate.default as number, entries: SoundEntry[] = [], dir = resolve(out);
  const named = <T>(what: string, id: string, make: () => T): T => { try { return make(); } catch (e) { throw new Error(`soundgen: ${what} ${id}: ${e instanceof Error ? e.message : e}`); } };
  mkdirSync(dir, { recursive: true });
  const write = (id: string, parts: { name: string; samples: ArrayLike<number> }[], picture: ArrayLike<number>, title: string): string[] => {
    const files = parts.map(p => { const f = `${id}.${p.name}.wav`; writeFileSync(join(dir, f), wav(p.samples, rate)); return f; });
    writeGrid(join(dir, `${id}.png`), soundPicture(picture, rate, title));
    return [...files, `${id}.png`];
  };
  for (const [id, spec] of Object.entries(sounds)) {
    const seed = fnv1a32(id), first = named('sound', id, () => renderSound(spec, style, { seed }));
    const made = [first, ...Array.from({ length: (spec.variants ?? 1) - 1 }, (_, i) => renderSound(spec, style, { seed, variant: i + 1 }))];
    const parts: Part[] = made.map((m, i) => ({ name: `variant ${i}`, samples: m.samples }));
    entries.push({
      id, what: 'sound', seed, seconds: +(first.samples.length / rate).toFixed(3),
      files: write(id, made.map((m, i) => ({ name: `${i}`, samples: m.samples })), first.samples, `${id} variant 0`),
      checks: checkRendered({ parts, rate, loop: first.loop, level: spec.level ?? (FIELDS.sound.level.default as number), what: 'sound' }),
    });
  }
  for (const [id, spec] of Object.entries(tunes)) {
    const seed = fnv1a32(id), { layers } = named('tune', id, () => renderTune(spec, style, { seed })), mix = mixOf(layers.map(l => l.samples));
    if (layers.some(l => l.id === 'mix')) throw new Error(`soundgen: tune ${id}: a layer called mix; ${id}.mix.wav is all layers together`);
    entries.push({
      id, what: 'tune', seed, seconds: +(mix.length / rate).toFixed(3),
      files: write(id, [...layers.map(l => ({ name: l.id, samples: l.samples })), { name: 'mix', samples: mix }], mix, `${id} all layers`),
      checks: checkRendered({ parts: layers.map(l => ({ name: `layer ${l.id}`, samples: l.samples })), rate, loop: true, level: spec.level ?? (FIELDS.tune.level.default as number), what: 'tune' }),
    });
  }
  const report = { generation: GENERATION, rate, ok: entries.every(e => e.checks.every(c => c.status !== 'fail')), entries };
  writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  return report;
}
