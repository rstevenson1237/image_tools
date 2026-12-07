/**
 * Ledger records (`art/ledger.jsonl`, append-only, SPEC §11): one JSON object per line. Core only formats and
 * parses lines; the Node adapter (artgen-cli) and the UI's project store do the appending.
 */
import { hashString } from 'artgen-primitives/lib/rng.ts';
import type { Check } from './check.ts';

export type LedgerType = 'render' | 'review' | 'score' | 'conformance' | 'approve' | 'feedback' | 'note' | 'status' | 'export' | 'contract' | 'restyle' | 'import-edit' | 'roster' | 'version' | 'stage' | 'sweep' | 'vary' | 'tokens';

export interface LedgerEntry {
  /** ISO timestamp. */
  ts: string;
  type: LedgerType;
  asset: string;
  /** Source version, e.g. `base.v3` or `hero.v2`; a subject's `v3`. */
  version?: string;
  /** Pipeline pass (`r1`..`r3`, `f`, `u1`..) — filled from P1b on. */
  pass?: string;
  sourceHash?: string;
  /** Output hash (sheet grid). */
  outputHash?: string;
  direction?: { id: string; version: number };
  metrics?: Record<string, number>;
  conformance?: { pass: boolean; checks: Check[] };
  sheet?: string;
  /** Review-image token estimate. */
  imageTokens?: number;
  score?: number;
  note?: string;
  by?: 'agent' | 'user';
  /** Who gave a score: the reviewer subagent's name, or `self` when the authoring agent scored its own work (rev 9). */
  reviewer?: string;
  /** A blind re-score of a final (the reviewer saw the final alone: no earlier versions, scores or notes). */
  blind?: boolean;
  /** A blind score that is also the version's only score (`review.scoring: "blind-only"`, #79). */
  sole?: boolean;
  /** An own score kept as revision notes only: under `review.scoring: "blind-only"` it decides nothing (#79). */
  advisory?: boolean;
  [extra: string]: unknown;
}

/**
 * Is this the version's score, the one the pass machine, status and analytics use? An own score (not `advisory`), or a
 * blind score marked `sole`: under `review.scoring: "blind-only"` a fresh reviewer's blind score is the only score a
 * version needs (#79). The ledger line says which, so pooled ledgers read the same without the project's config.
 */
export const isVersionScore = (e: LedgerEntry): boolean =>
  e.type === 'score' && !!e.version && (e.blind ? e.sole === true : e.advisory !== true);

/** Hash of an asset's source text, recorded so scored versions can't silently change (R10). */
export const sourceHash = (src: string): string => hashString(src.replace(/\r\n/g, '\n'));

/** Claude vision cost estimate (artlab): ~(w·h)/750 tokens after resizing the long edge to ≤ 1568. */
export function imageTokens(w: number, h: number): number {
  const s = Math.min(1, 1568 / Math.max(w, h));
  return Math.ceil((w * s * (h * s)) / 750);
}

/** One ledger line (no trailing newline). Throws on entries missing ts/type/asset. */
export function formatLedgerLine(e: LedgerEntry): string {
  if (!e.ts || !e.type || !e.asset) throw new Error('ledger entry needs ts, type and asset');
  return JSON.stringify(e);
}

/** Parse `ledger.jsonl`; blank lines are skipped, a malformed line throws with its line number. */
export function parseLedger(text: string): LedgerEntry[] {
  const out: LedgerEntry[] = [];
  text.split('\n').forEach((l, i) => {
    if (!l.trim()) return;
    try { out.push(JSON.parse(l)); } catch { throw new Error(`ledger line ${i + 1}: invalid JSON`); }
  });
  return out;
}
