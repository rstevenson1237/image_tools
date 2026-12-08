// Pass state machine (PLAN P1b): v1 → v2 → v3 with best-so-far (R12) → finish → ready; ledger pass ids.
import { describe, expect, test } from 'vitest';
import { blindIssues, latestScores, passId, planPasses, rosterNotes, wantsFinish, type PlanInput } from './pipeline.ts';
import type { LedgerEntry } from './qa/ledger.ts';

const score = (version: string, s: number): LedgerEntry => ({ ts: '2026-10-06T00:00:00Z', type: 'score', asset: 'a', version, score: s });
const plan = (versions: string[], scores: [string, number][], extra: Partial<PlanInput> = {}) =>
  planPasses({ asset: 'a', versions, ledger: scores.map(([v, s]) => score(v, s)), revisionPasses: 3, finishPass: true, ...extra }).next;

describe('pass state machine', () => {
  test('pass ids', () => {
    expect(['base.v1', 'base.v3', 'base.v4', 'finish.v1', 'finish.v2'].map(v => passId(v, 3))).toEqual(['r1', 'r3', 'u1', 'f', 'f2']);
    expect(() => passId('hero.v1', 3)).toThrow();
  });

  test('walks v1 → v2 → v3, always revising from the best-scoring version so far (R12)', () => {
    expect(plan([], [])).toMatchObject({ action: 'write-base', version: 'base.v1', pass: 'r1', from: undefined });
    expect(plan(['base.v1'], [])).toMatchObject({ action: 'review', version: 'base.v1', pass: 'r1' });
    expect(plan(['base.v1'], [['base.v1', 5]])).toMatchObject({ action: 'write-base', version: 'base.v2', from: 'base.v1' });
    expect(plan(['base.v1', 'base.v2'], [['base.v1', 6], ['base.v2', 5]])).toMatchObject({ action: 'write-base', version: 'base.v3', from: 'base.v1' });
    expect(plan(['base.v1', 'base.v2'], [['base.v1', 6], ['base.v2', 6]])).toMatchObject({ version: 'base.v3', from: 'base.v2' }); // ties → later
  });

  test('a base that feedback opened on one layer says to change only that layer, whatever step writes it', () => {
    const n = plan(['base.v1'], [['base.v1', 5]], { feedback: [{ route: 'base', opens: 'base.v2', layer: 'gear', note: 'shorter blade' }] }) as { version: string; why: string };
    expect(n.version).toBe('base.v2'); expect(n.why).toContain('change only `layers.gear`');
    expect((plan(['base.v1'], [['base.v1', 5]]) as { why: string }).why).not.toContain('layers.');
  });

  test('finishes the best base, reviews it, then is ready; a later score replaces an earlier one', () => {
    const bases = ['base.v1', 'base.v2', 'base.v3'], s: [string, number][] = [['base.v1', 5], ['base.v2', 7], ['base.v3', 6.5]];
    expect(plan(bases, s)).toMatchObject({ action: 'write-finish', version: 'finish.v1', base: 'base.v2', pass: 'f' });
    expect(plan([...bases, 'finish.v1'], s)).toMatchObject({ action: 'review', version: 'finish.v1', pass: 'f' });
    expect(plan([...bases, 'finish.v1'], [...s, ['finish.v1', 7.5]])).toMatchObject({ action: 'ready', final: 'finish.v1', best: 'base.v2' });
    expect(plan(bases, [...s, ['base.v3', 8]])).toMatchObject({ action: 'write-finish', base: 'base.v3' });
    expect(plan(bases, s, { finishPass: false })).toMatchObject({ action: 'ready', final: 'base.v2' });
    expect(plan(['base.v1'], [['base.v1', 7]], { revisionPasses: 1 })).toMatchObject({ action: 'write-finish', base: 'base.v1' });
  });

  test('a user iteration (base.v4) is reviewed as u1 and then re-finished', () => {
    const v = ['base.v1', 'base.v2', 'base.v3', 'finish.v1', 'base.v4'], s: [string, number][] = [['base.v1', 5], ['base.v2', 7], ['base.v3', 6], ['finish.v1', 7.5]];
    expect(plan(v, s, { finishBase: { 'finish.v1': 'base.v2' } })).toMatchObject({ action: 'review', version: 'base.v4', pass: 'u1' });
    expect(plan(v, [...s, ['base.v4', 7]], { finishBase: { 'finish.v1': 'base.v2' } })).toMatchObject({ action: 'write-finish', version: 'finish.v2', base: 'base.v4' });
  });

  test('rows carry pass, score, gate and the finish binding', () => {
    const st = planPasses({ asset: 'a', versions: ['base.v1', 'finish.v1'], ledger: [{ ...score('base.v1', 6), conformance: { pass: true, checks: [] } }], revisionPasses: 1, finishPass: true, finishBase: { 'finish.v1': 'base.v1' } });
    expect(st.rows).toEqual([{ version: 'base.v1', pass: 'r1', score: 6, gate: true }, { version: 'finish.v1', pass: 'f', score: undefined, gate: undefined, base: 'base.v1' }]);
    expect(st.best).toEqual({ version: 'base.v1', score: 6 });
  });
});

