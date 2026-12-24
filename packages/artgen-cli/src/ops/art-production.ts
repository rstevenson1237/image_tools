/** The production operations (W2): briefs, `make`, `status`, `gallery`, `feedback`, `sweep` (A3), `approve`, `roster`, `export`, `restyle`, `import-edit`, `analytics`. Implementations moved here from `cli.ts` and the MCP server. */
import { refsheet } from '../refsheet.ts';
import { writeFileSync } from 'node:fs';
import { IMPORTANCE, type BriefEntry, type Importance, type OpenValues } from 'artgen-core';
import { VERSION } from '../version.ts';
import { lockedDirection } from '../w1.ts';
import { addBrief, approve, recordTokens, TOKEN_PHASES, type AgentGroup, type TokenPhase, briefWarnings, exportPacks, feedback, gallery, importEdit, make, pooledAnalytics, projectAnalytics, projectStatus, readBriefs, removeBriefFile, requireLocked, restyle, lineupRun, rosterRecord, rosterRun, writeAssetSheet, type WorkPacket } from '../w2.ts';
import { assetOf, assetParam, directionParam, idsParam, ledgerParam, packetLine, projectPng, sizeKey, statusTable, stepName, text, type Inp } from './art-shared.ts';
import { sweepAsset } from '../sweep.ts';
import { defineOp, p } from './registry.ts';

const ROSTER_SKILL = 'a roster review needs a fresh reviewer subagent; the CLI drives it';

/** `--open` items (`height=0.8..1.2`, `lid=true|false`) as a brief's `vary.open`: a range of numbers, or a list of values (JSON where it parses, else text). */
export function openValues(items: string[]): Record<string, OpenValues> {
  const out: Record<string, OpenValues> = {}, val = (x: string) => { try { return JSON.parse(x); } catch { return x; } };
  for (const it of items) {
    const m = it.match(/^([A-Za-z_$][\w$]*)=(.+)$/);
    if (!m) throw new Error(`--open ${it}: give name=min..max or name=a|b`);
    const r = m[2].match(/^(-?[\d.]+(?:e-?\d+)?)\.\.(-?[\d.]+(?:e-?\d+)?)$/);
    out[m[1]] = r ? { min: Number(r[1]), max: Number(r[2]) } : m[2].split('|').map(val);
  }
  return out;
}

/** `--footprint 3x2` → [3, 2] grid cells. */
function footprintOf(s: string): [number, number] {
  const m = /^(\d+)x(\d+)$/.exec(s.trim());
  if (!m) throw new Error(`--footprint ${s}: give grid cells as WxD, e.g. 3x2`);
  return [Number(m[1]), Number(m[2])];
}

