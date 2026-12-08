// review.scoring: "blind-only" (#79): a fresh reviewer's blind score is the version's only score, for the pass machine,
// `final`, status and `approve`; own scores are kept as advisory notes that decide nothing.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { isVersionScore, parseLedger } from 'artgen-core';
import { main } from './cli.ts';
import { readJson, writeJson } from './project.ts';

const run = async (...args: string[]) => {
  const out: string[] = [], log = vi.spyOn(console, 'log').mockImplementation((...a) => { out.push(a.join(' ')); });
  try { return { code: await main(args), out: out.join('\n') }; } finally { log.mockRestore(); }
};
const json = async (...args: string[]) => JSON.parse((await run(...args, '--json')).out);
afterEach(() => vi.restoreAllMocks());

describe('blind-only scoring (#79)', () => {
  const root = mkdtempSync(join(tmpdir(), 'artgen-blindonly-')), R = ['--root', root];
  const art = (...p: string[]) => join(root, 'art', ...p);
  const ledger = () => parseLedger(readFileSync(art('ledger.jsonl'), 'utf8'));

  beforeAll(async () => {
    await run('init', ...R);
    const cfg = readJson<{ budget: { perKind?: unknown }; review?: Record<string, unknown> }>(art('artgen.config.json'));
    delete cfg.budget.perKind;
    cfg.review = { ...cfg.review, scoring: 'blind-only', earlyRoster: false, gates: {} };
    writeJson(art('artgen.config.json'), cfg);
    await run('direction', 'candidates', '--pitch', 'Damp crypt crawler: knights, barrels and torchlight.', ...R);
    await run('direction', 'lock', 'a', ...R);
    await run('brief', 'add', 'barrel', '--kind', 'prop', '--height', '1', '--notes', 'oak barrel, iron hoops', ...R);
  }, 60_000);

  test('one blind score per version takes the asset to final; approve takes it with no warning', async () => {
    const blind = [5, 6.5, 6, 7];
    let steps = 0;
    for (; steps < 16; steps++) {
      const m = await json('make', 'barrel', ...R), step = m.next?.step;
      if (!step) break;
      const dir = join(root, m.next.path);
      expect(step.action).not.toBe('blind-review');
      if (step.action === 'write-base' && step.version !== 'base.v1') writeFileSync(join(dir, `${step.version}.js`), `// ${step.version}\n${readFileSync(join(dir, `${step.from}.js`), 'utf8')}`);
      else if (step.action === 'write-finish') await run('finish', dir, '--base', step.base, ...R);
      else if (step.action === 'review') {
        expect(step.why).toMatch(/review --blind/);
        // an own score first: kept as a note, it moves nothing
        await run('score', 'barrel', step.version, '9', '--reviewer', 'maker', ...R);
        expect((await json('pass', 'status', 'barrel', ...R)).next).toMatchObject({ action: 'review', version: step.version });
        await run('review', 'barrel', '--version', step.version, '--blind', ...R);
        await run('score', 'barrel', step.version, String(blind.shift() ?? 6.5), '--blind', '--reviewer', 'fresh', ...R);
      }
    }
    const sc = ledger().filter(e => e.type === 'score');
    expect(sc.filter(e => e.blind).every(e => e.sole === true && e.pass !== 'b')).toBe(true);
    expect(sc.filter(e => !e.blind).every(e => e.advisory === true && !isVersionScore(e))).toBe(true);
    expect(sc.filter(e => e.blind).map(e => e.pass)).toEqual(['r1', 'r2', 'r3', 'f']);
    const ps = await json('pass', 'status', 'barrel', ...R);
    expect(ps.next).toMatchObject({ action: 'ready', final: 'finish.v1', issues: [] });
    const a = await json('approve', 'barrel', ...R);
    expect(a.warnings).toBeUndefined();
  }, 120_000);
});
