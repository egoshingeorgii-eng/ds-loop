// Data formats shared with the agent skill. Source of truth: ../../../CONTRACT.md

export const NAMESPACE = 'ds_loop';

export const Keys = {
  profile: 'profile',
  passport: 'passport',
  inspection: 'inspection',
  states: 'states',
  type: 'type',
  draft: 'draft',
  mapping: 'mapping',
  board: 'board',
  request: 'request',
  run: 'run',
  /** Dropped from the flow (CONTRACT §4); kept so the name stays reserved. */
  answers: 'answers',
} as const;

export const CONTRACT_VERSION = 1;

export const BASE_IDS = [
  'shadcn-baseui',
  'shadcn-radix',
  'baseui',
  'radix',
  'react-aria',
  'mui',
  'other',
] as const;
export type BaseId = (typeof BASE_IDS)[number];

export const BASE_LABELS: Record<BaseId, string> = {
  'shadcn-baseui': 'shadcn + Base UI',
  'shadcn-radix': 'shadcn + Radix',
  baseui: 'Base UI',
  radix: 'Radix',
  'react-aria': 'React Aria',
  mui: 'MUI',
  other: 'Other',
};

export interface PackageRef {
  readonly name: string;
  readonly version: string;
}

export type DecidedHow = 'picked' | 'package.json' | 'github';

export interface ProjectProfile {
  readonly v: 1;
  readonly base: BaseId;
  readonly baseLabel: string;
  readonly packages: readonly PackageRef[];
  /**
   * Third-party UI libraries found in the package.json read (`sonner`, `vaul`, …):
   * some shadcn components wrap them instead of the base. Absent when the base
   * was picked by hand or the profile predates the field.
   */
  readonly extras?: readonly PackageRef[];
  readonly componentsPath: string;
  /**
   * What the designer marked as set up for this file (CONTRACT §1): the plugin
   * can't detect either one. Absent = not marked; readers treat it as off.
   */
  readonly integrations?: Integrations;
  readonly decidedBy: {
    readonly how: DecidedHow;
    readonly source: string;
    readonly note: string;
  };
  readonly updatedAt: string;
}

/**
 * The designer's own marks (CONTRACT §1 `profile.integrations`):
 * `codeConnect` — Code Connect is set up in the repo;
 * `console` — use the Figma Console MCP audits (a preference: whether the
 * Desktop Bridge is open right now is checked by the agent, not stored).
 */
export interface Integrations {
  readonly codeConnect: boolean;
  readonly console: boolean;
}

/** Both off: what a profile without marks reads as. */
export const NO_INTEGRATIONS: Integrations = { codeConnect: false, console: false };

export function isIntegrations(value: unknown): value is Integrations {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.codeConnect === 'boolean' && typeof v.console === 'boolean';
}

/**
 * The profile's marks; undefined when it has none (saved before the field, or
 * malformed). A bad `integrations` never fails the whole profile.
 */
export function marksOf(p: { readonly integrations?: unknown } | undefined): Integrations | undefined {
  const i = p?.integrations;
  return isIntegrations(i) ? { codeConnect: i.codeConnect, console: i.console } : undefined;
}

/** The marks as readers use them: not marked = off. */
export const integrationsOf = (p: { readonly integrations?: unknown } | undefined): Integrations =>
  marksOf(p) ?? NO_INTEGRATIONS;

export type TypeHow = 'guessed' | 'picked' | 'typed';

export interface ComponentTypeRecord {
  readonly v: 1;
  readonly type: string;
  readonly how: TypeHow;
}

export function isProjectProfile(value: unknown): value is ProjectProfile {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v.v === CONTRACT_VERSION &&
    typeof v.base === 'string' &&
    (BASE_IDS as readonly string[]).includes(v.base) &&
    typeof v.baseLabel === 'string' &&
    Array.isArray(v.packages)
  );
}

export function isComponentTypeRecord(
  value: unknown
): value is ComponentTypeRecord {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return v.v === CONTRACT_VERSION && typeof v.type === 'string';
}

/** A canvas node the designer points the agent at (CONTRACT §4a). */
export interface Reference {
  readonly nodeId: string;
  /** Node name when it was added. */
  readonly name: string;
  /** "" = take whatever fits. */
  readonly takeOnly: string;
}

/**
 * Whose look the v2 keeps (CONTRACT §4a): `repo` — the product's current
 * component (the default, and what a record without the field means);
 * `designer` — the designer's component as drawn, the code changes to match.
 */
export type RequestLook = 'repo' | 'designer';
export const REQUEST_LOOKS: readonly RequestLook[] = ['repo', 'designer'];

/**
 * What the code run produces (CONTRACT §4a): `v2` — a new `<Type>V2` next to
 * the old component, callers untouched (the default, and what a record
 * without the field means); `existing` — the old component changed in place
 * on a branch, its public API kept, its callers checked.
 */
export type RequestTarget = 'v2' | 'existing';
export const REQUEST_TARGETS: readonly RequestTarget[] = ['v2', 'existing'];

/** What the designer asked for — on their component, key `request` (CONTRACT §4a). */
export interface RequestRecord {
  readonly v: 1;
  readonly text: string;
  readonly references: readonly Reference[];
  /** Absent in records saved before 2026-12-08 → `repo`. */
  readonly look?: RequestLook;
  /** Absent in records saved before 2026-12-08 (wave 2) → `v2`. */
  readonly target?: RequestTarget;
  readonly updatedAt: string;
}

/** The record's look, `repo` when it has none. */
export const lookOf = (r: { readonly look?: RequestLook } | undefined): RequestLook =>
  r?.look === 'designer' ? 'designer' : 'repo';

/** The record's target, `v2` when it has none. */
export const targetOf = (r: { readonly target?: RequestTarget } | undefined): RequestTarget =>
  r?.target === 'existing' ? 'existing' : 'v2';

const isReference = (x: unknown): x is Reference => {
  if (typeof x !== 'object' || x === null) return false;
  const r = x as Record<string, unknown>;
  return typeof r.nodeId === 'string' && typeof r.name === 'string' && (r.takeOnly === undefined || typeof r.takeOnly === 'string');
};

/** A stored request, with malformed references dropped; undefined when it isn't one. */
export function readRequestRecord(value: unknown): RequestRecord | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const v = value as Record<string, unknown>;
  if (v.v !== CONTRACT_VERSION || typeof v.text !== 'string') return undefined;
  const refs = Array.isArray(v.references) ? v.references.filter(isReference) : [];
  return {
    v: CONTRACT_VERSION,
    text: v.text,
    references: refs.map((r) => ({ nodeId: r.nodeId, name: r.name, takeOnly: r.takeOnly ?? '' })),
    // Unknown values (a newer plugin's) read as the default rather than failing the whole record.
    look: lookOf({ look: v.look as RequestLook | undefined }),
    target: targetOf({ target: v.target as RequestTarget | undefined }),
    updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : '',
  };
}

export function buildRequest(
  text: string,
  references: readonly Reference[],
  look: RequestLook = 'repo',
  target: RequestTarget = 'v2',
  now: Date = new Date()
): RequestRecord {
  return {
    v: CONTRACT_VERSION,
    text: text.trim(),
    references: references.map((r) => ({ nodeId: r.nodeId, name: r.name, takeOnly: r.takeOnly.trim() })),
    look,
    target,
    updatedAt: now.toISOString(),
  };
}

/** JSON.parse that never throws; "" (not set) and bad JSON both give undefined. */
export function parseStored(raw: string): unknown {
  if (raw === '') return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}
