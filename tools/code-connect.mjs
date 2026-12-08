#!/usr/bin/env node
// DS Loop — Code Connect for the code run (skill/code.md: step 3 and step 8).
// The deterministic part only; the agent writes the JSX structure.
//
//   node tools/code-connect.mjs find --repo <root> [--node 123:456 …]
//     The repo's Code Connect setup (figma.config.json, the CLI package, existing
//     files and where they sit) and the files whose `url=` points at a node.
//   node tools/code-connect.mjs template --mapping m.json --props p.json --url <v2 link>
//       --component TooltipV2 --source packages/ui/src/TooltipV2.tsx
//       [--import 'import { TooltipV2 } from "@acme/ui"' …] [--id tooltip-v2]
//       [--out <file> --config <figma.config.json>]
//     A `.figma.ts` template (parserless) from the v2's `mapping` (CONTRACT §3)
//     and its componentPropertyDefinitions: every property extracted with the
//     right method, every VARIANT value mapped, props grouped by the part that
//     takes them. The example is left as TODO(ds-loop) for the agent.
//   node tools/code-connect.mjs check <file.figma.ts> [--props p.json]
//     Offline lint: header, format, no TODO left, property names and VARIANT
//     coverage against the definitions.
//
// Warnings go to stderr as `! …`; exit 1 only on `check` errors or bad input.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CC_FILE = /\.figma\.(ts|tsx|js|jsx)$|\.figma\.template\.js$/;
const TODO = 'TODO(ds-loop)';

export const nodeIdOf = (url) => {
  const m = /node-id=(\d+)(?:-|:|%3A)(\d+)/i.exec(url || '');
  return m ? `${m[1]}:${m[2]}` : null;
};
const normId = (id) => String(id).replace('-', ':');

