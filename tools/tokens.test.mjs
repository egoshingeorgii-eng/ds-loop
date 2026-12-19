import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { combineFigma, views } from './tokens-format.mjs';
import { classMap, diffTokens } from './tokens-compare.mjs';
import { importCss, importJson, readTailwindConfig } from './tokens-theme.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = (name) => new URL('fixtures/tokens/' + name, import.meta.url);
const read = (file) => fs.readFileSync(file, 'utf8');
const css = () => importCss([{ source: 'theme.css', text: read(fixture('theme.css')) }]);
const color = (v) => ({ r: v, g: v, b: v, a: 1 });
const collection = (id, modes) => ({ id, name: id, defaultModeId: modes[0], modes: modes.map((name) => ({ modeId: name, name })) });
const theme = collection('Theme', ['Light', 'Dark', 'High Contrast']), misc = collection('Base', ['Default']);
const alias = (id) => ({ type: 'VARIABLE_ALIAS', id });
const helper = new Function('figma', read(new URL('../skill/figma-helpers.js', import.meta.url)));

function design() {
  const seen = [];
  const v = (id, name, resolvedType, c, raw, scopes = []) => ({
    id, name, resolvedType, variableCollectionId: c.id, scopes,
    get valuesByMode() { seen.push(id); return raw; },
  });
  const variables = [
    v('VariableID:1:1', 'Color/Panel', 'COLOR', theme, { Light: color(1), Dark: color(0), 'High Contrast': { r: 1, g: 1, b: 0 } }),
    v('VariableID:1:2', 'Color/Ink', 'COLOR', theme, { Light: color(0), Dark: color(238 / 255), 'High Contrast': color(0) }),
    v('VariableID:1:3', 'Color/Focus', 'COLOR', theme, Object.fromEntries(theme.modes.map(({ modeId }) => [modeId, alias('VariableID:1:2')]))),
    v('VariableID:1:4', 'Color/Accent Original', 'COLOR', misc, { Default: { r: 1, g: 0, b: 0 } }),
    v('VariableID:1:5', 'Size/Design Only', 'FLOAT', misc, { Default: 30 }, ['WIDTH_HEIGHT']),
    v('VariableID:1:6', 'radius-md', 'FLOAT', theme, { Light: 6, Dark: 8, 'High Contrast': 6 }, ['CORNER_RADIUS']),
    v('VariableID:1:7', 'Visible', 'BOOLEAN', misc, { Default: false }),
    v('VariableID:1:8', 'Color/Panel/Inverse', 'COLOR', misc, { Default: color(0.2) }),
  ];
  const styles = [
    { id: 'S:1', name: 'Text/sm/medium', type: 'TEXT', fontName: { family: 'Inter', style: 'Medium' }, fontSize: 14,
      lineHeight: { unit: 'PIXELS', value: 20 }, letterSpacing: { unit: 'PIXELS', value: 0 } },
    { id: 'S:2', name: 'Shadow/md', type: 'EFFECT', effects: [{ type: 'DROP_SHADOW', visible: true,
      color: { r: 0, g: 0, b: 0, a: 0.1 }, offset: { x: 0, y: 4 }, radius: 6, spread: -1 }] },
    { id: 'S:3', name: 'Decorative', type: 'PAINT', paints: [{ type: 'SOLID', color: color(1),
      boundVariables: { color: alias('VariableID:1:2') } }] },
    { id: 'S:4', name: 'Columns', type: 'GRID', layoutGrids: [{ pattern: 'COLUMNS', count: 12 }] },
  ];
  const figma = {
    variables: {
      getLocalVariablesAsync: async () => variables,
      getLocalVariableCollectionsAsync: async () => [theme, misc],
      getVariableByIdAsync: async (id) => variables.find((v) => v.id === id),
    },
    getStyleByIdAsync: async (id) => styles.find((s) => s.id === id),
  };
  for (const s of styles) figma['getLocal' + s.type[0] + s.type.slice(1).toLowerCase() + 'StylesAsync'] = async () => [s];
  return { H: helper(figma), variables, styles, seen };
}
async function doc(data = design()) {
  const { H, variables, styles } = data;
  return combineFigma(await Promise.all([
    H.exportDtcg('variable', variables.slice(0, 4).map((v) => v.id)),
    H.exportDtcg('variable', variables.slice(4).map((v) => v.id)),
    ...styles.map((s) => H.exportDtcg(s.type.toLowerCase(), [s.id])),
  ]));
}

