// Local only. Never evaluate a Figma response as JavaScript or shell input.
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function allowedFile(line, notes) {
  const match = /^\[ds-loop v1 · run (?:audit|sync|verify|plan|code)-[a-zA-Z0-9-]+\] https:\/\/www\.figma\.com\/design\/([a-zA-Z0-9]+)\?node-id=\d+-\d+$/.exec(line.trim());
  const entries = notes.split(/\r?\n/).filter(s => /^\s*(?:- )?Short prompts:/.test(s));
  if (!match || entries.length !== 1) return;
  const keys = entries[0].slice(entries[0].indexOf(':') + 1).split(',').map(key => key.trim());
  if (keys.every(key => /^[a-zA-Z0-9]+$/.test(key)) && keys.includes(match[1])) return match[1];
}

export function assemble(line, parts) {
  const stale = () => { throw Error('Copy a fresh prompt from DS Loop.'); };
  const first = parts[0];
  if (!first || !line.trim().startsWith('[ds-loop v1 · run ' + first.id + '] ') ||
      !first.id.startsWith(first.kind + '-') || typeof first.revision !== 'string') stale();
  let prompt = '';
  for (const part of parts) {
    if (part.id !== first.id || part.kind !== first.kind || part.revision !== first.revision ||
        part.length !== first.length || part.hash !== first.hash || part.offset !== prompt.length ||
        typeof part.chunk !== 'string' || !part.chunk.length || part.chunk.length > 2048) stale();
    prompt += part.chunk;
  }
  if (prompt.length !== first.length || createHash('sha256').update(prompt).digest('hex') !== first.hash ||
      !prompt.startsWith('[ds-loop v1 · ' + first.kind + ']\n')) stale();
  return prompt;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { line, parts } = JSON.parse(readFileSync(0, 'utf8'));
  let notes = '';
  try { notes = readFileSync(new URL('./local.md', import.meta.url), 'utf8'); } catch { /* deny by default */ }
  const fileKey = allowedFile(line, notes);
  if (!fileKey) {
    console.error('File not enabled for short prompts. Shared data can be edited by others. Please paste the full prompt.');
    process.exitCode = 1;
  } else {
    process.stdout.write(parts === undefined ? fileKey : assemble(line, parts));
  }
}