describe('re-finish when a later base becomes the best', () => {
  test('W1 probes finished early, then revised: the new best gets a new finish (R12)', () => {
    const v = ['base.v1', 'base.v2', 'base.v3', 'finish.v1'], s: [string, number][] = [['base.v1', 5], ['base.v2', 6], ['finish.v1', 6.5], ['base.v3', 7]];
    expect(plan(v, s, { finishBase: { 'finish.v1': 'base.v2' } })).toMatchObject({ action: 'write-finish', version: 'finish.v2', base: 'base.v3' });
    expect(plan(v, [...s.slice(0, 3), ['base.v3', 5.5]], { finishBase: { 'finish.v1': 'base.v2' } })).toMatchObject({ action: 'ready', final: 'finish.v1' });
  });
});

describe('W2: extra autonomous revision, user feedback routes, open issues (P3)', () => {
  const fail = (version: string, s: number): LedgerEntry => ({ ...score(version, s), conformance: { pass: false, checks: [{ id: 'palette', status: 'fail', detail: '3 off-palette pixels' }] } });
  const ok = (version: string, s: number): LedgerEntry => ({ ...score(version, s), conformance: { pass: true, checks: [] } });
  const run = (versions: string[], ledger: LedgerEntry[], extra: Partial<PlanInput> = {}) =>
    planPasses({ asset: 'a', versions, ledger, revisionPasses: 3, finishPass: true, extraRevisions: 1, feedback: [], ...extra }).next;
  const three = ['base.v1', 'base.v2', 'base.v3'], l3 = [ok('base.v1', 5), ok('base.v2', 6.5), ok('base.v3', 6)];

  test('pass ids distinguish extra revisions (x) from user iterations (u)', () => {
    expect(['base.v4', 'base.v5', 'base.v6'].map(v => passId(v, 3, ['base.v5']))).toEqual(['x1', 'u1', 'x2']);
  });

  test('a final that fails the gate gets one extra base revision, then is ready with its issues listed', () => {
    const fb = { 'finish.v1': 'base.v2' }, v = [...three, 'finish.v1'], f3 = [fail('base.v1', 5), fail('base.v2', 6.5), fail('base.v3', 6)];
    expect(run(v, [...f3, fail('finish.v1', 6.5)], { finishBase: fb })).toMatchObject({ action: 'write-base', version: 'base.v4', pass: 'x1', from: 'base.v2' });
    // budget spent and nothing passes: ready with the open issues
    const n = run([...v, 'base.v4'], [...f3, fail('finish.v1', 6.5), fail('base.v4', 6)], { finishBase: fb });
    expect(n).toMatchObject({ action: 'ready', final: 'finish.v1', issues: ['palette: 3 off-palette pixels'] });
    // the extra revision passes the gate: it is the final even though it scores lower (a failing version can't be approved)
    expect(run([...v, 'base.v4'], [...f3, fail('finish.v1', 6.5), ok('base.v4', 6)], { finishBase: fb, finish: 'auto' })).toMatchObject({ action: 'ready', final: 'base.v4', issues: [] });
    // it beat the best: re-finish it
    expect(run([...v, 'base.v4'], [...f3, fail('finish.v1', 6.5), ok('base.v4', 7)], { finishBase: fb })).toMatchObject({ action: 'write-finish', version: 'finish.v2', base: 'base.v4' });
    expect(run(v, [...f3, fail('finish.v1', 6.5)], { finishBase: fb, extraRevisions: 0 })).toMatchObject({ action: 'ready', issues: ['palette: 3 off-palette pixels'] });
    expect(run(v, [...l3, ok('finish.v1', 7)], { finishBase: fb })).toMatchObject({ action: 'ready', issues: [] });
    // a finish that breaks the gate on a passing base: the base is the final, no extra revision
    expect(run(v, [...l3, fail('finish.v1', 7)], { finishBase: fb })).toMatchObject({ action: 'ready', final: 'base.v2', issues: [], top: { version: 'finish.v1', score: 7 } });
  });

  test('user feedback opens a new base (form) or a finish revision (pixels); the user iteration is finished even if it scores lower', () => {
    const fb = { 'finish.v1': 'base.v2' }, v = [...three, 'finish.v1'], l = [...l3, ok('finish.v1', 7)];
    expect(run(v, l, { finishBase: fb, feedback: [{ route: 'finish', opens: 'finish.v2' }] })).toMatchObject({ action: 'write-finish', version: 'finish.v2', base: 'base.v2' });
    expect(run(v, l, { finishBase: fb, feedback: [{ route: 'base', opens: 'base.v4' }] })).toMatchObject({ action: 'write-base', version: 'base.v4', pass: 'u1', from: 'base.v2' });
    const u = { finishBase: fb, feedback: [{ route: 'base' as const, opens: 'base.v4' }] };
    expect(run([...v, 'base.v4'], [...l, ok('base.v4', 6)], u)).toMatchObject({ action: 'write-finish', version: 'finish.v2', base: 'base.v4' });
    expect(run([...v, 'base.v4', 'finish.v2'], [...l, ok('base.v4', 6), ok('finish.v2', 6.5)], { ...u, finishBase: { ...fb, 'finish.v2': 'base.v4' } })).toMatchObject({ action: 'ready', final: 'finish.v2' });
  });

  test("the step a user's feedback opens carries their words, region and cell (from Claude Code or the image tools)", () => {
    const fb = { 'finish.v1': 'base.v2' }, v = [...three, 'finish.v1'], l = [...l3, ok('finish.v1', 7)];
    const pinned = run(v, l, { finishBase: fb, feedback: [{ route: 'finish', opens: 'finish.v2', note: 'eyes too bright', region: [3, 2, 4, 4], cell: 'idle/s/0' }] });
    expect(pinned.why).toMatch(/user: "eyes too bright" \(region x,y,w,h 3,2,4,4 of idle\/s\/0\)$/);
    expect(run(v, l, { finishBase: fb, feedback: [{ route: 'base', opens: 'base.v4', note: 'bigger ears' }] }).why).toMatch(/user: "bigger ears"$/);
  });

  test('blind re-score (rev 9): a fresh reviewer scores the final; a gap or a low blind score is an issue and spends the extra revision', () => {
    const v = ['base.v1', 'base.v2', 'base.v3', 'finish.v1'], s: [string, number][] = [['base.v1', 5], ['base.v2', 7], ['base.v3', 6.5], ['finish.v1', 7]];
    const fb = { 'finish.v1': 'base.v2' }, blind = { minScore: 6.5, maxGap: 1 };
    const ledger = (extra: LedgerEntry[] = []) => [...s.map(([x, y]) => score(x, y)), ...extra];
    const bl = (version: string, n: number, note?: string): LedgerEntry => ({ ...score(version, n), blind: true, reviewer: 'fresh', ...(note && { note }) });
    const go = (versions: string[], l: LedgerEntry[], extra: Partial<PlanInput> = {}) =>
      planPasses({ asset: 'a', versions, ledger: l, revisionPasses: 3, finishPass: true, finishBase: fb, feedback: [], extraRevisions: 1, blind, ...extra }).next;
    expect(go(v, ledger())).toMatchObject({ action: 'blind-review', version: 'finish.v1', pass: 'b' });
    // a blind score never replaces the version's own score
    expect(latestScores(ledger([bl('finish.v1', 4)])).get('finish.v1')!.score).toBe(7);
    expect(go(v, ledger([bl('finish.v1', 6.5)]))).toMatchObject({ action: 'ready', final: 'finish.v1', issues: [] });
    // 2 points under its own score: one extra autonomous revision from the best base, naming the blind note
    const miss = go(v, ledger([bl('finish.v1', 5, 'reads as a crate, not a barrel')]));
    expect(miss).toMatchObject({ action: 'write-base', version: 'base.v4', pass: 'x1', from: 'base.v2' });
    expect(miss.why).toMatch(/blind re-score 5 vs 7 \(gap 2\): reads as a crate/);
    // budget spent (x1 scored lower, so finish.v1 still stands): ready, with the blind issue listed for the user
    const after = go([...v, 'base.v4'], ledger([bl('finish.v1', 5, 'reads as a crate'), score('base.v4', 6)]));
    expect(after).toMatchObject({ action: 'ready', final: 'finish.v1', issues: ['blind re-score 5 vs 7 (gap 2): reads as a crate'] });
    // off, or a final the user already approved: no blind step
    expect(go(v, ledger(), { blind: undefined })).toMatchObject({ action: 'ready' });
    expect(go(v, ledger([{ ts: 't', type: 'approve', asset: 'a', version: 'finish.v1', by: 'user' }]))).toMatchObject({ action: 'ready', issues: [] });
    expect(blindIssues(7, { score: 6 }, blind)).toEqual(['blind re-score 6 is under 6.5']);
    expect(blindIssues(6.5, { score: 6.5 }, blind)).toEqual([]);
  });
});

