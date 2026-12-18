// "Prompt: plan" and "Prompt: code" (CONTRACT §5): the text the designer copies to their agent.
// Pure: everything it needs comes in as arguments, so it is snapshot-tested.
import type { BaseSpec, SourceRef } from './baseSpec.ts';
import { outputName, type RebuildMode, type Product } from './rebuild.ts';
import { kebab, pascal } from './catalog.ts';
import { lookOf, targetOf, type ProjectProfile, type RequestRecord } from './contract.ts';
import { integrationsLine } from './integrations.ts';
import { componentsPathOf, pickedPackages } from './profile.ts';
import { CDN, RESOLVE_API } from './readBase.ts';
import type { RowLine } from './draft.ts';

/** Where the agent skill lives: this repo's fixed folder, so any product repo can reach it. */
export const SKILL_PATH = '~/Documents/GitHub/ds-loop/skill/SKILL.md';

export type PropertyKind = 'variant' | 'text' | 'boolean' | 'instance';

/** A component property of the designer's component, name without the `#12:3` suffix. */
export interface PropertySummary {
  readonly name: string;
  readonly kind: PropertyKind;
  /** Variant options; empty for other kinds. */
  readonly values: readonly string[];
}

export interface SourceComponent {
  readonly nodeId: string;
  readonly name: string;
  readonly pageName: string;
  readonly shape: 'set' | 'single';
  readonly variantCount: number;
  readonly properties: readonly PropertySummary[];
}

export interface PlanPromptInput {
  readonly mode?: Exclude<RebuildMode, 'update'>;
  readonly product?: Product;
  readonly profile: ProjectProfile;
  readonly type: string;
  readonly source: SourceComponent;
  /** Undefined → "File: —" (the UI asks for the link before it lets you copy). */
  readonly fileKey: string | undefined;
  /** Undefined when the base has no open sources (e.g. "Other"). */
  readonly spec: BaseSpec | undefined;
  readonly request: RequestRecord;
}

// ---------- links ----------

/** File key from any Figma file link (design, file, proto, board), or a bare key. */
export function parseFileKey(text: string): string | undefined {
  const t = text.trim();
  const m = /figma\.com\/(?:design|file|proto|board|slides)\/([0-9a-zA-Z]{10,128})/.exec(t);
  if (m?.[1]) return m[1];
  return /^[0-9a-zA-Z]{22,128}$/.test(t) ? t : undefined;
}

export const fileUrl = (fileKey: string) => `https://www.figma.com/design/${fileKey}`;

/** `1:26` → `…?node-id=1-26` (the form Figma's own links and the Figma MCP use). */
export const nodeUrl = (fileKey: string, nodeId: string) =>
  `${fileUrl(fileKey)}?node-id=${nodeId.replace(/:/g, '-')}`;

// ---------- sources ----------

/** `https://data.jsdelivr.com/v1/packages/npm/<name>@<version>?structure=flat` — every file of that version. */
export const fileListUrl = (name: string, version: string) =>
  `${RESOLVE_API}/${name}@${version}?structure=flat`;

/**
 * Starting points only, all at the version the plugin read: the shadcn file,
 * the component's entry file in the main package, and the package's file list.
 * Deeper files (a part's own .d.ts, shared helpers like
 * `internals/useAnchorPositioning.d.ts`, which is `utils/…` in 1.4.1) are left
 * out: their paths move between versions, so the agent finds them from the
 * entry's imports at the lockfile version.
 */
export function promptSources(spec: BaseSpec): readonly SourceRef[] {
  const { name, version } = spec.package;
  const own = `${CDN}/${name}@${version}/`;
  const urls = new Set(spec.sources.map((s) => s.url));
  const registry = spec.sources.filter((s) => s.kind === 'registry');
  const first = spec.sources.find((s) => s.kind === 'types' && s.url.startsWith(own));
  const out: SourceRef[] = [...registry];
  if (first !== undefined) {
    // Base UI's `<dir>/index.d.ts` only re-exports `index.parts.d.ts`.
    const parts = first.url.replace(/\/index\.d\.ts$/, '/index.parts.d.ts');
    out.push(parts !== first.url && urls.has(parts) ? (spec.sources.find((s) => s.url === parts) ?? first) : first);
  }
  out.push({ url: fileListUrl(name, version), label: `${name}@${version} file list`, kind: 'package' });
  return out;
}