export const briefAdd = defineOp({
  name: 'brief.add', module: 'art', effect: 'write', summary: 'Add a brief to art/briefs.yaml: the asset to make (id, kind, view, size, states, animations, …).',
  description: 'Add a brief to art/briefs.yaml (the asset to make: id, kind, view, size, states, directions, animations, swaps, importance, notes, and vary: the variants a game may generate), as `artgen brief add` does. Returns the brief and warnings about materials its kind can\'t colour. An effect needs `object`, the drawable thing.',
  params: {
    id: p.str('the asset id', { positional: true, required: true }), kind: p.str('character, creature, prop, tile, effect, kit (modular 3D dungeon pieces), vehicle, building, plant (3D models), …', { required: 'brief add: --kind is required' }),
    view: p.str('topdown or iso (default: the locked direction\'s view)'), size: p.str('a size key or WxH'), states: p.list('string', 'animation states, a,b'), directions: p.num('facings: 2 (se and ne drawn, the runtime mirrors them), 4 or 8'),
    anims: p.list('string', 'animations as state:frames[:fps], walk:4,attack:3'), durations: p.list('string', 'frame durations as state=ms/ms/…, attack=80/80/200/80'), variants: p.num('how many variants to make'),
    swaps: p.list('string', 'colour swaps as name:from=to, red:cloth=accent'), importance: p.oneOf(IMPORTANCE, 'hero, standard or filler', { error: IMPORTANCE.join(' | ') }), priority: p.num('make order; lower is first'),
    height: p.num('the thing\'s height in metres (checked against the drawn size by the roster)'), body: p.str('quadruped, serpent, flyer or large (non-humanoid rigs)'), object: p.str('the drawable thing, for an effect: "ice lance", "ring of fire"'),
    notes: p.str('notes for the maker'), gates: p.list('string', 'stages the user approves before the pipeline goes on: placeholder, shape, size (replaces review.gates for this brief)'),
    rotate: p.oneOf(['rotsprite'] as const, 'make the facings by rotating one drawn facing with RotSprite (vehicles, ships, turrets, projectiles); needs directions 4 or 8', { error: 'rotsprite' }),
    rotate_from: p.str('the facing a rotated asset draws (default e)'),
    reads: p.str('what must read at game size, in a line ("three heads"): the reference sheet\'s title'),
    layered: p.bool('start from the layered template (docs/LAYERS.md): named layers a revision changes one at a time'),
    pieces: p.num('separate pieces the silhouette may have (default 1): a floating shield, a swarm (shape-connected)'),
    rigged: p.bool('a rigged 3D figure built along the 3D body rig of its body (humanoid, or with --body quadruped, large, flyer or serpent); artgen rig exports its skinned .glb'),
    footprint: p.str('a building\'s footprint in grid cells, WxD (its building block; set cell, storeys, roof and door there)'),
    form: p.str('a plant\'s family: tree, bush, grass or rock'),
    vary: p.int('reviewed variants: how many variant numbers (1..n) a game may generate (artgen sweep, then approve)'),
    open: p.list('string', 'with vary: parameters a game may set, and the values allowed, as name=min..max or name=a|b, height=0.8..1.2,lid=true|false'),
    break_contract: p.bool('allow changing an exported animation\'s contract'),
  },
  run(i: Inp, ctx) {
    const pr = ctx.project(), anims = i.anims as string[] | undefined, swaps = i.swaps as string[] | undefined;
    const b: BriefEntry = {
      id: i.id, kind: i.kind,
      ...(i.view && { view: i.view as BriefEntry['view'] }), ...(i.size && { size: sizeKey(i.size) }),
      ...(i.states && { states: i.states }), ...(i.directions !== undefined && { directions: i.directions as BriefEntry['directions'] }),
      ...(anims && { anims: Object.fromEntries(anims.map(x => { const [s, f, fps] = x.split(':'); return [s, { frames: +f, ...(fps && { fps: +fps }) }]; })) }),
      ...(i.variants !== undefined && { variants: i.variants }),
      ...(swaps && { swaps: swaps.reduce((m, x) => { const [n, pair] = x.split(':'), [from, to] = pair.split('='); (m[n] ??= {})[from] = to; return m; }, {} as Record<string, Record<string, string>>) }),
      ...(i.importance && { importance: i.importance as Importance }), ...(i.priority !== undefined && { priority: i.priority }),
      ...(i.notes && { notes: i.notes }), ...(i.height !== undefined && { height: i.height }),
      ...(i.object && { object: i.object }), ...(i.body && { body: i.body as BriefEntry['body'] }), ...(i.gates && { gates: i.gates as BriefEntry['gates'] }),
      ...(i.rotate && { rotate: i.rotate as BriefEntry['rotate'] }), ...(i.rotate_from && { rotateFrom: i.rotate_from }),
      ...(i.rigged && { rigged: true }), ...(i.layered && { layered: true }), ...(i.reads && { reads: i.reads }), ...(i.pieces !== undefined && { pieces: i.pieces }),
      ...(i.footprint && { building: { footprint: footprintOf(i.footprint as string) } }), ...(i.form && { plant: { form: i.form as NonNullable<BriefEntry['plant']>['form'] } }),
      ...(i.vary !== undefined && { vary: { variants: i.vary, ...(i.open && { open: openValues(i.open as string[]) }) } }),
    };
    if (i.open && i.vary === undefined) throw new Error('brief add: --open needs --vary <n>');
    for (const d of (i.durations as string[] | undefined) ?? []) {
      const [s, ms] = d.split('='), a = b.anims?.[s];
      if (!a || !ms) throw new Error(`--durations ${d}: give state=ms/ms/… for a state in --anims`);
      a.durations = ms.split('/').map(Number);
    }
    // new effect briefs name the drawable thing up front (rev 9); older briefs without one show it as an open issue
    if (b.kind === 'effect' && !b.object) throw new Error(`brief add ${b.id}: an effect needs --object "<the drawable thing>" (e.g. "ice lance", "ring of fire") — without the word effect or colour words`);
    if (b.anims && !b.states) b.states = ['idle', ...Object.keys(b.anims).filter(s => s !== 'idle')];
    const all = addBrief(pr, b, { breakContract: i.break_contract === true }), dir = lockedDirection(pr), warnings = dir ? briefWarnings(b, dir) : [];
    return { brief: b, count: all.length, warnings };
  },
  cli: {
    usage: [
      '       artgen brief add <id> --kind k [--view v] [--size key|WxH] [--states a,b] [--directions n] [--anims walk:4] [--durations attack=80/80/200/80] [--variants n] [--swaps red:cloth=accent] [--importance t] [--priority n] [--height metres] [--body quadruped|serpent|flyer|large] [--object "ice lance"] [--gates shape,placeholder] [--rotate rotsprite [--rotate-from e]] [--rigged] [--footprint WxD] [--form tree|bush|grass|rock] [--vary n [--open name=min..max,name=a|b]] [--notes "..."] [--break-contract]',
    ],
    text: r => `brief ${r.brief.id} (${r.brief.kind}) in art/briefs.yaml — ${r.count} briefs${r.warnings.map((w: string) => `\n  warning: ${w}`).join('')}\nnext: artgen make ${r.brief.id}`,
  },
  mcp: {}, python: {},
});

export const briefList = defineOp({
  name: 'brief.list', module: 'art', effect: 'read', summary: 'List the briefs in art/briefs.yaml.',
  description: 'The briefs in art/briefs.yaml (id, kind, view, size, states, directions, animations, importance, notes).',
  params: {},
  run: (_i: Inp, ctx) => readBriefs(ctx.project()),
  cli: {
    usage: '       artgen brief list | rm <id> | lint [ids]',
    text: bs => bs.map((b: any) => `${b.id.padEnd(16)} ${b.kind.padEnd(10)} ${(b.states ?? ['idle']).join(',')}${b.directions ? ` ×${b.directions}` : ''}${b.anims ? ` ${Object.entries(b.anims).map(([k, v]) => `${k}:${(v as any).frames}`).join(' ')}` : ''}${b.importance ? ` [${b.importance}]` : ''}${b.notes ? ` — ${b.notes}` : ''}`).join('\n') || 'no briefs yet (artgen brief add <id> --kind …)',
  },
  mcp: {}, python: {},
});

export const briefRm = defineOp({
  name: 'brief.rm', module: 'art', effect: 'write', summary: 'Remove a brief (the asset sources are kept).',
  params: { id: p.str('the brief id', { positional: true, required: true }) },
  run: (i: Inp, ctx) => ({ id: i.id, removed: removeBriefFile(ctx.project(), i.id) }),
  cli: { usage: [], text: r => (r.removed ? `removed ${r.id} (asset sources are kept)` : `no brief ${r.id}`), json: r => ({ removed: r.removed }), exit: r => (r.removed ? 0 : 1) },
  mcp: { exclude: 'removing a brief is the user\'s call' }, python: {},
});

