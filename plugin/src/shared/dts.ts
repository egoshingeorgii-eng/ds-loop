// A small, forgiving reader for TypeScript declaration files (.d.ts).
// Not a TypeScript parser: it finds interfaces, type aliases, imports and
// exports with bracket counting, which is enough for component libraries'
// published types. Anything it can't read is skipped, never guessed.

export interface DtsMember {
  readonly name: string;
  readonly optional: boolean;
  /** Type text as written, e.g. `Side | undefined`. */
  readonly type: string;
  /** First paragraph of the JSDoc, "" if none. */
  readonly doc: string;
  /** `@default` / `@defaultValue` from the JSDoc, without quotes; undefined if none. */
  readonly defaultValue: string | undefined;
}

export interface DtsInterface {
  readonly name: string;
  /** Raw `extends` entries, e.g. `Omit<PopperContentProps, 'onPlaced'>`. */
  readonly heritage: readonly string[];
  readonly members: readonly DtsMember[];
  /** JSDoc right above the declaration. */
  readonly doc: string;
}

export interface DtsImport {
  readonly from: string;
  /** Name in the source module; "*" for `import * as X`, "default" for default imports. */
  readonly imported: string;
}

export interface DtsReExport {
  readonly from: string;
  /** exported name → name in `from`; `*` entry means `export * from`. */
  readonly names: ReadonlyMap<string, string>;
  /** `export * as NS from '…'` */
  readonly namespaceAs: string | undefined;
  readonly star: boolean;
}

export interface DtsModule {
  readonly imports: ReadonlyMap<string, DtsImport>;
  readonly reExports: readonly DtsReExport[];
  /** `export { A as B }` without `from`: exported name → local name. */
  readonly localExports: ReadonlyMap<string, string>;
  readonly interfaces: ReadonlyMap<string, DtsInterface>;
  /** Top-level `type X = …` → the text after `=`. */
  readonly aliases: ReadonlyMap<string, string>;
  /** `declare namespace X { type Props = Y }` → "X.Props" → "Y". */
  readonly namespaceAliases: ReadonlyMap<string, string>;
  /** `declare const X: T` / `declare function X(…): T` → declaration text after the name. */
  readonly declarations: ReadonlyMap<string, { readonly text: string; readonly doc: string }>;
}

// ---------- scanning helpers ----------

const OPEN = '{([<';
const CLOSE = '})]>';

/**
 * Index just past the bracket that closes the one at `start`. Skips strings,
 * template literals, comments and the `>` of `=>`.
 */
export function matchBracket(text: string, start: number): number {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i] as string;
    const skip = skipNonCode(text, i);
    if (skip !== i) {
      i = skip - 1;
      continue;
    }
    if (c === '=' && text[i + 1] === '>') {
      i++;
      continue;
    }
    if (OPEN.includes(c)) depth++;
    else if (CLOSE.includes(c)) {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return text.length;
}

/** If a string or comment starts at i, the index after it; else i. */
function skipNonCode(text: string, i: number): number {
  const c = text[i];
  if (c === '/' && text[i + 1] === '/') {
    const end = text.indexOf('\n', i);
    return end === -1 ? text.length : end;
  }
  if (c === '/' && text[i + 1] === '*') {
    const end = text.indexOf('*/', i + 2);
    return end === -1 ? text.length : end + 2;
  }
  if (c === '"' || c === "'" || c === '`') {
    for (let j = i + 1; j < text.length; j++) {
      if (text[j] === '\\') j++;
      else if (text[j] === c) return j + 1;
    }
    return text.length;
  }
  return i;
}

/** Splits on `sep` at bracket depth 0, outside strings and comments. */
export function splitTop(text: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const skip = skipNonCode(text, i);
    if (skip !== i) {
      i = skip - 1;
      continue;
    }
    const c = text[i] as string;
    if (c === '=' && text[i + 1] === '>') {
      i++;
      continue;
    }
    if (OPEN.includes(c)) depth++;
    else if (CLOSE.includes(c)) depth--;
    else if (depth === 0 && text.startsWith(sep, i)) {
      out.push(text.slice(from, i));
      from = i + sep.length;
      i += sep.length - 1;
    }
  }
  out.push(text.slice(from));
  return out.map((s) => s.trim()).filter((s) => s !== '');
}

/** Index of the first `ch` at depth 0 from `start`, or -1. */
function findTop(text: string, ch: string, start: number): number {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const skip = skipNonCode(text, i);
    if (skip !== i) {
      i = skip - 1;
      continue;
    }
    const c = text[i] as string;
    if (c === '=' && text[i + 1] === '>') {
      i++;
      continue;
    }
    if (depth === 0 && c === ch) return i;
    if (OPEN.includes(c)) depth++;
    else if (CLOSE.includes(c)) depth--;
  }
  return -1;
}