/** Header comments and connections of one Code Connect file. */
export function parseCodeConnect(text, file = '') {
  const header = {};
  for (const line of text.split('\n').slice(0, 12)) {
    const m = /^\s*\/\/\s*(url|source|component)=(.*)$/.exec(line);
    if (m) header[m[1]] = m[2].trim();
  }
  const parser = /figma\.connect\s*\(/.test(text);
  const urls = parser
    ? [...text.matchAll(/figma\.connect\s*\(\s*([A-Za-z_$][\w$.]*\s*,\s*)?['"`]([^'"`]+)['"`]/g)].map((m) => ({
        component: m[1] ? m[1].replace(/[\s,]/g, '') : header.component || null,
        url: m[2],
      }))
    : header.url
      ? [{ component: header.component || null, url: header.url }]
      : [];
  const imports = [...text.matchAll(/^\s*import\s+.+?\s+from\s+['"]([^'"]+)['"]/gm)]
    .map((m) => m[0].trim())
    .filter((l) => !/from\s+['"](figma|@figma\/code-connect)['"]/.test(l));
  return {
    file,
    format: parser ? 'parser' : 'template',
    source: header.source || null,
    connections: urls.map((u) => ({ ...u, node: nodeIdOf(u.url) })),
    imports,
  };
}

export function findSetup(repo, nodes = []) {
  const files = execFileSync('git', ['-C', repo, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  })
    .split('\0')
    .filter(Boolean);
  const read = (f) => fs.readFileSync(path.join(repo, f), 'utf8');
  const configs = files
    .filter((f) => path.basename(f) === 'figma.config.json')
    .map((f) => {
      let cc = {};
      try {
        cc = JSON.parse(read(f)).codeConnect || {};
      } catch {
        cc = { error: 'not JSON' };
      }
      const { include, exclude, label, language, parser, error } = cc;
      return { path: f, include, exclude, label, language, parser, error };
    });
  const cli = files
    .filter((f) => path.basename(f) === 'package.json')
    .filter((f) => /"@figma\/code-connect"\s*:/.test(read(f)));
  const ccFiles = files.filter((f) => CC_FILE.test(f)).map((f) => parseCodeConnect(read(f), f));
  const want = new Set(nodes.map(normId));
  const matches = ccFiles.flatMap((p) =>
    p.connections
      .filter((c) => want.has(c.node))
      .map((c) => ({ file: p.file, format: p.format, node: c.node, component: c.component, source: p.source, imports: p.imports, sourceExists: p.source ? fs.existsSync(path.join(repo, p.source)) : null })),
  );
  const nextToSource = ccFiles.filter((p) => p.source && path.dirname(p.source) === path.dirname(p.file)).length;
  return {
    setup: { configs, cli, files: ccFiles.length, templates: ccFiles.filter((p) => p.format === 'template').length },
    convention: {
      nextToSource,
      dirs: [...new Set(ccFiles.map((p) => path.dirname(p.file)))].slice(0, 6),
    },
    matches,
    missing: [
      ...(configs.length ? [] : ['no figma.config.json']),
      ...(cli.length ? [] : ['no package.json declares @figma/code-connect']),
    ],
  };
}

// ---------- template ----------

const camel = (s) => {
  const w = String(s).replace(/[^A-Za-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  let v = w.map((x, i) => (i ? x[0].toUpperCase() + x.slice(1) : x[0].toLowerCase() + x.slice(1))).join('') || 'prop';
  if (/^\d/.test(v)) v = `p${v}`;
  return ['instance', 'figma', 'default', 'export', 'import', 'const', 'let', 'var', 'new'].includes(v) ? `${v}Prop` : v;
};
/** Figma spelling → the usual base spelling: `Top` → `top`, `Inline start` → `inline-start`. */
export const baseValue = (v) => String(v).trim().toLowerCase().replace(/\s+/g, '-');
const q = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/** componentPropertyDefinitions (object, `#id` suffixes allowed) or [{ name, type, variantOptions }] → list. */
export function normProps(defs) {
  const list = Array.isArray(defs) ? defs : Object.entries(defs || {}).map(([name, d]) => ({ name, ...d }));
  return list.map((d) => ({
    name: String(d.name).replace(/#[^#]*$/, ''),
    type: String(d.type).toUpperCase(),
    values: d.variantOptions || d.values || [],
  }));
}

const rowsOf = (mapping) => (Array.isArray(mapping) ? mapping : mapping?.rows || []);
const describe = (r) =>
  r.code?.kind === 'prop' ? `prop ${r.code.name} on ${r.code.on || '—'}` : r.code?.kind === 'part' ? `part ${r.code.name}` : 'CSS only';

export function buildTemplate({ mapping, props, url, component, source, imports = [], id }) {
  const warnings = [];
  const rows = rowsOf(mapping);
  const defs = normProps(props);
  if (!nodeIdOf(url)) warnings.push(`url has no node-id: ${url}`);
  const propRows = rows.filter((r) => r.figma?.kind === 'property');
  for (const r of propRows)
    if (!defs.some((d) => d.name === r.figma.name)) warnings.push(`row ${r.id}: property "${r.figma.name}" is not on the v2`);

  const used = new Set();
  const name = (s) => {
    let v = camel(s);
    for (let i = 2; used.has(v); i++) v = `${camel(s)}${i}`;
    used.add(v);
    return v;
  };
  const lines = [];
  const groups = new Map(); // part → attribute snippets
  const children = []; // snippets for children, by part
  const notes = [];
  const add = (on, snippet) => {
    const k = on || component;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(snippet);
  };

  for (const d of defs) {
    const rs = propRows.filter((r) => r.figma.name === d.name);
    const v = name(d.name);
    const prop = rs.find((r) => r.code?.kind === 'prop');
    const label = rs.length ? rs.map((r) => `${r.id} ${describe(r)} · ${r.source}`).join('; ') : 'no mapping row';
    if (!rs.length) {
      warnings.push(`"${d.name}" (${d.type}) has no mapping row — left out; add a row in the next plan or map it by hand`);
      notes.push(`// "${d.name}" (${d.type}): no mapping row — not in the snippet`);
      continue;
    }
    if (d.type === 'VARIANT') {
      const pairs = d.values.map((val) => {
        const r = rs.find((x) => !x.figma.values?.length || x.figma.values.includes(val));
        if (!r) warnings.push(`"${d.name}" = ${val}: no row covers it`);
        const own = r && r === prop;
        return `  ${q(val)}: ${own ? q(baseValue(val)) : 'undefined'},${own ? '' : ` // ${r ? describe(r) : 'no row'}`}`;
      });
      for (const r of rs)
        for (const val of r.figma.values || [])
          if (!d.values.includes(val)) warnings.push(`row ${r.id}: "${d.name}" has no value "${val}" on the v2`);
      lines.push(`// ${d.name} → ${label}`, `const ${v} = instance.getEnum(${q(d.name)}, {`, ...pairs, `})`);
      if (prop) add(prop.code.on, `\${${v} ? \` ${prop.code.name}="\${${v}}"\` : ''}`);
      else notes.push(`// ${v}: ${label} — classes / data attributes, no prop`);
      if (prop) warnings.push(`"${d.name}" values use the base spelling guess (${d.values.map(baseValue).join(', ')}) — check against ${prop.code.name}'s type`);
    } else if (d.type === 'BOOLEAN') {
      lines.push(`// ${d.name} → ${label}`, `const ${v} = instance.getBoolean(${q(d.name)})`);
      if (prop) add(prop.code.on, `\${${v} ? ' ${prop.code.name}' : ''}`);
      else notes.push(`// ${v}: ${label} — render that part only when true (use our exported name)`);
    } else if (d.type === 'TEXT') {
      lines.push(`// ${d.name} → ${label}`, `const ${v} = instance.getString(${q(d.name)})`);
      if (prop?.code.name === 'children') children.push(`// children of ${prop.code.on || component}: \${${v}}`);
      else if (prop) add(prop.code.on, ` ${prop.code.name}="\${${v}}"`);
      else notes.push(`// ${v}: ${label}`);
    } else if (d.type === 'INSTANCE_SWAP') {
      lines.push(
        `// ${d.name} → ${label}`,
        `const ${v}Swap = instance.getInstanceSwap(${q(d.name)})`,
        `let ${v}`,
        `if (${v}Swap && ${v}Swap.type === 'INSTANCE') ${v} = ${v}Swap.executeTemplate().example`,
      );
      if (prop?.code.name === 'children') children.push(`// children of ${prop.code.on || component}: \${${v}}`);
      else if (prop) add(prop.code.on, `\${${v} ? figma.code\` ${prop.code.name}={\${${v}}}\` : ''}`);
      else notes.push(`// ${v}: ${label}`);
    } else if (d.type === 'SLOT') {
      lines.push(`// ${d.name} → ${label}`, `const ${v} = instance.getSlot(${q(d.name)})`);
      children.push(`// slot for ${prop?.code.on || component}: \${${v}}`);
    } else warnings.push(`"${d.name}": unknown property type ${d.type}`);
  }

  const parts = rows
    .filter((r) => r.figma?.kind === 'layer' && r.code?.kind === 'part')
    .map((r) => `//   ${r.figma.path} → ${r.code.name} · ${r.source}${r.note ? ` — ${r.note}` : ''}`);
  const groupLines = [...groups].map(
    ([part, snips]) => `const on${camel(part).replace(/^./, (c) => c.toUpperCase())} = figma.code\`${snips.join('')}\` // attributes for ${part}`,
  );
  const ident = id || component.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  const out = [
    `// url=${url}`,
    `// source=${source}`,
    `// component=${component}`,
    `import figma from 'figma'`,
    `const instance = figma.selectedInstance`,
    '',
    ...lines,
    '',
    `// Props grouped by the base part that takes them (mapping \`on\`). Put each`,
    `// group on our exported part that wraps it (e.g. Positioner props on …Content).`,
    ...groupLines,
    ...children,
    ...notes,
    ...(parts.length ? ['// Structure from the mapping (layer → part · source):', ...parts] : []),
    '',
    'export default {',
    `  // ${TODO}: write the JSX as a caller would — our exported parts, the groups above, the children.`,
    `  example: figma.code\`<${component} />\`,`,
    `  imports: [${imports.map(q).join(', ')}],`,
    `  id: ${q(ident)},`,
    '  metadata: { nestable: true },',
    '}',
    '',
  ].join('\n');
  return { text: out, warnings };
}

// ---------- check ----------

export function checkTemplate(text, file = '', props) {
  const errors = [];
  if (!/\.figma\.ts$/.test(file)) errors.push('file must be <Name>.figma.ts (template format), not .tsx/.js');
  const first = text.split('\n').find((l) => l.trim());
  if (!/^\/\/\s*url=\S+/.test(first || '')) errors.push('first line must be // url=<v2 link>');
  else if (!nodeIdOf(first)) errors.push('url has no node-id');
  if (/figma\.connect\s*\(/.test(text)) errors.push('uses figma.connect() — parser format; write a figma.code template');
  if (!/import figma from ['"]figma['"]/.test(text)) errors.push("missing import figma from 'figma'");
  if (!/export default\s*\{/.test(text)) errors.push('missing export default { … }');
  if (!/\bexample\s*:\s*figma\.code`/.test(text)) errors.push('example must be a figma.code`…` template');
  if (!/\bid\s*:\s*['"`][^'"`]+['"`]/.test(text)) errors.push('missing id');
  if (text.includes(TODO)) errors.push(`${TODO} still in the file`);
  if (/\.(join|concat)\(|example\s*\+|\+\s*\w+\.example/.test(text)) errors.push('template results joined as strings — interpolate inside figma.code');
  if (/hasCodeConnect\(\)/.test(text)) errors.push('hasCodeConnect() guard — call executeTemplate() after the type check');
  if (props) {
    const defs = normProps(props);
    const calls = { getEnum: 'VARIANT', getBoolean: 'BOOLEAN', getString: 'TEXT', getInstanceSwap: 'INSTANCE_SWAP', getSlot: 'SLOT' };
    for (const m of text.matchAll(/instance\.(getEnum|getBoolean|getString|getInstanceSwap|getSlot)\(\s*(['"])(.+?)\2/g)) {
      const d = defs.find((x) => x.name === m[3]);
      if (!d) errors.push(`${m[1]}('${m[3]}'): no such property on the v2`);
      else if (d.type !== calls[m[1]]) errors.push(`${m[1]}('${m[3]}'): the property is ${d.type}`);
    }
    for (const m of text.matchAll(/instance\.getEnum\(\s*(['"])(.+?)\1\s*,\s*\{([^}]*)\}/g)) {
      const d = defs.find((x) => x.name === m[2]);
      const keys = [...m[3].matchAll(/(['"])(.+?)\1\s*:/g)].map((k) => k[2]);
      for (const val of d?.values || []) if (!keys.includes(val)) errors.push(`getEnum('${m[2]}'): value "${val}" not mapped`);
    }
  }
  return errors;
}

// ---------- CLI ----------

function args(argv) {
  const o = { _: [], node: [], import: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) o._.push(a);
    else if (Array.isArray(o[a.slice(2)])) o[a.slice(2)].push(argv[++i]);
    else o[a.slice(2)] = argv[++i];
  }
  return o;
}
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const o = args(rest);
  if (cmd === 'find') {
    console.log(JSON.stringify(findSetup(o.repo || '.', o.node), null, 1));
  } else if (cmd === 'template') {
    for (const k of ['mapping', 'props', 'url', 'component', 'source'])
      if (!o[k]) throw new Error(`--${k} is required`);
    const { text, warnings } = buildTemplate({ mapping: readJson(o.mapping), props: readJson(o.props), url: o.url, component: o.component, source: o.source, imports: o.import, id: o.id });
    if (o.out) {
      if (!/\.figma\.ts$/.test(o.out)) warnings.push('--out should end in .figma.ts');
      if (o.config) {
        const inc = readJson(o.config).codeConnect?.include || [];
        const rel = path.relative(path.dirname(o.config), o.out).split(path.sep).join('/');
        if (!inc.some((g) => path.matchesGlob(rel, g))) warnings.push(`${rel} matches no include glob of ${o.config} (${inc.join(', ') || 'none'})`);
      }
      fs.mkdirSync(path.dirname(o.out), { recursive: true });
      fs.writeFileSync(o.out, text);
      console.log(`wrote ${o.out}`);
    } else process.stdout.write(text);
    for (const w of warnings) console.error(`! ${w}`);
  } else if (cmd === 'check') {
    const file = o._[0];
    const errors = checkTemplate(fs.readFileSync(file, 'utf8'), file, o.props ? readJson(o.props) : undefined);
    for (const e of errors) console.error(`! ${e}`);
    console.log(errors.length ? `${file}: ${errors.length} problem(s)` : `${file}: ok`);
    process.exitCode = errors.length ? 1 : 0;
  } else {
    console.error('usage: code-connect.mjs find|template|check … (see the header)');
    process.exitCode = 1;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    main();
  } catch (e) {
    console.error(`! ${e.message}`);
    process.exitCode = 1;
  }
}