export const briefLint = defineOp({
  name: 'brief.lint', module: 'art', effect: 'read', summary: 'Warnings for briefs before any drawing starts: materials their kind\'s ramps leave out, views with no template.',
  description: 'Warnings for briefs before any drawing starts: materials a brief names (wood, steel, lava, rubble…) that its kind\'s ramps leave out, and briefs with no template for their view.',
  params: { ids: idsParam() },
  run(i: Inp, ctx) {
    const pr = ctx.project(), dir = ctx.surface === 'mcp' ? requireLocked(pr) : lockedDirection(pr);
    if (!dir) throw new Error('brief lint: lock a direction first (it checks briefs against its ramps and templates)');
    const want = Array.isArray(i.ids) ? (i.ids as string[]) : undefined;
    return readBriefs(pr).filter(b => !want?.length || want.includes(b.id)).map(b => ({ id: b.id, warnings: briefWarnings(b, dir) })).filter(r => r.warnings.length);
  },
  cli: { usage: [], text: rows => (rows.length ? rows.map((r: any) => `${r.id}:\n${r.warnings.map((w: string) => `  ${w}`).join('\n')}`).join('\n') : 'no brief warnings') },
  mcp: { content: rows => [text(rows.length ? rows : 'no brief warnings')] }, python: {},
});

export const makeOp = defineOp({
  name: 'make', module: 'art', effect: 'write', summary: 'One tick of the autonomous run: scaffold, mark finals, hold v2 for the v1 roster and name the next step.',
  description: 'One tick of the autonomous production run: scaffold missing assets from templates, mark finished pipelines final, and name the next step. parallel: n also returns a round of up to n maker packets (one subagent per asset; each writes only its own files, then runs render + review; resume: true = a version written but never reviewed, complete and review it; refsheet: the reference sheet make built for the asset, read by its maker and blind reviewer first) and the main agent\'s review steps. wave: finish n assets before starting more (survives usage-limit pauses: call make again, the ledger is the state). roster: assets held at v1 for the v1 roster review (artgen roster --stage v1); finalRoster: finals with no roster review yet.',
  params: {
    ids: idsParam(),
    // text on the command line, numbers on MCP: the check below reads both and says what it always has
    parallel: p.str('maker subagents per round', { schema: { type: 'number', description: 'maker subagents per round' } }),
    wave: p.str('assets in flight at once; the rest wait until those reach final', { schema: { type: 'number', description: 'assets in flight at once; the rest wait until those reach final' } }),
    per_agent: p.str('assets per maker or reviewer subagent (with parallel; default 1)', { schema: { type: 'number', description: 'assets per maker or reviewer subagent (with parallel; default 1)' } }),
  },
  async run(i: Inp, ctx) {
    const cli = ctx.surface === 'cli', pick = (v: unknown, msg: string) => {
      if (cli) { if (v !== undefined && !(+(v as string) >= 1)) throw new Error(msg); return v === undefined ? undefined : +(v as string); }
      return typeof v === 'number' && v >= 1 ? v : undefined;
    };
    const parallel = pick(i.parallel, 'make --parallel <n>: how many maker subagents to run at once (e.g. 4)'), wave = pick(i.wave, 'make --wave <n>: how many assets to finish before starting more (e.g. 10)');
    const perAgent = pick(i.per_agent, 'make --per-agent <n>: how many assets each maker or reviewer subagent takes (e.g. 3)');
    if (perAgent !== undefined && parallel === undefined) throw new Error('make --per-agent <n> goes with --parallel <agents>');
    return make(ctx.project(), Array.isArray(i.ids) ? (i.ids as string[]) : undefined, { parallel, wave, ...(perAgent !== undefined && { perAgent }) });
  },
  cli: {
    usage: '       artgen make [ids|all] [--parallel n [--per-agent k]] [--wave n]',
    text: r => {
      const pk = packetLine, counts = Object.entries(r.rows.reduce((m: Record<string, number>, x: any) => ({ ...m, [x.status]: (m[x.status] ?? 0) + 1 }), {} as Record<string, number>)).map(([k, v]) => `${v} ${k}`).join(', ');
      return [
        ...(r.scaffolded.length ? [`scaffolded from templates:\n  ${r.scaffolded.join('\n  ')}`] : []), ...(r.finals.length ? [`marked final: ${r.finals.join(', ')}`] : []),
        ...(r.overBudget.length ? [`over budget, finished as is: ${r.overBudget.join(', ')}`] : []), statusTable(r.rows), `(${counts})`,
        ...(r.work?.agents ? [
          `parallel round: ${r.work.agents.length} subagent(s), up to ${Math.max(...r.work.agents.map((g: AgentGroup) => g.ids.length))} assets each; makers write only their assets' file(s), then run artgen render + artgen review on each`,
          ...r.work.agents.flatMap((g: AgentGroup, j: number) => [`  agent ${j + 1} (${g.role === 'blind' ? 'blind reviewer' : g.role}): ${g.ids.join(', ')}`, ...g.packets.map(x => `  ${pk(x)}`)]),
          ...(r.work.queued.length ? [`queued for the next round (${r.work.queued.length}):`, ...r.work.queued.map(pk)] : []),
          ...(r.work.main.filter((x: WorkPacket) => x.step.action !== 'review' && x.step.action !== 'blind-review').length ? ['main agent:', ...r.work.main.filter((x: WorkPacket) => x.step.action !== 'review' && x.step.action !== 'blind-review').map((x: WorkPacket) => pk(x))] : []),
        ] : r.work ? [
          `parallel round: ${r.work.makers.length} maker subagent(s), one per asset; each writes only its own file(s), then runs artgen render + artgen review on its asset`,
          ...r.work.makers.map(pk), ...(r.work.queued.length ? [`queued for the next round (${r.work.queued.length}):`, ...r.work.queued.map(pk)] : []),
          ...(r.work.main.length ? ['main agent (reviews, blind re-scores — fresh art-reviewer per sheet):', ...r.work.main.map((x: WorkPacket) => pk(x))] : []),
        ] : []),
        ...(r.roster ? [`v1 roster: ${r.roster.ids.join(', ')} wait for it — ${r.roster.why}`] : []),
        r.next ? `next: ${r.next.id} — ${stepName(r.next.step)} (${r.next.path}) — ${r.next.step.why}${r.next.refsheet ? `; reference sheet: ${r.next.refsheet}` : ''}`
          : r.roster ? 'next: artgen roster --stage v1, a fresh art-reviewer in roster mode, then artgen roster record <its json> --reviewer art-reviewer'
          : r.finalRoster?.length ? `next: the final roster (${r.finalRoster.length} finals have no roster review): artgen roster, a fresh art-reviewer, artgen roster record — then the gallery`
          : 'next: nothing left in the pipeline — show the gallery to the user (artgen gallery)',
      ].join('\n');
    },
  },
  mcp: {}, python: {},
});

