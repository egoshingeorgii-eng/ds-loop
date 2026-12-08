// Replays real files saved by scripts/record-fixtures.ts. A URL that was 404
// when recorded is saved as a `.404` marker.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FetchText } from '../src/shared/readBase.ts';

export const FIXTURES = join(import.meta.dirname, 'fixtures');

export const fixtureName = (url: string) =>
  url
    .replace(/^https:\/\//, '')
    .replace(/[^\w.@-]+/g, '_')
    .slice(0, 200);

export const fixtureFetch: FetchText = async (url) => {
  const file = join(FIXTURES, fixtureName(url));
  if (existsSync(file)) return { ok: true, text: readFileSync(file, 'utf8') };
  if (existsSync(`${file}.404`)) return { ok: false, status: 404 };
  throw new Error(`No fixture for ${url} — run: node scripts/record-fixtures.ts`);
};

/** In-memory stand-in for figma.clientStorage. */
export function memoryCache() {
  const store = new Map<string, unknown>();
  return {
    store,
    get: async (k: string) => store.get(k),
    set: async (k: string, v: unknown) => {
      store.set(k, JSON.parse(JSON.stringify(v)));
    },
  };
}
