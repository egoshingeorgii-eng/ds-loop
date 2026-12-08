// Run: node --test tools/code-connect.test.mjs
// Synthetic "Sample DS" Popover v2 (the plugin tests' example), not a real file.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTemplate, checkTemplate, findSetup, nodeIdOf, parseCodeConnect } from './code-connect.mjs';

const URL = 'https://www.figma.com/design/DsLoopExampleFileKey01?node-id=1310-42';
const MAPPING = {
  v: 1,
  rows: [
    { id: 'r1', figma: { kind: 'layer', path: 'Panel' }, code: { kind: 'part', name: 'Popover.Popup' }, source: 'base' },
    { id: 'r3', figma: { kind: 'layer', path: 'Panel/Header/Close' }, code: { kind: 'part', name: 'IconButton' }, source: 'extension', note: 'top right of the header' },
    { id: 'r5', figma: { kind: 'layer', path: 'Panel' }, code: { kind: 'css' }, source: 'styling', note: 'padding 16 (code: 12)' },
    { id: 'r6', figma: { kind: 'property', name: 'Side', values: ['Top', 'Bottom', 'Left', 'Right'] }, code: { kind: 'prop', name: 'side', on: 'Popover.Positioner' }, source: 'base' },
    { id: 'r7', figma: { kind: 'property', name: 'Align', values: ['Start', 'Center'] }, code: { kind: 'prop', name: 'align', on: 'Popover.Positioner' }, source: 'base' },
    { id: 'r7b', figma: { kind: 'property', name: 'Align', values: ['End'] }, code: { kind: 'css' }, source: 'styling' },
    { id: 'r8', figma: { kind: 'property', name: 'Show arrow' }, code: { kind: 'part', name: 'Popover.Arrow' }, source: 'base' },
    { id: 'r9', figma: { kind: 'property', name: 'Show close button' }, code: { kind: 'prop', name: 'closeButton', on: 'PopoverV2Content' }, source: 'extension' },
    { id: 'r10', figma: { kind: 'property', name: 'Title' }, code: { kind: 'prop', name: 'children', on: 'Popover.Title' }, source: 'base' },
    { id: 'r11', figma: { kind: 'property', name: 'Gone' }, code: { kind: 'prop', name: 'gone', on: 'Popover.Root' }, source: 'base' },
  ],
};
// As `componentPropertyDefinitions` returns them (non-variant names carry `#id`).
const PROPS = {
  Side: { type: 'VARIANT', defaultValue: 'Bottom', variantOptions: ['Top', 'Bottom', 'Left', 'Right'] },
  Align: { type: 'VARIANT', defaultValue: 'Center', variantOptions: ['Start', 'Center', 'End'] },
  'Show arrow#12:0': { type: 'BOOLEAN', defaultValue: true },
  'Show close button#12:1': { type: 'BOOLEAN', defaultValue: false },
  'Title#12:2': { type: 'TEXT', defaultValue: 'Title' },
  'Icon#12:3': { type: 'INSTANCE_SWAP', defaultValue: '1:2' },
};
const args = { mapping: MAPPING, props: PROPS, url: URL, component: 'PopoverV2', source: 'packages/ui/src/base/PopoverV2.tsx', imports: ['import { PopoverV2 } from "@sample/ui"'] };

test('node ids from links in either spelling', () => {
  assert.equal(nodeIdOf(URL), '1310:42');
  assert.equal(nodeIdOf('https://x/?node-id=1310%3A42'), '1310:42');
  assert.equal(nodeIdOf('no id'), null);
});

test('template: header, every variant value, methods per type, groups by part', () => {
  const { text, warnings } = buildTemplate(args);
  assert.match(text, /^\/\/ url=https:\/\/www\.figma\.com\/design\/DsLoopExampleFileKey01\?node-id=1310-42\n\/\/ source=packages\/ui\/src\/base\/PopoverV2\.tsx\n\/\/ component=PopoverV2\n/);
  assert.match(text, /const side = instance\.getEnum\('Side', \{\n  'Top': 'top',\n  'Bottom': 'bottom',\n  'Left': 'left',\n  'Right': 'right',\n\}\)/);
  // a value whose row is CSS-only maps to undefined, so the attribute drops out
  assert.match(text, /'End': undefined, \/\/ CSS only/);
  assert.match(text, /const showArrow = instance\.getBoolean\('Show arrow'\)/);
  assert.match(text, /const title = instance\.getString\('Title'\)/);
  assert.match(text, /const onPopoverPositioner = figma\.code`\$\{side \? ` side="\$\{side\}"` : ''\}\$\{align \? ` align="\$\{align\}"` : ''\}`/);
  assert.match(text, /const onPopoverV2Content = figma\.code`\$\{showCloseButton \? ' closeButton' : ''\}`/);
  assert.match(text, /children of Popover\.Title: \$\{title\}/);
  assert.match(text, /showArrow: .*part Popover\.Arrow/);
  assert.match(text, /Panel\/Header\/Close → IconButton · extension — top right/);
  assert.match(text, /id: 'popover-v2'/);
  assert.match(text, /imports: \['import \{ PopoverV2 \} from "@sample\/ui"'\]/);
  assert.ok(!text.includes('figma.connect('));
  assert.ok(!text.includes('Icon ='), 'unmapped property is left out, not invented');
  assert.ok(warnings.some((w) => w.includes('"Icon" (INSTANCE_SWAP) has no mapping row')));
  assert.ok(warnings.some((w) => w.includes('row r11: property "Gone" is not on the v2')));
});

