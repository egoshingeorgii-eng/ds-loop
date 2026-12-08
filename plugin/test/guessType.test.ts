import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guessType, normaliseName, resolveTypedType } from '../src/shared/guessType.ts';

test('names → types', () => {
  const cases: Array<[string, string | undefined]> = [
    ['Tooltip', 'Tooltip'],
    ['Hint / Tooltip', 'Tooltip'],
    ['Tooltip/Dark', 'Tooltip'],
    ['Forms/Select', 'Select'],
    ['Select field', 'Select'],
    ['Combobox', 'Select'],
    ['Modal', 'Dialog'],
    ['AlertDialog', 'Dialog'],
    ['TextField', 'Input'],
    ['Search input', 'Input'],
    ['Icon Button', 'Button'],
    ['Button/Primary', 'Button'],
    ['CTA', 'Button'],
    ['Check box', 'Checkbox'],
    ['RadioGroup', 'Radio group'],
    ['Toggle', 'Switch'],
    ['Context menu', 'Dropdown menu'],
    ['DropdownMenu', 'Dropdown menu'],
    ['Tab bar', 'Tabs'],
    ['Collapsible', 'Accordion'],
    ['Popover', 'Popover'],
    ['HoverCard', 'Popover'],
    ['🚧 Tooltip v2', 'Tooltip'],
    ['Avatar', 'Avatar'],
    ['Toast', 'Toast'],
    ['Toast/Success', 'Toast'],
    ['Toaster', 'Toast'],
    ['Snackbar', 'Toast'],
    ['Sonner', 'Toast'],
    ['Notification', 'Toast'],
    ['Alert toast', 'Toast'],
    ['Alert', 'Alert'],
    ['Banner / Info', 'Alert'],
    ['Callout', 'Alert'],
    ['Alert dialog', 'Dialog'],
    ['Badge', 'Badge'],
    ['Status chip', 'Badge'],
    ['Card', 'Card'],
    ['Hover card', 'Popover'],
    ['Drawer', 'Drawer'],
    ['Bottom sheet', 'Drawer'],
    ['Sheet', 'Dialog'],
    ['Slider', 'Slider'],
    ['Progress bar', 'Progress'],
    ['Frame 12', undefined],
    // Substrings inside other words must not match.
    ['Tipster', undefined],
    ['Menubar', undefined],
  ];
  for (const [name, expected] of cases) {
    assert.equal(guessType(name), expected, name);
  }
});

test('normaliseName splits camelCase and drops symbols', () => {
  assert.equal(normaliseName('Input/TextField_v2 🚧'), 'input text field v');
});

test('typed type: known names snap to catalog case, others are kept', () => {
  assert.equal(resolveTypedType('  tooltip '), 'Tooltip');
  assert.equal(resolveTypedType('dropdown MENU'), 'Dropdown menu');
  assert.equal(resolveTypedType('Date picker'), 'Date picker');
  assert.equal(resolveTypedType('toast'), 'Toast');
  assert.equal(resolveTypedType('Snackbar'), 'Toast');
  assert.equal(resolveTypedType('Notification'), 'Toast');
  assert.equal(resolveTypedType('Toast with progress'), 'Toast with progress', 'only a whole synonym snaps');
});

test('every known type has a picture, a Base UI entry and React Aria / MUI lists', async () => {
  const { COMPONENT_TYPES } = await import('../src/shared/guessType.ts');
  const { baseUiDirs, racParts, muiParts } = await import('../src/shared/catalog.ts');
  for (const t of COMPONENT_TYPES) {
    assert.ok(Array.isArray(baseUiDirs(t)), t);
    assert.ok(Array.isArray(racParts(t)), t);
    assert.ok(muiParts(t).length > 0, t);
  }
});

test('Toast on shadcn: Sonner unless the read package.json had no sonner', async () => {
  const { shadcnThirdParty, hasPrimitive, radixPackage } = await import('../src/shared/catalog.ts');
  const bu = [{ name: '@base-ui/react', version: '^1.4.1' }];
  const sonner = [{ name: 'sonner', version: '2.0.7' }];
  assert.equal(shadcnThirdParty('shadcn-baseui', 'Toast', bu, sonner)?.package, 'sonner');
  assert.equal(shadcnThirdParty('shadcn-baseui', 'Toast', bu, undefined)?.item, 'sonner', 'old profile → shadcn’s documented toast');
  assert.equal(shadcnThirdParty('shadcn-baseui', 'Toast', bu, []), undefined, 'no sonner in package.json → Base UI Toast');
  assert.equal(shadcnThirdParty('shadcn-radix', 'Toast', [], [])?.package, 'sonner', 'new-york-v4 has only Sonner');
  assert.equal(shadcnThirdParty('baseui', 'Toast', bu, sonner), undefined, 'no shadcn → the base’s own Toast');
  assert.equal(shadcnThirdParty('shadcn-baseui', 'Tooltip', bu, sonner), undefined);
  assert.equal(radixPackage('Toast'), '@radix-ui/react-toast');
  assert.equal(hasPrimitive('baseui', 'Alert'), false);
  assert.equal(hasPrimitive('baseui', 'Toast'), true);
  assert.equal(hasPrimitive('radix', 'Card'), false);
  assert.equal(hasPrimitive('baseui', 'Date picker'), true, 'unknown types are tried');
});