export const tokensOp = defineOp({
  name: 'tokens', module: 'art', effect: 'write', summary: 'Record the tokens a maker or reviewer agent used, for analytics (one spawn, split over its assets).',
  description: 'Record what a maker or reviewer subagent cost, as the harness reported it to the orchestrating agent when the spawn returned (#80). An agent that worked on several assets has its total split evenly between them. phase: make, review, blind, roster or other. analytics then counts real agent tokens per asset and per phase.',
  params: {
    ids: idsParam('the brief ids the agent worked on'), tokens: p.num('the total tokens the agent reported', { required: true }),
    phase: p.str('what the spawn did', { required: true, schema: { type: 'string', enum: [...TOKEN_PHASES] } }), agent: p.str('the agent\'s name or id'),
    version: p.str('the version it made or scored (one id only)'), model: p.str('the model the agent ran on'),
  },
  run: (i: Inp, ctx) => recordTokens(ctx.project(), Array.isArray(i.ids) ? (i.ids as string[]) : [], {
    tokens: +i.tokens, phase: i.phase as TokenPhase, ...(typeof i.agent === 'string' && { agent: i.agent }), ...(typeof i.version === 'string' && { version: i.version }), ...(typeof i.model === 'string' && { model: i.model }),
  }),
  cli: {
    usage: '       artgen tokens <ids> --tokens n --phase make|review|blind|roster|other [--agent name] [--version v] [--model m]',
    text: (rows: any[]) => `recorded ${rows.reduce((n, r) => n + r.tokens, 0)} ${rows[0]?.phase} tokens over ${rows.map(r => `${r.asset} ${r.tokens}`).join(', ')}`,
  },
  mcp: {}, python: {},
});

export const status = defineOp({
  name: 'status', module: 'art', effect: 'read', summary: 'Production status of every brief: brief, in-pipeline, final, approved, exported, with revision and stale.',
  description: 'Production status of every brief in art/briefs.yaml (brief, in-pipeline, final, approved, exported, revision, stale), with the final version, score, open issues and the next pipeline step.',
  params: { ids: idsParam() },
  run: (i: Inp, ctx) => projectStatus(ctx.project(), Array.isArray(i.ids) ? (i.ids as string[]) : undefined),
  cli: { usage: '       artgen status [ids]', text: rows => statusTable(rows) || 'no briefs yet' },
  mcp: {}, python: {},
});

export const galleryOp = defineOp({
  name: 'gallery', module: 'art', effect: 'render', summary: 'A sheet of finished assets for the user: score, open issues, BELOW BAR.',
  description: 'Sheet(s) of finished assets for the user (final render, score, blind score, open issues), logged to the ledger and returned.',
  params: { ids: idsParam('brief ids; default all finished') },
  run: (i: Inp, ctx) => gallery(ctx.project(), { ids: Array.isArray(i.ids) ? (i.ids as string[]) : undefined }),
  cli: {
    usage: '       artgen gallery [ids]',
    text: r => (r.sheets.length ? `gallery ${r.sheets.join(', ')} (~${r.tokens} image tokens)\n${r.assets.map((a: any) => `  ${a.id} ${a.final} ${a.score ?? '-'}${a.blind !== undefined ? ` b${a.blind}` : ''}${a.belowBar ? ' BELOW BAR' : ''}${a.top ? ` final≠best (${a.top.version} ${a.top.score})` : ''}${a.issues.length ? `\n${a.issues.map((x: string) => `    issue: ${x}`).join('\n')}` : ''}`).join('\n')}` : 'no finished assets waiting for review'),
  },
  mcp: { content: (r, _i, ctx) => [text(r.sheets.length ? r : 'no finished assets waiting for review'), ...r.sheets.map((f: string) => projectPng(ctx, f))] }, python: {},
});

export const sheetOp = defineOp({
  name: 'sheet', module: 'art', effect: 'render', summary: 'The asset\'s one-page data sheet: kind, size, states, facings, frames, template, budget, palette, contract, references.',
  description: 'Write the asset\'s one-page data sheet (kind, importance, view, size in pixels and px per metre, states, facings, frames and fps, template, budget, the kind\'s palette, the animation contract when there is one, references) to art/assets/<kind>/<id>/out/sheet.png and sheet.json, and return it.',
  params: { id: p.str('the brief id', { positional: true, required: true }) },
  run: (i: Inp, ctx) => writeAssetSheet(ctx.project(), i.id),
  cli: {
    usage: '       artgen sheet <id>   the asset\'s one-page data sheet: out/sheet.png and out/sheet.json',
    text: r => `${r.png}\n${r.json}\n${r.markdown}${r.warnings.map((w: string) => `\nwarning: ${w}`).join('')}`,
    json: r => ({ png: r.png, json: r.json, sheet: r.sheet, warnings: r.warnings }),
  },
  mcp: { content: (r, _i, ctx) => [text({ png: r.png, json: r.json, sheet: r.sheet, warnings: r.warnings }), projectPng(ctx, r.png)] }, python: {},
});

