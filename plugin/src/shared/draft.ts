// The v2 the agent builds next to the designer's component (CONTRACT §3):
// finding it and its plan board on the page, and turning its mapping table
// into readable lines.
import { CONTRACT_VERSION, parseStored } from './contract.ts';

export interface DraftRecord {
  readonly v: 1;
  readonly sourceNodeId: string;
  readonly sourceName: string;
  readonly type: string;
  readonly base: string;
  readonly baseVersion: string;
  readonly builtFrom: readonly string[];
  readonly createdAt: string;
  /** The version the agent actually read (lockfile). */
  readonly resolvedVersion?: string;
  /** Where the look came from. */
  readonly look?: 'repo' | 'designer' | 'base';
  /** The plan board frame. */
  readonly boardNodeId?: string;
  readonly updatedAt?: string;
}

export type RowSource = 'base' | 'extension' | 'styling';

export type MappingFigma =
  | { readonly kind: 'layer'; readonly path: string }
  | { readonly kind: 'property'; readonly name: string; readonly values?: readonly string[] };

export type MappingCode =
  | { readonly kind: 'part'; readonly name: string }
  | { readonly kind: 'prop'; readonly name: string; readonly on?: string }
  | { readonly kind: 'css' };

export interface MappingRow {
  readonly id: string;
  readonly figma: MappingFigma;
  readonly code: MappingCode;
  /** Unknown values read as `base` (CONTRACT §3). */
  readonly source: RowSource;
  readonly note?: string;
}

/** A node on the page carrying `ds_loop` draft data, as the main thread reads it. */
export interface DraftCandidate {
  readonly nodeId: string;
  readonly name: string;
  /** Raw shared plugin data strings ("" = not set). */
  readonly draft: string;
  readonly mapping: string;
}

/** A node that may be a plan board: one carrying `board`, or the one `draft.boardNodeId` names. */
export interface BoardCandidate {
  readonly nodeId: string;
  readonly name: string;
  /** Raw `board` data ("" = not set). */
  readonly board: string;
}

/** One table row, as people read it. */
export interface RowLine {
  readonly id: string;
  readonly figma: string;
  readonly code: string;
  readonly source: RowSource;
  /** "" when none. */
  readonly note: string;
}

export type DraftLookup =
  | { readonly kind: 'none' }
  /** Written by a newer skill: the plugin must not guess. */
  | { readonly kind: 'newer'; readonly nodeId: string; readonly name: string }
  /** The v2 record sits on the designer's component itself: the v2 must be a separate node. */
  | { readonly kind: 'same'; readonly nodeId: string; readonly name: string }
  | {
      readonly kind: 'found';
      readonly nodeId: string;
      readonly name: string;
      readonly draft: DraftRecord;
      /** The plan board on this page, if it is there. */
      readonly board: { readonly nodeId: string; readonly name: string } | undefined;
      /** Undefined when the agent has not written the table (yet). */
      readonly rows: readonly RowLine[] | undefined;
      /** Other drafts for the same component on the page (older ones). */
      readonly others: number;
    };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

const versionOf = (x: unknown): number | undefined =>
  isObj(x) && typeof x.v === 'number' ? x.v : undefined;

export function isDraftRecord(x: unknown): x is DraftRecord {
  return (
    isObj(x) &&
    x.v === CONTRACT_VERSION &&
    typeof x.sourceNodeId === 'string' &&
    (x.createdAt === undefined || typeof x.createdAt === 'string')
  );
}

function isRow(x: unknown): x is MappingRow {
  if (!isObj(x) || !isObj(x.figma) || !isObj(x.code)) return false;
  const f = x.figma;
  const c = x.code;
  const figmaOk =
    (f.kind === 'layer' && typeof f.path === 'string') ||
    (f.kind === 'property' && typeof f.name === 'string' && (f.values === undefined || Array.isArray(f.values)));
  const codeOk =
    (c.kind === 'part' && typeof c.name === 'string') ||
    (c.kind === 'prop' && typeof c.name === 'string') ||
    c.kind === 'css';
  return figmaOk && codeOk && (x.note === undefined || typeof x.note === 'string');
}

const ROW_SOURCES: readonly string[] = ['base', 'extension', 'styling'];

/** Rows that follow the contract; malformed ones are dropped, not guessed. */
export function parseMapping(raw: string): readonly MappingRow[] | undefined {
  const value = parseStored(raw);
  if (!isObj(value) || value.v !== CONTRACT_VERSION || !Array.isArray(value.rows)) return undefined;
  return value.rows.filter(isRow).map((r) => ({
    ...r,
    source: ROW_SOURCES.includes(r.source) ? r.source : 'base',
  }));
}