// ---------- text pieces ----------

/** The prompt's "components live in …" when neither the setup nor a package.json link gave a folder. */
export const COMPONENTS_NOT_SET = 'not set — find the UI library in the repo (under libs/ or packages/, with components.json) and say which';

const dash = (s: string | undefined) => (s === undefined || s.trim() === '' ? '—' : s);

function propertyText(p: PropertySummary): string {
  if (p.kind === 'variant') return `${p.name} (variant: ${p.values.join(' / ')})`;
  return `${p.name} (${p.kind === 'instance' ? 'instance swap' : p.kind})`;
}

/** The profile's packages; a base picked by hand (or saved before that fix) names its main package. */
function packagesOf(profile: ProjectProfile) {
  return profile.packages.length > 0 ? profile.packages : pickedPackages(profile.base);
}

function versionLines(profile: ProjectProfile, spec: BaseSpec | undefined): string[] {
  const main = spec?.package ?? packagesOf(profile).map((p) => ({ name: p.name, range: p.version, version: '' }))[0];
  if (main === undefined) {
    return ['Version: take the base library and its exact version from the repo (package.json and the lockfile).'];
  }
  const resolve = 'Resolve the exact version from the repo\'s lockfile and read every source at that version.';
  const declared =
    main.range === ''
      ? `Version: no version is declared for ${main.name} (base picked by hand). ${resolve}`
      : `Version: the project declares ${main.name} ${main.range}. ${resolve}`;
  if (spec === undefined || main.version === '') return [declared];
  const read = spec.package;
  const why =
    read.range === ''
      ? 'the latest'
      : read.range === read.version
        ? 'the declared version'
        : `the newest matching ${read.range}`;
  return [
    declared,
    `  The links below are for ${read.version} (${why}). If the lockfile has another version, open that version's file list ` +
      `and take paths from it — files move between versions, so don't just swap the version into a link.`,
  ];
}

function referenceLines(fileKey: string | undefined, request: RequestRecord): string[] {
  if (request.references.length === 0) return ['—'];
  return request.references.map((r) => {
    const where = fileKey ? nodeUrl(fileKey, r.nodeId) : `node ${r.nodeId}`;
    const only = r.takeOnly.trim() === '' ? '' : ` — take only ${r.takeOnly.trim()}`;
    return `- ${where} "${r.name}"${only}`;
  });
}

/**
 * The plan prompt's "Look:" line (CONTRACT §4a `request.look`): the
 * designer's choice in the plugin, so the agent doesn't infer it from "What I want".
 */
export function planLookLine(request: RequestRecord, sourceName: string): string {
  return lookOf(request) === 'designer'
    ? `Look: the designer's — keep "${sourceName}" as drawn (spacing, radius, colours, type); the code changes to match.`
    : `Look: the code's — keep our repo's current look (the base's if the repo has none); the designer's values only where "What I want" asks.`;
}

/** The code prompt's "Look:" line: what the choice means for the classes. */
export function codeLookLine(request: RequestRecord): string {
  return lookOf(request) === 'designer'
    ? `Look: the designer's — the v2 carries the designer's look; the "styling" rows change our component's classes to match.`
    : `Look: the code's — keep our component's current classes; change only what the "styling" rows ask.`;
}

/**
 * The plan prompt's "Result:" line (CONTRACT §4a `request.target`): what the
 * code run will produce, so the plan lists the API changes and call sites
 * only when the existing component is the one that changes.
 */
export function planResultLine(request: RequestRecord, type: string): string {
  return targetOf(request) === 'existing'
    ? `Result: update the existing one — our current ${type} changes in place and keeps its public API. On the board: the file it changes, its call sites (census), every API change as "kept" or "breaking — needs the designer's OK".`
    : `Result: a new v2 next to it — ${nextExport(type)} beside our current ${type}; its callers stay as they are.`;
}