export const feedbackOp = defineOp({
  name: 'feedback', module: 'art', effect: 'write', summary: 'Record feedback on a finished asset and open a revision.',
  description: 'Record feedback on a finished asset and open a revision. by: user (default) = the user\'s words, a U-stage iteration; by: roster = the agent acting on a roster note — recorded as the agent\'s (an extra autonomous revision within review.rosterRevisions), never as the user\'s. route base = form, proportion, colour (new base); finish = pixel fixes (finish revision). region x,y,w,h in sprite pixels of cell state/facing/frame.',
  params: {
    id: p.str('the brief id', { positional: true, required: true }),
    route: p.str('base (form, proportion, colour → new base) or finish (pixels → finish revision)', { required: 'feedback: --route base (form, proportion, colour → new base) | finish (pixels → finish revision)', schema: { type: 'string', enum: ['base', 'finish'] } }),
    note: p.str('what was asked for', { required: 'feedback: --note "<what the user asked for>" is required' }),
    by: p.str('user (default), roster or agent: who the note is from', { schema: { type: 'string', enum: ['user', 'roster', 'agent'] } }),
    region: p.list('number', 'x,y,w,h in sprite pixels of the cell'), cell: p.str('state/facing/frame'), layer: p.str('a layered module\'s one layer to change (body, clothing, gear, face, decoration, colour, outline, lighting); route base'), force: p.bool('record it even when the asset is not final'),
    via: p.str('where the feedback came from, recorded in the ledger (pr: a pull request comment)', { mcp: false }),
  },
  async run(i: Inp, ctx) {
    const mcp = ctx.surface === 'mcp';
    if (i.route !== 'base' && i.route !== 'finish') throw new Error(mcp ? 'route: base | finish' : 'feedback: --route base (form, proportion, colour → new base) | finish (pixels → finish revision)');
    if (typeof i.note !== 'string' || !i.note) throw new Error(mcp ? 'note: the user\'s words (or the roster note) are required' : 'feedback: --note "<what the user asked for>" is required');
    // --by roster | agent: the agent acting on a roster note — recorded as the agent's, never as the user's
    if (!mcp && i.by !== undefined && !['user', 'roster', 'agent'].includes(i.by)) throw new Error('feedback --by user (default) | roster | agent');
    const agent = i.by === 'roster' || i.by === 'agent';
    return feedback(ctx.project(), i.id, { route: i.route, note: i.note, region: Array.isArray(i.region) ? (i.region as number[]) : undefined, cell: typeof i.cell === 'string' ? i.cell : undefined, layer: typeof i.layer === 'string' ? i.layer : undefined, force: i.force === true, ...(agent && { by: 'agent' as const, source: i.by as string }), ...(typeof i.via === 'string' && { via: i.via }) });
  },
  cli: {
    usage: '       artgen feedback <id> --route base|finish --note "..." [--region x,y,w,h] [--cell s/f/n] [--layer name] [--by roster] [--via pr] [--force]',
    text: (r, i) => `feedback recorded (${i.by === 'roster' || i.by === 'agent' ? `${i.by} revision` : 'user iteration'} ${r.iterations}): opens ${r.opens}\nnext: ${r.next.action} ${'version' in r.next ? r.next.version : ''} — ${r.next.why}`,
  },
  mcp: {}, python: {},
});

export const sweepOp = defineOp({
  name: 'sweep', module: 'art', effect: 'render', summary: 'Generate and check every variant a brief\'s vary block allows, with a contact sheet; exit 1 if any fails (A3).',
  description: 'Reviewed variants (A3): generate every variant number 1..vary.variants of the asset (all up to 256, a spread sample above unless all), and each open parameter\'s lowest, middle and highest value on a few of them; run the sprite gate on each, and the mesh and skin checks when the recipe builds a model; report each failure with its variant number and parameter values, and flag the variants cut off at the edge of their frame; draw a contact sheet of sample variants, always with the ones nearest each parameter\'s extremes. Logged in the ledger for a project\'s asset. artgen approve then records the approval of the set, if the sweep passed.',
  params: {
    asset: assetParam(), sample: p.int('variants on the contact sheet (default 16)'), sheet: p.str('the contact sheet PNG (default art/sheets/sweep-<id>.png)', { mcp: false }),
    all: p.bool('generate every variant even above 256'), direction: directionParam(), ledger: ledgerParam(),
  },
  run: (i: Inp, ctx) => sweepAsset(assetOf(ctx, i), { sample: i.sample, sheet: i.sheet, all: i.all === true, ...(i.ledger && { log: true }) }),
  cli: {
    usage: '       artgen sweep <asset> [--sample 16] [--sheet out.png] [--all]   check every variant the brief\'s vary allows (exit 1 on a failure)',
    text: r => [
      `${r.asset} ${r.version}: swept ${r.swept}${r.sampled ? ` of ${r.variants}` : ''} variants${Object.keys(r.open).length ? ` and open ${Object.keys(r.open).join(', ')}` : ''} (${r.runs} runs, ${r.model ? 'sprites and model' : 'sprites'}) in ${(r.ms / 1000).toFixed(1)} s: ${r.pass ? 'all pass' : `${r.failures.length} fail`}`,
      ...r.failures.slice(0, 20).map((f: any) => `  FAIL variant ${f.variant}${f.params ? ` ${JSON.stringify(f.params)}` : ''} ${JSON.stringify(f.values)}: ${f.failures.map((x: any) => `${x.what} ${x.id}${x.detail ? ` (${x.detail})` : ''}`).join('; ')}`),
      ...(r.edges.length ? [`  EDGE ${r.edges.length} of ${r.runs} runs reach the edge of their frame and were probably cut off (a flag, not a failure):`] : []),
      ...r.edges.slice(0, 5).map((f: any) => `    variant ${f.variant}${f.params ? ` ${JSON.stringify(f.params)}` : ''} ${JSON.stringify(f.values)}: ${f.edge}`),
      `  sheet: ${r.sheet} (${r.shown.join(', ')})`,
      r.pass ? `next: show the user the sheet; on their word, artgen approve ${r.asset}` : 'next: fix the recipe or narrow vary, then sweep again',
    ].join('\n'),
    exit: r => (r.pass ? 0 : 1),
  },
  mcp: {}, python: {},
});

