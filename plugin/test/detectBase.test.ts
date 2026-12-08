import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { detectBase, toRawGithubUrl } from '../src/shared/detectBase.ts';

const pkg = (deps: Record<string, string>, field = 'dependencies') =>
  JSON.stringify({ name: 'x', [field]: deps });

function detected(text: string) {
  const r = detectBase(text);
  assert.ok(r.ok, 'expected a detection');
  return r.value;
}

test('our packages/ui package.json → shadcn + Base UI, mixed with Radix', () => {
  // Synthetic component library (Sample DS): Base UI plus Radix packages left from before, sonner as a peer.
  const text = readFileSync(new URL('./fixtures/ui-package.json', import.meta.url), 'utf8');
  const d = detected(text);
  assert.equal(d.base, 'shadcn-baseui');
  assert.deepEqual(d.packages.map((p) => p.name), ['@base-ui/react']);
  assert.match(d.note, /Radix packages — mixed; Base UI chosen/);
});

test('packages/ui: sonner is noted as an extra library (shadcn’s Toast wraps it)', () => {
  const text = readFileSync(new URL('./fixtures/ui-package.json', import.meta.url), 'utf8');
  assert.ok(detected(text).extras.some((p) => p.name === 'sonner' && p.version === '2.0.7'));
});


test('shadcn on Radix (unified radix-ui package)', () => {
  const d = detected(pkg({ 'radix-ui': '^1.4.0', 'class-variance-authority': '0.7.1', 'tailwind-merge': '3' }));
  assert.equal(d.base, 'shadcn-radix');
  assert.equal(d.note, '');
});

test('Radix without shadcn signs → plain Radix', () => {
  assert.equal(detected(pkg({ '@radix-ui/react-tooltip': '1.2.8' })).base, 'radix');
});

test('old Base UI package name, peer dependency, no shadcn → Base UI', () => {
  const d = detected(pkg({ '@base-ui-components/react': '1.0.0-beta.2' }, 'peerDependencies'));
  assert.equal(d.base, 'baseui');
  assert.deepEqual(d.packages, [{ name: '@base-ui-components/react', version: '1.0.0-beta.2' }]);
});

test('React Aria and MUI', () => {
  assert.equal(detected(pkg({ 'react-aria-components': '^1.5.0' })).base, 'react-aria');
  assert.equal(detected(pkg({ '@react-aria/button': '3' })).base, 'react-aria');
  assert.equal(detected(pkg({ '@mui/material': '^6.0.0' })).base, 'mui');
});

test('unknown stack → other, with a hint', () => {
  const d = detected(pkg({ react: '19', '@chakra-ui/react': '3' }));
  assert.equal(d.base, 'other');
  assert.notEqual(d.note, '');
});

test('errors: not JSON, no dependencies', () => {
  const a = detectBase('{ nope');
  assert.ok(!a.ok && a.error.kind === 'not-json');
  const b = detectBase(JSON.stringify({ name: 'monorepo-root', private: true }));
  assert.ok(!b.ok && b.error.kind === 'no-dependencies');
  const c = detectBase('[]');
  assert.ok(!c.ok && c.error.kind === 'not-json');
});

test('GitHub links → raw URLs', () => {
  const raw = 'https://raw.githubusercontent.com';
  assert.equal(
    toRawGithubUrl('https://github.com/shadcn-ui/ui/blob/main/apps/v4/package.json'),
    `${raw}/shadcn-ui/ui/main/apps/v4/package.json`
  );
  assert.equal(toRawGithubUrl('https://github.com/shadcn-ui/ui'), `${raw}/shadcn-ui/ui/HEAD/package.json`);
  assert.equal(toRawGithubUrl('https://github.com/shadcn-ui/ui.git'), `${raw}/shadcn-ui/ui/HEAD/package.json`);
  assert.equal(
    toRawGithubUrl('https://github.com/acme/mono/tree/dev/packages/ui'),
    `${raw}/acme/mono/dev/packages/ui/package.json`
  );
  assert.equal(toRawGithubUrl(`${raw}/a/b/main/package.json`), `${raw}/a/b/main/package.json`);
  assert.equal(toRawGithubUrl('https://gitlab.com/a/b'), undefined);
  assert.equal(toRawGithubUrl('not a url'), undefined);
  assert.equal(toRawGithubUrl('https://github.com/acme'), undefined);
});