/** The code prompt's "Result:" line: where the code goes and what must not change. */
export function codeResultLine(request: RequestRecord, type: string): string {
  return targetOf(request) === 'existing'
    ? `Result: update the existing one — change our current ${type} in place on branch ds/${kebab(type)}-update; keep its exports and props except the breaks the designer OK'd on the plan board; check every caller.`
    : `Result: a new v2 next to it — ${nextExport(type)} beside our current ${type}; leave the old one and its callers alone.`;
}

// ---------- the prompt ----------

function nextExport(type: string) {
  const name = pascal(type);
  return /V\d+$/.test(name) ? name.replace(/\d+$/, n => String(Number(n) + 1)) : name + 'V2';
}

const EXACT = /^\d+\.\d+\.\d+(-[\w.]+)?$/;

/**
 * The spec as the profile says now. The spec may have been read before the
 * profile changed (package.json read later, or the agent wrote `extras`):
 * a package the profile declares — in `packages` or `extras` — takes the
 * declared range; an exact declared version moves the links to it; the
 * "isn't in this file's profile" note goes.
 */
export function alignSpec(spec: BaseSpec, profile: ProjectProfile): BaseSpec {
  const { name, range, version } = spec.package;
  const declared = [...profile.packages, ...(profile.extras ?? [])].find((p) => p.name === name);
  if (declared === undefined || declared.version === '' || declared.version === range) return spec;
  const exact = declared.version.replace(/^=/, '');
  const move = EXACT.test(exact) && exact !== version;
  const at = (url: string) => (move ? url.split(`${name}@${version}`).join(`${name}@${exact}`) : url);
  return {
    ...spec,
    package: { name, range: declared.version, version: move ? exact : version },
    sources: spec.sources.map((x) => ({ ...x, url: at(x.url) })),
    notes: spec.notes.filter((n) => !n.includes('isn’t in this file’s profile')),
  };
}