export const approveOp = defineOp({
  name: 'approve', module: 'art', effect: 'write', summary: 'Record the user\'s approval of a final asset (a passing gate and a review sheet are needed).',
  description: 'Record the USER\'s approval of a final asset (approval is the user\'s call, never the agent\'s). Call only after the user said so in this conversation; user_approved must be true and note should quote them. Needs a passing gate and a review sheet of the final (R6). When the brief has vary (A3), it also approves the variants, which needs a passing artgen sweep of the recipe as it is now; on an asset already approved it approves only the variants.',
  params: {
    id: p.str('the brief id', { positional: true, required: true }), note: p.str('the user\'s words'),
    user_approved: p.bool('true only when the user explicitly approved this asset', { required: true, cli: false }),
    via: p.str('where the approval came from, recorded in the ledger (pr: a pull request comment)', { mcp: false }),
  },
  async run(i: Inp, ctx) {
    if (ctx.surface === 'mcp' && i.user_approved !== true) throw new Error('approve: only the user approves assets — show them the gallery and ask; pass user_approved: true once they say so');
    return approve(ctx.project(), i.id, typeof i.note === 'string' ? i.note : '', typeof i.via === 'string' ? i.via : undefined);
  },
  cli: {
    usage: '       artgen approve <id> [--note "..."] [--via pr]   user approval (a passing gate and a review sheet)',
    text: e => {
      const warn = (e.warnings as string[] | undefined) ?? [], v = (e.type === 'vary' ? e : e.vary) as Record<string, any> | undefined;
      const varyLine = v ? `variants 1–${v.variants} of ${e.asset} ${v.version} approved${Object.keys(v.open ?? {}).length ? `, open: ${Object.keys(v.open).join(', ')}` : ''} (swept ${v.swept}); export --recipes writes the approval into the bundle` : '';
      if (e.type === 'vary') return varyLine;
      return `approved ${e.asset} ${e.version} (direction v${e.direction?.version})${v ? `\n${varyLine}` : ''}${warn.length ? `\nnote for the user: ${warn.join('; ')}` : ''}`;
    },
  },
  mcp: {}, python: {},
});

export const roster = defineOp({
  name: 'roster', module: 'art', effect: 'render', summary: 'Contact sheets of the roster for a fresh reviewer: sizes against briefs, the most similar silhouettes.',
  params: { ids: idsParam('brief ids; default all'), seed: p.num('the sheet order\'s seed'), stage: p.str('v1 (every scored base.v1, before v2) or final (default)', { schema: { type: 'string', enum: ['v1', 'final'] } }) },
  async run(i: Inp, ctx) {
    const stage = i.stage ?? 'final';
    if (stage !== 'v1' && stage !== 'final') throw new Error('roster --stage v1 (every scored base.v1, before v2) | final (default)');
    return rosterRun(ctx.project(), { ids: i.ids, seed: i.seed, stage });
  },
  cli: {
    usage: '       artgen roster [ids] [--seed n] [--stage v1]',
    text: r => [
      `roster (${r.stage}) sheets: ${r.sheets.join(', ')} (~${r.tokens} image tokens); asset list for the reviewer: ${r.assets}${r.skipped.length ? `; tiles left out: ${r.skipped.join(', ')}` : ''}`,
      'sizes (drawn body height vs brief height × px per metre):',
      ...r.sizes.map((x: any) => `  ${x.id.padEnd(16)} ${String(x.drawn).padStart(3)} px${x.expected !== undefined ? `, expected ${x.expected} px for ${x.height} m (${x.dev! >= 0 ? '+' : ''}${Math.round(x.dev! * 100)} %)${x.flag ? ' FLAG' : ''}` : ' (no height in the brief)'}`),
      `most similar silhouettes: ${r.pairs.map((x: any) => `${x.a} ~ ${x.b} ${x.overlap}`).join(', ')}`,
      `next: give the ${r.sheets.length} sheets and the asset list (not the ledger) to a fresh art-reviewer in roster mode, then artgen roster record <its json> --reviewer art-reviewer${r.stage === 'v1' ? ' (its notes go into each asset\'s v2 brief)' : ''}`,
    ].join('\n'),
  },
  mcp: { exclude: ROSTER_SKILL }, python: {},
});

export const lineupOp = defineOp({
  name: 'lineup', module: 'art', effect: 'render', summary: 'One sheet of the blockouts waiting at the size gate beside finished assets, with drawn heights against the briefs.',
  params: { ids: idsParam('brief ids; default every asset at the size gate'), anchors: p.num('finished assets shown for scale (default 4)') },
  run: (i: Inp, ctx) => lineupRun(ctx.project(), { ids: i.ids, anchors: i.anchors }),
  cli: {
    usage: '       artgen lineup [ids] [--anchors n]',
    text: r => [
      `lineup: ${r.sheets.join(', ')} (~${r.tokens} image tokens): ${r.waiting.length} at the size gate (${r.waiting.join(', ')})${r.anchors.length ? `, anchors ${r.anchors.join(', ')}` : ''}`,
      ...r.sizes.map((x: any) => `  ${(r.waiting.includes(x.id) ? '* ' : '  ') + x.id.padEnd(16)} ${String(x.drawn).padStart(3)} px${x.expected !== undefined ? `, expected ${x.expected} px for ${x.height} m (${x.dev! >= 0 ? '+' : ''}${Math.round(x.dev! * 100)} %)${x.flag ? ' FLAG' : ''}` : ''}`),
      'next: show the sheet to the user; per asset, artgen review --stage size <id> --approve, or --reject "<what to change>"',
    ].join('\n'),
  },
  mcp: {}, python: {},
});

