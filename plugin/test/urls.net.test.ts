// Network check (skipped unless NET=1): the prompt's source links exist at the
// version they name — read Base UI at 1.4.1 and at 1.9.0 for real, then HEAD
// every link the plan prompt would list. Also shows why deep paths are left
// out: the shared positioning file moved from utils/ (1.4.1) to internals/ (1.9.0).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProjectProfile } from '../src/shared/contract.ts';
import { fileListUrl, promptSources } from '../src/shared/prompt.ts';
import { readBase, type FetchText } from '../src/shared/readBase.ts';

const skip = process.env.NET !== '1' && 'network test — run with NET=1';

const realFetch: FetchText = async (url) => {
  const res = await fetch(url);
  return res.ok ? { ok: true, text: await res.text() } : { ok: false, status: res.status };
};

const profileAt = (version: string): ProjectProfile => ({
  v: 1,
  base: 'shadcn-baseui',
  baseLabel: 'shadcn + Base UI',
  packages: [{ name: '@base-ui/react', version }],
  componentsPath: 'packages/ui',
  decidedBy: { how: 'picked', source: '', note: '' },
  updatedAt: '2026-11-21T12:00:00.000Z',
});

const status = async (url: string) => (await fetch(url, { method: 'HEAD' })).status;

for (const version of ['1.4.1', '1.9.0']) {
  test(`Base UI ${version}: every prompt link exists at that version`, { skip }, async () => {
    for (const type of ['Tooltip', 'Popover', 'Select']) {
      const r = await readBase(profileAt(version), type, { fetchText: realFetch });
      if (!r.ok) return assert.fail(r.error.message);
      assert.equal(r.value.package.version, version);
      const urls = promptSources(r.value).map((s) => s.url);
      assert.ok(urls.includes(fileListUrl('@base-ui/react', version)));
      for (const url of urls) assert.equal(await status(url), 200, url);
      for (const url of urls.filter((u) => u.includes('cdn.jsdelivr.net'))) assert.ok(url.includes(`@${version}/`), url);
    }
  });
}

test('the shared positioning file moved between versions (why deep paths are not in the prompt)', { skip }, async () => {
  const files = async (v: string) => {
    const json = (await (await fetch(fileListUrl('@base-ui/react', v))).json()) as { files: { name: string }[] };
    return new Set(json.files.map((f) => f.name));
  };
  const [old, next] = await Promise.all([files('1.4.1'), files('1.9.0')]);
  assert.ok(old.has('/utils/useAnchorPositioning.d.ts') && !old.has('/internals/useAnchorPositioning.d.ts'));
  assert.ok(next.has('/internals/useAnchorPositioning.d.ts') && !next.has('/utils/useAnchorPositioning.d.ts'));
  assert.equal(await status('https://cdn.jsdelivr.net/npm/@base-ui/react@1.4.1/internals/useAnchorPositioning.d.ts'), 404);
});