/** The JSDoc block that ends right before `pos` (only whitespace between). */
function docBefore(text: string, pos: number): string {
  const before = text.slice(0, pos).replace(/(export\s+|declare\s+)*$/, '');
  const trimmed = before.trimEnd();
  if (!trimmed.endsWith('*/')) return '';
  const start = trimmed.lastIndexOf('/**');
  if (start === -1) return '';
  return trimmed.slice(start);
}

/** `/** … *\/` → plain lines. */
function docLines(raw: string): string[] {
  return raw
    .replace(/^\/\*\*/, '')
    .replace(/\*\/$/, '')
    .split('\n')
    .map((l) => l.replace(/^\s*\*\s?/, '').trimEnd());
}

export function docSummary(raw: string): string {
  const lines: string[] = [];
  for (const l of docLines(raw)) {
    if (l.startsWith('@')) break;
    if (l.trim() === '') {
      if (lines.length) break;
      continue;
    }
    lines.push(l.trim());
  }
  // Markdown in docs: `code` and [text](url) → plain text.
  return lines
    .join(' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
}

function docDefault(raw: string): string | undefined {
  for (const l of docLines(raw)) {
    const m = /^@default(?:Value)?\s+(.+)$/.exec(l.trim());
    if (m?.[1] !== undefined) return unquote(m[1].trim());
  }
  return undefined;
}

export const unquote = (s: string) => s.replace(/^(['"`])(.*)\1$/, '$2');

// ---------- members ----------

/** Members of an interface body (text between the braces). */
export function parseMembers(body: string): DtsMember[] {
  const out: DtsMember[] = [];
  let i = 0;
  let pendingDoc = '';
  while (i < body.length) {
    const c = body[i] as string;
    if (/\s|;|,/.test(c)) {
      i++;
      continue;
    }
    if (body.startsWith('/**', i)) {
      const end = body.indexOf('*/', i);
      pendingDoc = body.slice(i, end === -1 ? body.length : end + 2);
      i = end === -1 ? body.length : end + 2;
      continue;
    }
    const skip = skipNonCode(body, i);
    if (skip !== i && body[i] === '/') {
      i = skip;
      continue;
    }
    // One member: up to `;` (or end) at depth 0.
    let end = findTop(body, ';', i);
    if (end === -1) end = body.length;
    const raw = body.slice(i, end).trim();
    i = end + 1;
    const doc = pendingDoc;
    pendingDoc = '';
    const m = /^(?:readonly\s+)?(['"]?)([\w$-]+)\1(\?)?\s*:\s*([\s\S]+)$/.exec(raw);
    if (m === null) continue; // method, index or call signature
    out.push({
      name: m[2] as string,
      optional: m[3] === '?',
      type: (m[4] as string).replace(/\s+/g, ' ').trim(),
      doc: doc ? docSummary(doc) : '',
      defaultValue: doc ? docDefault(doc) : undefined,
    });
  }
  return out;
}

// ---------- module ----------

function namespaceRanges(text: string): Array<[number, number, string]> {
  const out: Array<[number, number, string]> = [];
  const re = /\bnamespace\s+([\w$]+)\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(text, open);
    out.push([open, close, m[1] as string]);
    re.lastIndex = close;
  }
  return out;
}

function parseNames(list: string): Map<string, string> {
  // `A as B, type C, default as D` → exported → original
  const out = new Map<string, string>();
  for (const part of list.split(',')) {
    const p = part.replace(/^\s*type\s+/, '').trim();
    if (!p) continue;
    const m = /^([\w$]+)(?:\s+as\s+([\w$]+))?$/.exec(p);
    if (m) out.set((m[2] ?? m[1]) as string, m[1] as string);
  }
  return out;
}

export function parseDts(text: string): DtsModule {
  const imports = new Map<string, DtsImport>();
  const reExports: DtsReExport[] = [];
  const localExports = new Map<string, string>();
  const interfaces = new Map<string, DtsInterface>();
  const aliases = new Map<string, string>();
  const namespaceAliases = new Map<string, string>();
  const declarations = new Map<string, { text: string; doc: string }>();

  // Imports.
  const importRe = /\bimport\s+(type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g;
  for (const m of text.matchAll(importRe)) {
    const clause = (m[2] as string).trim();
    const from = m[3] as string;
    const ns = /^\*\s+as\s+([\w$]+)$/.exec(clause);
    if (ns) {
      imports.set(ns[1] as string, { from, imported: '*' });
      continue;
    }
    const braceStart = clause.indexOf('{');
    const def = (braceStart === -1 ? clause : clause.slice(0, braceStart)).replace(/,\s*$/, '').trim();
    if (def && /^[\w$]+$/.test(def)) imports.set(def, { from, imported: 'default' });
    if (braceStart !== -1) {
      const inner = clause.slice(braceStart + 1, clause.lastIndexOf('}'));
      for (const [local, original] of parseNames(inner)) imports.set(local, { from, imported: original });
    }
  }

  // Re-exports with `from`.
  const reRe = /\bexport\s+(?:type\s+)?(\*(?:\s+as\s+([\w$]+))?|\{([^}]*)\})\s+from\s+['"]([^'"]+)['"]/g;
  for (const m of text.matchAll(reRe)) {
    const from = m[4] as string;
    if ((m[1] as string).startsWith('*')) {
      reExports.push({ from, names: new Map(), namespaceAs: m[2], star: m[2] === undefined });
    } else {
      reExports.push({ from, names: parseNames(m[3] as string), namespaceAs: undefined, star: false });
    }
  }

  // Local export lists: `export { A as B };`
  for (const m of text.matchAll(/\bexport\s+(?:type\s+)?\{([^}]*)\}\s*;/g)) {
    for (const [exported, local] of parseNames(m[1] as string)) localExports.set(exported, local);
  }

  const nsRanges = namespaceRanges(text);
  const inNamespace = (pos: number) => nsRanges.find(([a, b]) => pos > a && pos < b);

  // Interfaces.
  for (const m of text.matchAll(/\binterface\s+([\w$]+)/g)) {
    const pos = m.index;
    const name = m[1] as string;
    const open = findTop(text, '{', pos + m[0].length);
    if (open === -1) continue;
    const header = text.slice(pos + m[0].length, open);
    const close = matchBracket(text, open);
    const ext = /^\s*(?:<[\s\S]*?>)?\s*extends\s+([\s\S]+)$/.exec(header);
    // Generic parameters may contain `extends` too; strip a leading <…> by brackets.
    let heritageText = '';
    const h = header.trim();
    if (h.startsWith('<')) {
      const after = h.slice(matchBracket(h, 0)).trim();
      if (after.startsWith('extends')) heritageText = after.slice('extends'.length);
    } else if (ext) {
      heritageText = ext[1] as string;
    }
    const ns = inNamespace(pos);
    const key = ns ? `${ns[2]}.${name}` : name;
    const prev = interfaces.get(key);
    const members = parseMembers(text.slice(open + 1, close - 1));
    const heritage = splitTop(heritageText, ',');
    interfaces.set(key, {
      name: key,
      heritage: prev ? [...prev.heritage, ...heritage] : heritage,
      members: prev ? [...prev.members, ...members] : members,
      doc: prev?.doc || docSummary(docBefore(text, pos)),
    });
  }

  // Type aliases.
  for (const m of text.matchAll(/(^|[\s;{}])type\s+([\w$]+)\s*(<)?/g)) {
    const pos = (m.index ?? 0) + (m[1] as string).length;
    const name = m[2] as string;
    let cursor = pos + m[0].length - (m[1] as string).length;
    if (m[3] === '<') cursor = matchBracket(text, cursor - 1);
    const rest = text.slice(cursor);
    const eq = /^\s*=/.exec(rest);
    if (!eq) continue;
    const start = cursor + eq[0].length;
    let end = findTop(text, ';', start);
    const ns = inNamespace(pos);
    if (end === -1 || (ns && end > ns[1])) end = ns ? ns[1] - 1 : text.length;
    const value = text.slice(start, end).replace(/\s+/g, ' ').trim();
    if (ns) namespaceAliases.set(`${ns[2]}.${name}`, value);
    else aliases.set(name, value);
  }

  // Component declarations.
  for (const m of text.matchAll(/\b(?:declare|export\s+default)\s+(?:const|function)\s+([\w$]+)/g)) {
    if (inNamespace(m.index)) continue;
    const name = m[1] as string;
    const start = m.index + m[0].length;
    let end = findTop(text, ';', start);
    if (end === -1) end = text.length;
    declarations.set(name, {
      text: text.slice(start, end).replace(/\s+/g, ' ').trim(),
      doc: docSummary(docBefore(text, m.index)),
    });
  }

  return { imports, reExports, localExports, interfaces, aliases, namespaceAliases, declarations };
}

/** `'a' | "b" | undefined` → ['a','b']; undefined when it's not only string literals. */
export function literalUnion(type: string): string[] | undefined {
  const parts = splitTop(type.replace(/^\(|\)$/g, ''), '|').filter(
    (p) => p !== 'undefined' && p !== 'null'
  );
  if (parts.length === 0) return undefined;
  const values: string[] = [];
  for (const p of parts) {
    const m = /^(['"])(.*)\1$/.exec(p);
    if (!m) return undefined;
    values.push(m[2] as string);
  }
  return values;
}