describe('megadungeon fixes (0.10.0): best final, auto finish, blind gating, approval pin, roster notes, agent feedback', () => {
  const ok = (version: string, s: number, note?: string): LedgerEntry => ({ ...score(version, s), conformance: { pass: true, checks: [] }, ...(note && { note }) });
  const bl = (version: string, n: number): LedgerEntry => ({ ...score(version, n), blind: true, reviewer: 'fresh' });
  const blind = { minScore: 6.5, maxGap: 1 }, three = ['base.v1', 'base.v2', 'base.v3'];
  const go = (versions: string[], ledger: LedgerEntry[], extra: Partial<PlanInput> = {}) =>
    planPasses({ asset: 'a', versions, ledger, revisionPasses: 3, finishPass: true, feedback: [], extraRevisions: 1, ...extra }).next;

  test('the final is the best-scoring version, not the newest: a finish that loses to its base ships the base', () => {
    const v = [...three, 'base.v4', 'finish.v1', 'finish.v2'], fb = { 'finish.v1': 'base.v3', 'finish.v2': 'base.v4' };
    const l = [ok('base.v1', 5), ok('base.v2', 6), ok('base.v3', 7), ok('base.v4', 7), ok('finish.v1', 6.5), ok('finish.v2', 6)];
    // terrain-stairs-down: 7 at base.v3 and base.v4, finish.v2 approved at 6
    expect(go(v, l, { finishBase: fb })).toMatchObject({ action: 'ready', final: 'base.v4' });
  });

  test('blind scores choose the final: the best own score is blinded first, then the best blind score wins', () => {
    const v = [...three, 'finish.v1'], fb = { 'finish.v1': 'base.v3' }, l = [ok('base.v1', 5), ok('base.v2', 6.5), ok('base.v3', 7), ok('finish.v1', 7.5)];
    expect(go(v, l, { finishBase: fb, blind })).toMatchObject({ action: 'blind-review', version: 'finish.v1' });
    expect(go(v, [...l, bl('finish.v1', 7)], { finishBase: fb, blind })).toMatchObject({ action: 'ready', final: 'finish.v1', issues: [] });
    // a base blinded higher than the finish wins
    expect(go(v, [...l, bl('finish.v1', 6.6), bl('base.v3', 6.8)], { finishBase: fb, blind })).toMatchObject({ action: 'ready', final: 'base.v3' });
  });

  test('a blind score more than maxGap under the own score starts a revision from its own budget, even after a gate revision', () => {
    const v = [...three, 'base.v4', 'finish.v1'], fb = { 'finish.v1': 'base.v3' };
    const l = [ok('base.v1', 5), ok('base.v2', 6), ok('base.v3', 7), ok('base.v4', 6), ok('finish.v1', 7), bl('finish.v1', 5)];
    expect(go(v, l, { finishBase: fb, blind })).toMatchObject({ action: 'ready', issues: [expect.stringMatching(/gap 2/)] });
    expect(go(v, l, { finishBase: fb, blind, blindRevisions: 1 })).toMatchObject({ action: 'write-base', version: 'base.v5', pass: 'x2' });
  });

  test('finish: auto runs the finishing pass only on a finish-level note or a base over the bar', () => {
    expect(go(three, [ok('base.v1', 5), ok('base.v2', 6), ok('base.v3', 5.5, 'silhouette reads as a crate')], { finish: 'auto' })).toMatchObject({ action: 'ready', final: 'base.v2' });
    expect(go(three, [ok('base.v1', 5), ok('base.v2', 6, 'banding on the cloak, stray pixels'), ok('base.v3', 5.5)], { finish: 'auto' })).toMatchObject({ action: 'write-finish', base: 'base.v2' });
    expect(go(three, [ok('base.v1', 5), ok('base.v2', 7), ok('base.v3', 5.5)], { finish: 'auto' })).toMatchObject({ action: 'write-finish', base: 'base.v2' });
    expect(go(three, [ok('base.v1', 5), ok('base.v2', 7), ok('base.v3', 5.5)], { finish: 'never' })).toMatchObject({ action: 'ready', final: 'base.v2' });
    expect(wantsFinish('outline breaks at the boots', 5, 6.5)).toBe(true);
    expect(wantsFinish('head too small', 5, 6.5)).toBe(false);
  });

  test('a final the user approved stays the final until something newer is written', () => {
    const v = [...three, 'finish.v1'], fb = { 'finish.v1': 'base.v3' }, l = [ok('base.v1', 5), ok('base.v2', 6), ok('base.v3', 7), ok('finish.v1', 6.5)];
    const approve: LedgerEntry = { ts: 't', type: 'approve', asset: 'a', version: 'finish.v1', by: 'user' };
    expect(go(v, [...l, approve], { finishBase: fb, blind, finish: 'auto' })).toMatchObject({ action: 'ready', final: 'finish.v1' });
    expect(go(v, l, { finishBase: fb, finish: 'auto' })).toMatchObject({ action: 'ready', final: 'base.v3' });
  });

  test('roster notes on the version a revision starts from go into its brief', () => {
    const l = [ok('base.v1', 5), { ts: 't', type: 'roster' as const, asset: 'a', version: 'base.v1', issues: ['lineup: twin of kobold'] }];
    expect(go(['base.v1'], l).why).toMatch(/roster review of base.v1 found: lineup: twin of kobold/);
    expect(rosterNotes(l, 'base.v1')).toEqual(['lineup: twin of kobold']);
  });

  test('agent feedback from a roster note opens an extra revision (x), not a user iteration, on the version it names', () => {
    const v = [...three], l = [ok('base.v1', 5), ok('base.v2', 7), ok('base.v3', 6)];
    const fb = [{ route: 'base' as const, opens: 'base.v4', on: 'base.v2', note: 'reads friendly, not hostile', by: 'agent' as const, source: 'roster' }];
    const n = go(v, l, { feedback: fb, finish: 'never' });
    expect(n).toMatchObject({ action: 'write-base', version: 'base.v4', pass: 'x1', from: 'base.v2' });
    expect(n.why).toMatch(/roster: "reads friendly, not hostile"/);
    // written and scored higher: it is the final; the gate-fail budget is untouched
    expect(go([...v, 'base.v4'], [...l, ok('base.v4', 7.5)], { feedback: fb, finish: 'never' })).toMatchObject({ action: 'ready', final: 'base.v4' });
  });
});

