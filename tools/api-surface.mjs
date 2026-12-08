#!/usr/bin/env node
// DS Loop — the public API of a component file, for "Result: update the
// existing one" (skill/plan.md step 9a, skill/code.md "Update the existing one").
//
//   node tools/api-surface.mjs surface --file <path> [--file …] [--repo <root>] [--ref <git ref>]
//     What callers can use: every export, its kind, the props of each component
//     (members, the types it extends, destructured defaults) and its ref type.
//     Without --ref the working tree is read.
//   node tools/api-surface.mjs diff --file <path> [--file …] --ref <git ref> [--to <git ref>]
//       [--repo <root>] [--allow <Export|Export.prop> …] [--json]
//     The surface at --ref against the working tree (or --to): every change, as
//     `break` (removed or renamed export or prop, changed prop type, a prop that
//     became required, changed ref or base props type) or `note` (added export,
//     added optional prop, changed default). `--allow X` approves every break
//     under export X; `--allow X.prop` one prop. Exit 1 when a break is not
//     approved, 2 on bad input.
//
// It parses with the TypeScript compiler from the product repo (or ds-loop's
// own plugin/node_modules); no type checking — that is the repo's tsc's job.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The TypeScript compiler: the product repo's first, else ds-loop's plugin devDependency. */
export function loadTs(repo = process.cwd(), file = '') {
  const tries = [path.join(repo, 'package.json'), file && path.join(path.dirname(path.resolve(repo, file)), 'x.js'), path.join(HERE, '../plugin/package.json')];
  for (const t of tries.filter(Boolean)) {
    try {
      return createRequire(t)('typescript');
    } catch {
      // next
    }
  }
  throw new Error('typescript not found: install the product repo, or run npm ci in ds-loop/plugin');
}

const squash = (s) => s.replace(/\s+/g, ' ').replace(/\s*([<>(){}\[\],;:|&=?])\s*/g, '$1').trim();

// ---------- surface ----------

/**
 * The public API of one source file.
 * @returns {{ exports: Record<string, Entry> }} where Entry is
 *   { kind, props?: { members, extends, defaults, rest }, ref?, type?, members?, from? }
 */