export function buildPlanPrompt(input: PlanPromptInput): string {
  const { profile, type, source, fileKey, request } = input;
  const spec = input.spec === undefined ? undefined : alignSpec(input.spec, profile);
  const packages = [...packagesOf(profile), ...(profile.extras ?? [])]
    .map((p) => (p.version === '' ? p.name : `${p.name} ${p.version}`))
    .join(', ');
  const components = componentsPathOf(profile) || COMPONENTS_NOT_SET;
  const shape =
    source.shape === 'set'
      ? `Component set, ${source.variantCount} variant${source.variantCount === 1 ? '' : 's'}`
      : 'Single component';
  const props = source.properties.length > 0 ? source.properties.map(propertyText).join(', ') : 'none';
  const mode = input.mode ?? 'draft';
  const v2 = outputName(source.name, mode);
  if (input.product && (type !== input.product.type || targetOf(request) !== 'existing'))
    throw Error('The plan must use the audited product component.');
  const sources = spec === undefined ? [] : promptSources(spec);

  const lines = [
    '[ds-loop v1 · plan]',
    `Rebuild the designer's ${type} as "${v2}" in Figma and put a plan board next to it.`,
    `Read and follow \`${SKILL_PATH}\`.`,
    '',
    `File: ${fileKey ? fileUrl(fileKey) : '—'}`,
    `The designer's component: "${source.name}" (node ${source.nodeId}) on page "${source.pageName}"`,
    `  Link: ${fileKey ? nodeUrl(fileKey, source.nodeId) : '—'}`,
    `  ${shape}; properties: ${props}`,
    `Base: ${profile.baseLabel} (${dash(packages)}); components live in ${components}`,
    ...versionLines(profile, spec),
    "Base sources (starting points; list the version's real files before reading):",
    ...(sources.length > 0
      ? sources.map((s) => `- ${s.url}`)
      : ['- — (the plugin found no open sources; read the library in the repo)']),
    ...(spec?.notes ?? []).map((n) => `Note: ${n}`),
    '',
    'Figma mode: ' + (mode === 'draft'
      ? 'Create a draft. Start from the original layout and preserve unaffected layers. Refresh only a matching draft.'
      : 'Rebuild from scratch. Construct a fresh component from the verified product API and base primitives. Do not clone the original or overwrite a draft.'),
    'Product component: ' + type + (input.product ? ' at ' + input.product.ref : ' (confirm in the repository before building)'),
    'Verify the exact export and callers first. A library primitive or similar component is never a replacement. Stop on ambiguity or conflict. Leave unrelated drafts and boards intact.',
    'Before / After: put matching original and result instances side by side on the board for changed variants. Label concrete visual changes and list behavior-only changes separately. Report when nothing visual changed.',
    planLookLine(request, source.name),
    planResultLine(request, type),
    integrationsLine(profile),
    '',
    'What I want:',
    request.text.trim() === '' ? '—' : request.text.trim(),
    '',
    'References:',
    ...referenceLines(fileKey, request),
    '',
    'Do:',
    `1. Read the base (parts, props) at the lockfile version, and our repo's current ${type}${
      componentsPathOf(profile) === '' ? ' (find where components live; its look).' : ` in ${components} (its look).`
    }`,
    `2. Build "${v2}" in free space inside the designer's section: structure from the base,`,
    lookOf(request) === 'designer'
      ? `   look from the designer's component as drawn, bound to this file's variables (a "styling" row wherever it differs from the repo's),`
      : `   look from the repo's component as this file's variables (the designer's look only where "What I want" asks for it),`,
    '   the designer\'s extras kept and marked. The v2 is a new node beside the designer\'s component, never that component',
    '   itself (its id differs from the source\'s); only refresh a separate result matching the source ID, product, mode and output name.',
    '3. Write shared plugin data (namespace "ds_loop"): "draft" and "mapping" on the v2, "board" on the plan board.',
    '4. Plan board next to it: what changed and why, open questions, what\'s in the code (where our component is used,',
    '   hand-made ones and what they do that the design lacks).',
    "5. Do not touch the designer's component or any other node.",
    'Reply with links to the v2 and the board, a short list of changes, and the questions.',
  ];
  return lines.join('\n') + '\n';
}

// ---------- Prompt: plan, new from the base ----------

/** Where a component built from scratch goes: the page, and the section or frame selected on it. */
export interface PlaceTarget {
  readonly pageId: string;
  readonly pageName: string;
  readonly container: { readonly nodeId: string; readonly name: string; readonly nodeType: string } | undefined;
}

export interface NewPlanPromptInput {
  readonly profile: ProjectProfile;
  readonly type: string;
  readonly target: PlaceTarget;
  readonly fileKey: string | undefined;
  readonly spec: BaseSpec | undefined;
  readonly request: RequestRecord;
}

/** "Date picker" → "Date picker"; "toast" → "Toast": the new component's name. */
export const newComponentName = (type: string) => {
  const t = type.trim();
  return t === '' ? t : (t[0] as string).toUpperCase() + t.slice(1);
};

/**
 * `[ds-loop v1 · plan]` with no designer component (CONTRACT §5, "new from
 * the base"): build `<Type>` from the base with the repo's look, on the given
 * page / section, and a plan board next to it.
 */
