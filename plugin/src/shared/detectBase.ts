import { SHADCN_EXTRAS } from './catalog.ts';
import { BASE_LABELS, type BaseId, type PackageRef } from './contract.ts';

export interface Detection {
  readonly base: BaseId;
  readonly baseLabel: string;
  /** The base's own packages found in the dependencies. */
  readonly packages: readonly PackageRef[];
  /** Third-party UI libraries shadcn wraps (`sonner`, …), found in the dependencies. */
  readonly extras: readonly PackageRef[];
  /** Plain sentence for the person; "" when there is nothing to add. */
  readonly note: string;
  /** Package name, so the person can see which file was read. */
  readonly packageName: string;
}

export type DetectError =
  | { readonly kind: 'not-json'; readonly message: string }
  | { readonly kind: 'no-dependencies'; readonly message: string };

export type DetectResult =
  | { readonly ok: true; readonly value: Detection }
  | { readonly ok: false; readonly error: DetectError };

type Deps = Record<string, string>;

function collectDeps(pkg: Record<string, unknown>): Deps {
  const out: Deps = {};
  for (const field of [
    'peerDependencies',
    'devDependencies',
    'dependencies',
  ] as const) {
    const section = pkg[field];
    if (typeof section !== 'object' || section === null) continue;
    for (const [name, version] of Object.entries(section)) {
      if (typeof version === 'string') out[name] = version;
    }
  }
  return out;
}

const pick = (deps: Deps, test: (name: string) => boolean): PackageRef[] =>
  Object.keys(deps)
    .filter(test)
    .sort()
    .map((name) => ({ name, version: deps[name] ?? '' }));

const isBaseUi = (n: string) =>
  n === '@base-ui/react' || n === '@base-ui-components/react';
const isRadix = (n: string) => n === 'radix-ui' || n.startsWith('@radix-ui/react-');
const isReactAria = (n: string) =>
  n === 'react-aria-components' ||
  n === 'react-aria' ||
  n.startsWith('@react-aria/');
const isMui = (n: string) => n === '@mui/material' || n === '@mui/base';

function hasShadcnSigns(deps: Deps): boolean {
  if ('shadcn' in deps) return true;
  return 'class-variance-authority' in deps && 'tailwind-merge' in deps;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Reads a package.json text and decides what the product's components are built on. */
export function detectBase(packageJsonText: string): DetectResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(packageJsonText);
  } catch {
    return {
      ok: false,
      error: {
        kind: 'not-json',
        message: 'This file is not valid JSON. Is it a package.json?',
      },
    };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      error: { kind: 'not-json', message: 'This file is not a package.json.' },
    };
  }
  const pkg = parsed as Record<string, unknown>;
  const deps = collectDeps(pkg);
  const packageName = typeof pkg.name === 'string' ? pkg.name : '';

  if (Object.keys(deps).length === 0) {
    return {
      ok: false,
      error: {
        kind: 'no-dependencies',
        message:
          'No dependencies in this file. In a monorepo, use the package.json of the component library.',
      },
    };
  }

  const baseUi = pick(deps, isBaseUi);
  const radix = pick(deps, isRadix);
  const aria = pick(deps, isReactAria);
  const mui = pick(deps, isMui);
  const shadcn = hasShadcnSigns(deps);
  const extras = pick(deps, (n) => (SHADCN_EXTRAS as readonly string[]).includes(n));

  const result = (
    base: BaseId,
    packages: PackageRef[],
    note = ''
  ): DetectResult => ({
    ok: true,
    value: { base, baseLabel: BASE_LABELS[base], packages, extras, note, packageName },
  });

  if (baseUi.length > 0) {
    const note =
      radix.length > 0
        ? `Also uses ${plural(radix.length, 'Radix package')} — mixed; Base UI chosen.`
        : '';
    return result(shadcn ? 'shadcn-baseui' : 'baseui', baseUi, note);
  }
  if (radix.length > 0) {
    return result(shadcn ? 'shadcn-radix' : 'radix', radix);
  }
  if (aria.length > 0) return result('react-aria', aria);
  if (mui.length > 0) return result('mui', mui);

  return {
    ok: true,
    value: {
      base: 'other',
      baseLabel: BASE_LABELS.other,
      packages: [],
      extras,
      note: 'No known component library in the dependencies — pick one or type its name.',
      packageName,
    },
  };
}

/**
 * Turns a public GitHub link into a raw file URL.
 * Accepts: a blob link to a package.json, a repo or folder (tree) link
 * (package.json is appended), or a raw.githubusercontent.com link as is.
 */
export function toRawGithubUrl(input: string): string | undefined {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;

  if (url.hostname === 'raw.githubusercontent.com') {
    return `https://raw.githubusercontent.com${url.pathname}`;
  }
  if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') {
    return undefined;
  }

  const parts = url.pathname.split('/').filter(Boolean);
  const [owner, repo, mode, ref, ...rest] = parts;
  if (owner === undefined || repo === undefined) return undefined;
  const cleanRepo = repo.replace(/\.git$/, '');
  const base = `https://raw.githubusercontent.com/${owner}/${cleanRepo}`;

  if (mode === undefined) return `${base}/HEAD/package.json`;
  if ((mode === 'blob' || mode === 'tree') && ref !== undefined) {
    const path = rest.join('/');
    if (mode === 'blob') return path ? `${base}/${ref}/${path}` : undefined;
    return `${base}/${ref}/${path ? `${path}/` : ''}package.json`;
  }
  return undefined;
}
