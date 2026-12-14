#!/usr/bin/env node
// Scans the files git would publish for things that must not be published:
// secrets, personal emails, real Figma links, files that are meant to stay
// local, and any word from your own private denylist.
//
//   node tools/check-leaks.mjs            # tracked + staged files
//   node tools/check-leaks.mjs --all      # also untracked, not-ignored files
//
// The private denylist is `.leak-denylist` at the repo root (a worktree reads
// the main checkout's): one word or
// phrase per line (case-insensitive, `#` starts a comment). It is git-ignored,
// so product names, package scopes or file keys you list there never get
// committed themselves. Exit code 1 when anything is found.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const all = process.argv.includes('--all');

const list = (args) =>
  execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0')
    .filter(Boolean);
const files = [
  ...new Set([...list(['ls-files', '-z', '--cached']), ...(all ? list(['ls-files', '-z', '--others', '--exclude-standard']) : [])]),
].filter((f) => fs.existsSync(path.join(ROOT, f)));

// Files that must never be tracked, whatever they contain.
const FORBIDDEN_FILES = [
  /(^|\/)\.env(\..*)?$/,
  /(^|\/)skill\/local\.md$/,
  /(^|\/)\.leak-denylist$/,
  /(^|\/)\.cache\//,
  /(^|\/)\.scratch\//,
  /(^|\/)skill\/test-run\//,
  /(^|\/)\.claude\//,
  /\.(pem|key|p12|pfx)$/,
  /(^|\/)\.npmrc$/,
];

// Figma file keys that are made up for the examples and tests.
const SYNTHETIC_FILE_KEY = /^DsLoop[A-Za-z0-9]*$/;
const ALLOWED_EMAIL = /@(users\.noreply\.github\.com|anthropic\.com|example\.(com|org)|acme\.test)$/i;

const PATTERNS = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/],
  ['Figma personal access token', /\bfigd_[A-Za-z0-9_-]{20,}/],
  ['Anthropic / OpenAI key', /\bsk-(ant-)?[A-Za-z0-9_-]{24,}/],
  ['Slack token', /\bxox[abpors]-[A-Za-z0-9-]{10,}/],
  ['npm token', /\bnpm_[A-Za-z0-9]{36}\b/],
];
const FIGMA_URL = /figma\.com\/(?:design|file|proto|board|slides|make)\/([A-Za-z0-9]{10,})/g;
const FILE_KEY_JSON = /["']?fileKey["']?\s*[:=]\s*["']([A-Za-z0-9]{15,})["']/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

function denylist() {
  // A git worktree has no copy of the git-ignored list: fall back to the main checkout's.
  const common = path.resolve(ROOT, execFileSync('git', ['-C', ROOT, 'rev-parse', '--git-common-dir'], { encoding: 'utf8' }).trim());
  const f = [path.join(ROOT, '.leak-denylist'), path.join(path.dirname(common), '.leak-denylist')].find((p) => fs.existsSync(p));
  if (f === undefined) return [];
  return fs
    .readFileSync(f, 'utf8')
    .split('\n')
    .map((l) => l.replace(/#.*/, '').trim())
    .filter(Boolean)
    .map((w) => {
      // Whole words when the entry starts / ends with a letter or digit ("ab" does not match "tab").
      const esc = w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return { w, re: new RegExp(`${/^\w/.test(w) ? '(?<![\\w])' : ''}${esc}${/\w$/.test(w) ? '(?![\\w])' : ''}`, 'i') };
    });
}
const DENY = denylist();

const hits = [];
const hit = (file, line, what, text) => hits.push(`${file}:${line}: ${what}: ${text.trim().slice(0, 140)}`);

for (const f of files) {
  if (FORBIDDEN_FILES.some((r) => r.test(f))) hit(f, 0, 'file must stay local', f);
  const abs = path.join(ROOT, f);
  const buf = fs.readFileSync(abs);
  if (buf.includes(0)) continue; // binary (icons)
  const lines = buf.toString('utf8').split('\n');
  lines.forEach((text, i) => {
    const n = i + 1;
    for (const [what, re] of PATTERNS) if (re.test(text)) hit(f, n, what, text);
    for (const m of text.matchAll(FIGMA_URL)) if (!SYNTHETIC_FILE_KEY.test(m[1])) hit(f, n, 'real-looking Figma link', m[0]);
    for (const m of text.matchAll(FILE_KEY_JSON)) if (!SYNTHETIC_FILE_KEY.test(m[1])) hit(f, n, 'real-looking Figma file key', m[0]);
    for (const m of text.matchAll(EMAIL)) {
      const e = m[0];
      // npm scopes and versions look like emails: @base-ui/react@1.4.1, react@19.
      if (/^[\w.-]*@\d/.test(e) || text[m.index - 1] === '/' || ALLOWED_EMAIL.test(e)) continue;
      if (!/\.(com|org|net|io|dev|de|ru|co|me|ai|app)$/i.test(e)) continue;
      hit(f, n, 'email address', e);
    }
    for (const { w, re } of DENY) if (re.test(text)) hit(f, n, 'denylisted word', `“${w}”`);
  });
}

if (hits.length) {
  console.error(`check-leaks: ${hits.length} finding(s)\n` + hits.join('\n'));
  process.exit(1);
}
console.log(`check-leaks: ${files.length} files clean${DENY.length ? ` (denylist: ${DENY.length} entries)` : ' (no .leak-denylist)'}`);
