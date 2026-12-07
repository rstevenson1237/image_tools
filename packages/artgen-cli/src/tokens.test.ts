// #80: the orchestrating agent records what each maker or reviewer spawn cost (`artgen tokens`); a spawn over several
// assets is split evenly; analytics counts the lines per asset and per phase. Also: the CLI's answer is never cut in a pipe.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { parseLedger } from 'artgen-core';
import { main } from './cli.ts';

const run = async (...args: string[]) => {
  const out: string[] = [], log = vi.spyOn(console, 'log').mockImplementation((...a) => { out.push(a.join(' ')); });
  try { return { code: await main(args), out: out.join('\n') }; } finally { log.mockRestore(); }
};
const json = async (...args: string[]) => JSON.parse((await run(...args, '--json')).out);
afterEach(() => vi.restoreAllMocks());

describe('agent tokens (#80)', () => {
  const root = mkdtempSync(join(tmpdir(), 'artgen-tokens-')), R = ['--root', root];
  const ledger = () => parseLedger(readFileSync(join(root, 'art', 'ledger.jsonl'), 'utf8'));

  beforeAll(async () => {
    await run('init', ...R);
    await run('direction', 'candidates', '--pitch', 'Damp crypt crawler: knights, barrels and torchlight.', ...R);
    await run('direction', 'lock', 'a', ...R);
    for (const id of ['barrel', 'crate', 'chest']) await run('brief', 'add', id, '--kind', 'prop', '--notes', `an oak ${id}`, ...R);
  }, 60_000);

  test('one spawn over three assets is split evenly; one asset can name its version', async () => {
    const rows = await json('tokens', 'barrel', 'crate', 'chest', '--tokens', '100', '--phase', 'make', '--agent', 'maker-1', ...R);
    expect(rows.map((r: { asset: string; tokens: number }) => [r.asset, r.tokens])).toEqual([['barrel', 34], ['crate', 33], ['chest', 33]]);
    await run('tokens', 'barrel', '--tokens', '60', '--phase', 'blind', '--version', 'base.v1', ...R);
    const t = ledger().filter(e => e.type === 'tokens');
    expect(t).toHaveLength(4);
    expect(t[0]).toMatchObject({ asset: 'barrel', phase: 'make', tokens: 34, spawnTokens: 100, shared: 3, agent: 'maker-1' });
    expect(t[3]).toMatchObject({ asset: 'barrel', phase: 'blind', tokens: 60, version: 'base.v1' });
    expect(t[3].shared).toBeUndefined();
  });

  test('bad calls are refused and record nothing', async () => {
    const n = ledger().length;
    await expect(run('tokens', 'nope', '--tokens', '5', '--phase', 'make', ...R)).rejects.toThrow(/no brief nope/);
    await expect(run('tokens', 'barrel', '--tokens', '5', '--phase', 'draw', ...R)).rejects.toThrow(/--phase/);
    await expect(run('tokens', 'barrel', 'crate', '--tokens', '5', '--phase', 'make', '--version', 'base.v1', ...R)).rejects.toThrow(/one id/);
    expect(ledger()).toHaveLength(n);
  });

  test('analytics counts them per asset and per phase', async () => {
    const a = await json('analytics', ...R);
    expect(a.agentTokens).toMatchObject({ total: 160, lines: 4, byPhase: { make: 100, blind: 60 } });
    expect(a.agentTokens.perAsset.find((x: { id: string }) => x.id === 'barrel')).toMatchObject({ total: 94, byPhase: { make: 34, blind: 60 } });
    expect((await run('analytics', ...R)).out).toMatch(/Agent tokens per asset/);
  });

  test('a long --json answer comes out whole through a pipe (it was cut at 64 KiB)', () => {
    const many = mkdtempSync(join(tmpdir(), 'artgen-pipe-')), bin = fileURLToPath(new URL('./bin.ts', import.meta.url));
    mkdirSync(join(many, 'art'));
    writeFileSync(join(many, 'art', 'artgen.config.json'), '{}');
    writeFileSync(join(many, 'art', 'briefs.yaml'), Array.from({ length: 80 }, (_, i) => `- id: prop-${i}\n  kind: prop\n  notes: "${'a carved oak chest with iron bands '.repeat(30)}"\n`).join(''));
    // a reader that starts late, like a pipe into a busy tool: what the pipe had not taken when the CLI exited was lost
    const out = execFileSync('sh', ['-c', `"$0" "$1" brief list --root "$2" --json | (sleep 0.5; cat)`, process.execPath, bin, many], { encoding: 'utf8', maxBuffer: 64 << 20 });
    expect(out.length).toBeGreaterThan(65536);
    expect(() => JSON.parse(out)).not.toThrow();
  });
});