test('Figma inventory reads names, export keeps modes, local aliases, style bindings and native values', async () => {
  const data = design();
  const { H, variables, seen } = data;
  assert.deepEqual(await H.dtcgInventory('variable', 1, 1), {
    kind: 'variable', offset: 1, total: 8, items: [{ id: variables[1].id, name: 'Color/Ink' }], next: 2,
  });
  assert.deepEqual(seen, []);
  const tree = views(await doc(data));
  const dark = tree.get('dark');
  assert.equal(dark.get('Color.Focus').raw, '{Color.Ink}');
  assert.deepEqual(dark.get('Color.Focus').value, dark.get('Color.Ink').value);
  assert.equal(dark.get('Color.Panel.$root').meta.variable.modeId, 'Dark');
  assert.equal(tree.get('high-contrast').get('Color.Panel.$root').value.components[1], 1);
  const paint = [...dark.values()].find((e) => e.name === 'Decorative');
  assert.deepEqual(paint.value, dark.get('Color.Ink').value);
  assert.equal(dark.get('Visible').meta.native.value, false);
  assert.equal([...dark.values()].find((e) => e.name === 'Columns').meta.figma.grids[0].count, 12);
  assert.equal([...dark.values()].find((e) => e.name === 'Text/sm/medium').value.lineHeight, 20 / 14);
  assert.equal(seen.length, variables.length);
});

test('large Figma exports request narrower batches without any shared-data writes', async () => {
  const ids = Array.from({ length: 50 }, (_, i) => 'SyntheticLarge' + i);
  const styles = ids.map((id) => ({ id, name: id, description: 'Ж'.repeat(1024), type: 'GRID', layoutGrids: [] }));
  const H = helper({
    variables: { getLocalVariablesAsync: async () => [], getLocalVariableCollectionsAsync: async () => [] },
    getStyleByIdAsync: async (id) => styles.find((s) => s.id === id),
  });
  const result = await H.exportDtcg('grid', ids);
  assert.equal(result.split, true);
  assert.ok(result.bytes > 100_000);
  assert.deepEqual(result.ids, ids);
  const assembled = combineFigma(await Promise.all([ids.slice(0, 25), ids.slice(25)].map((batch) => H.exportDtcg('grid', batch))));
  assert.equal(views(assembled).get('').size, 50);
  assert.ok(Buffer.byteLength(JSON.stringify(assembled)) > 100_000);
});

test('imports CSS modes and calc aliases, a static Tailwind config, and Style Dictionary', () => {
  const v = views(css());
  assert.deepEqual(v.get('dark').get('radius-md').value, { value: 8, unit: 'px' });
  assert.deepEqual(v.get('').get('radius-md').value, { value: 6, unit: 'px' });
  assert.deepEqual(v.get('dark').get('color-panel').value, v.get('dark').get('panel').value);
  assert.equal(v.get('high-contrast').get('panel').value.components[1], 1);
  assert.equal(v.get('').has('not-a-theme-token'), false);
  assert.equal(v.get('').get('focus').type, 'color');
  const tailwind = readTailwindConfig(read(fixture('tailwind.config.ts')), 'tailwind.config.ts');
  const tw = views(tailwind).get('');
  assert.equal(tw.get('color.panel').value.components[0], 250 / 255);
  assert.equal(tw.get('color.ocean.$root').value.components[2], 1);
  assert.ok(tw.has('color.ocean.500') && tw.has('color.ocean.700'));
  assert.equal(tw.get('text.sm--line-height').value.unit, 'rem');
  const dictionary = views(importJson(JSON.parse(read(fixture('dictionary.json'))), 'dictionary.json')).get('');
  assert.deepEqual(dictionary.get('color.foreground').value, dictionary.get('color.ink').value);
  assert.equal(dictionary.get('shadow.card').value[0].spread.value, -1);
});

test('diff returns the four disparity kinds, stable IDs and safe proposed edits', async () => {
  const f = views(await doc()), c = views(css());
  const rows = diffTokens(f, c, { target: 'card' });
  const dark = rows.find((r) => r.token.reason === 'value' && r.token.mode === 'dark' && r.token.figma === 'Color.Panel.$root');
  assert.ok(dark);
  assert.equal(dark.target, 'card');
  assert.equal(dark.area, 'Tokens');
  assert.equal(dark.edit, 'update');
  assert.deepEqual(dark.token.edit.after, color(18 / 255));
  assert.ok(rows.some((r) => r.token.reason === 'missing-code' && r.token.figma === 'Size.Design Only'));
  assert.ok(rows.some((r) => r.token.reason === 'missing-figma' && r.token.code === 'only-code'));
  assert.ok(rows.some((r) => r.token.reason === 'name' && r.token.edit?.after === 'accent-next'));
  assert.ok(!rows.some((r) => r.token.reason === 'value' && r.token.figma === 'Color.Focus'));
  assert.deepEqual(diffTokens(f, c, { target: 'card' }).map((r) => r.id), rows.map((r) => r.id));
  const fixed = f.get('dark').get('Color.Panel.$root');
  fixed.value = c.get('dark').get('panel').value;
  assert.equal(diffTokens(f, c, { target: 'card', previous: rows }).find((r) => r.id === dark.id).status, 'match');
});