describe('stage gates (docs/STAGES.md §5.4)', () => {
  const bases = ['base.v1', 'base.v2', 'base.v3'];
  const stage = (stg: 'shape' | 'placeholder', verdict: 'approve' | 'reject', key: string, extra: Partial<LedgerEntry> = {}): LedgerEntry => ({ ts: 't', type: 'stage', asset: 'a', stage: stg, verdict, key, ...extra });
  const gated = (versions: string[], ledger: LedgerEntry[], extra: Partial<PlanInput> = {}) =>
    planPasses({ asset: 'a', versions, ledger, revisionPasses: 3, finishPass: true, gates: ['shape'], ...extra }).next;
  const sc = (v: string, s: number) => score(v, s);

  test('no gates, or an empty list: exactly the pass machine of before', () => {
    const cases: [string[], [string, number][]][] = [[[], []], [['base.v1'], []], [['base.v1'], [['base.v1', 5]]], [bases, [['base.v1', 5], ['base.v2', 7], ['base.v3', 6]]], [[...bases, 'finish.v1'], [['base.v1', 5], ['base.v2', 7], ['base.v3', 6], ['finish.v1', 7.5]]]];
    for (const [v, s] of cases) {
      const ledger = s.map(([x, y]) => score(x, y));
      expect(planPasses({ asset: 'a', versions: v, ledger, revisionPasses: 3, finishPass: true, gates: [] })).toEqual(planPasses({ asset: 'a', versions: v, ledger, revisionPasses: 3, finishPass: true }));
    }
  });

  test('placeholder gate: before the first base, until the placeholder as it is now is approved', () => {
    const g = (ledger: LedgerEntry[], versions: string[] = []) => planPasses({ asset: 'a', versions, ledger, revisionPasses: 3, finishPass: true, gates: ['placeholder'], placeholderKey: 'p1' }).next;
    expect(g([])).toMatchObject({ action: 'stage-gate', stage: 'placeholder', pass: 'g', key: 'p1' });
    expect((g([]) as { why: string }).why).toContain('artgen stage approve a placeholder');
    expect(g([stage('placeholder', 'approve', 'p1')])).toMatchObject({ action: 'write-base', version: 'base.v1' });
    expect(g([stage('placeholder', 'approve', 'p0')])).toMatchObject({ action: 'stage-gate', stage: 'placeholder' }); // the placeholder changed since
    const rej = g([stage('placeholder', 'approve', 'p1'), stage('placeholder', 'reject', 'p1', { note: 'too small' })]) as { why: string };
    expect(rej.why).toContain('too small');
    expect(g([], ['base.v1'])).toMatchObject({ action: 'review', version: 'base.v1' }); // once a base exists the gate no longer applies
  });

  test('shape gate: v1 is a shape draft, the user sees it before v2', () => {
    const l1 = [sc('base.v1', 5)];
    expect(gated(['base.v1'], l1, { stageKeys: { 'base.v1': { shape: 's1' } } })).toMatchObject({ action: 'stage-gate', stage: 'shape', version: 'base.v1', pass: 'g', key: 's1' });
    expect((gated(['base.v1'], l1, { stageKeys: { 'base.v1': { shape: 's1' } } }) as { why: string }).why).toContain('review a --version base.v1 --stage shape');
    expect(gated(['base.v1'], [...l1, stage('shape', 'approve', 's1')], { stageKeys: { 'base.v1': { shape: 's1' } } })).toMatchObject({ action: 'write-base', version: 'base.v2', from: 'base.v1' });
    expect(gated(['base.v1'], l1)).toMatchObject({ action: 'stage-gate' }); // a missing key is unknown: not passed
    expect(gated(['base.v1'], l1, { gates: ['shape'], stageKeys: {} })).toMatchObject({ action: 'stage-gate' });
    expect(gated(['base.v1'], [])).toMatchObject({ action: 'review', version: 'base.v1' }); // reviews come first
  });

  test('size gate: base.v1 is a blockout gated before any score; v2 is drawn on it; later versions pass by tolerance', () => {
    const sz = (versions: string[], ledger: LedgerEntry[], keys: Record<string, string>, extra: Partial<PlanInput> = {}) =>
      planPasses({ asset: 'a', versions, ledger, revisionPasses: 3, finishPass: true, gates: ['size'], stageKeys: Object.fromEntries(Object.entries(keys).map(([v, size]) => [v, { size }])), ...extra }).next;
    const size = (verdict: 'approve' | 'reject', key: string, note?: string): LedgerEntry => ({ ts: 't', type: 'stage', asset: 'a', stage: 'size', verdict, key, ...(note && { note }) });
    const A = 's1;se:24x14@31p1', near = 's1;se:25x16@31p1', far = 's1;se:30x14@31p1';
    const first = sz([], [], {}) as { action: string; why: string };
    expect(first).toMatchObject({ action: 'write-base', version: 'base.v1' }); expect(first.why).toContain('blockout');
    // the blockout is not reviewed or scored: once its maker builds the size sheet it goes to the size gate
    const sheet = (): LedgerEntry => ({ ts: 't', type: 'review', asset: 'a', version: 'base.v1', stage: 'size' });
    const w = sz(['base.v1'], [], { 'base.v1': A }) as { action: string; version: string; why: string };
    expect(w).toMatchObject({ action: 'write-base', version: 'base.v1' }); expect(w.why).toContain('--stage size');
    const g = sz(['base.v1'], [sheet()], { 'base.v1': A }) as { action: string; stage: string; why: string };
    expect(g).toMatchObject({ action: 'stage-gate', stage: 'size', version: 'base.v1', key: A }); expect(g.why).toContain('artgen lineup');
    // a reject of the blockout as it is: change base.v1 itself; once changed, the gate asks again
    const r = sz(['base.v1'], [sheet(), size('reject', A, 'too tall')], { 'base.v1': A }) as { action: string; version: string; why: string };
    expect(r).toMatchObject({ action: 'write-base', version: 'base.v1' }); expect(r.why).toContain('too tall');
    expect(sz(['base.v1'], [sheet(), size('reject', A)], { 'base.v1': far })).toMatchObject({ action: 'write-base', version: 'base.v1' }); // changed, no new sheet yet
    expect(sz(['base.v1'], [sheet(), size('reject', A), sheet()], { 'base.v1': far })).toMatchObject({ action: 'stage-gate', stage: 'size', key: far });
    expect(sz(['base.v1'], [sheet(), size('reject', A), sheet()], { 'base.v1': A })).toMatchObject({ action: 'write-base', version: 'base.v1' }); // a new sheet of the same size
    // approved: v2 is drawn on the blockout, then reviewed and scored as usual
    const v2 = sz(['base.v1'], [sheet(), size('approve', A)], { 'base.v1': A }) as { action: string; version: string; from: string; why: string };
    expect(v2).toMatchObject({ action: 'write-base', version: 'base.v2', from: 'base.v1' }); expect(v2.why).toContain('approved blockout');
    expect(sz(['base.v1', 'base.v2'], [size('approve', A)], { 'base.v1': A, 'base.v2': near })).toMatchObject({ action: 'review', version: 'base.v2' });
    // v2 within the tolerance of the approved size passes; one that grew past it goes back to the gate
    const l = [size('approve', A), score('base.v2', 6)];
    expect(sz(['base.v1', 'base.v2'], l, { 'base.v1': A, 'base.v2': near })).toMatchObject({ action: 'write-base', version: 'base.v3', from: 'base.v2' });
    expect(sz(['base.v1', 'base.v2'], l, { 'base.v1': A, 'base.v2': far })).toMatchObject({ action: 'stage-gate', stage: 'size', version: 'base.v2' });
    // an older project whose base.v1 was already scored: no blockout, the gate works like the shape gate
    expect(sz(['base.v1'], [score('base.v1', 5)], { 'base.v1': A })).toMatchObject({ action: 'stage-gate', stage: 'size', version: 'base.v1' });
    expect(sz(['base.v1'], [score('base.v1', 5), size('approve', near)], { 'base.v1': A })).toMatchObject({ action: 'write-base', version: 'base.v2' });
  });

  test('a reject after the version was scored: the next base redraws the silhouette from it', () => {
    const l = [sc('base.v1', 5), stage('shape', 'reject', 's1', { note: 'arms too long' })], keys = { stageKeys: { 'base.v1': { shape: 's1' } } };
    const n = gated(['base.v1'], l, keys) as { action: string; version: string; from: string; why: string };
    expect(n).toMatchObject({ action: 'write-base', version: 'base.v2', from: 'base.v1' });
    expect(n.why).toContain('arms too long'); expect(n.why).toContain('silhouette and form before any decoration');
    // v2 scored after the reject: the gate asks again, naming the changed silhouette when an older approve exists
    const l2 = [stage('shape', 'approve', 's0', { version: 'base.v0' }), sc('base.v1', 5), stage('shape', 'reject', 's1'), sc('base.v2', 6)];
    const g2 = gated(['base.v1', 'base.v2'], l2, { stageKeys: { 'base.v1': { shape: 's1' }, 'base.v2': { shape: 's2' } } }) as { action: string; version: string; why: string };
    expect(g2).toMatchObject({ action: 'stage-gate', version: 'base.v2' }); expect(g2.why).toContain('the silhouette changed since the approved one (base.v0)');
    // the redraw scores lower than the rejected v1: the gate still asks about v2, never builds on v1 again
    const l3 = [sc('base.v1', 7), stage('shape', 'reject', 's1'), sc('base.v2', 5)], k3 = { stageKeys: { 'base.v1': { shape: 's1' }, 'base.v2': { shape: 's2' } } };
    expect(gated(['base.v1', 'base.v2'], l3, k3)).toMatchObject({ action: 'stage-gate', version: 'base.v2' });
    expect(gated(['base.v1', 'base.v2'], [...l3, stage('shape', 'approve', 's2')], k3)).toMatchObject({ action: 'write-base', version: 'base.v3', from: 'base.v2' });
    // nor is the rejected silhouette chosen as the final, whatever it scored
    const l4 = [...l3, stage('shape', 'approve', 's2'), sc('base.v3', 5.5)], k4 = { stageKeys: { ...k3.stageKeys, 'base.v3': { shape: 's2' } }, finishPass: false };
    expect(gated(bases, l4, k4)).toMatchObject({ action: 'ready', final: 'base.v3' });
  });

  test('a revision that keeps the silhouette passes the gate by key; the gate guards the finish and ready steps too', () => {
    const s = [sc('base.v1', 5), sc('base.v2', 7), sc('base.v3', 6)], keys = { 'base.v1': { shape: 's1' }, 'base.v2': { shape: 's1' }, 'base.v3': { shape: 's1' } };
    const approved = [stage('shape', 'approve', 's1'), ...s];
    expect(gated(['base.v1', 'base.v2'], approved.slice(0, 3), { stageKeys: keys })).toMatchObject({ action: 'write-base', version: 'base.v3', from: 'base.v2' });
    expect(gated(bases, approved, { stageKeys: keys })).toMatchObject({ action: 'write-finish', base: 'base.v2' });
    expect(gated(bases, s, { stageKeys: keys })).toMatchObject({ action: 'stage-gate', stage: 'shape', version: 'base.v2' });
    // the finishing pass off: the gate is still met before ready
    expect(gated(bases, s, { stageKeys: keys, finishPass: false })).toMatchObject({ action: 'stage-gate' });
    expect(gated(bases, approved, { stageKeys: keys, finishPass: false })).toMatchObject({ action: 'ready', final: 'base.v2' });
    // the best base changed its silhouette after the approval: asked again, on that base
    expect(gated(bases, approved, { stageKeys: { ...keys, 'base.v2': { shape: 's2' } } })).toMatchObject({ action: 'stage-gate', version: 'base.v2' });
    // a reject at the end sends the base back: a new base from the target
    const rej = [...s, stage('shape', 'reject', 's1', { note: 'no' })];
    expect(gated(bases, rej, { stageKeys: keys })).toMatchObject({ action: 'write-base', version: 'base.v4', from: 'base.v2' });
  });

  test('#68 after a user iteration, a shape reject and a redraw, the gate follows the redraw and its passes, never the rejected base', () => {
    // shipped: v1–v3, finish.v1 on v2, shape s1 approved, the final approved by the user
    const shipped = [stage('shape', 'approve', 's1'), sc('base.v1', 5), sc('base.v2', 7), sc('base.v3', 6), sc('finish.v1', 8), { ts: 't', type: 'approve', asset: 'a', version: 'finish.v1', by: 'user' } as LedgerEntry];
    const feedback = [{ route: 'base' as const, opens: 'base.v4', on: 'finish.v1', note: 'meaner', by: 'user' as const }];
    const finishBase: Record<string, string> = { 'finish.v1': 'base.v2' };
    const keys: Record<string, { shape: string }> = { 'base.v1': { shape: 's1' }, 'base.v2': { shape: 's1' }, 'base.v3': { shape: 's1' }, 'base.v4': { shape: 's4' }, 'base.v5': { shape: 's5' }, 'base.v6': { shape: 's6' }, 'base.v7': { shape: 's6' } };
    const go = (versions: string[], ledger: LedgerEntry[], fbase = finishBase) => gated([...bases, 'finish.v1', ...versions], [...shipped, ...ledger], { feedback, finishBase: fbase, stageKeys: keys });
    // v4, the user's iteration, is shown at the gate; the user rejects its shape: redraw from it
    expect(go(['base.v4'], [sc('base.v4', 6)])).toMatchObject({ action: 'stage-gate', version: 'base.v4' });
    const rejected = [sc('base.v4', 6), stage('shape', 'reject', 's4', { note: 'too round' })];
    expect(go(['base.v4'], rejected)).toMatchObject({ action: 'write-base', version: 'base.v5', from: 'base.v4' });
    // the redraw v5 is the one at the gate now, not the rejected v4
    expect(go(['base.v4', 'base.v5'], [...rejected, sc('base.v5', 6.5)])).toMatchObject({ action: 'stage-gate', version: 'base.v5', key: 's5' });
    // v5's shape approved: it is finished (the user's iteration goes on in it)
    const v5ok = [...rejected, sc('base.v5', 6.5), stage('shape', 'approve', 's5', { version: 'base.v5' })];
    expect(go(['base.v4', 'base.v5'], v5ok)).toMatchObject({ action: 'write-finish', base: 'base.v5' });
    // decoration passes v6 and v7 moved the shape key: the gate asks about v7, their newest, not v4
    const decorated = [...v5ok, sc('base.v6', 7), sc('base.v7', 7.2)];
    const g = go(['base.v4', 'base.v5', 'base.v6', 'base.v7'], decorated) as { action: string; version: string; why: string };
    expect(g).toMatchObject({ action: 'stage-gate', version: 'base.v7', key: 's6' });
    expect(g.why).not.toContain('base.v4');
    // approved on sight: finished, and the final is v7's finish, never the rejected outline
    const seen = [...decorated, stage('shape', 'approve', 's6', { version: 'base.v7' })];
    expect(go(['base.v4', 'base.v5', 'base.v6', 'base.v7'], seen)).toMatchObject({ action: 'write-finish', version: 'finish.v2', base: 'base.v7' });
    expect(go(['base.v4', 'base.v5', 'base.v6', 'base.v7', 'finish.v2'], [...seen, sc('finish.v2', 7.5)], { ...finishBase, 'finish.v2': 'base.v7' })).toMatchObject({ action: 'ready', final: 'finish.v2' });
  });

  test('a final the user approved stays final; a gate does not reopen it', () => {
    const s = [sc('base.v1', 5), sc('base.v2', 7), sc('base.v3', 6), sc('finish.v1', 8), { ts: 't', type: 'approve', asset: 'a', version: 'finish.v1', by: 'user' } as LedgerEntry];
    expect(gated([...bases, 'finish.v1'], s, { finishBase: { 'finish.v1': 'base.v2' } })).toMatchObject({ action: 'ready', final: 'finish.v1' });
  });
});