export const refsheetOp = defineOp({
  name: 'refsheet', module: 'art', effect: 'render', summary: 'The reference sheet a maker and a blind reviewer read first: anchors and the blockout on one ground line, what must read, the reference images.',
  params: { id: p.str('the brief id', { positional: true, required: true }), version: p.str('the version to show (default the blockout, base.v1)'), images: p.list('string', 'more reference PNGs, paths under art/') },
  run: (i: Inp, ctx) => refsheet(ctx.project(), i.id, { version: i.version, images: i.images as string[] | undefined }),
  cli: {
    usage: '       artgen refsheet <id> [--version v] [--images a.png,b.png]',
    text: r => [`reference sheet ${r.path} (~${r.tokens} image tokens): ${r.version ?? 'no version yet'} beside ${r.anchors.length ? r.anchors.join(', ') : 'no anchors'}; ${r.refs} reference image${r.refs === 1 ? '' : 's'}${r.reads ? `; must read: ${r.reads}` : '; no reads line in the brief (brief add --reads)'}`, ...r.warnings.map((w: string) => `  warning: ${w}`), 'next: give the same sheet to the maker and to the blind reviewer'].join('\n'),
  },
  mcp: {}, python: {},
});

export const rosterRecordOp = defineOp({
  name: 'roster.record', module: 'art', effect: 'write', summary: 'Record a roster review\'s notes as open issues on the assets.',
  params: { file: p.str('the reviewer\'s review.json', { positional: true, required: true }), reviewer: p.str('who reviewed (default self)') },
  run: (i: Inp, ctx) => rosterRecord(ctx.project(), i.file, i.reviewer ?? 'self'),
  cli: {
    usage: '       artgen roster record <review.json> [--reviewer name]   (pages past 26 assets)',
    text: r => { const lines = Object.entries(r.issues).map(([id, xs]) => `  ${id}: ${(xs as string[]).join('; ')}`); return [`roster review recorded: ${lines.length} assets with open issues`, ...lines, ...r.notes.map((n: string) => `  note: ${n}`), 'they show in status and the gallery until the asset gets a new final'].join('\n'); },
  },
  mcp: { exclude: ROSTER_SKILL }, python: {},
});

export const exportOp = defineOp({
  name: 'export', module: 'art', effect: 'write', summary: 'Export approved assets into the configured packs: atlases, pack.json, Aseprite JSON, typed assets.ts; or the recipe bundle and the 3D models for a game.',
  description: 'Export approved assets into the configured packs (atlases, pack.json, Aseprite JSON, typed assets.ts); include_drafts adds finals; runtime vendors the artgen runtime + adapters. recipes writes the recipe bundle the artgen-generate library reads (recipes.json, each recipe\'s modules, typed recipes.ts; artgen schema recipes), models each 3D asset\'s .glb (variant 0) listed as Models in assets.ts; given either, only those are written unless packs are named. placeholders adds every asset that is not approved, exported from its placeholder (marked placeholder in the manifest; its status does not move). Animation contracts are enforced unless break_contract names the asset (or *).',
  params: {
    packs: p.list('string', 'pack names; default all', { flag: '--pack' }), include_drafts: p.bool('export finals that are not approved yet'), runtime: p.bool('vendor the artgen runtime and the adapters into the runtime folder'),
    force: p.bool('overwrite locally edited runtime files'), break_contract: p.list('string', 'asset ids (or *) whose animation contract may change'),
    placeholders: p.bool('also export every asset that is not approved from its placeholder (marked placeholder in the manifest), so the game runs with it from day one'),
    recipes: p.bool('write the recipe bundle for the generation library: recipes.json, each recipe\'s modules and the typed recipes.ts (approved assets; include_drafts adds the rest)'),
    models: p.bool('write each 3D asset\'s model (variant 0, as artgen rig or artgen mesh writes it) to export.modelDir, listed as Models in assets.ts'),
  },
  async run(i: Inp, ctx) {
    return exportPacks(ctx.project(), { packs: i.packs, includeDrafts: i.include_drafts === true, generator: `artgen ${VERSION}${ctx.surface === 'mcp' ? ' (mcp)' : ''}`, runtime: i.runtime === true, force: i.force === true, breakContract: i.break_contract, placeholders: i.placeholders === true, recipes: i.recipes === true, models: i.models === true });
  },
  cli: {
    usage: [
      '       artgen export [--pack name] [--include-drafts] [--placeholders] [--runtime [--force]] [--break-contract id,…|*]',
      '       artgen export --recipes|--models [--include-drafts] [--pack name]   the recipe bundle and the build-time models (only those, unless --pack names packs)',
    ],
    text: r => {
      const rt = r.runtime, rc = r.recipes, md = r.models, extras = !!(rc || md);
      return [
        ...r.packs.map((x: any) => `pack ${x.pack}: ${x.assets.length} assets → ${x.atlases.join(', ')} + ${x.dir}/pack.json${x.drafts.length ? ` (drafts: ${x.drafts.join(', ')})` : ''}${x.placeholders?.length ? ` (placeholders: ${x.placeholders.join(', ')})` : ''}`),
        ...(rc ? [
          `recipes: ${rc.recipes.length} → ${rc.file} + ${rc.ts}${rc.recipes.length ? ` (${rc.recipes.map((x: any) => `${x.id} ${x.version}${x.finish ? `+${x.finish}` : ''}${x.status === 'approved' ? '' : ` ${x.status}`}${x.can.includes('rigged') ? ' rigged' : x.can.includes('articulated') ? ' articulated' : x.can.includes('model') ? ' model' : ''}`).join(', ')})` : ''}`,
          ...(rc.skipped.length ? [`recipes not exported: ${rc.skipped.map((s: any) => `${s.id} (${s.status})`).join(', ')}`] : []),
          ...(rc.removed.length ? [`removed old modules: ${rc.removed.join(', ')}`] : []),
        ] : []),
        ...(md ? [
          `models: ${md.models.length ? md.models.map((x: any) => `${x.file} (${x.version}, ${x.triangles} triangles)`).join(', ') : `none (no asset builds a 3D scene)`} + ${md.dir}/models.json`,
          ...(md.removed.length ? [`removed old models: ${md.removed.join(', ')}`] : []),
        ] : []),
        ...(r.assetsTs ? [`typed ids: ${r.assetsTs}`] : extras ? [] : ['nothing approved to export yet']),
        ...(r.skipped.length ? [`not exported: ${r.skipped.map((s: any) => `${s.id} (${s.status})`).join(', ')}`] : []),
        ...r.contracts.map((c: any) => `contract ${c.id}: ${c.change}${c.notes.length ? ` (${c.notes.join('; ')})` : ''} → art/contracts/${c.id}.json`),
        ...(rt ? [
          `runtime ${rt.from && rt.from !== rt.version ? `${rt.from} → ` : ''}${rt.version} (${rt.adapters.join(', ')}) in ${rt.dir}: ${rt.written.length} written, ${rt.unchanged.length} unchanged${rt.removed.length ? `, ${rt.removed.length} removed` : ''}`,
          ...(rt.kept.length ? [`kept locally edited runtime files (re-run with --force to overwrite): ${rt.kept.join(', ')}`] : []),
        ] : []),
      ].join('\n');
    },
  },
  mcp: {}, python: {},
});