export function surfaceOf(source, fileName = 'component.tsx', ts = loadTs()) {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const text = (n) => (n ? squash(n.getText(sf)) : '');
  const isExported = (n) => (ts.getCombinedModifierFlags(n) & ts.ModifierFlags.Export) !== 0;
  const isDefault = (n) => (ts.getCombinedModifierFlags(n) & ts.ModifierFlags.Default) !== 0;

  // Local declarations by name, exported or not (`function X` … `export { X }`).
  const local = new Map();
  for (const st of sf.statements) {
    if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st) || ts.isEnumDeclaration(st)) && st.name) {
      local.set(st.name.text, st);
    } else if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) local.set(d.name.text, d);
    }
  }

  const membersOf = (node, seen = new Set()) => {
    const out = {};
    const add = (m) => {
      if (!m.name) return;
      const name = ts.isIdentifier(m.name) || ts.isStringLiteral(m.name) ? m.name.text : text(m.name);
      const type = ts.isMethodSignature(m) ? `(${m.parameters.map(text).join(',')})=>${text(m.type) || 'void'}` : text(m.type) || 'any';
      out[name] = { optional: Boolean(m.questionToken), type };
    };
    if (ts.isInterfaceDeclaration(node)) {
      for (const m of node.members) add(m);
      for (const h of node.heritageClauses ?? []) for (const t of h.types) Object.assign(out, expand(t, seen).members);
    } else if (ts.isTypeLiteralNode(node)) {
      for (const m of node.members) add(m);
    }
    return out;
  };

  /** A props type → members we can see, and the types it extends that we can't open. */
  const expand = (typeNode, seen = new Set()) => {
    const res = { members: {}, extends: [] };
    if (!typeNode) return res;
    if (ts.isParenthesizedTypeNode(typeNode)) return expand(typeNode.type, seen);
    if (ts.isIntersectionTypeNode(typeNode)) {
      for (const t of typeNode.types) {
        const r = expand(t, seen);
        Object.assign(res.members, r.members);
        res.extends.push(...r.extends);
      }
      return res;
    }
    if (ts.isTypeLiteralNode(typeNode)) {
      res.members = membersOf(typeNode, seen);
      return res;
    }
    const refName = ts.isTypeReferenceNode(typeNode) || ts.isExpressionWithTypeArguments(typeNode) ? text(typeNode.typeName ?? typeNode.expression) : '';
    const decl = refName && !typeNode.typeArguments?.length ? local.get(refName) : undefined;
    if (decl && !seen.has(refName) && (ts.isInterfaceDeclaration(decl) || ts.isTypeAliasDeclaration(decl))) {
      seen.add(refName);
      if (ts.isInterfaceDeclaration(decl)) return { members: membersOf(decl, seen), extends: [] };
      return expand(decl.type, seen);
    }
    res.extends.push(text(typeNode));
    return res;
  };

  const propsOfFn = (fn, propsType) => {
    const p = fn?.parameters?.[0];
    const typeNode = propsType ?? p?.type;
    const { members, extends: ext } = expand(typeNode);
    const defaults = {};
    let rest = false;
    if (p && ts.isObjectBindingPattern(p.name)) {
      for (const el of p.name.elements) {
        if (el.dotDotDotToken) rest = true;
        else if (el.initializer) defaults[text(el.propertyName ?? el.name)] = text(el.initializer);
      }
    }
    return { members, extends: ext.sort(), defaults, rest };
  };

  /** forwardRef / memo wrappers → the inner function and the type arguments. */
  const unwrap = (expr) => {
    let ref;
    let propsType;
    let e = expr;
    for (let i = 0; i < 4 && e && ts.isCallExpression(e); i++) {
      const callee = text(e.expression);
      if (/(^|\.)forwardRef$/.test(callee)) {
        ref = text(e.typeArguments?.[0]) || 'unknown';
        propsType = e.typeArguments?.[1] ?? propsType;
      } else if (!/(^|\.)memo$/.test(callee)) break;
      e = e.arguments[0];
    }
    if (e && (ts.isArrowFunction(e) || ts.isFunctionExpression(e))) return { fn: e, ref, propsType };
    return { fn: undefined, ref, propsType };
  };

  const describe = (decl) => {
    if (!decl) return { kind: 'unknown' };
    if (ts.isFunctionDeclaration(decl)) return { kind: 'function', props: propsOfFn(decl) };
    if (ts.isClassDeclaration(decl)) return { kind: 'class' };
    if (ts.isEnumDeclaration(decl)) return { kind: 'enum', members: Object.fromEntries(decl.members.map((m) => [text(m.name), { optional: false, type: text(m.initializer) }])) };
    if (ts.isInterfaceDeclaration(decl)) return { kind: 'type', members: membersOf(decl) };
    if (ts.isTypeAliasDeclaration(decl)) {
      const e = expand(decl.type);
      return Object.keys(e.members).length ? { kind: 'type', members: e.members, extends: e.extends.sort() } : { kind: 'type', type: text(decl.type) };
    }
    if (ts.isVariableDeclaration(decl)) {
      const { fn, ref, propsType } = unwrap(decl.initializer);
      if (fn || ref) {
        const out = { kind: 'function', props: propsOfFn(fn, propsType) };
        if (ref) out.ref = ref;
        return out;
      }
      return { kind: 'const', type: text(decl.type) };
    }
    return { kind: 'unknown' };
  };

  const exports = {};
  for (const st of sf.statements) {
    if (ts.isExportDeclaration(st)) {
      const from = st.moduleSpecifier ? text(st.moduleSpecifier) : '';
      if (!st.exportClause) {
        exports[`* from ${from}`] = { kind: 're-export', from };
      } else if (ts.isNamedExports(st.exportClause)) {
        for (const el of st.exportClause.elements) {
          const name = el.name.text;
          const orig = (el.propertyName ?? el.name).text;
          exports[name] = from ? { kind: 're-export', from: `${orig} from ${from}` } : describe(local.get(orig));
          if (st.isTypeOnly || el.isTypeOnly) exports[name].typeOnly = true;
        }
      } else {
        exports[st.exportClause.name.text] = { kind: 're-export', from: `* from ${from}` };
      }
    } else if (ts.isExportAssignment(st)) {
      const id = ts.isIdentifier(st.expression) ? local.get(st.expression.text) : undefined;
      exports.default = id ? describe(id) : { kind: 'const', type: '' };
    } else if (ts.isVariableStatement(st) && isExported(st)) {
      for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) exports[d.name.text] = describe(d);
    } else if ('name' in st && isExported(st)) {
      exports[isDefault(st) ? 'default' : st.name?.text ?? 'default'] = describe(st);
    }
  }
  return { exports };
}

