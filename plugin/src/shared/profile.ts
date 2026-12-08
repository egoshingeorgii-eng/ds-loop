// Builds the saved project profile from the setup screen's answers.
import {
  BASE_LABELS,
  CONTRACT_VERSION,
  type BaseId,
  type DecidedHow,
  type PackageRef,
  type ProjectProfile,
} from './contract.ts';
import { toRawGithubUrl, type Detection } from './detectBase.ts';

/** The package whose parts the plugin reads for each base ("other" has none). */
export const BASE_MAIN_PACKAGE: Record<BaseId, string | undefined> = {
  'shadcn-baseui': '@base-ui/react',
  baseui: '@base-ui/react',
  'shadcn-radix': 'radix-ui',
  radix: 'radix-ui',
  'react-aria': 'react-aria-components',
  mui: '@mui/material',
  other: undefined,
};

/**
 * Packages for a base picked by hand: its main package with no version
 * (version "" = not declared; the agent takes it from the repo's lockfile).
 */
export function pickedPackages(base: BaseId): readonly PackageRef[] {
  const name = BASE_MAIN_PACKAGE[base];
  return name === undefined ? [] : [{ name, version: '' }];
}

export interface ProfileAnswers {
  readonly choice: BaseId;
  readonly otherText: string;
  readonly componentsPath: string;
  /** What a package.json or GitHub link said, if one was read. */
  readonly detection: (Detection & { readonly how: DecidedHow; readonly source: string }) | undefined;
}

export function buildProfile(a: ProfileAnswers, now: Date = new Date()): ProjectProfile {
  // A detection counts only while the choice still matches it.
  const d = a.detection !== undefined && a.detection.base === a.choice ? a.detection : undefined;
  return {
    v: CONTRACT_VERSION,
    base: a.choice,
    baseLabel: a.choice === 'other' ? a.otherText.trim() : BASE_LABELS[a.choice],
    packages: d !== undefined && d.packages.length > 0 ? d.packages : pickedPackages(a.choice),
    ...(d !== undefined ? { extras: d.extras } : {}),
    componentsPath: a.componentsPath.trim() || (d !== undefined ? componentsFolderFrom(d.source) : ''),
    decidedBy: d !== undefined ? { how: d.how, source: d.source, note: d.note } : { how: 'picked', source: '', note: '' },
    updatedAt: now.toISOString(),
  };
}

/** "shadcn + Base UI · @base-ui/react ^1.4.1, sonner 2.0.7" — what a read file was found to say. */
export function detectionSummary(d: Detection): string {
  const pkgs = [...d.packages, ...d.extras].map((p) => (p.version === '' ? p.name : `${p.name} ${p.version}`));
  const shown = pkgs.slice(0, 3).join(', ') + (pkgs.length > 3 ? ` +${pkgs.length - 3}` : '');
  return shown === '' ? d.baseLabel : `${d.baseLabel} · ${shown}`;
}

/**
 * The folder a GitHub link to the library's package.json points at:
 * `…/blob/main/packages/ui/package.json` or `…/tree/main/packages/ui` → `packages/ui`.
 * The repo root, an uploaded or pasted file (no path) → "".
 */
export function componentsFolderFrom(source: string): string {
  const raw = toRawGithubUrl(source);
  if (raw === undefined) return '';
  const parts = new URL(raw).pathname.split('/').filter(Boolean);
  // owner / repo / ref / …path / package.json
  const path = parts.slice(3, -1);
  return parts[parts.length - 1] === 'package.json' ? path.join('/') : '';
}

/** Where components live: what the designer typed, else the folder of the package.json link read. */
export function componentsPathOf(p: ProjectProfile): string {
  return p.componentsPath.trim() || componentsFolderFrom(p.decidedBy.source);
}
