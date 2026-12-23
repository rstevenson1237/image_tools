// `artgen soundgen` (docs/SOUNDGEN.md C.2; S3 accepts 1 and 2).
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodePNG, fnv1a32 } from 'artgen-primitives';
import { FIELDS, renderSound, renderTune } from 'soundgen';
import { afterAll, expect, test, vi } from 'vitest';
import { main } from './cli.ts';
import { soundPicture } from './soundgen.ts';

const dir = mkdtempSync(join(tmpdir(), 'soundgen-cli-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const style = { key: 'D', scale: 'minor' } as const;
const hit = { variants: 2, blocks: [{ kind: 'strike', material: 'bone' }] } as const, song = { bars: 1, tempo: 240, layers: [{ id: 'low', instrument: 'bass' }, { id: 'beat', instrument: 'drum', pattern: 'x.x.' }] } as const;
const file = (name: string, v: unknown) => { const f = join(dir, name); writeFileSync(f, typeof v === 'string' ? v : JSON.stringify(v)); return f; };
async function run(...args: string[]) {
  const lines: string[] = [], log = vi.spyOn(console, 'log').mockImplementation((...a) => { lines.push(a.join(' ')); });
  try { return { code: await main(['soundgen', ...args]), text: lines.join('\n') }; } finally { log.mockRestore(); }
}
/** A WAV file's rate, channels, bits and samples. */
const readWav = (f: string) => { const b = readFileSync(join(dir, 'out', f)); return { head: [b.toString('latin1', 0, 4), b.toString('latin1', 8, 12), b.readUInt16LE(22), b.readUInt32LE(24), b.readUInt16LE(34), b.readUInt32LE(4) + 8 === b.length], samples: Array.from({ length: b.readUInt32LE(40) / 2 }, (_, i) => b.readInt16LE(44 + i * 2)) }; };
const round = (x: ArrayLike<number>) => Array.from(x, v => Math.round(v * 32767) + 0);   // + 0: no minus zero

test('writes the library\'s samples as 16-bit WAV files, a picture each, and the report', async () => {
  const { code, text } = await run(file('good.json', { style, sounds: { hit }, tunes: { song } }), '--out', join(dir, 'out'));
  expect(code, text).toBe(0);
  expect(readdirSync(join(dir, 'out')).sort()).toEqual(['hit.0.wav', 'hit.1.wav', 'hit.png', 'report.json', 'song.beat.wav', 'song.low.wav', 'song.mix.wav', 'song.png']);
  for (const variant of [0, 1]) {
    const w = readWav(`hit.${variant}.wav`);
    expect(w.head).toEqual(['RIFF', 'WAVE', 1, 44100, 16, true]);
    expect(w.samples).toEqual(round(renderSound(hit as never, style, { seed: fnv1a32('hit'), variant }).samples));
  }
  const { layers } = renderTune(song as never, style, { seed: fnv1a32('song') }), [low, beat] = layers.map(l => l.samples);
  expect(readWav('song.beat.wav').samples).toEqual(round(beat));
  expect(readWav('song.mix.wav').samples).toEqual(round(Float64Array.from(low, (v, i) => v + beat[i])));
  const report = JSON.parse(readFileSync(join(dir, 'out', 'report.json'), 'utf8'));
  expect([report.ok, report.generation, report.entries.map((e: { id: string; seed: number }) => [e.id, e.seed])]).toEqual([true, 1, [['hit', fnv1a32('hit')], ['song', fnv1a32('song')]]]);
  expect(text.match(/^ {2}(pass|skip|flag) /gm)).toHaveLength(14);
  expect(decodePNG(readFileSync(join(dir, 'out', 'hit.png'))).w).toBe(840);
});

test('exits 1 when a check fails, and says which', async () => {
  const { code, text } = await run(file('same.json', { sounds: { dull: { variants: 2, blocks: [{ kind: 'tone', vary: 0 }] } } }), '--out', join(dir, 'bad'));
  expect(code).toBe(1);
  expect(text).toMatch(/ {2}FAIL variants /);
  expect(text).toMatch(/failed: dull/);
  expect(existsSync(join(dir, 'bad', 'report.json'))).toBe(true);
});

test('refuses a file it cannot use, naming the entry and the field', async () => {
  const refuse = (v: unknown, m: RegExp) => expect(run(file('x.json', v), '--out', join(dir, 'x'))).rejects.toThrow(m);
  await refuse('{', /soundgen: cannot read .*x\.json/);
  await refuse({}, /no sounds and no tunes/);
  await refuse({ sound: {} }, /unknown field sound; allowed: style, sounds, tunes/);
  await refuse({ sounds: { '../up': hit } }, /id "\.\.\/up": letters/);
  await refuse({ sounds: { a: hit }, tunes: { a: song } }, /a is both a sound and a tune/);
  await refuse({ sounds: { a: { blocks: [{ kind: 'strike', material: 'tin' }] } } }, /soundgen: sound a: blocks\[0\]\.material: "tin" is not allowed; one of metal/);
  await refuse({ tunes: { t: { ...song, layers: [{ id: 'mix', instrument: 'pad' }] } } }, /a layer called mix/);
  await expect(run(file('good.json', { sounds: { hit } }))).rejects.toThrow('soundgen: --out <dir>');
});

test('the picture shows a steady tone as a level line at its frequency, and nothing above it', () => {
  const tone = Float32Array.from({ length: 44100 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 1000 * i) / 44100)), g = soundPicture(tone, 44100, 'tone');
  const light = (x: number, hz: number) => { const y = 12 + 100 + 14 + 320 - 1 - Math.round((Math.log(hz / 40) / Math.log(400)) * 320), i = (y * g.w + x) * 4; return g.d[i] + g.d[i + 1] + g.d[i + 2]; };
  for (const x of [100, 400, 700]) { expect(light(x, 1000)).toBeGreaterThan(600); expect(light(x, 4000)).toBeLessThan(120); expect(light(x, 200)).toBeLessThan(120); }
});

test('the installed skill names every field, and its example renders with no failed check', async () => {
  const skill = readFileSync(join(import.meta.dirname, '../../artgen-dist/content/art/skills/sound-and-music/SKILL.md'), 'utf8');
  const { sound, block, blocks, tune, layer, style: look } = FIELDS;
  for (const name of [sound, block, ...Object.values(blocks), tune, layer, look].flatMap(g => Object.keys(g))) expect(skill, name).toMatch(new RegExp(`\`${name}\``));
  const { code, text } = await run(file('skill.json', /```json\n(.*?)```/s.exec(skill)![1]), '--out', join(dir, 'skill'));
  expect(code, text).toBe(0);
});
