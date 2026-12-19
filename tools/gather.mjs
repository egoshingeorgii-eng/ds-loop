#!/usr/bin/env node
// DS Loop — gather everything a plan run needs from outside Figma in ONE Bash call:
// versions (lockfile), base sources (shadcn registry + package .d.ts), "ours" (the repo's
// component and its classes), and the code census. Prints one compact digest; raw data goes
// to ~/Documents/GitHub/ds-loop/.cache/ (git-ignored, next to this repo's tools) for the rare case the digest is not enough.
//
//   node ~/Documents/GitHub/ds-loop/tools/gather.mjs --type Tooltip --base shadcn-baseui \
//     --pkg @base-ui/react --components packages/ui --file <figmaFileKey>
//
// Flags: --type (required) · --base shadcn-baseui|shadcn-radix|baseui|radix|other ·
// --pkg <npm name> (repeatable; the base packages from the prompt) · --components <path>
// (none → the one folder with components.json; the digest names it) · --file <fileKey> (maps classes through tokens-<fileKey>.json) ·
// --ref <git ref> (default origin/main) · --refresh base|ours|census|all · --repo <root>.
// Network goes through `curl` (it honours the sandbox proxy; node's fetch does not).
// Hosts: ui.shadcn.com, data.jsdelivr.com, cdn.jsdelivr.net.

import { execFileSync, execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fmtStates, statesStyled } from './states-styled.mjs';

const t0 = Date.now();
const GATHER_V = 7; // bump when the analysis changes: cached ours/census rebuild

// ---------- args ----------
const argv = process.argv.slice(2);
const opt = { pkg: [], refresh: [] };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (!a.startsWith('--')) continue;
  const k = a.slice(2);
  const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
  if (k === 'pkg' || k === 'refresh') opt[k].push(...v.split(','));
  else opt[k] = v;
}
if (!opt.type) {
  console.error('usage: gather.mjs --type <Name> [--base shadcn-baseui] [--pkg @base-ui/react] [--components packages/ui] [--file <fileKey>] [--ref origin/main] [--refresh base|ours|census|all]');
  process.exit(2);
}
// "Radio group" → "RadioGroup" (kebab "radio-group"); "Tooltip" stays.
const TYPE = opt.type.trim().split(/\s+/).map((w) => w[0].toUpperCase() + w.slice(1)).join('');
const KEBAB = TYPE.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
const BASE = opt.base || 'shadcn-baseui';
const REF = opt.ref || 'origin/main';
const refresh = (k) => opt.refresh.includes(k) || opt.refresh.includes('all');
const DEFAULT_PKG = { 'shadcn-baseui': '@base-ui/react', baseui: '@base-ui/react', 'shadcn-radix': 'radix-ui', radix: 'radix-ui' };
if (!opt.pkg.length && DEFAULT_PKG[BASE]) opt.pkg.push(DEFAULT_PKG[BASE]);

// ---------- git / fs ----------
const sh = (cmd, args, o = {}) => {
  try {
    return execFileSync(cmd, args, { cwd: REPO, encoding: 'utf8', maxBuffer: 512 << 20, stdio: ['pipe', 'pipe', 'ignore'], ...o });
  } catch (e) {
    return e.stdout ? String(e.stdout) : '';
  }
};
let REPO = opt.repo;
if (!REPO) REPO = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const git = (...a) => sh('git', a);
// In this repo's .cache/ (git-ignored), not in the product repo it reads, so every checkout
// shares one cache. --cache overrides.
const CACHE = opt.cache ? path.resolve(opt.cache) : path.resolve(path.dirname(new URL(import.meta.url).pathname), '../.cache');
const RAW = path.join(CACHE, 'raw');
fs.mkdirSync(path.join(RAW, 'net'), { recursive: true });
const rel = (p) => path.relative(REPO, p);
const readJSON = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const writeJSON = (p, o) => fs.writeFileSync(p, JSON.stringify(o, null, 1));
const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 10);

const REF_SHA = git('rev-parse', REF).trim();
if (!REF_SHA) { console.error(`ref ${REF} not found`); process.exit(1); }

