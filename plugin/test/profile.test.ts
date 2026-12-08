// The saved profile: what Save writes for a file read vs a base picked by hand.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { detectBase } from '../src/shared/detectBase.ts';
import {
  BASE_MAIN_PACKAGE,
  buildProfile,
  componentsFolderFrom,
  componentsPathOf,
  detectionSummary,
  pickedPackages,
} from '../src/shared/profile.ts';

const NOW = new Date('2026-11-21T10:00:00.000Z');

// packages/ui/package.json as it is in the repo (trimmed to what detection reads).
const UI_PKG = JSON.stringify({
  name: '@acme/ui',
  dependencies: {
    '@base-ui/react': '^1.4.1',
    'class-variance-authority': '^0.7.1',
    'tailwind-merge': '^3.3.1',
    '@radix-ui/react-slot': '^1.2.3',
  },
});

function detect(text: string) {
  const r = detectBase(text);
  if (!r.ok) assert.fail(r.error.message);
  return r.value;
}

test('a read package.json reaches the saved profile', () => {
  const d = detect(UI_PKG);
  const p = buildProfile(
    { choice: d.base, otherText: '', componentsPath: ' packages/ui ', detection: { ...d, how: 'package.json', source: 'package.json' } },
    NOW
  );
  assert.equal(p.base, 'shadcn-baseui');
  assert.deepEqual(p.packages, [{ name: '@base-ui/react', version: '^1.4.1' }]);
  assert.deepEqual(p.decidedBy, { how: 'package.json', source: 'package.json', note: d.note });
  assert.equal(p.componentsPath, 'packages/ui');
  assert.equal(p.updatedAt, NOW.toISOString());
});

test('the real packages/ui/package.json, if present, is read as shadcn + Base UI', (t) => {
  let text: string;
  try {
    text = readFileSync(join(import.meta.dirname, '../../../../packages/ui/package.json'), 'utf8');
  } catch {
    t.skip('packages/ui/package.json not found');
    return;
  }
  const d = detect(text);
  assert.equal(d.base, 'shadcn-baseui');
  assert.ok(d.packages.some((p) => p.name === '@base-ui/react' && p.version !== ''));
});

test('extras from the file reach the profile; a pick by hand has none', () => {
  const d = detect(JSON.stringify({ dependencies: { '@base-ui/react': '^1.4.1', shadcn: '3.0.0', sonner: '2.0.7' } }));
  const read = buildProfile({ choice: d.base, otherText: '', componentsPath: '', detection: { ...d, how: 'package.json', source: 'package.json' } }, NOW);
  assert.deepEqual(read.extras, [{ name: 'sonner', version: '2.0.7' }]);
  const picked = buildProfile({ choice: 'shadcn-baseui', otherText: '', componentsPath: '', detection: undefined }, NOW);
  assert.equal('extras' in picked, false);
});

test('picked by hand: the base main package, no version', () => {
  const p = buildProfile({ choice: 'shadcn-baseui', otherText: '', componentsPath: '', detection: undefined }, NOW);
  assert.deepEqual(p.packages, [{ name: '@base-ui/react', version: '' }]);
  assert.deepEqual(p.decidedBy, { how: 'picked', source: '', note: '' });
});

test('a detection that no longer matches the pick is not used', () => {
  const d = detect(UI_PKG);
  const p = buildProfile(
    { choice: 'shadcn-radix', otherText: '', componentsPath: '', detection: { ...d, how: 'package.json', source: 'package.json' } },
    NOW
  );
  assert.equal(p.decidedBy.how, 'picked');
  assert.deepEqual(p.packages, [{ name: 'radix-ui', version: '' }]);
});

test('every known base has a main package; "other" has none', () => {
  for (const [base, name] of Object.entries(BASE_MAIN_PACKAGE)) {
    if (base === 'other') assert.equal(name, undefined);
    else assert.ok(name, base);
  }
  assert.deepEqual(pickedPackages('other'), []);
  const p = buildProfile({ choice: 'other', otherText: ' Chakra UI ', componentsPath: '', detection: undefined }, NOW);
  assert.equal(p.baseLabel, 'Chakra UI');
  assert.deepEqual(p.packages, []);
});

test('components folder comes from a GitHub package.json link when not typed', () => {
  assert.equal(componentsFolderFrom('https://github.com/acme/app/blob/main/packages/ui/package.json'), 'packages/ui');
  assert.equal(componentsFolderFrom('https://github.com/acme/app/tree/main/packages/ui'), 'packages/ui');
  assert.equal(componentsFolderFrom('https://raw.githubusercontent.com/acme/app/main/packages/ui/package.json'), 'packages/ui');
  assert.equal(componentsFolderFrom('https://github.com/acme/app'), '');
  assert.equal(componentsFolderFrom('package.json'), '');
  const d = detect(UI_PKG);
  const link = 'https://github.com/acme/app/blob/main/packages/ui/package.json';
  const p = buildProfile({ choice: d.base, otherText: '', componentsPath: '', detection: { ...d, how: 'github', source: link } }, NOW);
  assert.equal(p.componentsPath, 'packages/ui');
  const typed = buildProfile({ choice: d.base, otherText: '', componentsPath: 'packages/ds', detection: { ...d, how: 'github', source: link } }, NOW);
  assert.equal(typed.componentsPath, 'packages/ds');
  assert.equal(componentsPathOf({ ...typed, componentsPath: '' }), 'packages/ui');
});

test('detection summary names the base and its package', () => {
  assert.equal(detectionSummary(detect(UI_PKG)), 'shadcn + Base UI · @base-ui/react ^1.4.1');
});