test('class map resolves CSS aliases and only suggests unambiguous tokens aligned across modes', async () => {
  const f = views(await doc()), c = views(css());
  const classes = classMap(f, c);
  assert.equal(classes['rounded-md'], 'radius-md');
  assert.equal(classes['text-sm font-medium'], 'Text/sm/medium');
  assert.equal(classes['shadow-md'], 'Shadow/md');
  assert.equal(classes['bg-panel'], undefined);
});

test('CLI bundles local Resolver sources, writes cache files, preserves the legacy board and reads a git ref', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-loop-token-test-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const run = (...args) => execFileSync(process.execPath, [path.join(root, 'tools/tokens.mjs'), ...args],
    { cwd: tmp, encoding: 'utf8' });
  for (const file of ['theme.resolver.json', 'base.tokens.json', 'theme.css']) fs.copyFileSync(fixture(file), path.join(tmp, file));
  const bundled = JSON.parse(run('import', 'theme.resolver.json'));
  const resolved = views(bundled).get('dark');
  assert.deepEqual(resolved.get('colors.ref').value.components, [0, 0, 1]);
  assert.deepEqual(resolved.get('colors.nested.$root').value.components, [0, 0, 1]);
  assert.equal(resolved.get('point').value, 4);
  const git = (...args) => execFileSync('git', args, { cwd: tmp, stdio: 'ignore' });
  git('init', '-q');
  git('add', 'theme.css');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.com', 'commit', '-qm', 'Fixture');
  fs.writeFileSync(path.join(tmp, 'theme.css'), ':root { --replacement: #000 }');
  const key = 'DsLoopFixture', cache = path.join(tmp, '.cache');
  const flags = ['--file', key, '--cache', cache];
  run('import', 'theme.css', '--ref', 'HEAD', ...flags);
  assert.ok(views(JSON.parse(read(path.join(cache, 'code-tokens-' + key + '.json')))).get('').has('panel'));
  fs.writeFileSync(path.join(tmp, 'batch.json'), JSON.stringify(bundled));
  run('figma-cache', 'batch.json', ...flags);
  const mapFile = path.join(cache, 'tokens-' + key + '.json');
  fs.writeFileSync(mapFile, JSON.stringify({ classes: { 'bg-old': 'Old' }, board: { colors: { bg: 'Board' } } }));
  run('map', ...flags);
  assert.deepEqual(JSON.parse(read(mapFile)).board, { colors: { bg: 'Board' } });
  assert.ok(JSON.parse(run('diff', ...flags, '--target', 'card')).every((r) => r.target === 'card'));
  const generated = run('figma-script', 'inventory', 'variable');
  assert.ok(generated.includes('return await H.dtcgInventory('));
});

test('gather reads a legacy map without token exports and annotates classes offline', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-loop-token-gather-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const cache = path.join(tmp, '.cache');
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.mkdirSync(cache);
  fs.writeFileSync(path.join(tmp, 'src/Card.tsx'), 'export function Card() { return <div className="bg-panel rounded-md" /> }');
  fs.writeFileSync(path.join(cache, 'tokens-DsLoopFixture.json'), JSON.stringify({
    classes: { 'bg-panel': 'Legacy/Panel', 'rounded-md': 'Legacy/Radius' },
  }));
  const git = (...args) => execFileSync('git', args, { cwd: tmp, stdio: 'ignore' });
  git('init', '-q');
  git('add', 'src');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.com', 'commit', '-qm', 'Fixture');
  const digest = execFileSync(process.execPath, [path.join(root, 'tools/gather.mjs'), '--type', 'Card', '--base', 'other',
    '--components', 'src', '--file', 'DsLoopFixture', '--ref', 'HEAD', '--cache', cache], { cwd: tmp, encoding: 'utf8' });
  assert.match(digest, /tokens tokens-DsLoopFixture\.json/);
  assert.match(digest, /bg-panel \[Legacy\/Panel\]/);
  assert.match(digest, /rounded-md→6 \[Legacy\/Radius\]/);
});