// ---------- diff ----------

const allowed = (id, allow) => allow.some((a) => id === a || id.startsWith(`${a}.`));

/**
 * Every change between two surfaces.
 * @returns {{ changes: Array<{ id, level: 'break'|'note', what, approved }>, unapproved: string[], unused: string[] }}
 */
export function diffSurfaces(before, after, allow = []) {
  const changes = [];
  const add = (level, id, what) => changes.push({ id, level, what, approved: level === 'break' && allowed(id, allow) });
  const A = before.exports;
  const B = after.exports;

  const diffMembers = (owner, a = {}, b = {}, label = 'prop') => {
    for (const [n, m] of Object.entries(a)) {
      const id = `${owner}.${n}`;
      const m2 = b[n];
      if (!m2) add('break', id, `${label} removed (was ${m.optional ? 'optional ' : ''}\`${m.type}\`)`);
      else {
        if (m2.type !== m.type) add('break', id, `${label} type \`${m.type}\` → \`${m2.type}\``);
        if (m.optional && !m2.optional) add('break', id, `${label} became required`);
        if (!m.optional && m2.optional) add('note', id, `${label} became optional`);
      }
    }
    for (const [n, m] of Object.entries(b)) {
      if (a[n]) continue;
      add(m.optional ? 'note' : 'break', `${owner}.${n}`, `${m.optional ? 'optional' : 'required'} ${label} added \`${m.type}\``);
    }
  };
  const diffList = (id, a = [], b = [], what) => {
    if (JSON.stringify(a) !== JSON.stringify(b)) add('break', id, `${what} \`${a.join(' & ') || '—'}\` → \`${b.join(' & ') || '—'}\``);
  };

  for (const [name, x] of Object.entries(A)) {
    const y = B[name];
    if (!y) {
      add('break', name, `export removed (${x.kind})`);
      continue;
    }
    if (x.kind !== y.kind) {
      add('break', name, `kind ${x.kind} → ${y.kind}`);
      continue;
    }
    if (x.from !== y.from) add('break', name, `re-export \`${x.from}\` → \`${y.from}\``);
    if (x.type !== y.type) add('break', name, `type \`${x.type || '—'}\` → \`${y.type || '—'}\``);
    if (x.ref !== y.ref) add('break', `${name}.ref`, `ref \`${x.ref ?? 'none'}\` → \`${y.ref ?? 'none'}\``);
    diffMembers(name, x.members, y.members, x.kind === 'enum' ? 'member' : 'field');
    diffList(`${name}.extends`, x.extends, y.extends, 'extends');
    if (x.props || y.props) {
      const p = x.props ?? { members: {}, extends: [], defaults: {} };
      const q = y.props ?? { members: {}, extends: [], defaults: {} };
      diffMembers(name, p.members, q.members);
      diffList(`${name}.props`, p.extends, q.extends, 'props from');
      for (const k of new Set([...Object.keys(p.defaults), ...Object.keys(q.defaults)])) {
        if (p.defaults[k] !== q.defaults[k]) add('note', `${name}.${k}`, `default ${p.defaults[k] ?? 'none'} → ${q.defaults[k] ?? 'none'}`);
      }
    }
  }
  for (const [name, y] of Object.entries(B)) if (!A[name]) add('note', name, `export added (${y.kind})`);

  const unapproved = changes.filter((c) => c.level === 'break' && !c.approved).map((c) => c.id);
  const unused = allow.filter((a) => !changes.some((c) => c.level === 'break' && (c.id === a || c.id.startsWith(`${a}.`))));
  return { changes, unapproved, unused };
}

// ---------- CLI ----------

function args(argv) {
  const o = { file: [], allow: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') o.json = true;
    else if (a.startsWith('--')) {
      const k = a.slice(2);
      if (Array.isArray(o[k])) o[k].push(argv[++i]);
      else o[k] = argv[++i];
    } else (o._ ??= []).push(a);
  }
  return o;
}

