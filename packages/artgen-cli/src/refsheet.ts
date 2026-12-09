/**
 * The reference sheet (December 2026, Phase 4; docs/REFSHEET.md): one picture a maker and a blind reviewer both read
 * before they start, built by script with no model. The game's anchors and the asset's blockout (or the version given)
 * on one ground line at 1x and enlarged, the brief's "what must read" line as its title, and the brief's reference
 * images plus any given. It is a view, not a review: no ledger entry.
 */
import { existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { drawnHeight, imageTokens, parseVersion, pxPerMetre, reviewSheet, roster, standFrames, type RosterItem } from 'artgen-core';
import { anchorsFor, openAsset, outDir, renderVersion, versionsIn } from './asset.ts';
import { writeGrid } from './node.ts';
import type { Project } from './project.ts';
import { assetPathOf, readBriefs, requireLocked } from './w2.ts';
import { loadRefs } from './workflow.ts';

export interface RefsheetResult { path: string; tokens: number; version?: string; anchors: string[]; refs: number; reads?: string; warnings: string[] }

/** The version a reference sheet shows: the one given, else the blockout (`base.v1`), else none yet. */
function sheetVersion(vs: string[], given?: string): string | undefined {
  if (given) { if (!vs.includes(given)) throw new Error(`refsheet: no ${given} (have ${vs.join(', ') || 'no versions'})`); return given; }
  return vs.includes('base.v1') ? 'base.v1' : vs.filter(v => parseVersion(v)?.kind === 'base').pop();
}

export async function refsheet(p: Project, id: string, o: { version?: string; images?: string[] } = {}): Promise<RefsheetResult> {
  const dir = requireLocked(p), b = readBriefs(p).find(x => x.id === id);
  if (!b) throw new Error(`no brief ${id}`);
  const a = openAsset(assetPathOf(p, b)), anchors = anchorsFor(a), version = sheetVersion(versionsIn(a), o.version);
  const items: RosterItem[] = anchors.map(x => ({ id: x.label, kind: b.kind, grid: x.grid }));
  if (version) {
    const v = await renderVersion(a, version);
    items.push({ id: `${id} ${version}`, kind: b.kind, grid: v.render.cells[0].grid, drawn: drawnHeight(standFrames(v.render)), height: b.height });
  }
  const rows = items.length
    ? [{ label: `size: ${version ? `${id} ${version} beside ` : ''}${anchors.length ? anchors.map(x => x.label).join(', ') : 'no anchors in the direction'}`, grid: roster(items, { bg: dir.background ?? '#202020', pxPerMetre: pxPerMetre(dir), seed: 1, scale: 3 }).pages[0].lineup, scale: 1 }]
    : [];
  const { refs, warnings } = loadRefs(p, [...(b.refs ?? []), ...(o.images ?? [])]);
  const reads = b.reads ?? b.notes;
  const sheet = reviewSheet({ title: `${id} (${b.kind}) - must read: ${reads ?? 'no reads line in the brief'}`, rows, ...(refs.length && { refs }) });
  const path = join(outDir(a), 'refsheet.png');
  writeGrid(path, sheet);
  return { path, tokens: imageTokens(sheet.w, sheet.h), ...(version && { version }), anchors: anchors.map(x => x.label), refs: refs.length, ...(reads && { reads }), warnings };
}

/**
 * The reference sheet `make` names in a work packet (review finding 3): built by script when the brief has a `reads`
 * line or reference images, and rebuilt when it is older than the briefs, the version it shows or a reference image.
 * Returns its path relative to the project, or nothing for a brief with neither.
 */
export async function packetRefsheet(p: Project, id: string): Promise<string | undefined> {
  const b = readBriefs(p).find(x => x.id === id);
  if (!b || !(b.reads || b.refs?.length)) return undefined;
  const a = openAsset(assetPathOf(p, b)), path = join(outDir(a), 'refsheet.png'), version = sheetVersion(versionsIn(a));
  const inputs = [join(p.art, 'briefs.yaml'), ...(version ? [join(a.path, `${version}.js`)] : []), ...(b.refs ?? []).map(r => join(p.art, r))];
  const at = (f: string) => (existsSync(f) ? statSync(f).mtimeMs : 0);
  if (!existsSync(path) || inputs.some(f => at(f) > at(path))) await refsheet(p, id);
  return relative(p.root, path).split('\\').join('/');
}
