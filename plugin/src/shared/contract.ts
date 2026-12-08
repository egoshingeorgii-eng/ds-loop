// Data formats shared with the agent skill. Source of truth: ../../../CONTRACT.md

export const NAMESPACE = 'ds_loop';

export const Keys = {
  profile: 'profile',
  type: 'type',
  draft: 'draft',
  mapping: 'mapping',
  board: 'board',
  request: 'request',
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
  readonly decidedBy: {
    readonly how: DecidedHow;
    readonly source: string;
    readonly note: string;
  };
  readonly updatedAt: string;
}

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

/** What the designer asked for — on their component, key `request` (CONTRACT §4a). */
export interface RequestRecord {
  readonly v: 1;
  readonly text: string;
  readonly references: readonly Reference[];
  readonly updatedAt: string;
}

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
    updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : '',
  };
}

export function buildRequest(text: string, references: readonly Reference[], now: Date = new Date()): RequestRecord {
  return {
    v: CONTRACT_VERSION,
    text: text.trim(),
    references: references.map((r) => ({ nodeId: r.nodeId, name: r.name, takeOnly: r.takeOnly.trim() })),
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
