// What the plugin learned about the base library for one component type.
// The Base panel shows this; "Prompt: plan" takes its sources (entry file + file list).
import type { BaseId } from './contract.ts';

export const BASE_SPEC_VERSION = 1;

export type PropKind = 'enum' | 'boolean' | 'number' | 'string';

export interface PropSpec {
  readonly name: string;
  readonly kind: PropKind;
  /** For `enum`: the allowed values. */
  readonly values: readonly string[];
  /** Default from the docs, "" if none. */
  readonly defaultValue: string;
  /** First sentence of the docs, "" if none. */
  readonly description: string;
}

export interface PartSpec {
  /** As written in JSX: `Tooltip.Positioner` (Base UI, Radix) or `TooltipTrigger` (React Aria). */
  readonly name: string;
  readonly description: string;
  /** Props that matter for design (handlers, refs, children, DOM props left out). */
  readonly props: readonly PropSpec[];
  /** The .d.ts the part was read from. */
  readonly source: string;
}

/** One function exported by the shadcn file, e.g. `TooltipContent`. */
export interface WrapperPart {
  readonly name: string;
  /** Base parts it renders, in order: `Tooltip.Portal`, `Tooltip.Positioner`, … */
  readonly wraps: readonly string[];
  /** Props it sets by default: `{ side: 'top', sideOffset: '4' }`. */
  readonly defaults: Readonly<Record<string, string>>;
  /** Tailwind classes of the main element, "" if none. */
  readonly className: string;
}

export interface WrapperSpec {
  /** shadcn style the registry file came from, e.g. `base-nova`. */
  readonly style: string;
  readonly url: string;
  readonly parts: readonly WrapperPart[];
}

export interface SourceRef {
  readonly url: string;
  /** Short label for people: `tooltip/root/TooltipRoot.d.ts`. */
  readonly label: string;
  readonly kind: 'types' | 'registry' | 'package';
}

export interface BaseSpec {
  readonly v: 1;
  readonly base: BaseId;
  readonly baseLabel: string;
  readonly type: string;
  readonly package: {
    readonly name: string;
    /** As declared in the project ("" when picked without a package.json). */
    readonly range: string;
    /** Exact version that was read. */
    readonly version: string;
  };
  readonly parts: readonly PartSpec[];
  /** shadcn bases only. */
  readonly wrapper: WrapperSpec | undefined;
  readonly sources: readonly SourceRef[];
  /** Things worth knowing that are not errors, e.g. "shadcn has no Select in base-nova". */
  readonly notes: readonly string[];
  readonly readAt: string;
}

export type ReadBaseError =
  | { readonly kind: 'no-sources'; readonly message: string }
  | { readonly kind: 'not-found'; readonly message: string }
  | { readonly kind: 'network'; readonly message: string };

export type ReadBaseResult =
  | { readonly ok: true; readonly value: BaseSpec }
  | { readonly ok: false; readonly error: ReadBaseError };

export function isBaseSpec(value: unknown): value is BaseSpec {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return v.v === BASE_SPEC_VERSION && Array.isArray(v.parts) && Array.isArray(v.sources);
}
