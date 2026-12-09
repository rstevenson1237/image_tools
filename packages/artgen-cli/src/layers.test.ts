// Layered modules through the CLI (docs/LAYERS.md): the layered template, the size tier in review, feedback --layer
// and the changed-layers report.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { parseLedger } from 'artgen-core';
import { main } from './cli.ts';
import { readJson } from './project.ts';

const run = async (...args: string[]) => {
  const out: string[] = [], log = vi.spyOn(console, 'log').mockImplementation((...a) => { out.push(a.join(' ')); });
  try { return { code: await main(args), out: out.join('\n') }; } finally { log.mockRestore(); }
};
const json = async (...args: string[]) => JSON.parse((await run(...args, '--json')).out);
afterEach(() => vi.restoreAllMocks());

describe('layered modules in a scratch game repo', () => {
  const root = mkdtempSync(join(tmpdir(), 'artgen-layers-')), R = ['--root', root];
  const art = (...p: string[]) => join(root, 'art', ...p), hero = art('assets', 'character', 'hero');
  const src = (v: string) => readFileSync(join(hero, `${v}.js`), 'utf8');

  beforeAll(async () => {
    await run('init', ...R);
    const cfg = readJson<{ review: Record<string, unknown> }>(art('artgen.config.json'));
    writeFileSync(art('artgen.config.json'), JSON.stringify({ ...cfg, review: { ...cfg.review, gates: {} } }, null, 2)); // the ungated pipeline
    await run('direction', 'candidates', '--pitch', 'Grim swamp roguelike: bog goblins and leeches in the fog.', '--view', 'iso', ...R);
    await run('direction', 'lock', 'a', ...R);
  }, 60_000);

  test('brief add --layered starts from the layered template; review lists the layers and the size tier', async () => {
    const b = await json('brief', 'add', 'hero', '--kind', 'character', '--layered', '--directions', '4', '--anims', 'walk:2', ...R);
    expect(b.brief).toMatchObject({ layered: true });
    const m = await json('make', 'hero', ...R);
    expect(m.scaffolded).toEqual(['art/assets/character/hero/base.v1.js']);
    expect(src('base.v1')).toContain('export const layers');
    const rv = await json('review', 'hero', '--version', 'base.v1', ...R);
    expect(rv.layers).toEqual({ ran: ['body', 'clothing', 'gear', 'colour', 'lighting'], skipped: ['face', 'decoration'] }); // 32 px
    expect(rv.checks.find((c: { id: string }) => c.id === 'min-feature')).toBeDefined();
    expect((await run('review', 'hero', '--version', 'base.v1', ...R)).out).toMatch(/layers: body, clothing, gear, colour, lighting; skipped at this size \(≤40 px\): face, decoration/);
    await run('score', 'hero', 'base.v1', '6', '--note', 'ok', '--reviewer', 'art-reviewer', ...R);
  });

  test('feedback --layer opens a base that changes one layer; the review names what changed and warns past it', async () => {
    await expect(run('feedback', 'hero', '--route', 'base', '--layer', 'hat', '--note', 'x', '--force', ...R)).rejects.toThrow(/hat is not a layer/);
    await expect(run('feedback', 'hero', '--route', 'finish', '--layer', 'gear', '--note', 'x', '--force', ...R)).rejects.toThrow(/goes with --route base/);
    const fb = await json('feedback', 'hero', '--route', 'base', '--layer', 'gear', '--note', 'a shorter blade', '--force', ...R);
    expect(fb).toMatchObject({ opens: 'base.v2', next: { action: 'write-base', version: 'base.v2' } });
    expect(fb.next.why).toContain('change only `layers.gear`');
    expect(parseLedger(readFileSync(art('ledger.jsonl'), 'utf8')).filter(e => e.type === 'feedback').pop()).toMatchObject({ layer: 'gear' });
    writeFileSync(join(hero, 'base.v2.js'), src('base.v1').replace('size = (30 * w) / 32', 'size = (24 * w) / 32'));
    const ok = await json('review', 'hero', '--version', 'base.v2', ...R);
    expect(ok.layers.changed).toEqual(['gear']); expect(ok.warnings).toBeUndefined();
    await run('score', 'hero', 'base.v2', '6', '--note', 'ok', '--reviewer', 'art-reviewer', ...R);
    await json('feedback', 'hero', '--route', 'base', '--layer', 'gear', '--note', 'longer again', '--force', ...R);
    writeFileSync(join(hero, 'base.v3.js'), src('base.v2').replace('size = (24 * w) / 32', 'size = (28 * w) / 32').replace("name: 'belt'", "name: 'sash'"));
    const wide = await json('review', 'hero', '--version', 'base.v3', ...R);
    expect(wide.layers.changed).toEqual(['clothing', 'gear']);
    expect(wide.warnings).toEqual(['the feedback asked for layers.gear only; this version also changes clothing']);
    const entry = parseLedger(readFileSync(art('ledger.jsonl'), 'utf8')).filter(e => e.type === 'review' && e.version === 'base.v3').pop()!;
    expect(entry.layersChanged).toEqual(['clothing', 'gear']);
  }, 60_000);
});