export function describeRow(row: MappingRow): RowLine {
  const f = row.figma;
  const figma =
    f.kind === 'layer'
      ? f.path
      : f.values && f.values.length > 0
        ? `${f.name} = ${f.values.join(' / ')}`
        : f.name;
  const c = row.code;
  const code =
    c.kind === 'part'
      ? c.name
      : c.kind === 'prop'
        ? c.on
          ? `${c.name} on ${c.on}`
          : c.name
        : 'none — CSS';
  return { id: row.id, figma, code, source: row.source, note: row.note?.trim() ?? '' };
}

const stamp = (d: DraftRecord) => d.updatedAt ?? d.createdAt ?? '';

/**
 * The plan board of a v2: the node `draft.boardNodeId` names when it is among
 * the candidates (i.e. still exists); otherwise the newest node whose `board`
 * record points at the v2 (CONTRACT §3).
 */
export function findBoard(
  draftNodeId: string,
  boardNodeId: string | undefined,
  candidates: readonly BoardCandidate[]
): { readonly nodeId: string; readonly name: string } | undefined {
  const named = boardNodeId === undefined ? undefined : candidates.find((c) => c.nodeId === boardNodeId);
  if (named !== undefined) return { nodeId: named.nodeId, name: named.name };
  let best: { c: BoardCandidate; at: string } | undefined;
  for (const c of candidates) {
    const value = parseStored(c.board);
    if (!isObj(value) || value.draftNodeId !== draftNodeId) continue;
    if ((versionOf(value) ?? 0) > CONTRACT_VERSION) continue;
    const at = typeof value.updatedAt === 'string' ? value.updatedAt : '';
    if (best === undefined || at > best.at) best = { c, at };
  }
  return best === undefined ? undefined : { nodeId: best.c.nodeId, name: best.c.name };
}

/**
 * The v2 for `sourceNodeId` among the page's candidates. Several for one
 * component → the newest (`updatedAt`, else `createdAt`), and the count of the
 * rest. `boards`: nodes that may be its plan board (see `findBoard`).
 */
export function findDraft(
  sourceNodeId: string,
  candidates: readonly DraftCandidate[],
  boards: readonly BoardCandidate[] = []
): DraftLookup {
  let newer: DraftLookup | undefined;
  let same: DraftLookup | undefined;
  const matches: Array<{ c: DraftCandidate; d: DraftRecord }> = [];
  for (const c of candidates) {
    const value = parseStored(c.draft);
    // Built new from the base (CONTRACT §3): no designer component, the node is its own v2.
    const own = isObj(value) && value.sourceNodeId === '' && c.nodeId === sourceNodeId;
    if (!isObj(value) || (value.sourceNodeId !== sourceNodeId && !own)) continue;
    if (c.nodeId === sourceNodeId && !own) {
      same ??= { kind: 'same', nodeId: c.nodeId, name: c.name };
      continue;
    }
    const v = versionOf(value);
    if (v !== undefined && v > CONTRACT_VERSION) {
      newer ??= { kind: 'newer', nodeId: c.nodeId, name: c.name };
      continue;
    }
    if (isDraftRecord(value)) matches.push({ c, d: value });
  }
  if (matches.length === 0) return newer ?? same ?? { kind: 'none' };
  matches.sort((a, b) => stamp(b.d).localeCompare(stamp(a.d)));
  const [best] = matches;
  if (best === undefined) return { kind: 'none' };
  const mappingValue = parseStored(best.c.mapping);
  if ((versionOf(mappingValue) ?? 0) > CONTRACT_VERSION) {
    return { kind: 'newer', nodeId: best.c.nodeId, name: best.c.name };
  }
  const rows = parseMapping(best.c.mapping);
  return {
    kind: 'found',
    nodeId: best.c.nodeId,
    name: best.c.name,
    draft: best.d,
    board: findBoard(best.c.nodeId, typeof best.d.boardNodeId === 'string' ? best.d.boardNodeId : undefined, boards),
    rows: rows?.map(describeRow),
    others: matches.length - 1,
  };
}

/** The `board` record on a node: which v2 and which component it belongs to. */
export function readBoardRecord(raw: string): { readonly draftNodeId: string; readonly sourceNodeId: string } | undefined {
  const value = parseStored(raw);
  if (!isObj(value) || value.v !== CONTRACT_VERSION || typeof value.draftNodeId !== 'string') return undefined;
  return { draftNodeId: value.draftNodeId, sourceNodeId: typeof value.sourceNodeId === 'string' ? value.sourceNodeId : '' };
}

/** The `draft` record on a node, if it is a v2 (used to tell drafts from sources). */
export function readDraftRecord(raw: string): DraftRecord | undefined {
  const value = parseStored(raw);
  return isDraftRecord(value) ? value : undefined;
}
