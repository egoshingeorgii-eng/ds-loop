// Reads the base library for one component type from open sources:
// npm type definitions via jsDelivr, plus the shadcn registry for shadcn bases.
// Network and storage are injected, so tests replay saved real files.
import {
  BASE_SPEC_VERSION,
  isBaseSpec,
  type BaseSpec,
  type PartSpec,
  type PropKind,
  type PropSpec,
  type ReadBaseResult,
  type SourceRef,
  type WrapperSpec,
} from './baseSpec.ts';
import {
  BASEUI_PACKAGES,
  baseUiDirs,
  findPackage,
  hasPrimitive,
  libraryOf,
  muiParts,
  pascal,
  racParts,
  radixPackage,
  shadcnItem,
  shadcnStyle,
  shadcnThirdParty,
} from './catalog.ts';
import type { ThirdParty } from './catalog.ts';
import type { PackageRef, ProjectProfile } from './contract.ts';
import { literalUnion, parseDts, parseMembers, splitTop, type DtsMember, type DtsModule } from './dts.ts';
import { parseShadcnItem } from './shadcn.ts';

export type FetchResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly status: number }; // status 0 = network failure

export type FetchText = (url: string) => Promise<FetchResult>;

export interface Cache {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

export interface ReadBaseOptions {
  readonly fetchText: FetchText;
  readonly cache?: Cache;
  readonly now?: () => Date;
}

export const CDN = 'https://cdn.jsdelivr.net/npm';
export const RESOLVE_API = 'https://data.jsdelivr.com/v1/packages/npm';
export const SHADCN_REGISTRY = 'https://ui.shadcn.com/r/styles';

const CACHE_PREFIX = 'ds_loop:base:v1:';
const RESOLVE_TTL_MS = 24 * 60 * 60 * 1000;
/** Upper bound on files read for one type, so a strange package can't run away. */
const FETCH_BUDGET = 80;

class NotFound extends Error {}
class NetworkFailure extends Error {}

// ---------- public ----------

export async function readBase(
  profile: ProjectProfile,
  type: string,
  options: ReadBaseOptions
): Promise<ReadBaseResult> {
  const library = libraryOf(profile.base);
  if (library === undefined) {
    return {
      ok: false,
      error: {
        kind: 'no-sources',
        message: `No open sources for “${profile.baseLabel}”. The plan prompt names the library, and the agent reads it in the repo.`,
      },
    };
  }
  const reader = new Reader(options);
  const style = shadcnStyle(profile.base);
  try {
    const third = shadcnThirdParty(profile.base, type, profile.packages, profile.extras);
    if (third !== undefined && style !== undefined) {
      return { ok: true, value: await reader.thirdParty(profile, type, style, third, options) };
    }
    if (!hasPrimitive(library, type)) {
      if (style !== undefined) {
        return { ok: true, value: await reader.wrapperOnly(profile, type, style, library, options) };
      }
      return {
        ok: false,
        error: {
          kind: 'not-found',
          message: `${profile.baseLabel} has no ${type} primitive — it is plain HTML, so there are no base parts to read.`,
        },
      };
    }
    const pkg = await reader.choosePackage(profile, type, library);
    if (pkg === undefined) {
      return {
        ok: false,
        error: {
          kind: 'not-found',
          message: `Radix has no ${type} primitive — shadcn builds it on plain HTML, so there are no base parts to read.`,
        },
      };
    }
    const version = await reader.resolveVersion(pkg.name, pkg.version);
    const cacheKey = `${CACHE_PREFIX}spec:${profile.base}:${pkg.name}@${version}:${type.toLowerCase()}`;
    const cached = await options.cache?.get(cacheKey);
    if (isBaseSpec(cached)) return { ok: true, value: cached };

    const parts =
      library === 'baseui'
        ? await reader.namespaceParts(pkg.name, version, baseUiDirs(type).map((d) => `${d}/index.d.ts`), type)
        : library === 'radix'
          ? await reader.namespaceParts(pkg.name, version, ['dist/index.d.ts'], type)
          : library === 'react-aria'
            ? await reader.namedParts(pkg.name, version, racParts(type))
            : await reader.muiParts(pkg.name, version, muiParts(type));

    if (parts.length === 0) throw new NotFound();

    const notes: string[] = [...reader.notes];
    let wrapper: WrapperSpec | undefined;
    if (style !== undefined) {
      wrapper = await reader.shadcn(style, type);
      if (wrapper === undefined) notes.push(`shadcn has no ${type} in the ${style} style — only the base parts below.`);
    }

    const spec: BaseSpec = {
      v: BASE_SPEC_VERSION,
      base: profile.base,
      baseLabel: profile.baseLabel,
      type,
      package: { name: pkg.name, range: pkg.version, version },
      parts,
      wrapper,
      sources: reader.sources(),
      notes,
      readAt: (options.now?.() ?? new Date()).toISOString(),
    };
    await options.cache?.set(cacheKey, spec);
    return { ok: true, value: spec };
  } catch (e) {
    if (e instanceof NetworkFailure) {
      return {
        ok: false,
        error: { kind: 'network', message: `Couldn’t reach ${e.message}. Check the connection and try again.` },
      };
    }
    if (e instanceof NotFound) {
      const where = reader.chosen ? `${reader.chosen.name} ${reader.chosen.version}` : profile.baseLabel;
      return { ok: false, error: { kind: 'not-found', message: `Couldn’t find ${type} in ${where}.` } };
    }
    throw e;
  }
}

// ---------- design props ----------

const SKIP_NAMES = new Set([
  'children', 'className', 'style', 'render', 'ref', 'key', 'id', 'slot', 'asChild', 'handle', 'payload',
  'container', 'forceMount', 'triggerId', 'anchor', 'collisionBoundary', 'collisionPadding', 'collisionAvoidance',
  'positionMethod', 'trackAnchor', 'name', 'form', 'value', 'items', 'dir', 'lang', 'hidden', 'tabIndex',
  'translate', 'inert', 'nonce', 'isEntering', 'isExiting', 'keepMounted', 'nativeButton', 'actionsRef',
  'focusableWhenDisabled', 'boundaryElement', 'scrollRef', 'shouldUpdatePosition', 'maxHeight', 'hideWhenDetached',
  'avoidCollisions', 'arrowPadding', 'sticky', 'updatePositionStrategy', 'disableAnchorTracking', 'finalFocus',
  'initialFocus', 'modal', 'shouldFlip', 'shouldCloseOnInteractOutside', 'isKeyboardDismissDisabled',
  'containerPadding', 'arrowBoundaryOffset', 'textValue', 'autoFocus', 'excludeFromTabOrder', 'type', 'href',
  'target', 'rel', 'download', 'ping', 'referrerPolicy', 'routerOptions', 'hrefLang', 'formAction', 'formEncType',
  'formMethod', 'formNoValidate', 'formTarget', 'preventFocusOnPress', 'validationBehavior', 'autoComplete',
  'inputMode', 'enterKeyHint', 'pattern', 'spellCheck', 'onAction', 'selectedKey', 'selectedKeys',
  'disabledKeys', 'validate', 'expandedKeys', 'dependencies', 'layout',
]);

const isDesignName = (n: string) =>
  !SKIP_NAMES.has(n) &&
  !/^on[A-Z]/.test(n) &&
  !/Ref$/.test(n) &&
  !/^(aria|data)-/.test(n) &&
  !/^default[A-Z]/.test(n) &&
  !/^(UNSTABLE|UNSAFE|unstable)_/.test(n);

const STRING_PROPS = new Set(['placeholder', 'label', 'description', 'orientation']);

const KIND_ORDER: Record<PropKind, number> = { enum: 0, number: 1, boolean: 2, string: 3 };

// ---------- reader ----------

interface PkgInfo {
  readonly name: string;
  readonly version: string;
  readonly json: Record<string, unknown>;
}

interface Located {
  readonly url: string;
  readonly mod: DtsModule;
  readonly name: string;
}

interface Collected {
  readonly member: DtsMember;
  readonly url: string;
}

class Reader {
  readonly notes: string[] = [];
  chosen: { name: string; version: string } | undefined;
  private readonly texts = new Map<string, Promise<string | undefined>>();
  private readonly modules = new Map<string, DtsModule | undefined>();
  private readonly pkgs = new Map<string, Promise<PkgInfo>>();
  private readonly used = new Map<string, SourceRef>();
  private fetches = 0;

