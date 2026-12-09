// The reference sheet (docs/REFSHEET.md) and the at-the-bar warning on approve (review F3).
import { appendFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { decodePNG } from 'artgen-core';
import { main } from './cli.ts';
import { readJson, requireProject } from './project.ts';
import { atTheBar } from './w2.ts';

const run = async (...args: string[]) => {
  const out: string[] = [], log = vi.spyOn(console, 'log').mockImplementation((...a) => { out.push(a.join(' ')); });
  try { return { code: await main(args), out: out.join('\n') }; } finally { log.mockRestore(); }
};
const json = async (...args: string[]) => JSON.parse((await run(...args, '--json')).out);
afterEach(() => vi.restoreAllMocks());

describe('refsheet and the at-the-bar warning', () => {
  const root = mkdtempSync(join(tmpdir(), 'artgen-refsheet-')), R = ['--root', root], art = (...p: string[]) => join(root, 'art', ...p);

  beforeAll(async () => {
    await run('init', ...R);
    const cfg = readJson<{ review: Record<string, unknown> }>(art('artgen.config.json'));
    writeFileSync(art('artgen.config.json'), JSON.stringify({ ...cfg, review: { ...cfg.review, gates: {} } }, null, 2));
    await run('direction', 'candidates', '--pitch', 'Grim swamp roguelike: bog goblins and leeches in the fog.', '--view', 'iso', ...R);
    await run('direction', 'lock', 'a', ...R);
  }, 60_000);

  test('refsheet: the reads line as the title, the blockout once there is one, a bad version refused', async () => {
    const b = await json('brief', 'add', 'hero', '--kind', 'character', '--height', '1.8', '--reads', 'blades in both hands', ...R);
    expect(b.brief).toMatchObject({ reads: 'blades in both hands' });
    const none = await json('refsheet', 'hero', ...R);
    expect(none.version).toBeUndefined(); expect(none.reads).toBe('blades in both hands');
    await run('make', 'hero', ...R);
    const r = await json('refsheet', 'hero', ...R);
    expect(r.version).toBe('base.v1'); expect(existsSync(r.path)).toBe(true); expect(r.path).toMatch(/hero[\\/]out[\\/]refsheet\.png$/);
    const png = decodePNG(new Uint8Array(readFileSync(r.path)));
    expect(r.tokens).toBeGreaterThan(0); expect(png.w).toBeGreaterThan(32);
    expect((await run('refsheet', 'hero', ...R)).out).toMatch(/must read: blades in both hands[\s\S]*give the same sheet to the maker and to the blind reviewer/);
    await expect(run('refsheet', 'hero', '--version', 'base.v9', ...R)).rejects.toThrow(/no base\.v9/);
    await expect(run('refsheet', 'nobody', ...R)).rejects.toThrow(/no brief nobody/);
    await expect(run('brief', 'add', 'x', '--kind', 'prop', '--reads', ' ', ...R)).rejects.toThrow(/reads must be a line of text/);
  });

  test('make builds the reference sheet and names it for the maker and the blind reviewer', async () => {
    await run('brief', 'add', 'lamp', '--kind', 'prop', '--reads', 'a lit wick', ...R);
    const m = await json('make', 'lamp', '--parallel', '2', ...R), pk = [...m.work.makers, ...m.work.main].find((x: { id: string }) => x.id === 'lamp');
    expect(pk.role).toBe('maker'); expect(pk.refsheet).toBe('art/assets/prop/lamp/out/refsheet.png');
    expect((await run('make', 'lamp', '--parallel', '2', ...R)).out).toMatch(/lamp .*read art\/assets\/prop\/lamp\/out\/refsheet\.png first/);
    const one = await json('make', 'lamp', ...R);
    if (['write-base', 'write-finish', 'blind-review'].includes(one.next?.step.action)) expect(one.next.refsheet).toMatch(/lamp\/out\/refsheet\.png$/);
    expect(existsSync(art('assets', 'prop', 'lamp', 'out', 'refsheet.png'))).toBe(true);
    await run('brief', 'add', 'crate', '--kind', 'prop', ...R); // no reads line, no refs: no sheet
    const c = await json('make', 'crate', '--parallel', '2', ...R);
    expect([...c.work.makers, ...c.work.main].every((x: { refsheet?: string }) => !x.refsheet)).toBe(true);
  });

  test('atTheBar warns when more than half of four or more approvals sit exactly on approveMin', () => {
    const p = requireProject(root), line = (e: object) => appendFileSync(art('ledger.jsonl'), JSON.stringify({ ts: '2026-12-08T00:00:00Z', ...e }) + '\n');
    const approve = (id: string, s: number, blind?: number) => {
      line({ type: 'score', asset: id, version: 'base.v2', score: s });
      if (blind !== undefined) line({ type: 'score', asset: id, version: 'base.v2', score: blind, blind: true });
      line({ type: 'approve', asset: id, version: 'base.v2', by: 'user' });
    };
    approve('a1', 6.5); approve('a2', 6.5); approve('a3', 7.5);
    expect(atTheBar(p, 6.5)).toBeUndefined(); // three approvals: too few to say
    expect(atTheBar(p, 6.5, ['a4', 'base.v2'])).toBeUndefined(); // a4 has no score: 2 of 4 is not more than half
    approve('a4', 8, 6.5); // the blind score counts
    expect(atTheBar(p, 6.5)).toMatch(/^3 of 4 approved assets scored exactly 6\.5/);
    expect(atTheBar(p, 7)).toBeUndefined();
  });
});