export function buildNewPlanPrompt(input: NewPlanPromptInput): string {
  const { profile, type, target, fileKey, request } = input;
  const spec = input.spec === undefined ? undefined : alignSpec(input.spec, profile);
  const packages = [...packagesOf(profile), ...(profile.extras ?? [])]
    .map((p) => (p.version === '' ? p.name : `${p.name} ${p.version}`))
    .join(', ');
  const components = componentsPathOf(profile) || COMPONENTS_NOT_SET;
  const name = newComponentName(type);
  const sources = spec === undefined ? [] : promptSources(spec);
  const c = target.container;
  const where = c
    ? `page "${target.pageName}" (node ${target.pageId}), inside ${c.nodeType === 'SECTION' ? 'section' : 'frame'} "${c.name}" (node ${c.nodeId})`
    : `page "${target.pageName}" (node ${target.pageId})`;
  const linkNode = c?.nodeId ?? target.pageId;
  const place = c ? `inside "${c.name}"` : `on page "${target.pageName}"`;

  const lines = [
    '[ds-loop v1 · plan]',
    `Build a new ${type} as "${name}" in Figma from the base, with our repo's look, and put a plan board next to it.`,
    `Read and follow \`${SKILL_PATH}\`.`,
    '',
    `File: ${fileKey ? fileUrl(fileKey) : '—'}`,
    `The designer's component: none — a new ${type} from the base`,
    `Place it: ${where}`,
    `  Link: ${fileKey ? nodeUrl(fileKey, linkNode) : '—'}`,
    `Base: ${profile.baseLabel} (${dash(packages)}); components live in ${components}`,
    ...versionLines(profile, spec),
    "Base sources (starting points; list the version's real files before reading):",
    ...(sources.length > 0
      ? sources.map((x) => `- ${x.url}`)
      : ['- — (the plugin found no open sources; read the library in the repo)']),
    ...(spec?.notes ?? []).map((n) => `Note: ${n}`),
    '',
    integrationsLine(profile),
    '',
    'What I want:',
    request.text.trim() === '' ? '—' : request.text.trim(),
    '',
    'References:',
    ...referenceLines(fileKey, request),
    '',
    'Do:',
    `1. Read the base (parts, props) at the lockfile version, and our repo's current ${type}${
      componentsPathOf(profile) === '' ? ' if there is one (find where components live; its look).' : ` in ${components} if there is one (its look).`
    }`,
    `2. Build "${name}" in free space ${place}: structure from the base, look from the repo's component as this file's`,
    '   variables (the base\'s look where the repo has none; "What I want" first). A component set when the base has variants.',
    `3. Write shared plugin data (namespace "ds_loop"): "type" and "draft" (sourceNodeId "" — no designer component) and`,
    `   "mapping" on "${name}", "board" on the plan board.`,
    '4. Plan board next to it: what was built and why, open questions, what\'s in the code (where our component is used,',
    '   hand-made ones and what they do that the design lacks).',
    '5. Do not change any other node.',
    `Reply with links to "${name}" and the board, a short list of what's in it, and the questions.`,
  ];
  return lines.join('\n') + '\n';
}

// ---------- Prompt: code ----------

export interface CodePromptInput {
  readonly product?: Product;
  readonly profile: ProjectProfile;
  readonly type: string;
  /** The designer's component. */
  readonly source: { readonly nodeId: string; readonly name: string };
  readonly fileKey: string | undefined;
  /** The v2 the agent built (CONTRACT §3); `shape` etc. read from the node, undefined when it couldn't be. */
  readonly v2: {
    readonly nodeId: string;
    readonly name: string;
    readonly resolvedVersion?: string;
    readonly summary?: V2Summary;
  };
  /** The plan board; undefined when it is not on the page. */
  readonly board: { readonly nodeId: string; readonly name: string } | undefined;
  /** The v2's mapping table as people read it; undefined when the agent has not written it. */
  readonly rows: readonly RowLine[] | undefined;
  /** The latest "What I want" + references. */
  readonly request: RequestRecord;
  /** Lines from `layoutRules` (layout.ts); empty → "—". */
  readonly layout: readonly string[];
}

/** The v2's shape as the main thread reads it, for the "Component set, N variants; properties: …" line. */
export interface V2Summary {
  readonly shape: 'set' | 'single';
  readonly variantCount: number;
  readonly properties: readonly PropertySummary[];
}

/** "Component set, 30 variants; properties: Side (variant: Top / Bottom), Text (text)". */
export function shapeLine(s: V2Summary): string {
  const shape =
    s.shape === 'set' ? `Component set, ${s.variantCount} variant${s.variantCount === 1 ? '' : 's'}` : 'Single component';
  const props = s.properties.length > 0 ? s.properties.map(propertyText).join(', ') : 'none';
  return `${shape}; properties: ${props}`;
}