test('template output is valid JS once the figma import is stubbed', async () => {
  const { text } = buildTemplate(args);
  const stub = `const figma = { code: (s, ...v) => s.raw.join('|'), selectedInstance: { getEnum: (n, m) => Object.values(m)[0], getBoolean: () => true, getString: (n) => n, getInstanceSwap: () => null, getSlot: () => undefined } };\n`;
  const body = stub + text.replace("import figma from 'figma'", '').replace('export default', 'globalThis.__t =');
  new Function(body)();
  assert.equal(globalThis.__t.id, 'popover-v2');
});

test('check: the generated draft fails until the agent writes the example', () => {
  const { text } = buildTemplate(args);
  assert.deepEqual(checkTemplate(text, 'PopoverV2.figma.ts', PROPS), ['TODO(ds-loop) still in the file']);
  const done = text.replace(/ *\/\/ TODO\(ds-loop\).*\n/, '');
  assert.deepEqual(checkTemplate(done, 'PopoverV2.figma.ts', PROPS), []);
});

test('check: wrong format, wrong names, missing values', () => {
  const bad = `import figma from 'figma'\nconst instance = figma.selectedInstance\nconst s = instance.getEnum('Side', { 'Top': 'top' })\nconst a = instance.getBoolean('Title')\nfigma.connect(X, 'u')\nexport default { example: figma.code\`<X />\`, id: 'x' }\n`;
  const errors = checkTemplate(bad, 'X.figma.tsx', PROPS);
  for (const e of ['file must be', 'first line must be', 'figma.connect()', "getBoolean('Title'): the property is TEXT", 'value "Bottom" not mapped'])
    assert.ok(errors.some((x) => x.includes(e)), `${e} in ${errors.join(' | ')}`);
});

test('parse: template header and parser-format connections', () => {
  const t = parseCodeConnect(`// url=${URL}\n// source=src/A.tsx\n// component=A\nimport figma from 'figma'\nimport { A } from "@sample/ui"\n`, 'A.figma.ts');
  assert.deepEqual(t.connections, [{ component: 'A', url: URL, node: '1310:42' }]);
  assert.deepEqual(t.imports, ['import { A } from "@sample/ui"']);
  const p = parseCodeConnect(`import figma from '@figma/code-connect'\nimport { Popover } from './Popover'\nfigma.connect(Popover, "https://www.figma.com/design/DsLoopExampleFileKey01?node-id=204-118", {})\n`, 'Popover.figma.tsx');
  assert.equal(p.format, 'parser');
  assert.deepEqual(p.connections.map((c) => [c.component, c.node]), [['Popover', '204:118']]);
});

test('find: setup, convention and matches in a repo', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-loop-cc-'));
  execFileSync('git', ['init', '-q', repo]);
  const w = (f, s) => (fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }), fs.writeFileSync(path.join(repo, f), s));
  assert.deepEqual(findSetup(repo, ['204:118']).missing, ['no figma.config.json', 'no package.json declares @figma/code-connect']);
  w('packages/ui/figma.config.json', JSON.stringify({ codeConnect: { include: ['src/**/*.figma.ts'], label: 'React', language: 'tsx' } }));
  w('packages/ui/package.json', JSON.stringify({ devDependencies: { '@figma/code-connect': '^2.1.0' } }));
  w('packages/ui/src/base/Popover.tsx', 'export const Popover = 1');
  w('packages/ui/src/base/Popover.figma.ts', `// url=https://www.figma.com/design/DsLoopExampleFileKey01?node-id=204-118\n// source=packages/ui/src/base/Popover.tsx\n// component=Popover\nimport figma from 'figma'\n`);
  w('packages/ui/src/base/Tooltip.figma.ts', `// url=https://www.figma.com/design/DsLoopExampleFileKey01?node-id=300-1\n// source=packages/ui/src/old/Tooltip.tsx\n// component=Tooltip\n`);
  const r = findSetup(repo, ['204-118', '300:1']);
  assert.deepEqual(r.missing, []);
  assert.equal(r.setup.configs[0].path, 'packages/ui/figma.config.json');
  assert.deepEqual(r.setup.cli, ['packages/ui/package.json']);
  assert.equal(r.convention.nextToSource, 1);
  assert.deepEqual(r.matches.map((m) => [m.component, m.node, m.sourceExists]), [['Popover', '204:118', true], ['Tooltip', '300:1', false]]);
  fs.rmSync(repo, { recursive: true, force: true });
});
