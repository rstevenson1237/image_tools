// `directions: 2` (#81): engine-rig figures drawn in two facings, se and ne; the runtime mirrors them for sw and nw.
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { FACINGS, parseBriefs } from 'artgen-core';
import { chooseFacing } from 'artgen-runtime';
import { main } from './cli.ts';

const run = async (...args: string[]) => {
  const out: string[] = [], log = vi.spyOn(console, 'log').mockImplementation((...a) => { out.push(a.join(' ')); });
  try { return { code: await main(args), out: out.join('\n') }; } finally { log.mockRestore(); }
};
const json = async (...args: string[]) => JSON.parse((await run(...args, '--json')).out);
afterEach(() => vi.restoreAllMocks());

describe('directions: 2 (#81)', () => {
  const root = mkdtempSync(join(tmpdir(), 'artgen-dir2-')), R = ['--root', root];

  beforeAll(async () => {
    await run('init', ...R);
    await run('direction', 'candidates', '--pitch', 'Isometric crypt crawler: knights, wolves and torchlight.', '--view', 'iso', ...R);
    await run('direction', 'lock', 'a', ...R);
    await run('brief', 'add', 'wolf', '--kind', 'creature', '--body', 'quadruped', '--directions', '2', '--states', 'idle,walk', '--anims', 'walk:4', '--notes', 'grey crypt wolf', ...R);
    await run('brief', 'add', 'knight', '--kind', 'character', '--directions', '2', '--notes', 'knight in a kettle helm', ...R);
  }, 60_000);

  test('two drawn facings, se and ne; the runtime shows sw and nw by mirroring them', () => {
    expect(FACINGS[2]).toEqual(['se', 'ne']);
    const sw = chooseFacing(['se', 'ne'], (3 * Math.PI) / 4), nw = chooseFacing(['se', 'ne'], (5 * Math.PI) / 4), se = chooseFacing(['se', 'ne'], Math.PI / 4);
    expect([sw, nw, se]).toEqual([{ index: 0, flipX: true }, { index: 1, flipX: true }, { index: 0, flipX: false }]);
  });

  test('the engine-rig templates render both facings, the rig check holds and the sheet shows them', async () => {
    await run('make', 'all', ...R);
    for (const id of ['wolf', 'knight']) {
      expect((await json('render', id, '--version', 'base.v1', ...R)).pass).toBe(true);
      const st = await json('stages', id, ...R), check = (c: string) => st.checks.find((x: { id: string }) => x.id === c)?.status;
      expect([check('shape-facings'), check('rig-lengths')]).toEqual(['pass', 'pass']);
      expect((await json('review', id, '--version', 'base.v1', ...R)).sheet).toMatch(/review-base\.v1\.png$/);
      const cells = readdirSync(join(root, 'art', 'assets', id === 'wolf' ? 'creature' : 'character', id, 'out'));
      expect(cells).toContain('review-base.v1.png');
    }
  }, 120_000);

  test('briefs: 2 is valid, 3 is not, and RotSprite still needs 4 or more facings', () => {
    expect(parseBriefs('- id: a\n  kind: creature\n  directions: 2\n').ok).toBe(true);
    expect(parseBriefs('- id: a\n  kind: creature\n  directions: 3\n').errors.join()).toMatch(/1, 2, 4, 8 or 16/);
    expect(parseBriefs('- id: a\n  kind: prop\n  directions: 2\n  rotate: rotsprite\n  rotateFrom: se\n').errors.join()).toMatch(/rotate needs directions 4, 8 or 16/);
    expect(readFileSync(join(root, 'art', 'briefs.yaml'), 'utf8')).toMatch(/directions: 2/);
  });
});