describe('blind-only scoring (#79)', () => {
  const blind = { minScore: 6.5, maxGap: 1 }, fb = { 'finish.v1': 'base.v2' };
  const sole = (version: string, n: number): LedgerEntry => ({ ...score(version, n), blind: true, sole: true, reviewer: 'fresh' });
  const advisory = (version: string, n: number): LedgerEntry => ({ ...score(version, n), advisory: true });
  const go = (versions: string[], ledger: LedgerEntry[], extra: Partial<PlanInput> = {}) =>
    planPasses({ asset: 'a', versions, ledger, revisionPasses: 3, finishPass: true, finishBase: fb, feedback: [], extraRevisions: 1, blind, blindOnly: true, ...extra }).next;

  test('a sole blind score is the version\'s score: the pipeline walks on it and the final needs no second review', () => {
    expect(go(['base.v1'], [])).toMatchObject({ action: 'review', version: 'base.v1', pass: 'r1' });
    expect((go(['base.v1'], []) as { why: string }).why).toMatch(/review --blind/);
    expect(go(['base.v1'], [sole('base.v1', 5)])).toMatchObject({ action: 'write-base', version: 'base.v2', from: 'base.v1' });
    const v = ['base.v1', 'base.v2', 'base.v3', 'finish.v1'], l = [sole('base.v1', 5), sole('base.v2', 7), sole('base.v3', 6), sole('finish.v1', 7)];
    expect(go(v, l)).toMatchObject({ action: 'ready', final: 'finish.v1', issues: [] });
    expect(latestScores(l).get('base.v2')?.score).toBe(7);
  });

  test('advisory own scores decide nothing; a plain blind re-score still does not replace an own score', () => {
    expect(go(['base.v1'], [advisory('base.v1', 9)])).toMatchObject({ action: 'review', version: 'base.v1' });
    expect(latestScores([advisory('base.v1', 9)]).size).toBe(0);
    expect(latestScores([{ ...score('base.v1', 4), blind: true }]).size).toBe(0);
  });

  test('a low sole blind score is an open issue, and spends the extra revision as before', () => {
    const v = ['base.v1', 'base.v2', 'base.v3', 'finish.v1'], l = [sole('base.v1', 5), sole('base.v2', 6), sole('base.v3', 5.5), sole('finish.v1', 6)];
    expect(go(v, l)).toMatchObject({ action: 'write-base', version: 'base.v4' });
    expect(go([...v, 'base.v4'], [...l, sole('base.v4', 5)])).toMatchObject({ action: 'ready', final: 'finish.v1', issues: ['blind re-score 6 is under 6.5'] });
  });
});