/** `- Panel/Header/Close → IconButton · extension — top right of the header` */
export function mappingLine(r: RowLine): string {
  return `- ${r.figma} → ${r.code} · ${r.source}${r.note === '' ? '' : ` — ${r.note}`}`;
}

function nodeLines(label: string, node: { nodeId: string; name: string } | undefined, fileKey: string | undefined): string[] {
  if (node === undefined) return [`${label}: —`];
  return [`${label}: "${node.name}" (node ${node.nodeId})`, `  Link: ${fileKey ? nodeUrl(fileKey, node.nodeId) : '—'}`];
}

export function buildCodePrompt(input: CodePromptInput): string {
  const { profile, type, source, fileKey, v2, board, rows, request, layout } = input;
  if (input.product && (type !== input.product.type || targetOf(request) !== 'existing'))
    throw Error('The draft must use the audited product component.');
  const packages = packagesOf(profile)
    .map((p) => (p.version === '' ? `${p.name} (no range declared)` : `${p.name} ${p.version}`))
    .join(', ');
  const components = componentsPathOf(profile) || COMPONENTS_NOT_SET;
  const inWhere = componentsPathOf(profile) === '' ? "in the repo's components folder (find it)" : `in ${components}`;
  const main = packagesOf(profile)[0];
  const version =
    v2.resolvedVersion !== undefined && v2.resolvedVersion.trim() !== ''
      ? `Version: the v2 was built from ${main?.name ?? 'the base'} ${v2.resolvedVersion.trim()} (the lockfile version). Write the code against the version in the lockfile.`
      : "Version: take the base's exact version from the repo's lockfile.";

  const lines = [
    '[ds-loop v1 · code]',
    `Write the designer's ${type} in code from "${v2.name}", on ${profile.baseLabel}, ${inWhere}.`,
    `Read and follow \`${SKILL_PATH}\`.`,
    '',
    `File: ${fileKey ? fileUrl(fileKey) : '—'}`,
    ...nodeLines("The designer's component", source, fileKey),
    ...nodeLines('v2', v2, fileKey),
    `  ${v2.summary === undefined ? '—' : shapeLine(v2.summary)}`,
    ...nodeLines('Plan board', board, fileKey),
    `Base: ${profile.baseLabel} (profile.base "${profile.base}"); packages: ${dash(packages)}; components live in ${components}`,
    version,
    '',
    'Mapping table on the v2 (Figma → code · source — note):',
    ...(rows === undefined || rows.length === 0 ? ['—'] : rows.map(mappingLine)),
    '',
    ...(input.product ? ['Verified product target: ' + input.product.ref + '. Recheck the export and stop if it differs from the plan.'] : []),
    codeLookLine(request),
    codeResultLine(request, type),
    integrationsLine(profile),
    '',
    'What I want (latest):',
    request.text.trim() === '' ? '—' : request.text.trim(),
    '',
    'References:',
    ...referenceLines(fileKey, request),
    '',
    "Layout rules from the v2's auto layout (layer paths as in the table):",
    ...(layout.length === 0 ? ['—'] : layout),
    '',
    'Do:',
    "1. Folder and branch per the skill's step 2: the pipeline's one folder, a branch per component (never main).",
    "2. Read the v2 and the plan board in Figma. Where the board's answered questions and the table disagree, ask.",
    `3. Write the ${type} ${inWhere}: base parts as they are, "extension" rows composed on top of the base (no fork),`,
    '   "styling" rows as classes. Follow the layout rules — they decide wrapping, hugging, gaps and padding.',
    '4. Behaviour and keyboard per WAI-ARIA APG.',
    '5. A Storybook page with an "In context" section: 5 real places in the product where it is used.',
    '6. Figma and Storybook screenshots side by side.',
    "7. Do not change the designer's component.",
    'Reply with one short report: files changed, the Storybook page, the screenshots, open questions.',
  ];
  return lines.join('\n') + '\n';
}