  private readonly options: ReadBaseOptions;

  constructor(options: ReadBaseOptions) {
    this.options = options;
  }

  sources(): SourceRef[] {
    return [...this.used.values()];
  }

  private use(url: string, kind: SourceRef['kind']) {
    if (this.used.has(url)) return;
    const label =
      kind === 'registry'
        ? url.replace(`${SHADCN_REGISTRY}/`, 'shadcn ')
        : url.replace(/^https:\/\/cdn\.jsdelivr\.net\/npm\/((?:@[^/]+\/)?[^@/]+)@[^/]+\//, '$1/');
    this.used.set(url, { url, label, kind });
  }

  // ----- network -----

  /** Text at url; undefined on 404; throws NetworkFailure otherwise. */
  private text(url: string): Promise<string | undefined> {
    let p = this.texts.get(url);
    if (p === undefined) {
      if (++this.fetches > FETCH_BUDGET) return Promise.resolve(undefined);
      p = this.options.fetchText(url).then((r) => {
        if (r.ok) return r.text;
        if (r.status === 404 || r.status === 403) return undefined;
        throw new NetworkFailure(new URL(url).host);
      });
      this.texts.set(url, p);
    }
    return p;
  }

  private async module(url: string): Promise<DtsModule | undefined> {
    if (this.modules.has(url)) return this.modules.get(url);
    const text = await this.text(url);
    const mod = text === undefined ? undefined : parseDts(text);
    this.modules.set(url, mod);
    return mod;
  }

  // ----- packages and versions -----

  async choosePackage(
    profile: ProjectProfile,
    type: string,
    library: NonNullable<ReturnType<typeof libraryOf>>
  ): Promise<PackageRef | undefined> {
    const declared = (name: string): PackageRef => findPackage(profile.packages, name) ?? { name, version: '' };
    switch (library) {
      case 'baseui': {
        const found = BASEUI_PACKAGES.map((n) => findPackage(profile.packages, n)).find((p) => p !== undefined);
        return found ?? declared(BASEUI_PACKAGES[0]);
      }
      case 'react-aria':
        return declared('react-aria-components');
      case 'mui':
        return declared('@mui/material');
      case 'radix': {
        const name = radixPackage(type);
        if (name === undefined) return undefined;
        const own = findPackage(profile.packages, name);
        if (own) return own;
        // The `radix-ui` umbrella pins each primitive in its dependencies.
        const umbrella = findPackage(profile.packages, 'radix-ui');
        if (umbrella) {
          const v = await this.resolveVersion('radix-ui', umbrella.version);
          const info = await this.pkg('radix-ui', v);
          const range = depRange(info.json, name);
          if (range) {
            this.notes.push(`Read through radix-ui ${v}, which pins ${name} ${range}.`);
            return { name, version: range };
          }
        }
        return { name, version: '' };
      }
    }
  }

  /** Version range → exact version, via jsDelivr's data API (cached for a day). */
  async resolveVersion(name: string, range: string): Promise<string> {
    const clean = cleanRange(range);
    if (/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(clean)) return clean;
    const key = `${CACHE_PREFIX}resolve:${name}@${clean}`;
    const now = (this.options.now?.() ?? new Date()).getTime();
    const cached = (await this.options.cache?.get(key)) as { version?: unknown; at?: unknown } | undefined;
    if (cached && typeof cached.version === 'string' && typeof cached.at === 'number' && now - cached.at < RESOLVE_TTL_MS) {
      return cached.version;
    }
    const url = `${RESOLVE_API}/${name}/resolved?specifier=${encodeURIComponent(clean)}`;
    const text = await this.text(url);
    const version = text === undefined ? undefined : (JSON.parse(text) as { version?: unknown }).version;
    if (typeof version !== 'string') {
      this.chosen = { name, version: range || 'latest' };
      throw new NotFound();
    }
    await this.options.cache?.set(key, { version, at: now });
    return version;
  }

  private pkg(name: string, version: string): Promise<PkgInfo> {
    const key = `${name}@${version}`;
    let p = this.pkgs.get(key);
    if (p === undefined) {
      p = this.text(`${CDN}/${key}/package.json`).then((t) => {
        if (t === undefined) throw new NotFound();
        return { name, version, json: JSON.parse(t) as Record<string, unknown> };
      });
      this.pkgs.set(key, p);
    }
    return p;
  }

  // ----- parts: namespace style (Base UI, Radix) -----

  async namespaceParts(name: string, version: string, entries: readonly string[], type: string): Promise<PartSpec[]> {
    this.chosen = { name, version };
    const parts: PartSpec[] = [];
    for (const entry of entries) {
      const url = `${CDN}/${name}@${version}/${entry}`;
      const mod = await this.module(url);
      if (mod === undefined) continue;
      this.use(url, 'types');
      // Base UI: `export * as Tooltip from "./index.parts.js"`.
      const nsExport = mod.reExports.find((r) => r.namespaceAs !== undefined && /parts/.test(r.from));
      if (nsExport?.namespaceAs) {
        const partsUrl = resolveRelative(url, nsExport.from);
        const partsMod = await this.module(partsUrl);
        if (partsMod === undefined) continue;
        this.use(partsUrl, 'types');
        for (const re of partsMod.reExports) {
          for (const [exported, original] of re.names) {
            if (!/^[A-Z]/.test(exported)) continue;
            const fileUrl = resolveRelative(partsUrl, re.from);
            const part = await this.part(`${nsExport.namespaceAs}.${exported}`, fileUrl, original);
            if (part) parts.push(part);
          }
        }
        continue;
      }
      // Radix: each part has a long and a short export in one file, written as
      // `export { TooltipContent as Content }`, `declare const Content: typeof
      // TooltipContent`, or two declarations with the same type.
      const shortTarget = (exported: string): string | undefined => {
        const local = mod.localExports.get(exported) ?? exported;
        if (local !== exported) return local;
        const text = mod.declarations.get(local)?.text ?? '';
        const typeOf = /^:\s*typeof\s+([\w$]+)$/.exec(text);
        if (typeOf) return typeOf[1];
        const twins = [...mod.declarations]
          .filter(([n, d]) => n !== local && n.length > local.length && d.text === text)
          .map(([n]) => n);
        return twins.find((n) => n.endsWith(local)) ?? twins[0];
      };
      const aliased = [...mod.localExports.keys()]
        .filter((e) => /^[A-Z]/.test(e) && !e.endsWith('Props'))
        .map((e) => [e, shortTarget(e)] as const)
        .filter((pair): pair is readonly [string, string] => pair[1] !== undefined);
      if (aliased.length > 0) {
        const order = [...mod.declarations.keys()];
        aliased.sort((a, b) => order.indexOf(a[1]) - order.indexOf(b[1]));
        const ns = shortTarget('Root') ?? pascal(type);
        for (const [exported, local] of aliased) {
          const part = await this.part(`${ns}.${exported}`, url, local);
          if (part) parts.push(part);
        }
        continue;
      }
      // Single component (Base UI Button, Input): every exported component with props.
      for (const name of await this.exportedComponents(url, mod)) {
        const part = await this.part(name, url, name);
        if (part) parts.push(part);
      }
    }
    return parts;
  }

  /** Names exported (directly or via `export *`) that are declared as components. */
  private async exportedComponents(url: string, mod: DtsModule, depth = 0): Promise<string[]> {
    const out = [...mod.declarations.keys()].filter((n) => /^[A-Z]/.test(n));
    if (depth > 2) return out;
    for (const re of mod.reExports) {
      if (re.star) {
        const target = resolveRelative(url, re.from);
        const m = await this.module(target);
        if (m) out.push(...(await this.exportedComponents(target, m, depth + 1)));
      } else {
        for (const exported of re.names.keys()) if (/^[A-Z]/.test(exported) && !exported.endsWith('Props')) out.push(exported);
      }
    }
    return [...new Set(out)];
  }

  // ----- parts: named components (React Aria) -----

  async namedParts(name: string, version: string, names: readonly string[]): Promise<PartSpec[]> {
    this.chosen = { name, version };
    const info = await this.pkg(name, version);
    const entry = typesEntry(info.json, '.');
    if (entry === undefined) throw new NotFound();
    const url = `${CDN}/${name}@${version}/${entry}`;
    const parts: PartSpec[] = [];
    let missing = 0;
    for (const n of names) {
      const loc = await this.findExport(url, n, 0);
      if (loc === undefined) {
        missing++;
        continue;
      }
      const part = await this.part(n, loc.url, loc.name);
      if (part) parts.push(part);
    }
    if (missing === names.length) throw new NotFound();
    return parts;
  }

  // ----- parts: MUI (one folder per component) -----

  async muiParts(name: string, version: string, names: readonly string[]): Promise<PartSpec[]> {
    this.chosen = { name, version };
    const parts: PartSpec[] = [];
    for (const n of names) {
      const url = `${CDN}/${name}@${version}/${n}/${n}.d.ts`;
      const mod = await this.module(url);
      if (mod === undefined) continue;
      const part = await this.part(n, url, n);
      if (part) parts.push(part);
    }
    return parts;
  }

  // ----- one part -----

  private async part(displayName: string, url: string, local: string): Promise<PartSpec | undefined> {
    const loc = await this.findExport(url, local, 0);
    if (loc === undefined) return undefined;
    const propsType = this.propsTypeOf(loc.mod, loc.name);
    if (propsType === undefined) return undefined;
    this.use(loc.url, 'types');
    const collected = new Map<string, Collected>();
    await this.collect(loc.url, loc.mod, propsType, collected, 0);
    const props: PropSpec[] = [];
    for (const { member, url: memberUrl } of collected.values()) {
      if (!isDesignName(member.name)) continue;
      const mod = await this.module(memberUrl);
      if (mod === undefined) continue;
      const shape = await this.valueShape(memberUrl, mod, member.type, 0);
      if (shape === undefined) continue;
      if (shape.kind === 'string' && !STRING_PROPS.has(member.name)) continue;
      this.use(memberUrl, 'types');
      props.push({
        name: member.name,
        kind: shape.kind,
        values: shape.values,
        defaultValue: member.defaultValue ?? '',
        description: member.doc,
      });
    }
    props.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
    const decl = loc.mod.declarations.get(loc.name);
    return { name: displayName, description: decl?.doc ?? '', props, source: loc.url };
  }

  /** The props type of a component: `XProps`, `X.Props`, or what its declaration names. */
  private propsTypeOf(mod: DtsModule, local: string): string | undefined {
    const decl = mod.declarations.get(local);
    const fromDecl = decl ? /\b([\w$]+(?:\.[\w$]+)?Props)\b/.exec(decl.text)?.[1] : undefined;
    // React Aria's TooltipTrigger takes TooltipTriggerComponentProps; its
    // TooltipTriggerProps is an imported state type. So the declaration wins.
    if (fromDecl !== undefined && fromDecl !== 'Props') return fromDecl;
    if (mod.interfaces.has(`${local}Props`) || mod.aliases.has(`${local}Props`)) return `${local}Props`;
    if (mod.namespaceAliases.has(`${local}.Props`)) return `${local}.Props`;
    return undefined;
  }

  // ----- symbol lookup -----

  /** Where `name`, as exported from the module at url, is declared. */
  private async findExport(url: string, name: string, depth: number): Promise<Located | undefined> {
    if (depth > 6) return undefined;
    const mod = await this.module(url);
    if (mod === undefined) return undefined;
    const local = mod.localExports.get(name) ?? name;
    if (mod.declarations.has(local) || mod.interfaces.has(local) || mod.aliases.has(local)) {
      return { url, mod, name: local };
    }
    const imp = mod.imports.get(local);
    if (imp && imp.imported !== '*') {
      const target = await this.resolveSpecifier(url, imp.from);
      if (target) return this.findExport(target, imp.imported === 'default' ? 'default' : imp.imported, depth + 1);
    }
    for (const re of mod.reExports) {
      const original = re.names.get(name);
      if (original !== undefined) {
        const target = await this.resolveSpecifier(url, re.from);
        if (target) return this.findExport(target, original, depth + 1);
      }
    }
    for (const re of mod.reExports) {
      if (!re.star) continue;
      const target = await this.resolveSpecifier(url, re.from);
      if (!target) continue;
      const found = await this.findExport(target, name, depth + 1);
      if (found) return found;
    }
    return undefined;
  }

  /** A type name as seen from a module: local, namespace alias, or imported. */
  private async lookupType(url: string, mod: DtsModule, name: string): Promise<Located | undefined> {
    if (mod.interfaces.has(name) || mod.aliases.has(name)) return { url, mod, name };
    const nsAlias = mod.namespaceAliases.get(name);
    if (nsAlias !== undefined) return { url, mod, name };
    const dot = name.indexOf('.');
    if (dot !== -1) {
      const head = name.slice(0, dot);
      const tail = name.slice(dot + 1);
      const imp = mod.imports.get(head);
      if (imp?.imported === '*') {
        const target = await this.resolveSpecifier(url, imp.from);
        return target ? this.findExport(target, tail, 0) : undefined;
      }
      return undefined;
    }
    const imp = mod.imports.get(name);
    if (imp && imp.imported !== '*') {
      const target = await this.resolveSpecifier(url, imp.from);
      return target ? this.findExport(target, imp.imported, 0) : undefined;
    }
    return undefined;
  }

  // ----- props collection -----

  private async collect(
    url: string,
    mod: DtsModule,
    typeText: string,
    out: Map<string, Collected>,
    depth: number,
    only?: ReadonlySet<string>,
    omit?: ReadonlySet<string>
  ): Promise<void> {
    if (depth > 8) return;
    let t = typeText.trim();
    while (t.startsWith('(') && t.endsWith(')')) t = t.slice(1, -1).trim();
    const parts = splitTop(t, '&');
    if (parts.length > 1) {
      for (const p of parts) await this.collect(url, mod, p, out, depth + 1, only, omit);
      return;
    }
    if (t.startsWith('{')) {
      for (const m of parseMembers(t.slice(1, -1))) add(out, m, url, only, omit);
      return;
    }
    const g = /^([\w$.]+)\s*(?:<([\s\S]*)>)?$/.exec(t);
    if (g === null) return;
    const head = g[1] as string;
    const args = g[2] !== undefined ? splitTop(g[2], ',') : [];
    const bare = head.replace(/^React\./, '');
    if (bare === 'Omit' && args[0]) {
      const keys = new Set(literalUnion(args[1] ?? '') ?? []);
      const merged = new Set([...(omit ?? []), ...keys]);
      return this.collect(url, mod, args[0], out, depth + 1, only, merged);
    }
    if (bare === 'Pick' && args[0]) {
      const keys = new Set(literalUnion(args[1] ?? '') ?? []);
      const narrowed = only ? new Set([...keys].filter((k) => only.has(k))) : keys;
      return this.collect(url, mod, args[0], out, depth + 1, narrowed, omit);
    }
    if (['Partial', 'Readonly', 'Required', 'NonNullable'].includes(bare) && args[0]) {
      return this.collect(url, mod, args[0], out, depth + 1, only, omit);
    }
    if (/^ComponentProps(WithoutRef|WithRef)?$/.test(bare) && args[0]) {
      const m = /^typeof\s+([\w$.]+)$/.exec(args[0].trim());
      if (!m) return;
      const ref = m[1] as string;
      const last = ref.split('.').pop() ?? '';
      if (/^[a-z]/.test(last)) return; // DOM element (Primitive.button)
      const comp = ref.includes('.')
        ? await this.lookupType(url, mod, ref)
        : await this.findExport(url, ref, 0);
      if (!comp) return;
      const pt = this.propsTypeOf(comp.mod, comp.name);
      if (pt) await this.collect(comp.url, comp.mod, pt, out, depth + 1, only, omit);
      return;
    }
    if (isNoise(head)) return;
    const loc = await this.lookupType(url, mod, head);
    if (!loc) return;
    const nsAlias = loc.mod.namespaceAliases.get(loc.name);
    if (nsAlias !== undefined) return this.collect(loc.url, loc.mod, nsAlias, out, depth + 1, only, omit);
    const iface = loc.mod.interfaces.get(loc.name);
    if (iface) {
      for (const m of iface.members) add(out, m, loc.url, only, omit);
      for (const h of iface.heritage) await this.collect(loc.url, loc.mod, h, out, depth + 1, only, omit);
      return;
    }
    const alias = loc.mod.aliases.get(loc.name);
    if (alias !== undefined) await this.collect(loc.url, loc.mod, alias, out, depth + 1, only, omit);
  }

  /** What values a prop takes, if it's something a designer can set. */
  private async valueShape(
    url: string,
    mod: DtsModule,
    typeText: string,
    depth: number
  ): Promise<{ kind: PropKind; values: string[] } | undefined> {
    if (depth > 4) return undefined;
    const parts = splitTop(typeText.replace(/^\((.*)\)$/, '$1'), '|').filter(
      (p) => p !== 'undefined' && p !== 'null'
    );
    const values: string[] = [];
    const kinds = new Set<'boolean' | 'number' | 'string' | 'function' | 'other'>();
    for (const p of parts) {
      const lit = /^(['"])(.*)\1$/.exec(p);
      if (lit) {
        values.push(lit[2] as string);
        continue;
      }
      if (p === 'boolean' || p === 'true' || p === 'false') kinds.add('boolean');
      else if (p === 'number' || /^\d+$/.test(p)) kinds.add('number');
      else if (p === 'string') kinds.add('string');
      else if (isFunctionType(p)) kinds.add('function');
      else {
        const inner = await this.resolveNamedType(url, mod, p, depth);
        if (inner === undefined) kinds.add('other');
        else if (inner.kind === 'enum') values.push(...inner.values);
        else kinds.add(inner.kind);
      }
    }
    kinds.delete('function'); // `number | OffsetFunction` is still a number for design
    const unique = [...new Set(values)];
    if (kinds.has('other')) return undefined;
    if (kinds.size === 0) return unique.length ? { kind: 'enum', values: unique } : undefined;
    if (unique.length > 0) return kinds.size === 1 && kinds.has('string') ? { kind: 'enum', values: unique } : undefined;
    if (kinds.size > 1) return undefined; // e.g. Key = string | number
    const [only] = kinds as Set<PropKind>;
    return only ? { kind: only, values: [] } : undefined;
  }

  /** `Side`, `PopperProps['placement']`, `(typeof SIDE_OPTIONS)[number]` → their values. */
  private async resolveNamedType(
    url: string,
    mod: DtsModule,
    text: string,
    depth: number
  ): Promise<{ kind: PropKind | 'function'; values: string[] } | undefined> {
    const tuple = /^\(?typeof\s+([\w$]+)\)?\[number\]$/.exec(text);
    if (tuple) {
      const decl = mod.declarations.get(tuple[1] as string)?.text ?? '';
      const inner = /\[([^\]]*)\]/.exec(decl)?.[1];
      const values = inner === undefined ? undefined : literalUnion(inner.split(',').join('|'));
      return values ? { kind: 'enum', values } : undefined;
    }
    const indexed = /^([\w$.]+)\[['"]([\w$]+)['"]\]$/.exec(text);
    if (indexed) {
      const out = new Map<string, Collected>();
      await this.collect(url, mod, indexed[1] as string, out, 0, new Set([indexed[2] as string]));
      const hit = out.values().next().value;
      if (hit === undefined) return undefined;
      const hitMod = await this.module(hit.url);
      return hitMod ? this.valueShape(hit.url, hitMod, hit.member.type, depth + 1) : undefined;
    }
    if (!/^[\w$.]+$/.test(text)) return undefined;
    const loc = await this.lookupType(url, mod, text);
    const alias = loc?.mod.aliases.get(loc.name);
    if (loc === undefined || alias === undefined) return undefined;
    if (isFunctionType(alias)) return { kind: 'function', values: [] };
    return this.valueShape(loc.url, loc.mod, alias, depth + 1);
  }

  // ----- module specifiers -----

  /** URL of the .d.ts a specifier points at, from the module at `fromUrl`. */
  private async resolveSpecifier(fromUrl: string, spec: string): Promise<string | undefined> {
    if (spec.startsWith('.')) return this.relativeDts(fromUrl, spec);
    const m = /^((?:@[^/]+\/)?[^/]+)(?:\/(.+))?$/.exec(spec);
    if (!m) return undefined;
    const name = m[1] as string;
    if (isSkippedPackage(name)) return undefined;
    const owner = packageOfUrl(fromUrl);
    if (!owner) return undefined;
    let version = owner.name === name ? owner.version : undefined;
    if (version === undefined) {
      const info = await this.pkg(owner.name, owner.version);
      const range = depRange(info.json, name);
      if (range === undefined) return undefined;
      version = await this.resolveVersion(name, range).catch((e: unknown) => {
        if (e instanceof NotFound) return undefined;
        throw e;
      });
      if (version === undefined) return undefined;
    }
    const info = await this.pkg(name, version);
    const sub = m[2] ? `./${m[2]}` : '.';
    const entry = typesEntry(info.json, sub);
    if (entry !== undefined) return `${CDN}/${name}@${version}/${entry}`;
    if (m[2]) return this.relativeDts(`${CDN}/${name}@${version}/`, `./${m[2]}`);
    return `${CDN}/${name}@${version}/index.d.ts`;
  }

  /** `./root/TooltipRoot.js` → …/root/TooltipRoot.d.ts (or /index.d.ts when it's a folder). */
  private async relativeDts(fromUrl: string, spec: string): Promise<string | undefined> {
    const direct = resolveRelative(fromUrl, spec);
    if (/\.d\.[mc]?ts$/.test(direct)) return direct;
    const candidate = `${direct}.d.ts`;
    if ((await this.text(candidate)) !== undefined) return candidate;
    const index = `${direct}/index.d.ts`;
    if ((await this.text(index)) !== undefined) return index;
    return undefined;
  }

  // ----- shadcn files that are not built on the base -----

  /** Toast on shadcn: the shadcn file wraps `sonner`; its components are read from that package. */
  async thirdParty(
    profile: ProjectProfile,
    type: string,
    style: string,
    third: ThirdParty,
    options: ReadBaseOptions
  ): Promise<BaseSpec> {
    const declared = findPackage([...profile.packages, ...(profile.extras ?? [])], third.package);
    const range = declared?.version ?? '';
    const version = await this.resolveVersion(third.package, range);
    const parts = await this.namedParts(third.package, version, third.parts);
    const wrapper = await this.shadcn(style, third.item);
    const notes = [third.note, ...this.notes];
    if (declared === undefined) {
      notes.push(
        `${third.package} isn’t in this file’s profile, so the latest was read. Built on → Change → read package.json again to pin the version.`
      );
    }
    if (wrapper === undefined) notes.push(`shadcn has no ${third.item} in the ${style} style.`);
    return {
      v: BASE_SPEC_VERSION,
      base: profile.base,
      baseLabel: profile.baseLabel,
      type,
      package: { name: third.package, range, version },
      parts,
      wrapper,
      sources: this.sources(),
      notes,
      readAt: (options.now?.() ?? new Date()).toISOString(),
    };
  }

  /** Alert, Card, Badge on shadcn: no base primitive, only the shadcn file. */
  async wrapperOnly(
    profile: ProjectProfile,
    type: string,
    style: string,
    library: NonNullable<ReturnType<typeof libraryOf>>,
    options: ReadBaseOptions
  ): Promise<BaseSpec> {
    const main = library === 'baseui' ? BASEUI_PACKAGES[0] : 'radix-ui';
    const pkg = findPackage(profile.packages, main) ??
      (library === 'baseui' ? BASEUI_PACKAGES.map((n) => findPackage(profile.packages, n)).find((p) => p !== undefined) : undefined) ?? {
        name: main,
        version: '',
      };
    const version = await this.resolveVersion(pkg.name, pkg.version);
    const wrapper = await this.shadcn(style, type);
    if (wrapper === undefined) {
      this.chosen = { name: `shadcn ${style}`, version: '' };
      throw new NotFound();
    }
    const lib = library === 'baseui' ? 'Base UI' : 'Radix';
    return {
      v: BASE_SPEC_VERSION,
      base: profile.base,
      baseLabel: profile.baseLabel,
      type,
      package: { name: pkg.name, range: pkg.version, version },
      parts: [],
      wrapper,
      sources: this.sources(),
      notes: [`${lib} has no ${type} part — shadcn builds it on plain HTML. The shadcn file below is the starting point.`, ...this.notes],
      readAt: (options.now?.() ?? new Date()).toISOString(),
    };
  }

  // ----- shadcn -----

  async shadcn(style: string, type: string): Promise<WrapperSpec | undefined> {
    const url = `${SHADCN_REGISTRY}/${style}/${shadcnItem(type)}.json`;
    const text = await this.text(url);
    if (text === undefined) return undefined;
    const parsed = parseShadcnItem(text);
    if (parsed === undefined) return undefined;
    this.use(url, 'registry');
    return { style, url, parts: parsed };
  }
}

// ---------- helpers ----------

function add(
  out: Map<string, Collected>,
  m: DtsMember,
  url: string,
  only: ReadonlySet<string> | undefined,
  omit: ReadonlySet<string> | undefined
) {
  if (only && !only.has(m.name)) return;
  if (omit?.has(m.name)) return;
  // The most specific declaration wins: first one seen (own members come before heritage).
  if (!out.has(m.name)) out.set(m.name, { member: m, url });
}

const NOISE = /^(React\.|JSX\.)|^(BaseUIComponentProps|NativeButtonProps|GlobalDOMAttributes|DOMProps|AriaLabelingProps|RenderProps|StyleRenderProps|StyleProps|SlotProps|HTMLAttributes|[A-Z]\w*HTMLAttributes|DOMAttributes|PrimitivePropsWithRef|RefAttributes|ClassAttributes|SxProps|Theme|InternalStandardProps|OverridableStringUnion)$/;
const isNoise = (name: string) => NOISE.test(name);

const isFunctionType = (t: string) => !t.startsWith('{') && t.includes('=>');

const isSkippedPackage = (name: string) =>
  name === 'react' || name === 'react-dom' || name.startsWith('@types/') || name === 'csstype';

/** `^1.4.1`, `~1.4`, `workspace:^1.4.1`, `npm:@x/y@1` → specifier jsDelivr understands. */
function cleanRange(range: string): string {
  let r = range.trim();
  if (r === '' || r === '*' || r.startsWith('workspace:') || r.startsWith('catalog:') || r.startsWith('link:') || r.startsWith('file:')) {
    const rest = r.replace(/^(workspace|catalog|link|file):/, '');
    r = /\d/.test(rest) ? rest : 'latest';
  }
  if (r.startsWith('npm:')) r = r.slice(r.lastIndexOf('@') + 1);
  return r === '' ? 'latest' : r;
}

function depRange(json: Record<string, unknown>, name: string): string | undefined {
  for (const field of ['dependencies', 'peerDependencies', 'devDependencies']) {
    const section = json[field];
    if (typeof section === 'object' && section !== null) {
      const v = (section as Record<string, unknown>)[name];
      if (typeof v === 'string') return v;
    }
  }
  return undefined;
}

/** The `types` file for an `exports` subpath ("." for the root), relative to the package root. */
function typesEntry(json: Record<string, unknown>, sub: string): string | undefined {
  const exp = json.exports;
  const pick = (v: unknown): string | undefined => {
    if (typeof v === 'string') return v.endsWith('.d.ts') || v.endsWith('.d.mts') ? v : undefined;
    if (typeof v !== 'object' || v === null) return undefined;
    const o = v as Record<string, unknown>;
    if (typeof o.types === 'string') return o.types;
    for (const k of ['import', 'require', 'default', 'node']) {
      const found = pick(o[k]);
      if (found) return found;
    }
    return undefined;
  };
  if (typeof exp === 'object' && exp !== null && !Array.isArray(exp)) {
    const o = exp as Record<string, unknown>;
    const found = pick(o[sub]) ?? (sub === '.' ? pick(o) : undefined);
    if (found) return found.replace(/^\.\//, '');
    // Wildcard subpaths, e.g. "./*": { types: "./dist/*.d.ts" }
    for (const [key, v] of Object.entries(o)) {
      if (!key.includes('*')) continue;
      const [pre, post] = key.split('*') as [string, string];
      if (sub.startsWith(pre) && sub.endsWith(post)) {
        const middle = sub.slice(pre.length, sub.length - post.length);
        const t = pick(v);
        if (t) return t.replace('*', middle).replace(/^\.\//, '');
      }
    }
  }
  if (sub === '.') {
    const t = json.types ?? json.typings;
    if (typeof t === 'string') return t.replace(/^\.\//, '');
  }
  return undefined;
}

function resolveRelative(fromUrl: string, spec: string): string {
  const url = new URL(spec, fromUrl).toString();
  return url.replace(/\.js$/, '.d.ts').replace(/\.mjs$/, '.d.mts').replace(/\.cjs$/, '.d.cts');
}

function packageOfUrl(url: string): { name: string; version: string } | undefined {
  const m = /^https:\/\/cdn\.jsdelivr\.net\/npm\/((?:@[^/]+\/)?[^@/]+)@([^/]+)\//.exec(url);
  return m ? { name: m[1] as string, version: m[2] as string } : undefined;
}

// Re-exported for tests.
export { cleanRange, typesEntry };

