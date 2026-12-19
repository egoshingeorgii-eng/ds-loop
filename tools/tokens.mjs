#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { bundleResolver, combineFigma, json, views } from './tokens-format.mjs';
import { importCss, importJson, importTailwind, readTailwindConfig } from './tokens-theme.mjs';
import { classMap, diffTokens } from './tokens-compare.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const usage = `Usage: node tools/tokens.mjs <command> [options]

  import <theme.css|tailwind.config.*|tokens.json> ... [--ref SHA] [--repo DIR] [--file KEY]
  figma-script inventory <variable|paint|text|effect|grid|motion> [offset] [limit]
  figma-script batch <kind> <ID> ...
  figma-cache <batch.json> ... --file KEY [--inventory inventory.json] ...
  diff [--figma FILE --code FILE | --file KEY] [--target ID] [--previous inspection.json]
  map [--figma FILE --code FILE | --file KEY]

--out FILE writes output atomically. --cache DIR overrides the DS Loop .cache directory.
--root-px N sets the rem basis (default 16). --file KEY defaults import/map to cache output.
--format css|tailwind|json overrides detection for import. Without --out, diff prints JSON.`;

function loadJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function output(value, file) {
  if (!file || file === '-') {
    process.stdout.write(json(value));
    return;
  }
  const temp = file + '.' + randomUUID() + '.tmp';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(temp, json(value), { mode: 0o600, flag: 'wx' });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function reader(repo, ref) {
  const cache = new Map();
  const read = (file) => {
    if (!cache.has(file)) cache.set(file, ref
      ? execFileSync('git', ['-C', repo, 'show', ref + ':' + file], { encoding: 'utf8', maxBuffer: 64 << 20 })
      : fs.readFileSync(path.resolve(repo, file), 'utf8'));
    return cache.get(file);
  };
  const document = (file, parsed) => ({
    doc: parsed ?? JSON.parse(read(file)),
    load: (relative) => {
      const decoded = decodeURIComponent(relative);
      if (/^(?:[\w+.-]+:|[\\/])/.test(decoded)) throw Error('Resolver sources must be relative local files: ' + relative);
      const sibling = path.normalize(path.join(path.dirname(file), decoded));
      return document(sibling);
    },
  });
  return { read, document };
}

function importFiles(files, opt, rootPx) {
  const repo = path.resolve(opt.repo ?? '.');
  const ref = opt.ref && execFileSync('git', ['-C', repo, 'rev-parse', '--verify', '--end-of-options', opt.ref + '^{commit}'],
    { encoding: 'utf8' }).trim();
  const { read, document } = reader(repo, ref);
  if (!files.length) throw Error('Pass the product theme source(s)');
  const format = opt.format ?? (/\.css$/i.test(files[0]) ? 'css' :
    /\.json$/i.test(files[0]) ? 'json' : 'tailwind');
  if (format === 'css') return importCss(files.map((source) => ({ source, text: read(source) })), rootPx);
  if (files.length !== 1) throw Error('Pass one JSON or Tailwind theme source');
  const [source] = files, text = read(source);
  if (format === 'tailwind') {
    if (/\.json$/i.test(source)) {
      const input = JSON.parse(text);
      return importTailwind(input.theme ?? input, source);
    }
    return readTailwindConfig(text, source);
  }
  if (format !== 'json') throw Error('Unknown input format ' + format);
  const doc = importJson(JSON.parse(text), source);
  return bundleResolver(doc, document(source, doc).load);
}

function figmaScript([command, kind, ...args]) {
  if (!['variable', 'paint', 'text', 'effect', 'grid', 'motion'].includes(kind)) throw Error('Pass an inventory kind');
  if (command !== 'inventory' && command !== 'batch') throw Error('Pass inventory or batch');
  const offset = Number(args[0] ?? 0), limit = Number(args[1] ?? 100);
  if (command === 'inventory' && (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100))
    throw Error('Pass a nonnegative offset and a limit between 1 and 100');
  if (command === 'batch' && (!args.length || new Set(args).size !== args.length)) throw Error('Pass unique IDs from the inventory');
  const source = fs.readFileSync(path.join(root, 'skill/figma-helpers.js'), 'utf8');
  process.stdout.write('const H = (function (figma) {\n' + source + '\n})(figma);\nreturn await H.' +
    (command === 'inventory' ? 'dtcgInventory(' + JSON.stringify(kind) + ', ' + offset + ', ' + limit + ');\n' :
      'exportDtcg(' + JSON.stringify(kind) + ', ' + JSON.stringify(args) + ');\n'));
}

function checkInventory(doc, files) {
  const groups = new Map();
  for (const file of files) {
    const page = loadJson(file);
    if (!Array.isArray(page.items) || !Number.isInteger(page.total) || page.total < 0) throw Error('Expected a Figma inventory page');
    if (!groups.has(page.kind)) groups.set(page.kind, { total: page.total, ids: new Set() });
    const group = groups.get(page.kind);
    if (group.total !== page.total) throw Error('Inventory changed during export');
    for (const item of page.items) group.ids.add(item.id);
  }
  const entries = new Set();
  for (const view of views(doc).values()) for (const e of view.values()) entries.add(e.meta?.variable?.id ?? e.meta?.styleId);
  const expected = new Set();
  for (const [kind, group] of groups) {
    if (group.ids.size !== group.total) throw Error('Incomplete Figma inventory for ' + kind);
    for (const id of group.ids) expected.add(id);
  }
  if (expected.size !== entries.size || [...expected].some((id) => !entries.has(id)))
    throw Error('Figma batch IDs do not match the supplied inventory');
}

function main() {
  const [command, ...args] = process.argv.slice(2);
  const { values: opt, positionals: files } = parseArgs({ args, allowPositionals: true, options: {
    file: { type: 'string' }, cache: { type: 'string' }, out: { type: 'string' },
    figma: { type: 'string' }, code: { type: 'string' }, previous: { type: 'string' },
    target: { type: 'string' }, 'root-px': { type: 'string' }, inventory: { type: 'string', multiple: true },
    ref: { type: 'string' }, repo: { type: 'string' }, format: { type: 'string' }, help: { type: 'boolean' },
  } });
  if (opt.help || !command || command === '--help') return console.log(usage);
  if (opt.file && !/^[a-z0-9]+$/i.test(opt.file)) throw Error('Invalid Figma file key');
  const rootPx = Number(opt['root-px'] ?? 16);
  if (!Number.isFinite(rootPx) || rootPx <= 0) throw Error('--root-px must be positive');
  const cache = path.resolve(opt.cache ?? path.join(root, '.cache'));
  const cacheFile = (name) => opt.file ? path.join(cache, name + '-' + opt.file + '.json') : undefined;
  const figmaFile = opt.figma ?? cacheFile('figma-tokens');
  const codeFile = opt.code ?? cacheFile('code-tokens');
  if (command === 'import') return output(importFiles(files, opt, rootPx), opt.out ?? cacheFile('code-tokens'));
  if (command === 'figma-script') return figmaScript(files);
  if (command === 'figma-cache') {
    if (!opt.out && !figmaFile) throw Error('Pass --file KEY or --out FILE');
    if (!files.length && !opt.inventory?.length) throw Error('Pass Figma batch files or an empty inventory');
    const doc = combineFigma(files.map(loadJson));
    if (opt.inventory) checkInventory(doc, opt.inventory);
    return output(doc, opt.out ?? figmaFile);
  }
  if (command !== 'map' && command !== 'diff') throw Error(usage);
  if (!figmaFile || !codeFile) throw Error('Pass --file KEY or both --figma and --code');
  const { document } = reader(process.cwd());
  const figma = document(figmaFile), code = document(codeFile);
  const f = views(figma.doc, figma.load), c = views(code.doc, code.load);
  if (command === 'diff') {
    const previous = opt.previous ? loadJson(opt.previous) : [];
    return output(diffTokens(f, c, { rootPx, target: opt.target, previous: previous.inspection?.rows ?? previous.rows ?? previous }), opt.out);
  }
  const file = opt.out ?? cacheFile('tokens');
  let board;
  if (file && file !== '-' && fs.existsSync(file)) board = loadJson(file).board;
  output({ classes: classMap(f, c, rootPx), ...(board ? { board } : {}) }, file);
}

try {
  main();
} catch (error) {
  console.error('tokens: ' + error.message);
  process.exitCode = 1;
}
