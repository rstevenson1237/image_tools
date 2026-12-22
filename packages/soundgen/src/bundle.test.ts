// The released file (docs/SOUNDGEN.md A.1, A.3; S1 accept 1): one module with no imports, under its size, that uses only the maths
// JavaScript promises exact results for and nothing of Node, the page, the clock or the network.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { BUDGET, bundle } from '../build.mjs';
import * as src from './index.ts';
import { sha, SOUNDS, TUNES } from './testkit.ts';

const dir = mkdtempSync(join(tmpdir(), 'soundgen-'));
let text = '', bytes = 0, lib: typeof src;
beforeAll(async () => {
  const made = await bundle(dir, '9.9.9');
  bytes = made.bytes; text = readFileSync(made.file, 'utf8'); lib = await import(pathToFileURL(made.file).href);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** The `Math` members with exact results, and the constant. */
const EXACT = ['floor', 'abs', 'min', 'max', 'round', 'imul', 'PI'];
/** Uses of Math outside the list, and the power operator, in code without comments. */
const inexact = (code: string) => [...code.matchAll(/\bMath\b(?:\.(\w+))?/g)].filter(m => !EXACT.includes(m[1])).map(m => m[0]).concat(code.match(/\*\*/g) ?? []);
const uncommented = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

describe('the released file', () => {
  test('one module with no imports, under 60 KB', () => {
    expect(BUDGET).toBe(60 * 1024);
    expect(bytes).toBeLessThanOrEqual(BUDGET);
    // `Math.random` is refused by the maths test below
    expect(text).not.toMatch(/\bimport\b|\brequire\b|\bfrom\s*["']/);
  });

  test('no maths whose result differs between engines, in the file or in the sources', () => {
    expect(inexact('Math.sin(1); Math.floor(2); x ** 2; const { cos } = Math')).toEqual(['Math.sin', 'Math', '**']);
    expect(inexact(text)).toEqual([]);
    const at = new URL('.', import.meta.url);
    for (const f of readdirSync(at).filter(n => /\.ts$/.test(n) && !/\.test\.ts$|^testkit|\.check\.ts$/.test(n))) expect(inexact(uncommented(readFileSync(new URL(f, at), 'utf8'))), f).toEqual([]);
  });

  test('nothing of Node, the page, audio, the clock or the network', () => {
    for (const word of ['process', 'Buffer', 'window', 'document', 'navigator', 'self', 'globalThis', 'AudioContext', 'OfflineAudioContext', 'Date', 'performance', 'crypto', 'fetch', 'XMLHttpRequest', 'WebAssembly', 'setTimeout', 'postMessage', 'eval', 'Function', 'Intl', 'toLocaleString']) {
      expect(new RegExp(`(?<![\\w$'"-])${word}(?![\\w$'"-])`).test(text), word).toBe(false);
    }
  });

  test('it exports the contract, and gives the samples the sources give', () => {
    expect(Object.keys(lib).sort()).toEqual(['FIELDS', 'GENERATION', 'VERSION', 'checkSound', 'checkTune', 'renderSound', 'renderTune', 'soundKey', 'tuneKey']);
    expect(lib.VERSION).toBe('9.9.9');
    expect(lib.GENERATION).toBe(1);
    const s = SOUNDS[0], t = TUNES.find(x => x.id === 'major-pentatonic')!;
    expect(sha(lib.renderSound(s.spec, s.style, { seed: s.seed }).samples)).toBe(sha(src.renderSound(s.spec, s.style, { seed: s.seed }).samples));
    expect(sha(...lib.renderTune(t.spec, t.style).layers.map(l => l.samples))).toBe(sha(...src.renderTune(t.spec, t.style).layers.map(l => l.samples)));
  });
});