export const restyleOp = defineOp({
  name: 'restyle', module: 'art', effect: 'render', summary: 'Re-render finished assets under the newly locked direction, with a before / after / token-diff sheet.',
  description: 'Re-render every finished asset under the newly locked direction: before | after | token-diff sheet (returned), per-asset change numbers; changed assets go back to final for re-approval.',
  params: { from: p.num('direction version to compare from; default the previous one') },
  run: (i: Inp, ctx) => restyle(ctx.project(), { from: typeof i.from === 'number' ? i.from : undefined }),
  cli: {
    usage: '       artgen restyle [--from N]                       re-render finished assets under the new direction + diff sheet',
    text: r => [`restyle v${r.from} → v${r.to}: ${r.sheet} (~${r.tokens} image tokens)`, ...r.assets.map((a: any) => `  ${a.id.padEnd(16)} ${a.changedPct}% px changed, tokens kept ${Math.round(a.tokenSame * 100)}%${a.consistent ? '' : ' (inconsistent colour mapping)'}${a.gate ? '' : ' GATE FAIL'}${a.stale.length ? ` FINISH-STALE ${a.stale.join('; ')}` : ''}`), 'changed assets are back to final: show the gallery and re-approve'].join('\n'),
    exit: r => (r.assets.every((a: any) => a.gate) ? 0 : 1),
  },
  mcp: { content: (r, _i, ctx) => [text(r), projectPng(ctx, r.sheet)] }, python: {},
});

export const importEditOp = defineOp({
  name: 'import-edit', module: 'art', effect: 'write', summary: 'Take a hand-edited PNG of an asset back into the next finish.vM.js.',
  params: { id: p.str('the brief id', { positional: true, required: true }), png: p.str('the edited PNG', { positional: true, required: true }), cell: p.str('state/facing/frame') },
  async run(i: Inp, ctx) { return { id: i.id, r: await importEdit(ctx.project(), i.id, i.png, { cell: i.cell }) }; },
  cli: {
    usage: '       artgen import-edit <id> <edited.png> [--cell s/f/n]   hand edit → next finish.vM.js',
    text: ({ id, r }) => `${r.file}: ${r.pixels} pixels in ${r.cells} cells${r.snapped ? `, ${r.snapped} snapped to the nearest palette colour` : ''}${r.conflicts ? `, ${r.conflicts} mirrored-cell edits dropped (edit the east facing)` : ''}\nnext: artgen review ${id}`,
    json: x => x.r,
  },
  mcp: { exclude: 'reads an edited PNG by path' }, python: {},
});

export const analytics = defineOp({
  name: 'analytics', module: 'art', effect: 'write', summary: 'Pipeline analytics: per-pass gains, cost per asset, budget suggestions (--across: pooled over projects).',
  description: 'Pipeline analytics for this project (per-pass gains, cost per asset, regressions, user revision rate, review independence, budget suggestions) as markdown.',
  params: {
    across: p.list('string', 'project roots (or bench folders with a ledger.jsonl) to pool: v2 recommendations across them', { mcp: false }), apply: p.bool('merge the config patch into this project\'s artgen.config.json (with --across)', { mcp: false }),
    min_assets: p.num('fewest assets a kind needs to be counted (default 3)', { mcp: false }), out: p.str('also write the markdown here', { mcp: false }),
  },
  run(i: Inp, ctx) {
    const across = i.across as string[] | undefined;
    if (across) {
      if (!across.length) throw new Error('analytics --across <project root>[,<root>…]: the projects (or bench folders with a ledger.jsonl) to pool');
      const r = pooledAnalytics(across, { apply: i.apply ? ctx.project() : undefined, minAssets: i.min_assets });
      if (i.out) writeFileSync(i.out, r.markdown);
      return { markdown: r.markdown + (r.applied ? `\napplied to ${r.applied}` : ''), data: { ...r.report, ...(r.applied && { applied: r.applied }) } };
    }
    const r = projectAnalytics(ctx.project());
    if (i.out) writeFileSync(i.out, r.markdown);
    return { markdown: r.markdown, data: r.report };
  },
  cli: {
    usage: ['       artgen analytics [--out file.md] | analytics --across <root>,<root>… [--apply] [--min-assets n] [--out file.md]'],
    text: r => r.markdown, json: r => r.data,
  },
  mcp: { content: r => [text(r.markdown)] }, python: {},
});