const readAt = (repo, ref, file) =>
  ref
    ? execFileSync('git', ['-C', repo, 'show', `${ref}:${file}`], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
    : fs.readFileSync(path.resolve(repo, file), 'utf8');

/** Lines for people: one per change, then the verdict. */
export function formatDiff(file, from, to, d) {
  const lines = [`api-surface: ${file}  ${from} → ${to}`];
  for (const c of d.changes) lines.push(`${c.level.padEnd(5)}  ${c.id}  ${c.what}${c.approved ? '  [approved]' : ''}`);
  if (!d.changes.length) lines.push('no change to exports, props or refs');
  for (const u of d.unused) lines.push(`!      --allow ${u}: approved, but no such break — check the plan's list`);
  const breaks = d.changes.filter((c) => c.level === 'break');
  lines.push(
    d.unapproved.length
      ? `result: ${d.unapproved.length} break${d.unapproved.length === 1 ? '' : 's'} not approved (${d.unapproved.join(', ')})`
      : `result: ok — ${breaks.length} approved break${breaks.length === 1 ? '' : 's'}, ${d.changes.length - breaks.length} note${d.changes.length - breaks.length === 1 ? '' : 's'}`
  );
  return lines.join('\n');
}

export function main(argv) {
  const [cmd, ...rest] = argv;
  const o = args(rest);
  const repo = o.repo ?? '.';
  if (!['surface', 'diff'].includes(cmd) || !o.file.length || (cmd === 'diff' && !o.ref)) {
    console.error('usage: api-surface.mjs surface --file <path> [--ref <ref>] [--repo <root>] | diff --file <path> --ref <ref> [--to <ref>] [--allow X …] [--json]');
    return 2;
  }
  const ts = loadTs(repo, o.file[0]);
  let failed = false;
  const out = [];
  for (const file of o.file) {
    let before;
    let after;
    try {
      if (cmd === 'surface') {
        const s = surfaceOf(readAt(repo, o.ref, file), file, ts);
        out.push(o.json ? { file, ...s } : `${file}${o.ref ? ` @ ${o.ref}` : ''}\n${formatSurface(s)}`);
        continue;
      }
      before = surfaceOf(readAt(repo, o.ref, file), file, ts);
      after = surfaceOf(readAt(repo, o.to, file), file, ts);
    } catch (e) {
      console.error(`! ${file}: ${String(e.stderr || e.message).trim().split('\n')[0]}`);
      return 2;
    }
    const d = diffSurfaces(before, after, o.allow);
    if (d.unapproved.length) failed = true;
    out.push(o.json ? { file, from: o.ref, to: o.to ?? 'working tree', ...d } : formatDiff(file, o.ref, o.to ?? 'working tree', d));
  }
  console.log(o.json ? JSON.stringify(out.length === 1 ? out[0] : out, null, 2) : out.join('\n\n'));
  return failed ? 1 : 0;
}

/** `TooltipContent  function  props: side?, sideOffset? = 4 … · from ComponentProps<…> · ref HTMLDivElement` */
export function formatSurface(s) {
  return Object.entries(s.exports)
    .map(([name, e]) => {
      const parts = [`${name}  ${e.kind}${e.typeOnly ? ' (type-only)' : ''}`];
      if (e.from) parts.push(`from ${e.from}`);
      if (e.type) parts.push(`= ${e.type}`);
      const members = e.props?.members ?? e.members;
      if (members && Object.keys(members).length) {
        const defs = e.props?.defaults ?? {};
        parts.push(`props: ${Object.entries(members).map(([k, m]) => `${k}${m.optional ? '?' : ''}: ${m.type}${defs[k] ? ` = ${defs[k]}` : ''}`).join(', ')}`);
      }
      const ext = e.props?.extends ?? e.extends;
      if (ext?.length) parts.push(`from ${ext.join(' & ')}`);
      const loose = Object.entries(e.props?.defaults ?? {}).filter(([k]) => !members?.[k]);
      if (loose.length) parts.push(`defaults: ${loose.map(([k, v]) => `${k} = ${v}`).join(', ')}`);
      if (e.ref) parts.push(`ref ${e.ref}`);
      return parts.join('  ·  ');
    })
    .join('\n');
}

if (process.argv[1] && import.meta.url === `file://${path.resolve(process.argv[1])}`) {
  process.exitCode = main(process.argv.slice(2));
}
