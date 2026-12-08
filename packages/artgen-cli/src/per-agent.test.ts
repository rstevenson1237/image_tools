// `make --parallel n --per-agent k` (Phase 0 of the December 2026 review): a round grouped into subagents of k assets,
// makers and reviewers alike, with blind re-scores never sharing an agent with ordinary reviews.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { main } from './cli.ts';

const run = async (...args: string[]) => {
  const out: string[] = [], log = vi.spyOn(console, 'log').mockImplementation((...a) => { out.push(a.join(' ')); });
  try { return { code: await main(args), out: out.join('\n') }; } finally { log.mockRestore(); }
};
const json = async (...args: string[]) => JSON.parse((await run(...args, '--json')).out);
afterEach(() => vi.restoreAllMocks());

describe('make --per-agent', () => {
  const root = mkdtempSync(join(tmpdir(), 'artgen-peragent-')), R = ['--root', root], ids = ['barrel', 'crate', 'chest', 'stool', 'urn'];

  beforeAll(async () => {
    await run('init', ...R);
    await run('direction', 'candidates', '--pitch', 'Damp crypt crawler: knights, barrels and torchlight.', ...R);
    await run('direction', 'lock', 'a', ...R);
    for (const id of ids) await run('brief', 'add', id, '--kind', 'prop', '--notes', `an oak ${id}`, ...R);
  }, 60_000);

  test('parallel counts agents: 2 agents × 3 assets take all five makers, grouped 3 + 2', async () => {
    const m = await json('make', 'all', '--parallel', '2', '--per-agent', '3', ...R);
    expect(m.work.makers).toHaveLength(5);
    expect(m.work.queued).toHaveLength(0);
    expect(m.work.agents.map((g: { role: string; ids: string[] }) => [g.role, g.ids])).toEqual([['maker', ['barrel', 'crate', 'chest']], ['maker', ['stool', 'urn']]]);
    expect((await run('make', 'all', '--parallel', '2', '--per-agent', '3', ...R)).out).toMatch(/agent 1 \(maker\): barrel, crate, chest/);
    // without --per-agent the answer is as it was: no groups
    expect((await json('make', 'all', '--parallel', '2', ...R)).work.agents).toBeUndefined();
    await expect(run('make', 'all', '--per-agent', '3', ...R)).rejects.toThrow(/goes with --parallel/);
  });

  test('once the makers have reviewed, the review steps are grouped into reviewer agents', async () => {
    for (const id of ids) await run('review', id, '--version', 'base.v1', ...R);
    const m = await json('make', 'all', '--parallel', '2', '--per-agent', '3', ...R);
    expect(m.work.makers).toHaveLength(0);
    expect(m.work.agents.map((g: { role: string; ids: string[] }) => [g.role, g.ids.length])).toEqual([['reviewer', 3], ['reviewer', 2]]);
    expect(new Set(m.work.agents.flatMap((g: { ids: string[] }) => g.ids)).size).toBe(5);
  });
});