// Where components live: the flag; empty, "—" or the plugin's "not set …" → the one folder at REF
// with a components.json (the shadcn UI library). Never a silent default: the digest says which.
// Every folder with a components.json at REF: the UI library and any app that keeps its own.
const SHADCN_DIRS = git('ls-tree', '-r', '--name-only', REF).split('\n').filter((p) => /(^|\/)components\.json$/.test(p) && !p.includes('node_modules/')).map((p) => path.dirname(p));
const [COMP, COMP_HOW] = (() => {
  const given = (opt.components || '').trim().replace(/\/$/, '');
  if (given && given !== '—' && given !== 'true' && !given.startsWith('not set')) return [given, 'from the prompt'];
  const found = SHADCN_DIRS;
  if (found.length === 1) return [found[0], 'not in the prompt; the folder with components.json'];
  // An app keeps its own components.json too (apps/<app>): the library is the one under libs/ or packages/.
  const libs = found.filter((p) => /^(libs|packages)\//.test(p));
  if (libs.length === 1) return [libs[0], `not in the prompt; the library with components.json (also: ${found.filter((p) => p !== libs[0]).join(', ')})`];
  console.error(found.length === 0 ? `no --components and no components.json at ${REF}: pass --components <folder>` : `no --components and several folders with components.json at ${REF}: ${found.join(', ')} — pass --components <folder>`);
  process.exit(1);
})();
// Apps with their own components.json (not the library): where the lockfile and the theme CSS are looked up next.
const APPS = SHADCN_DIRS.filter((d) => d !== COMP && d !== '.');

function catFiles(paths) {
  // path -> content at REF, one git process
  const out = new Map();
  if (!paths.length) return out;
  const buf = execFileSync('git', ['cat-file', '--batch'], { cwd: REPO, input: paths.map((p) => `${REF}:${p}`).join('\n') + '\n', maxBuffer: 1 << 30 });
  let i = 0;
  for (const p of paths) {
    const nl = buf.indexOf(10, i);
    const head = buf.subarray(i, nl).toString();
    i = nl + 1;
    const m = head.match(/ blob (\d+)$/);
    if (!m) continue;
    const n = +m[1];
    out.set(p, buf.subarray(i, i + n).toString('utf8'));
    i += n + 1;
  }
  return out;
}
const grepL = (re, paths = ['apps', 'libs', 'packages']) =>
  git('grep', '-l', '-E', re, REF, '--', ...paths).split('\n').filter(Boolean).map((l) => l.slice(REF.length + 1));

// ---------- network (curl, cached per URL) ----------
const stats = { net: 0, netHit: 0, netMiss: [] };
const urlFile = (u) => path.join(RAW, 'net', u.replace(/^https?:\/\//, '').replace(/[^\w.@-]+/g, '_').slice(0, 180));
function curl(u) {
  return new Promise((res) => {
    execFile('curl', ['-sfL', '--max-time', '25', u], { maxBuffer: 64 << 20 }, (err, stdout) => res(err ? null : stdout));
  });
}
async function get(u) {
  const f = urlFile(u);
  if (!refresh('base') && fs.existsSync(f)) {
    stats.netHit++;
    const s = fs.readFileSync(f, 'utf8');
    return s === '\u0000404' ? null : s;
  }
  stats.net++;
  const body = await curl(u);
  if (body == null) stats.netMiss.push(u);
  fs.writeFileSync(f, body == null ? '\u0000404' : body);
  return body;
}

// ---------- lockfile ----------
// Read at REF like the sources, never from the working tree: a local bump of the base library
// must not pair new versions with the old component source.
const parseJSON = (s) => { try { return JSON.parse(s); } catch { return null; } };
const LOCKS = catFiles(['pnpm-lock.yaml', 'package-lock.json']);
const LOCK = LOCKS.get('pnpm-lock.yaml') ?? null;
const NPMLOCK = !LOCK && LOCKS.has('package-lock.json') ? parseJSON(LOCKS.get('package-lock.json')) : null;
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
function importerBlock(name) {
  if (!LOCK) return '';
  const i = LOCK.indexOf('\nimporters:\n');
  const j = LOCK.indexOf('\npackages:\n');
  const imp = LOCK.slice(i, j > i ? j : undefined);
  const m = imp.match(new RegExp(`\\n  ${escRe(name)}:\\n([\\s\\S]*?)(?=\\n  \\S|$)`));
  return m ? m[1] : '';
}
function resolveVersion(pkg) {
  if (NPMLOCK) {
    const v = NPMLOCK.packages?.[`node_modules/${pkg}`]?.version;
    return v ? { version: v, range: '', from: 'package-lock' } : null;
  }
  if (!LOCK) return null;
  const q = pkg.startsWith('@') ? `'${pkg}'` : pkg;
  const dep = new RegExp(`\\n      ${escRe(q)}:\\n        specifier: ([^\\n]+)\\n        version: ([^\\n(]+)`);
  for (const imp of [COMP, ...APPS, '.']) {
    const m = importerBlock(imp).match(dep);
    if (m) return { version: m[2].trim(), range: m[1].trim(), from: imp };
  }
  const all = [...LOCK.matchAll(new RegExp(`^  '?${escRe(pkg)}@([^(':]+)'?:`, 'gm'))].map((m) => m[1]);
  const uniq = [...new Set(all)];
  return uniq.length ? { version: uniq.at(-1), range: '', from: uniq.length > 1 ? `packages (${uniq.join('|')})` : 'packages' } : null;
}

// ---------- TSX analysis (shared by shadcn items and ours) ----------
const CLASS_CTX = /className|\bcn\(|\bcva\(|\bclsx\(|classNames|\bclass=/;
const KNOWN_WORDS = new Set('flex grid block inline hidden absolute relative fixed sticky border rounded shadow truncate underline italic uppercase lowercase capitalize group peer isolate contents table visible invisible grow shrink outline ring transition'.split(' '));
function looksLikeClasses(s) {
  const t = s.trim().split(/\s+/).filter(Boolean);
  if (!t.length || s.includes('${') && t.length < 2) return false;
  let ok = 0;
  for (const x of t) {
    if (!/^[!\-*\w:[\]/.%#()&>,=~@+'"]+!?$/.test(x)) return false;
    const b = x.split(':').at(-1).replace(/^!|!$/g, '');
    if (b.includes('-') || KNOWN_WORDS.has(b)) ok++;
  }
  return ok / t.length >= 0.5;
}
// comments blanked (same length, so offsets hold): a backtick or apostrophe in a comment would
// otherwise open a string for the class scanner
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[\s;{}(),])\/\/[^\n]*/g, (m, p) => p + ' '.repeat(m.length - p.length));
function analyzeTsx(src0) {
  const src = stripComments(src0);
  const imports = [];
  for (const m of src.matchAll(/import\s+(?:type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g)) imports.push({ what: m[1].replace(/\s+/g, ' '), from: m[2] });
  const exports = new Set();
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) m[1].split(',').map((x) => x.trim().split(/\s+as\s+/).at(-1)).filter(Boolean).forEach((x) => exports.add(x));
  for (const m of src.matchAll(/export\s+(?:default\s+)?(?:async\s+)?(?:function|const|class)\s+(\w+)/g)) exports.add(m[1]);
  const parts = [...new Set([...src.matchAll(/<([A-Z]\w*\.[A-Z]\w*)/g)].map((m) => m[1]))];
  const slots = [...new Set([...src.matchAll(/data-slot=["']([^"']+)["']/g)].map((m) => m[1]))];
  const defaults = [];
  for (const m of src.matchAll(/^\s+(\w+)\s*=\s*('[^']*'|"[^"]*"|-?[\d.]+|true|false),?\s*$/gm)) if (!/^(className|lucide|tabler|hugeicons|phosphor|remixicon)$/.test(m[1])) defaults.push(`${m[1]}=${m[2].replace(/"/g, "'")}`);
  // class strings with a label: object key > data-slot of the enclosing tag > tag name
  const groups = [];
  const litRe = /(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
  let m;
  while ((m = litRe.exec(src))) {
    const s = m[2];
    if (s.length < 3 || !looksLikeClasses(s)) continue;
    const before = src.slice(Math.max(0, m.index - 900), m.index);
    const stmt = before.slice(before.lastIndexOf(';') + 1);
    if (!CLASS_CTX.test(stmt) || /from\s*$|import\s*\(?\s*$/.test(before)) continue;
    const attr = before.match(/([\w-]+)=\{?\s*$/)?.[1];
    if (attr && !/^class(Name)?$/.test(attr)) continue;
    const key0 = before.match(/(\w+)\s*:\s*(?:(?:cn|clsx|cva)\(\s*)?$/)?.[1];
    const caseL = before.slice(-700).match(/case\s+['"]([\w-]+)['"]\s*:(?![\s\S]*case\s+['"])/)?.[1];
    const key = key0 && caseL ? `${caseL} → ${key0}` : key0 || (caseL ? `case ${caseL}` : undefined);
    const tagIdx = before.lastIndexOf('<');
    const tagChunk = tagIdx >= 0 ? before.slice(tagIdx) : '';
    const tag = tagChunk.match(/^<([A-Za-z][\w.]*)/)?.[1];
    const slot = tagChunk.match(/data-slot=["']([^"']+)["']/)?.[1];
    const variantKey = key && /\b(variants|variant|size)\s*:\s*\{[^}]*$/.test(before) ? key : null;
    groups.push({ label: key ? key : slot ? `${tag}[${slot}]` : tag || '?', variantKey, classes: s.replace(/\s+/g, ' ').trim() });
  }
  const cvaVariants = {};
  for (const cm of src.matchAll(/variants\s*:\s*\{([\s\S]*?)\n\s{2,4}\},?\n/g)) {
    for (const vm of cm[1].matchAll(/(\w+)\s*:\s*\{([\s\S]*?)\}/g)) cvaVariants[vm[1]] = [...vm[2].matchAll(/^\s*['"]?([\w-]+)['"]?\s*:/gm)].map((x) => x[1]);
  }
  const unions = [];
  for (const um of src.matchAll(/(\w+)\??\s*:\s*((?:\s*\|?\s*'[\w-]+')+)/g)) unions.push(`${um[1]}: ${um[2].replace(/\s+/g, '').replace(/'/g, '')}`);
  return { imports, exports: [...exports], parts, slots, defaults: [...new Set(defaults)], groups, cvaVariants, unions };
}
const pkgOf = (from) => (from.startsWith('.') || from.startsWith('~') || from.startsWith('/') ? null : from.startsWith('@') ? from.split('/').slice(0, 2).join('/') : from.split('/')[0]);
const UTIL_PKGS = new Set(['react', 'react-dom', 'cn', 'clsx', 'tailwind-merge', 'class-variance-authority', 'lucide-react', '@radix-ui/react-slot', 'next', '@base-ui/react/merge-props', '@base-ui/react/use-render', 'next-themes']);

// ---------- .d.ts analysis ----------
function splitMembers(body) {
  const out = []; let depth = 0, cur = '', doc = '';
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (depth === 0 && body.startsWith('/**', i)) { const e = body.indexOf('*/', i); doc = body.slice(i, e + 2); i = e + 1; continue; }
    if (depth === 0 && body.startsWith('//', i)) { i = body.indexOf('\n', i); if (i < 0) break; continue; }
    if ('({[<'.includes(c)) depth++;
    if (')}]>'.includes(c) && !(c === '>' && body[i - 1] === '=')) depth--;
    if (depth === 0 && (c === ';' || c === '\n') ) { if (cur.trim()) { out.push({ src: cur.trim(), doc }); doc = ''; } cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push({ src: cur.trim(), doc });
  return out;
}
function interfaces(src) {
  const out = {};
  const re = /(?:export\s+)?(?:declare\s+)?interface\s+(\w+)(?:<[^{]*?>)?(?:\s+extends\s+([^{]+?))?\s*\{/g;
  let m;
  while ((m = re.exec(src))) {
    let i = re.lastIndex, d = 1;
    while (i < src.length && d) { if (src[i] === '{') d++; else if (src[i] === '}') d--; i++; }
    const props = [];
    for (const mem of splitMembers(src.slice(re.lastIndex, i - 1))) {
      const pm = mem.src.match(/^(?:readonly\s+)?['"]?([\w-]+)['"]?(\?)?\s*:\s*([\s\S]+)$/);
      if (!pm) continue;
      const def = mem.doc.match(/@default\s+([^\n*]+)/)?.[1]?.trim();
      props.push({ name: pm[1], opt: !!pm[2], type: pm[3].replace(/\s+/g, ' ').replace(/ \| undefined$/, '').trim(), def });
    }
    out[m[1]] = { extends: m[2]?.trim() || '', props };
  }
  return out;
}
function typeAliases(src) {
  const out = {};
  for (const m of src.matchAll(/(?:export\s+)?(?:declare\s+)?type\s+(\w+)(?:<[^=]*?>)?\s*=\s*([^;]+);/g)) out[m[1]] = m[2].replace(/\s+/g, ' ').trim();
  return out;
}
const SKIP_PROP = /^(on[A-Z]\w*|className|render|style|children|ref|key|id|actionsRef|handle|\w+Ref|nativeButton|keepMounted|container|tabIndex|unstable_\w*)$/;
const fmtProp = (p) => `${p.name}${p.opt ? '?' : ''}:${p.type.length > 70 ? p.type.slice(0, 67) + '…' : p.type}${p.def ? ` =${p.def}` : ''}`;

// shadcn item names that cover a type under another name
const SYN = { toast: ['sonner'], 'date-picker': ['calendar'], 'toggle-tip': ['popover'] };

// ---------- base ----------
async function gatherBase(versions, oursImports) {
  const res = { urls: [], items: [], packages: [] };
  const style = BASE === 'shadcn-radix' ? 'new-york-v4' : 'base-nova';
  const shadcn = BASE.startsWith('shadcn');
  // shadcn registry items: <kebab type> plus items named after third-party libs ours imports (sonner)
  if (shadcn) {
    const idxUrl = 'https://ui.shadcn.com/r/index.json';
    const idx = JSON.parse((await get(idxUrl)) || '[]');
    res.urls.push(idxUrl);
    const names = new Set(idx.map((x) => x.name));
    const want = [KEBAB, ...(SYN[KEBAB] || []), ...oursImports.filter((p) => names.has(p.split('/').at(-1))).map((p) => p.split('/').at(-1))];
    for (const name of [...new Set(want)]) {
      if (!names.has(name)) { res.items.push({ name, missing: true }); continue; }
      const u = `https://ui.shadcn.com/r/styles/${style}/${name}.json`;
      const body = await get(u);
      if (!body) { res.items.push({ name, missing: true, url: u }); continue; }
      res.urls.push(u);
      const it = JSON.parse(body);
      const src = (it.files || []).map((f) => f.content).join('\n');
      fs.writeFileSync(path.join(RAW, `shadcn-${style}-${name}.tsx`), src);
      res.items.push({ name, style, url: u, deps: (it.dependencies || []).filter((d) => d !== 'cn'), regDeps: it.registryDependencies || [], ...analyzeTsx(src) });
    }
  }
  // packages: the prompt's + npm deps of the shadcn items (sonner)
  const pkgs = new Set(opt.pkg);
  for (const it of res.items) for (const d of it.deps || []) if (!UTIL_PKGS.has(d)) pkgs.add(d.replace(/@[\d^~].*$/, ''));
  for (const pkg of pkgs) {
    const v = versions[pkg]?.version;
    if (!v) { res.packages.push({ pkg, error: 'not in lockfile' }); continue; }
    const listUrl = `https://data.jsdelivr.com/v1/packages/npm/${pkg}@${v}?structure=flat`;
    const list = JSON.parse((await get(listUrl)) || '{"files":[]}').files.map((f) => f.name);
    res.urls.push(listUrl);
    const cdn = (p) => `https://cdn.jsdelivr.net/npm/${pkg}@${v}${p}`;
    const P = { pkg, version: v, files: list.length };
    const dir = `/${KEBAB}/`;
    if (list.some((f) => f.startsWith(dir))) {
      // Base UI-like: <type>/index.parts.d.ts + one .d.ts per part
      const partsFile = list.find((f) => f === `${dir}index.parts.d.ts`) || list.find((f) => f === `${dir}index.d.ts`);
      const partsSrc = partsFile ? await get(cdn(partsFile)) : '';
      if (partsFile) res.urls.push(cdn(partsFile));
      const parts = [...(partsSrc || '').matchAll(/export \{ (\w+) as (\w+) \} from "\.\/([\w/]+)\.js"/g)].map((m) => ({ part: m[2], name: m[1], file: `${dir}${m[3]}.d.ts` }));
      P.dtsFiles = list.filter((f) => f.startsWith(dir) && f.endsWith('.d.ts')).length;
      P.parts = [];
      const extFiles = new Map();
      await Promise.all(parts.map(async (pt) => {
        if (!list.includes(pt.file)) return P.parts.push({ part: pt.part, missing: true });
        const s = (await get(cdn(pt.file))) || '';
        res.urls.push(cdn(pt.file));
        const ifs = interfaces(s);
        const own = ifs[`${pt.name}Props`] || { props: [], extends: '' };
        const imports = [...s.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+"(\.[^"]+)"/g)].map((m) => ({ names: m[1].split(',').map((x) => x.replace(/\btype\b/, '').trim()), file: path.posix.normalize(path.posix.join(path.posix.dirname(pt.file), m[2].replace(/\.js$/, '.d.ts'))) }));
        const ext = [];
        for (const imp of imports) {
          if (/internals\/types/.test(imp.file)) continue;
          for (const nm of imp.names) if (new RegExp(`\\b${nm}\\b`).test(own.extends) || own.props.some((p) => new RegExp(`\\b${nm}\\b`).test(p.type))) ext.push({ nm, file: imp.file });
        }
        for (const e of ext) extFiles.set(e.file, true);
        P.parts.push({ part: pt.part, name: pt.name, file: pt.file, extends: own.extends, props: own.props, ext, renders: s.match(/Renders an? `<(\w+)>`/)?.[1] || (/Doesn't render its own/.test(s) ? 'none' : '') });
      }));
      // one level of shared types/interfaces (Side, Align, UseAnchorPositioningSharedParameters)
      const shared = {};
      await Promise.all([...extFiles.keys()].map(async (f) => {
        if (!list.includes(f)) return;
        const s = (await get(cdn(f))) || '';
        res.urls.push(cdn(f));
        shared[f] = { ifs: interfaces(s), types: typeAliases(s) };
      }));
      const usedShared = new Set();
      for (const pt of P.parts) {
        if (!pt.ext) continue;
        const omit = [...(pt.extends.matchAll(/Omit<(\w+),\s*([^>]+)>/g))].reduce((a, m) => ((a[m[1]] = m[2].match(/'(\w+)'/g)?.map((x) => x.slice(1, -1)) || []), a), {});
        pt.types = {};
        for (const e of pt.ext) {
          const sh = shared[e.file];
          if (!sh) continue;
          if (sh.types[e.nm]) { pt.types[e.nm] = sh.types[e.nm]; usedShared.add(e.file); }
          if (sh.ifs[e.nm] && new RegExp(`\\b${e.nm}\\b`).test(pt.extends)) {
            usedShared.add(e.file);
            for (const p of sh.ifs[e.nm].props) if (!(omit[e.nm] || []).includes(p.name) && !pt.props.some((q) => q.name === p.name)) pt.props.push({ ...p, inherited: true });
            for (const p of sh.ifs[e.nm].props) for (const tn of Object.keys(sh.types)) if (new RegExp(`\\b${tn}\\b`).test(p.type)) pt.types[tn] = sh.types[tn];
          }
        }
      }
      const unused = [...extFiles.keys()].filter((f) => !usedShared.has(f)).map(cdn);
      res.urls = res.urls.filter((u) => !unused.includes(u));
      P.parts = P.parts.filter((p) => !/^(Handle|createHandle)$/.test(p.part));
      res.urls = res.urls.filter((u) => !/Handle\.d\.ts$/.test(u));
      P.parts.sort((a, b) => parts.findIndex((x) => x.part === a.part) - parts.findIndex((x) => x.part === b.part));
    } else {
      // plain package (sonner): its types entry + a stylesheet if it ships one
      const pj = JSON.parse((await get(cdn('/package.json'))) || '{}');
      res.urls.push(cdn('/package.json'));
      let entry = pj.types || pj.typings || pj.exports?.['.']?.import?.types || pj.exports?.['.']?.types;
      if (entry) entry = '/' + entry.replace(/^\.\//, '');
      if (!entry || !list.includes(entry)) entry = list.find((f) => /\/index\.d\.(m|c)?ts$/.test(f) && f.split('/').length <= 3);
      if (entry) {
        const s = (await get(cdn(entry))) || '';
        res.urls.push(cdn(entry));
        fs.writeFileSync(path.join(RAW, `${pkg.replace('/', '__')}@${v}.d.ts`), s);
        const re = new RegExp(`(${TYPE}|${KEBAB.replace(/-/g, '')})`, 'i');
        const ifs = interfaces(s), tys = typeAliases(s);
        P.entry = entry;
        P.interfaces = Object.entries(ifs).filter(([n]) => re.test(n)).map(([n, i]) => ({ n, props: i.props }));
        P.types = Object.entries(tys).filter(([n, t]) => re.test(n) && t.includes("'")).map(([n, t]) => `${n} = ${t}`);
      }
      // top-level UPPER_CASE number/px constants of the JS entry (sonner: VIEWPORT_WIDTH = 356, GAP = 14)
      let js = pj.module || pj.exports?.['.']?.import?.default || pj.exports?.['.']?.import || pj.main;
      if (typeof js === 'string') {
        js = '/' + js.replace(/^\.\//, '');
        if (list.includes(js)) {
          const s = (await get(cdn(js))) || '';
          res.urls.push(cdn(js));
          P.consts = [...new Set([...s.matchAll(/\b(?:const|var|let)\s+([A-Z][A-Z0-9_]{2,})\s*=\s*(-?[\d.]+|['"][\d.]+px['"])\s*[;,]/g)].map((m) => `${m[1]}=${m[2].replace(/['"]/g, '')}`))].slice(0, 14);
        }
      }
      const css = list.find((f) => /(^|\/)styles?\.css$/.test(f) && f.split('/').length <= 3);
      if (css) {
        const s = (await get(cdn(css))) || '';
        res.urls.push(cdn(css));
        fs.writeFileSync(path.join(RAW, `${pkg.replace('/', '__')}@${v}.css`), s);
        P.css = { file: css, ...cssDigest(s) };
      }
    }
    res.packages.push(P);
  }
  // stable order: registry items, then per package file list, entry files, parts in index order
  const rank = (u) => (u.includes('ui.shadcn.com') ? 0 : u.includes('data.jsdelivr.com') ? 1 : 2);
  res.urls = [...new Set(res.urls)].sort((x, y) => rank(x) - rank(y) || x.localeCompare(y));
  return res;
}
const LOOK_PROPS = /^(padding|gap|border|border-radius|background|color|width|max-width|height|font-size|font-weight|line-height|box-shadow|display|flex-direction|align-items|top|left|right|position)$/;
function cssDigest(s) {
  const flat = s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{([\s\S]*?\})\s*\}/g, '');
  const vars = {};
  const rules = [];
  for (const m of flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = m[1].trim().replace(/\s+/g, ' ');
    const decls = m[2].split(';').map((d) => d.trim()).filter(Boolean).map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()]);
    for (const [k, v] of decls) if (k.startsWith('--') && !(k in vars) && v.length < 40 && !/hsl|rgba?\(|#|oklch/.test(v)) vars[k] = v;
    if (/dark|rich-colors|swiping|removed|expanded|mounted|front=false|invert|\[dir=rtl\]|:hover|:focus|@keyframes|y-position|x-position/.test(sel)) continue;
    const look = decls.filter(([k]) => LOOK_PROPS.test(k));
    if (look.length && /data-/.test(sel) && sel.split(',').length <= 2) rules.push({ sel: sel.replace(/:where\(([^)]*)\)/g, '$1').replace(/\[data-sonner-toast\]\[data-styled="?true"?\]/g, 'toast'), look: look.map(([k, v]) => `${k}:${v}`).join(';') });
  }
  rules.sort((a, b) => b.look.length - a.look.length);
  return { vars, rules: rules.slice(0, 8) };
}

// ---------- ours ----------
function findOurs(shadcnNames) {
  const files = git('ls-tree', '-r', '--name-only', REF, '--', COMP).split('\n').filter((f) => /\.(t|j)sx?$/.test(f) && !/\.(spec|test|stories)\./.test(f));
  const names = new Set([TYPE.toLowerCase(), `${TYPE.toLowerCase()}v2`, ...shadcnNames.map((n) => n.replace(/-/g, ''))]);
  const byName = files.filter((f) => names.has(path.basename(f).replace(/\.\w+$/, '').toLowerCase()) || (path.basename(f) === 'index.tsx' && names.has(path.basename(path.dirname(f)).toLowerCase())));
  // a file that exports <Type>, <Type>V2, <Type>er, <Type>s or <type>() (Sonner.tsx: Toaster, toast)
  const exRe = new RegExp(`^(${TYPE})(V2|er|s|Provider|Root)?$`, 'i');
  const cand = grepL(`${TYPE}|${TYPE.toLowerCase()}`, [COMP]).filter((f) => files.includes(f));
  const src = catFiles(cand);
  const byExport = cand.filter((f) => analyzeTsx(src.get(f) || '').exports.some((e) => exRe.test(e)));
  return [...new Set([...byName, ...byExport])];
}
function gatherOurs(versions, shadcnNames) {
  const key = `v${GATHER_V}:` + git('rev-parse', `${REF}:${COMP}`).trim();
  const cf = path.join(CACHE, `gather-ours-${KEBAB}.json`);
  const c = readJSON(cf);
  if (c && c.key === key && !refresh('ours')) return { ...c, hit: true };
  const paths = findOurs(shadcnNames);
  const src = catFiles(paths);
  const files = paths.map((p) => {
    const a = analyzeTsx(src.get(p) || '');
    const libs = [...new Set(a.imports.map((i) => pkgOf(i.from)).filter((x) => x && x !== 'react'))];
    return { path: p, sha: git('log', '-1', '--format=%h', REF, '--', p).trim(), lines: (src.get(p) || '').split('\n').length, libs: libs.map((l) => `${l}${versions[l] ? ' ' + versions[l].version : ''}`), ...a };
  });
  for (const f of files) fs.writeFileSync(path.join(RAW, `ours-${f.path.replace(/\//g, '__')}`), src.get(f.path) || '');
  const out = { key, files };
  writeJSON(cf, out);
  return { ...out, hit: false };
}

// ---------- class -> number ----------
let CSSVARS = {};
let RADIUS = 8;
function loadAppCss() {
  const hit = git('grep', '-l', '--', '--radius:', REF, '--', 'apps/*/src/*.css', 'apps/*/src/**/*.css').split('\n').filter(Boolean).map((l) => l.slice(REF.length + 1));
  // Prefer an app with its own components.json (the shadcn app), else the first app CSS with --radius.
  const f = hit.find((h) => APPS.some((a) => h.startsWith(a + '/'))) || hit[0];
  if (!f) return null;
  const s = catFiles([f]).get(f) || '';
  for (const rm of s.matchAll(/:root\s*\{([^}]*)\}/g)) for (const m of rm[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) if (!(m[1] in CSSVARS)) CSSVARS[m[1]] = m[2].trim();
  const r = CSSVARS['--radius']?.match(/([\d.]+)(rem|px)/);
  if (r) RADIUS = r[2] === 'rem' ? +r[1] * 16 : +r[1];
  return f;
}
function hslHex(v) {
  const m = v?.match(/^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/);
  if (!m) return v;
  const [h, s, l] = [+m[1], +m[2] / 100, +m[3] / 100];
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))).toString(16).padStart(2, '0');
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
}
const SP = (n) => (n === 'px' ? 1 : /^[\d.]+$/.test(n) ? +n * 4 : n.startsWith('[') ? n.slice(1, -1) : n);
const MAXW = { '3xs': 256, '2xs': 288, xs: 320, sm: 384, md: 448, lg: 512, xl: 576, '2xl': 672, '3xl': 768 };
const TEXT = { xs: '12/16', sm: '14/20', base: '16/24', lg: '18/28', xl: '20/28', '2xl': '24/32' };
const WEIGHT = { thin: 100, light: 300, normal: 400, medium: 500, semibold: 600, bold: 700 };
const LEAD = { none: 1, tight: 1.25, snug: 1.375, normal: 1.5, relaxed: 1.625 };
const SHADOW = { '2xs': '0 1 0/5%', xs: '0 1 2/5%', sm: '0 1 3/10%+0 1 2 -1/10%', '': '0 1 3/10%+0 1 2 -1/10%', md: '0 4 6 -1/10%+0 2 4 -2/10%', lg: '0 10 15 -3/10%+0 4 6 -4/10%', xl: '0 20 25 -5/10%+0 8 10 -6/10%' };
const SKIP_CLASS = /^(animate-|fade-|zoom-|slide-|origin-|z-|transition|duration-|ease-|delay-|will-|cursor-|pointer-events|select-|outline|focus|ring-offset|translate-|rotate-|scale-|isolate|toaster|group$|peer$|sr-only)/;
function cls2num(raw) {
  const imp = /^!|!$/.test(raw);
  const c0 = raw.replace(/^!|!$/g, '');
  const segs = c0.split(/:(?![^[]*\])/);
  const c = segs.pop().replace(/^!|!$/g, '');
  const pre = segs.length ? segs.join(':') + ':' : '';
  if (SKIP_CLASS.test(c) || segs.some((s) => /^(data-(open|closed)|data-\[state|hover|focus)/.test(s))) return null;
  let m, v;
  if ((m = c.match(/^-?(p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|gap-x|gap-y|space-x|space-y|size|w|h|min-w|min-h|max-h|top|left|right|bottom|inset)-(.+)$/))) {
    const n = m[2];
    v = n === 'fit' ? 'HUG' : n === 'full' ? 'FILL' : n === 'auto' ? 'auto' : SP(n);
  } else if ((m = c.match(/^max-w-(.+)$/))) v = MAXW[m[1]] ?? SP(m[1]);
  else if ((m = c.match(/^text-(xs|sm|base|lg|xl|2xl)$/))) v = TEXT[m[1]];
  else if ((m = c.match(/^font-(\w+)$/)) && WEIGHT[m[1]]) v = WEIGHT[m[1]];
  else if ((m = c.match(/^leading-(.+)$/))) v = LEAD[m[1]] ? `lh ${LEAD[m[1]]}` : `lh ${SP(m[1])}`;
  else if ((m = c.match(/^rounded(?:-(none|sm|md|lg|xl|2xl|full|\[.+\]))?$/))) v = { undefined: 4, none: 0, sm: RADIUS - 4, md: RADIUS - 2, lg: RADIUS, xl: RADIUS + 4, '2xl': 16, full: 'full' }[m[1]] ?? SP(m[1]);
  else if ((m = c.match(/^border(?:-([0-9]))?$/))) v = m[1] === '0' ? 0 : `${m[1] || 1}px ${hslHex(CSSVARS['--border']) || ''}`.trim();
  else if ((m = c.match(/^shadow(?:-(2xs|xs|sm|md|lg|xl|none))?$/))) v = SHADOW[m[1] || ''] || m[1];
  else if ((m = c.match(/^(bg|text|border|fill|stroke|ring)-([a-z]+)(?:-(\d{2,3}))?(?:\/(\d+))?$/))) {
    if (m[3]) v = `${m[2]}-${m[3]}${m[4] ? '/' + m[4] + '%' : ''}`;
    else if (CSSVARS[`--${m[2]}`]) v = `${hslHex(CSSVARS[`--${m[2]}`])} (--${m[2]})`;
    else if (/^(white|black|transparent|current)$/.test(m[2])) v = m[2];
    else return { c: raw, pre, v: c };
  } else return { c: raw, pre, v: c, layout: true };
  return { c: raw, pre, v };
}

// ---------- census ----------
const ROLE = { tooltip: ['tooltip'], toast: ['status'], sonner: ['status'], dialog: ['dialog', 'alertdialog'], popover: ['dialog'], menu: ['menu'], 'dropdown-menu': ['menu'], tabs: ['tablist'], switch: ['switch'], checkbox: ['checkbox'], select: ['listbox'], combobox: ['combobox'], slider: ['slider'], progress: ['progressbar'], alert: ['alert'] };
const LIBS = { tooltip: ['react-tooltip', '@radix-ui/react-tooltip', '@base-ui/react/tooltip'], toast: ['sonner', 'react-hot-toast', 'react-toastify', '@radix-ui/react-toast', '@base-ui/react/toast'] };
function gatherCensus(ours, uiPkg) {
  const cf = path.join(CACHE, `gather-census-${KEBAB}.json`);
  const c = readJSON(cf);
  const exportsAll = [...new Set(ours.files.flatMap((f) => f.exports))].filter((n) => /^[A-Za-z]\w+$/.test(n));
  const names = exportsAll.length ? exportsAll : [TYPE];
  // Reused only for the very same commit: wrappers, hand-made ones and direct imports change
  // without touching our export names, and a cold census costs 2–5 s.
  if (c && !refresh('census') && c.oursKey === ours.key && c.sha === REF_SHA) return { ...c, hit: true };
  const oursPaths = new Set(ours.files.map((f) => f.path));
  const appOf = (p) => p.split('/').slice(0, 2).join('/');
  const isTest = (p) => /\.(spec|test|stories)\.|__tests__|\/e2e\//.test(p);
  // consumers of the components package
  const consumers = {};
  for (const f of grepL(`from ['"]${escRe(uiPkg)}`)) consumers[appOf(f)] = (consumers[appOf(f)] || 0) + 1;
  // sites of our exports (JSX for components, calls for functions)
  const comps = names.filter((n) => /^[A-Z]/.test(n));
  const fns = names.filter((n) => /^[a-z]/.test(n));
  const reParts = [...comps.map((n) => `<${n}[[:space:]>/]`), ...fns.map((n) => `[^.[:alnum:]_]${n}(\\.[a-z]+)?\\(`)];
  const candidate = grepL(reParts.join('|')).filter((p) => !oursPaths.has(p) && /\.(t|j)sx?$/.test(p));
  const src = catFiles(candidate);
  const usage = {}; // name -> {perApp:{app:[sites,files]}, files:{path:n}, props:{}, values:{}, classes:{}, inside:{}}
  const importRe = (n) => new RegExp(`import\\s*(?:type\\s*)?\\{[^}]*\\b${n}\\b[^}]*\\}\\s*from\\s*['"](${escRe(uiPkg)}[^'"]*|\\.[^'"]*)['"]`);
  for (const n of names) usage[n] = { sites: 0, perApp: {}, files: {}, props: {}, values: {}, classes: {}, inside: {}, tests: 0 };
  for (const [p, s] of src) {
    for (const n of names) {
      if (!importRe(n).test(s) && !p.startsWith(COMP)) continue;
      const U = usage[n];
      const re = /^[A-Z]/.test(n) ? new RegExp(`<${n}(?=[\\s>/])`, 'g') : new RegExp(`(?<![.\\w])${n}(\\.\\w+)?\\(`, 'g');
      let m, k = 0;
      while ((m = re.exec(s))) {
        k++;
        if (isTest(p)) continue;
        if (/^[A-Z]/.test(n)) {
          // opening tag up to the matching '>' (braces respected)
          let i = m.index + n.length + 1, d = 0;
          while (i < s.length && !(d === 0 && s[i] === '>')) { if (s[i] === '{') d++; else if (s[i] === '}') d--; i++; }
          const tag = s.slice(m.index, i);
          for (const am of tag.matchAll(/\s([a-zA-Z][\w-]*)=(?:"([^"]*)"|\{\s*['"]([^'"]*)['"]\s*\}|\{)/g)) {
            U.props[am[1]] = (U.props[am[1]] || 0) + 1;
            const val = am[2] ?? am[3];
            if (val != null && am[1] !== 'className' && val.length < 30) (U.values[am[1]] ||= {})[val] = (U.values[am[1]][val] || 0) + 1;
            if (am[1] === 'className') for (const cl of (val ?? (tag.match(/className=\{cn\(\s*['"`]([^'"`]*)/)?.[1] || '')).split(/\s+/).filter(Boolean)) U.classes[cl] = (U.classes[cl] || 0) + 1;
            if (am[1] === 'className' && val == null) U.props['className={…}'] = (U.props['className={…}'] || 0) + 1;
          }
          if (!tag.endsWith('/')) {
            const end = s.indexOf(`</${n}>`, i);
            const inner = end > 0 ? s.slice(i + 1, Math.min(end, i + 2000)) : '';
            const feat = { 'Kbd/shortcut': /Kbd|[Ss]hortcut|[Hh]otkey/, icon: /Icon\b|<svg|lucide/, list: /<ul|<li|\.map\(/, image: /<img|<Image/, 'link/button': /<a\s|<Link|<button|Button/, 'title+text': /<(p|h\d|strong)\b/ };
            for (const [fk, fr] of Object.entries(feat)) if (fr.test(inner)) U.inside[fk] = (U.inside[fk] || 0) + 1;
          }
        } else {
          const open = s.indexOf('(', m.index);
          let i = open + 1, d = 1;
          while (i < s.length && d && i < open + 1500) { if ('({['.includes(s[i])) d++; else if (')}]'.includes(s[i])) d--; i++; }
          const call = s.slice(open + 1, i - 1);
          const variant = m[1] ? m[1].slice(1) : null;
          if (variant) (U.values['.method'] ||= {})[variant] = (U.values['.method'][variant] || 0) + 1;
          if (call.trim().startsWith('{')) {
            let depth = 0, top = '';
            for (const ch of call) { if ('({['.includes(ch)) depth++; if (')}]'.includes(ch)) depth--; if (depth <= 1) top += ch; }
            for (const km of top.matchAll(/[{,]\s*(\w+)\s*(?=[:,}])/g)) U.props[km[1]] = (U.props[km[1]] || 0) + 1;
            for (const vm of top.matchAll(/[{,]\s*(\w+)\s*:\s*['"]([\w-]{1,24})['"]/g)) (U.values[vm[1]] ||= {})[vm[2]] = (U.values[vm[1]][vm[2]] || 0) + 1;
          }
        }
      }
      if (!k) continue;
      if (isTest(p)) { U.tests += k; continue; }
      U.sites += k;
      const a = (U.perApp[appOf(p)] ||= [0, 0]);
      a[0] += k; a[1]++;
      U.files[p] = k;
    }
  }
  // wrappers: components named …<Type>… defined in apps/libs that render one of ours
  const wrappers = [];
  const wDefs = git('grep', '-n', '-E', `(function|const) [A-Z][A-Za-z]*${TYPE}[A-Za-z]*[ (=<:]`, REF, '--', 'apps', 'libs').split('\n').filter(Boolean);
  const wFiles = [...new Set(wDefs.map((l) => l.slice(REF.length + 1).split(':')[0]))].filter((p) => !isTest(p) && !oursPaths.has(p));
  const wSrc = catFiles(wFiles);
  for (const l of wDefs) {
    const [p, , ...rest] = l.slice(REF.length + 1).split(':');
    if (!wSrc.has(p)) continue;
    const nm = rest.join(':').match(/(?:function|const) ([A-Z]\w*)/)?.[1];
    const s = wSrc.get(p);
    if (!nm || names.includes(nm) || !names.some((n) => (/^[A-Z]/.test(n) ? s.includes(`<${n}`) : s.includes(`${n}(`)))) continue;
    if (wrappers.some((w) => w.name === nm)) continue;
    wrappers.push({ name: nm, path: p });
  }
  if (wrappers.length) {
    const ws = grepL(wrappers.map((w) => `<${w.name}[[:space:]>/]`).join('|'));
    const wsSrc = catFiles(ws.filter((p) => !isTest(p)));
    for (const w of wrappers) { w.sites = 0; w.files = 0; for (const [, s] of wsSrc) { const k = (s.match(new RegExp(`<${w.name}(?=[\\s>/])`, 'g')) || []).length; if (k) { w.sites += k; w.files++; } } }
    wrappers.sort((a, b) => b.sites - a.sites);
  }
  // hand-made ones
  const hand = [];
  const roles = ROLE[KEBAB] || [];
  for (const r of roles) {
    const fs_ = grepL(`role=["']${r}["']`).filter((p) => !oursPaths.has(p) && !isTest(p));
    if (fs_.length) hand.push({ what: `role="${r}"`, files: fs_.length, eg: fs_.slice(0, 3) });
  }
  if (KEBAB === 'tooltip') {
    const t = grepL(`<(button|span|div|td|th|a|p|img|li)[[:space:]][^>]*[[:space:]]title=`).filter((p) => !isTest(p));
    hand.push({ what: 'native title= on elements', files: t.length, eg: t.slice(0, 3) });
    const hv = grepL(`group-hover:[^"]*(visible|block|flex)[^"]*absolute|absolute[^"]*group-hover:(visible|block|flex)`).filter((p) => !isTest(p));
    if (hv.length) hand.push({ what: 'own hover boxes (group-hover + absolute; check by eye)', files: hv.length, eg: hv.slice(0, 3) });
  }
  const libList = [...new Set([...(LIBS[KEBAB] || []), ...ours.files.flatMap((f) => f.libs.map((l) => l.split(' ')[0])).filter((l) => !UTIL_PKGS.has(l))])];
  for (const lib of libList) {
    const fs_ = grepL(`from ['"]${escRe(lib)}['"]`).filter((p) => !oursPaths.has(p) && !isTest(p));
    if (fs_.length) hand.push({ what: `imports ${lib} directly`, files: fs_.length, eg: fs_.slice(0, 3) });
  }
  const named = grepL(`import[^;]*\\b${TYPE}\\b[^;]*from ['"][^.'"][^'"]*['"]`).filter((p) => !isTest(p));
  const namedSrc = catFiles(named);
  const otherLib = {};
  for (const [p, s] of namedSrc) for (const m of s.matchAll(new RegExp(`import\\s*\\{[^}]*\\b${TYPE}\\b[^}]*\\}\\s*from\\s*['"]([^'"]+)['"]`, 'g'))) if (!m[1].startsWith(uiPkg) && !libList.includes(m[1])) (otherLib[m[1]] ||= []).push(p);
  for (const [lib, ps] of Object.entries(otherLib)) hand.push({ what: `${TYPE} from ${lib}`, files: ps.length, eg: ps.slice(0, 2) });
  const copies = git('ls-tree', '-r', '--name-only', REF, '--', 'apps', 'libs').split('\n').filter((p) => new RegExp(`(^|/)${TYPE}(V\\d)?\\.tsx$`, 'i').test(p) && !oursPaths.has(p) && !isTest(p));
  if (copies.length) hand.push({ what: `other ${TYPE}*.tsx files`, files: copies.length, eg: copies.slice(0, 4) });
  const out = { sha: REF_SHA, oursKey: ours.key, consumers, usage, wrappers: wrappers.slice(0, 8), hand };
  writeJSON(cf, out);
  writeJSON(path.join(RAW, `census-${KEBAB}-files.json`), Object.fromEntries(Object.entries(usage).map(([n, u]) => [n, u.files])));
  return { ...out, hit: false };
}

// ---------- digest ----------
const short = (p) => p.split('/').slice(-2).join('/');
const top = (o, n = 6) => Object.entries(o || {}).sort((a, b) => b[1] - a[1]).slice(0, n);
const fmtTop = (o, n = 6) => top(o, n).map(([k, v]) => `${k} ${v}`).join(' · ');
function tokenFor(tok, cl) {
  if (!tok) return undefined;
  const base = cl.replace(/^!|!$/g, '').split(/:(?![^[]*\])/).pop().replace(/^!|!$/g, '');
  for (const k of [cl, base]) if (Object.hasOwn(tok, k)) return tok[k];
  const hit = Object.keys(tok).find((k) => k === base || k.startsWith(base + ' ') || k.split(/\s*\/\s*/).includes(base));
  return hit ? tok[hit] : undefined;
}
function classLine(classes, tok0, miss) {
  let tok = tok0;
  const out = [];
  let sides = 0;
  const bare = (x) => x.replace(/^!|!$/g, '').split(/:(?![^[]*\])/).pop().replace(/^!|!$/g, '');
  const list = classes.split(/\s+/);
  const size = list.find((x) => /^text-(xs|sm|base|lg|xl|2xl)$/.test(bare(x)));
  const weight = list.find((x) => /^font-(normal|medium|semibold|bold)$/.test(bare(x)));
  const combo = size && tok ? tok[`${bare(size)} ${bare(weight || 'font-normal')}`] || (weight ? undefined : tok[bare(size)]) : undefined;
  if (combo) { tok = { ...tok, [bare(size)]: combo }; if (weight) tok[bare(weight)] = '↑'; }
  for (const cl of list) {
    if (/^data-\[side=|^\*\*:|^has-/.test(cl)) { sides++; continue; }
    if (/^\[|^--|var\(|\(--|^group\/|^data-(behind|expanded|starting|ending|limited|swip)/.test(cl)) continue;
    const r = cls2num(cl);
    if (!r) continue;
    const t = tokenFor(tok, cl);
    if (!r.layout && tok && !t && /^(bg|text|border|fill|stroke|rounded|shadow|font)-|^(border|rounded|shadow)$/.test(bare(cl)) && !/^(bg-transparent|border-0|shadow-none)$/.test(cl.replace(/^!|!$/g, ''))) miss.add(bare(cl));
    const label = r.layout || String(r.v) === cl.replace(/^!|!$/g, '') ? `${r.pre}${r.v}` : `${r.c}→${r.v}`;
    out.push(label + (t ? ` [${t}]` : ''));
  }
  if (sides) out.push(`+${sides} side/slot classes`);
  return out.join(' · ');
}

function mergeGroups(groups, tok, miss) {
  const m = new Map();
  for (const g of groups) { const l = classLine(g.classes, tok, miss); if (!l) continue; if (!m.has(l)) m.set(l, []); if (!m.get(l).includes(g.label)) m.get(l).push(g.label); }
  return [...m].map(([l, labels]) => [l, labels.join(', ')]);
}
function compressUrls(urls) {
  // group same-directory-prefix .d.ts files into one brace entry: …/toast/{a,b/c}.d.ts
  const out = [], groups = new Map();
  for (const u of urls) {
    const m = u.match(/^(https:\/\/cdn\.jsdelivr\.net\/npm\/[^/]+(?:\/[^/@]+)?@[^/]+\/[\w-]+\/)(.+)\.d\.ts$/);
    if (m) { if (!groups.has(m[1])) { groups.set(m[1], []); out.push(m[1]); } groups.get(m[1]).push(m[2]); } else out.push(u);
  }
  return out.map((u) => (groups.has(u) ? (groups.get(u).length > 1 ? `${u}{${groups.get(u).join(',')}}.d.ts` : `${u}${groups.get(u)[0]}.d.ts`) : u));
}

async function main() {
  const lines = [];
  const P = (s = '') => lines.push(s);
  const uiPkgJson = path.posix.join(COMP, 'package.json');
  const uiPkg = parseJSON(catFiles([uiPkgJson]).get(uiPkgJson) ?? '')?.name || COMP;
  const cssFile = loadAppCss();
  // ours first (its imports steer which shadcn items/packages matter)
  const prelimNames = [KEBAB];
  const ours0 = gatherOurs({}, prelimNames);
  const oursLibs = [...new Set(ours0.files.flatMap((f) => f.libs.map((l) => l.split(' ')[0])))];
  const versions = {};
  for (const p of new Set([...opt.pkg, ...oursLibs])) { const v = resolveVersion(p); if (v) versions[p] = v; }
  const t1 = Date.now();
  const base = await gatherBase(versions, oursLibs);
  for (const it of base.items) for (const d of it.deps || []) { const pk = d.replace(/@[\d^~].*$/, ''); if (!versions[pk]) { const v = resolveVersion(pk); if (v) versions[pk] = v; } }
  const tBase = Date.now() - t1;
  const shadcnNames = base.items.filter((i) => !i.missing).map((i) => i.name);
  const ours = shadcnNames.some((n) => n !== KEBAB) && !ours0.files.length ? gatherOurs(versions, [KEBAB, ...shadcnNames]) : ours0;
  for (const f of ours.files) f.libs = f.libs.map((l) => { const n = l.split(' ')[0]; return versions[n] ? `${n} ${versions[n].version}` : l; });
  const t2 = Date.now();
  const census = gatherCensus(ours, uiPkg);
  const tCensus = Date.now() - t2;
  const tokFile = opt.file ? path.join(CACHE, `tokens-${opt.file}.json`) : null;
  const tok = tokFile ? readJSON(tokFile)?.classes : null;
  const baseHit = stats.net === 0;
  writeJSON(path.join(CACHE, `gather-base-${KEBAB}-${Object.entries(versions).filter(([k]) => opt.pkg.includes(k) || base.packages.some((p) => p.pkg === k)).map(([k, v]) => `${k.replace('/', '__')}@${v.version}`).join('+')}.json`), base);

  P(`# gather ${TYPE} · ${BASE} · ${REF} ${REF_SHA.slice(0, 9)} · components ${COMP} (${COMP_HOW}) · ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  P(`cache: base ${baseHit ? 'hit' : `miss (${stats.net} fetched, ${stats.netHit} cached)`} · ours ${ours.hit ? 'hit' : 'miss'} · census ${census.hit ? 'hit' : 'miss'}${census.note ? ` (${census.note})` : ''} · tokens ${tok ? `tokens-${opt.file}.json` : opt.file ? 'none yet → tools/tokens.mjs map (plan.md)' : '— (no --file)'}`);
  if (stats.netMiss.length) P(`404/failed: ${stats.netMiss.join(' ')}`);
  P('');
  P(`## Versions (${LOCK ? 'pnpm-lock' : NPMLOCK ? 'package-lock' : 'no lockfile'} at ${REF} ${REF_SHA.slice(0, 9)})`);
  P(Object.entries(versions).map(([k, v]) => `${k} ${v.version}${v.range ? ` (${v.range}, ${v.from})` : ` (${v.from})`}`).join(' · ') || '—');
  P('');
  P('## Base');
  for (const it of base.items) {
    if (it.missing) { P(`shadcn ${it.name}: not in the registry index`); continue; }
    P(`shadcn ${it.style}/${it.name}.json · deps ${it.deps.join(', ') || '—'} · registryDeps ${it.regDeps.join(', ') || '—'}`);
    P(`  parts: ${it.parts.join(' ') || '—'} · slots: ${it.slots.join(' ') || '—'}`);
    if (it.defaults.length) P(`  defaults: ${it.defaults.join(' ')}`);
    if (Object.keys(it.cvaVariants).length) P(`  variants: ${Object.entries(it.cvaVariants).map(([k, v]) => `${k}=${v.join('|')}`).join(' · ')}`);
    for (const [l, labels] of mergeGroups(it.groups.slice(0, 10), null, new Set())) P(`  ${labels}: ${l.length > 420 ? l.slice(0, 417) + '…' : l}`);
    const stItem = fmtStates(statesStyled(it.groups.map((g) => g.classes)));
    if (stItem) P(`  states styled: ${stItem}`);
  }
  for (const pk of base.packages) {
    if (pk.error) { P(`${pk.pkg}: ${pk.error}`); continue; }
    if (pk.parts) {
      P(`${pk.pkg} ${pk.version} /${KEBAB}/ (${pk.dtsFiles} .d.ts) parts: ${pk.parts.map((p) => p.part + (p.renders ? `<${p.renders}>` : '')).join(' ')}`);
      const types = {};
      for (const pt of pk.parts) {
        Object.assign(types, pt.types || {});
        const props = (pt.props || []).filter((p) => !SKIP_PROP.test(p.name));
        if (props.length) P(`  ${pt.part}: ${props.slice(0, 8).map(fmtProp).join(' · ')}${props.length > 8 ? ` · +${props.length - 8}` : ''}`);
      }
      const tl = Object.entries(types).filter(([, t]) => t.includes("'")).map(([k, t]) => `${k} = ${t}`);
      if (tl.length) P(`  types: ${tl.join(' · ')}`);
    } else {
      P(`${pk.pkg} ${pk.version} (no /${KEBAB}/ folder; entry ${pk.entry || '—'})`);
      for (const t of (pk.types || []).filter((t) => /^\w+ = ('[^']*'\s*\|?\s*)+$/.test(t))) P(`  ${t}`);
      for (const i of pk.interfaces || []) { const pr = i.props.filter((p) => !SKIP_PROP.test(p.name)); if (pr.length > 1) P(`  ${i.n}: ${pr.slice(0, 16).map((p) => `${p.name}${p.opt ? '?' : ''}${p.def ? `=${p.def}` : ''}`).join(' ')}${pr.length > 16 ? ` +${pr.length - 16}` : ''}`); }
      if (pk.consts?.length) P(`  ${pk.pkg} js consts: ${pk.consts.join(' ')}`);
      if (pk.css) {
        P(`  ${pk.css.file} vars: ${Object.entries(pk.css.vars).filter(([k, v]) => !/margin|transform|-start|-end|offset/.test(k) && /^\d+px$|^var\(--gray/.test(v)).slice(0, 8).map(([k, v]) => `${k}:${v}`).join(' ')}`);
        for (const r of pk.css.rules.slice(0, 5)) P(`  css ${r.sel.length > 70 ? r.sel.slice(0, 67) + '…' : r.sel} { ${r.look.length > 260 ? r.look.slice(0, 257) + '…' : r.look} }`);
      }
    }
  }
  P('');
  P(`## Ours (${COMP}, from ${REF}; app css ${cssFile || '—'}: --radius ${RADIUS}px)`);
  if (!ours.files.length) P(`no ${TYPE} component under ${COMP} → the look is the base's (shadcn file); say so on the board`);
  const miss = new Set();
  for (const f of ours.files) {
    const libs = f.libs.filter((l) => !UTIL_PKGS.has(l.split(' ')[0]));
    const lag = libs.filter((l) => !opt.pkg.includes(l.split(' ')[0]) && /radix|base-ui|sonner|aria|mui|headless/.test(l));
    P(`${f.path} @${f.sha} (${f.lines} lines) · built on ${libs.join(', ') || '—'}${lag.length ? `  ⚠ base is ${opt.pkg.join(', ')}` : ''}`);
    P(`  exports: ${f.exports.join(' ')}${f.parts.length ? ` · parts: ${f.parts.join(' ')}` : ''}${f.slots.length ? ` · slots: ${f.slots.join(' ')}` : ''}`);
    if (f.defaults.length) P(`  defaults: ${f.defaults.join(' ')}`);
    if (Object.keys(f.cvaVariants).length) P(`  cva: ${Object.entries(f.cvaVariants).map(([k, v]) => `${k}=${v.join('|')}`).join(' · ')}`);
    const un = f.unions.filter((u) => u.split('|').length > 2);
    if (un.length) P(`  unions: ${un.slice(0, 4).join(' · ')}`);
    for (const [l, labels] of mergeGroups(f.groups.slice(0, 24), tok, miss)) P(`  ${labels}: ${l}`);
    // the states record's Code column (CONTRACT §3a): which states these classes style
    const stOurs = fmtStates(statesStyled(f.groups.map((g) => g.classes)));
    P(`  states styled: ${stOurs || 'none (no hover/focus/disabled/aria/data classes)'}`);
  }
  if (tok && miss.size) P(`  not in token cache: ${[...miss].join(' ')} → check DTCG sources and regenerate the map`);
  P('');
  P(`## Census (${REF}; ${uiPkg})`);
  P(`importers: ${fmtTop(census.consumers, 8) || '—'}`);
  const used = Object.entries(census.usage).filter(([, u]) => u.sites).sort((a, b) => b[1].sites - a[1].sites);
  const main = (used.find(([n]) => /Content|Popup/.test(n)) || used.find(([n]) => /^[a-z]/.test(n)) || used[0] || [])[0];
  const rest = used.filter(([n]) => n !== main);
  if (rest.length) P(`other exports: ${rest.map(([n, u]) => `${n} ${u.sites}`).join(' · ')}`);
  for (const [n, u] of used.filter(([n]) => n === main)) {
    P(`${n} (main part): ${u.sites} sites — ${Object.entries(u.perApp).sort((a, b) => b[1][0] - a[1][0]).map(([a, [s, f]]) => `${a.split('/')[1]} ${s}/${f}f`).join(' · ')}${u.tests ? ` (+${u.tests} in tests)` : ''}`);
    if (Object.keys(u.props).length) P(`  props: ${fmtTop(u.props, 9)}`);
    const vals = Object.entries(u.values).filter(([k]) => k !== 'id' && k !== 'testId' && k !== 'data-testid').map(([k, v]) => `${k}=${top(v, 6).map(([a, b]) => `${a} ${b}`).join('|')}`);
    if (vals.length) P(`  values: ${vals.slice(0, 5).join(' · ')}`);
    if (Object.keys(u.classes).length) P(`  className: ${fmtTop(u.classes, 10)}`);
    if (Object.keys(u.inside).length) P(`  inside: ${fmtTop(u.inside)}`);
    P(`  top files: ${top(u.files, 4).map(([p, k]) => `${short(p)} ${k}`).join(' · ')}`);
  }
  if (!used.length) P('our component: 0 sites');
  if (census.wrappers.length) P(`wrappers: ${census.wrappers.map((w) => `${w.name} ${w.sites ?? 0} (${short(w.path)})`).join(' · ')}`);
  for (const h of census.hand) P(`hand-made: ${h.what} — ${h.files} files (e.g. ${h.eg.slice(0, 2).map(short).join(', ')})`);
  P('');
  P(`## Raw (read only if the digest is not enough): ${rel(CACHE)}/ gather-{base,ours,census}-${KEBAB}*.json · raw/shadcn-*.tsx · raw/ours-* · raw/*.d.ts|css · raw/census-${KEBAB}-files.json · raw/net/ (every URL body)`);
  P(`builtFrom: ${JSON.stringify([...compressUrls(base.urls.filter((u) => !u.endsWith('index.json'))), ...ours.files.map((f) => `repo:${f.path}`)])}`);
  P(`timings: base ${tBase}ms · census ${tCensus}ms`);
  // CONTRACT §2 (type record) + §3 (draft / board / mapping), cut fresh each run so the agent
  // reads exactly that part without a grep for line numbers
  const contractPath = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'CONTRACT.md');
  if (fs.existsSync(contractPath)) {
    const c = fs.readFileSync(contractPath, 'utf8');
    const from = c.search(/^## 2\. /m), to = c.search(/^## 4\. /m);
    if (from >= 0 && to > from) {
      fs.writeFileSync(path.join(CACHE, 'contract-3.md'), `<!-- cut from ${rel(contractPath)} §2–§3 by gather.mjs; do not edit -->\n` + c.slice(from, to));
      lines.splice(lines.findIndex((l) => l.startsWith('## Raw')), 0, `contract: ${rel(CACHE)}/contract-3.md (CONTRACT §2 type + §3 draft/board/mapping + §3a states, fresh)`, '');
    }
  }
  const out = lines.join('\n');
  fs.writeFileSync(path.join(CACHE, `gather-digest-${KEBAB}.md`), out + '\n');
  process.stdout.write(out + '\n');
}
main().catch((e) => { console.error('gather failed:', e.stack || e); process.exit(1); });
