// Parser tests on real sources saved in test/fixtures (recorded once with
// scripts/record-fixtures.ts). No network here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BaseSpec, PartSpec } from '../src/shared/baseSpec.ts';
import { cleanRange, readBase, type FetchText } from '../src/shared/readBase.ts';
import { PROFILES } from './cases.ts';
import { fixtureFetch, memoryCache } from './fixtureFetch.ts';

const NOW = () => new Date('2026-11-20T12:00:00.000Z');

async function spec(profile: keyof typeof PROFILES, type: string): Promise<BaseSpec> {
  const r = await readBase(PROFILES[profile], type, { fetchText: fixtureFetch, now: NOW });
  if (!r.ok) assert.fail(r.error.message);
  return r.value;
}

function part(s: BaseSpec, name: string): PartSpec {
  const p = s.parts.find((x) => x.name === name);
  assert.ok(p, `${name} missing; have ${s.parts.map((x) => x.name).join(', ')}`);
  return p;
}

const propNames = (p: PartSpec) => p.props.map((x) => x.name);

test('Base UI Tooltip: parts, positioning props, shadcn wrapper', async () => {
  const s = await spec('shadcnBaseUi', 'Tooltip');
  assert.equal(s.package.name, '@base-ui/react');
  assert.equal(s.package.range, '^1.4.1');
  assert.match(s.package.version, /^1\.\d+\.\d+$/);
  for (const n of ['Root', 'Trigger', 'Portal', 'Positioner', 'Popup', 'Arrow', 'Provider']) part(s, `Tooltip.${n}`);

  const pos = part(s, 'Tooltip.Positioner');
  const side = pos.props.find((p) => p.name === 'side');
  assert.equal(side?.kind, 'enum');
  assert.deepEqual(side?.values.slice(0, 4), ['top', 'bottom', 'left', 'right']);
  assert.equal(side?.defaultValue, 'top'); // the Positioner's own doc wins over the shared one ('bottom')
  assert.deepEqual(pos.props.find((p) => p.name === 'align')?.values, ['start', 'center', 'end']);
  assert.equal(pos.props.find((p) => p.name === 'sideOffset')?.kind, 'number');

  const root = part(s, 'Tooltip.Root');
  assert.ok(!propNames(root).some((n) => /^on[A-Z]|Ref$|^children$|^handle$/.test(n)), propNames(root).join());
  assert.ok(propNames(part(s, 'Tooltip.Trigger')).includes('delay'));

  const content = s.wrapper?.parts.find((w) => w.name === 'TooltipContent');
  assert.deepEqual(content?.wraps, ['Tooltip.Portal', 'Tooltip.Positioner', 'Tooltip.Popup', 'Tooltip.Arrow']);
  assert.equal(content?.defaults.side, 'top');
  assert.equal(content?.defaults.sideOffset, '4');
  assert.match(content?.className ?? '', /rounded-md/);
  assert.equal(s.wrapper?.style, 'base-nova');

  assert.ok(s.sources.some((x) => x.url.endsWith('/tooltip/positioner/TooltipPositioner.d.ts')));
  assert.ok(s.sources.some((x) => x.kind === 'registry' && x.url.endsWith('/base-nova/tooltip.json')));
  assert.ok(s.sources.some((x) => x.url.includes('useAnchorPositioning')), 'shared positioning file is a source');
});

test('Base UI Popover', async () => {
  const s = await spec('shadcnBaseUi', 'Popover');
  for (const n of ['Root', 'Trigger', 'Positioner', 'Popup', 'Arrow', 'Title', 'Description', 'Close']) part(s, `Popover.${n}`);
  assert.ok(propNames(part(s, 'Popover.Positioner')).includes('side'));
  assert.ok(propNames(part(s, 'Popover.Trigger')).includes('openOnHover'));
});

test('Base UI Select', async () => {
  const s = await spec('shadcnBaseUi', 'Select');
  for (const n of ['Root', 'Trigger', 'Value', 'Icon', 'Positioner', 'Popup', 'Item', 'ItemText', 'ItemIndicator', 'Group', 'GroupLabel', 'Separator']) {
    part(s, `Select.${n}`);
  }
  assert.ok(propNames(part(s, 'Select.Positioner')).includes('alignItemWithTrigger'));
  assert.ok(propNames(part(s, 'Select.Root')).includes('disabled'));
  assert.deepEqual(
    s.wrapper?.parts.find((w) => w.name === 'SelectItem')?.wraps,
    ['Select.Item', 'Select.ItemText', 'Select.ItemIndicator']
  );
});

test('Base UI Dialog', async () => {
  const s = await spec('shadcnBaseUi', 'Dialog');
  for (const n of ['Root', 'Trigger', 'Portal', 'Backdrop', 'Popup', 'Title', 'Description', 'Close']) part(s, `Dialog.${n}`);
  assert.ok(propNames(part(s, 'Dialog.Root')).includes('open'));
  assert.equal(s.wrapper?.parts.find((w) => w.name === 'DialogContent')?.defaults.showCloseButton, 'true');
});

test('Base UI Button: a single component, no namespace', async () => {
  const s = await spec('shadcnBaseUi', 'Button');
  assert.deepEqual(s.parts.map((p) => p.name), ['Button']);
});

test('Radix Tooltip: short part names, positioning from react-popper', async () => {
  const s = await spec('radix', 'Tooltip');
  assert.equal(s.package.version, '1.2.8');
  assert.deepEqual(
    s.parts.map((p) => p.name),
    ['Tooltip.Provider', 'Tooltip.Root', 'Tooltip.Trigger', 'Tooltip.Portal', 'Tooltip.Content', 'Tooltip.Arrow']
  );
  const content = part(s, 'Tooltip.Content');
  assert.deepEqual(content.props.find((p) => p.name === 'side')?.values, ['top', 'right', 'bottom', 'left']);
  assert.ok(propNames(content).includes('sideOffset'));
  assert.equal(part(s, 'Tooltip.Root').props.find((p) => p.name === 'delayDuration')?.defaultValue, '700');
  assert.ok(s.sources.some((x) => x.url.includes('@radix-ui/react-popper@')));
  assert.equal(s.wrapper, undefined); // plain Radix, no shadcn
});

test('shadcn + Radix via the radix-ui umbrella', async () => {
  const s = await spec('shadcnRadixUmbrella', 'Tooltip');
  assert.equal(s.package.name, '@radix-ui/react-tooltip');
  assert.match(s.notes.join(' '), /radix-ui 1\.4\.3/);
  assert.deepEqual(
    s.wrapper?.parts.find((w) => w.name === 'TooltipContent')?.wraps,
    ['Tooltip.Portal', 'Tooltip.Content', 'Tooltip.Arrow']
  );
});

test('React Aria Tooltip: anatomy parts, placement from react-aria', async () => {
  const s = await spec('reactAria', 'Tooltip');
  assert.deepEqual(s.parts.map((p) => p.name), ['TooltipTrigger', 'Tooltip', 'OverlayArrow']);
  const tooltip = part(s, 'Tooltip');
  const placement = tooltip.props.find((p) => p.name === 'placement');
  assert.equal(placement?.kind, 'enum');
  assert.ok(placement?.values.includes('top') && placement.values.includes('bottom end'));
  assert.equal(placement?.defaultValue, 'top');
  assert.ok(propNames(tooltip).includes('offset'));
  assert.ok(propNames(part(s, 'TooltipTrigger')).includes('delay'));
});

test('React Aria Select: no keys or validators as design props', async () => {
  const s = await spec('reactAria', 'Select');
  const names = propNames(part(s, 'Select'));
  assert.ok(names.includes('isDisabled') && names.includes('placeholder'));
  assert.ok(!names.includes('selectedKey') && !names.includes('validate'));
  part(s, 'ListBoxItem');
});

test('not found: says what and where, no guessing', async () => {
  const r = await readBase(PROFILES.shadcnBaseUi, 'Date picker', { fetchText: fixtureFetch });
  assert.deepEqual(r, { ok: false, error: { kind: 'not-found', message: 'Couldn’t find Date picker in @base-ui/react 1.9.0.' } });
  // Plain Radix has no Button: nothing to read.
  const radixButton = await readBase(PROFILES.radix, 'Button', { fetchText: fixtureFetch });
  assert.equal(radixButton.ok, false);
  if (!radixButton.ok) assert.match(radixButton.error.message, /Radix has no Button primitive/);
});

test('shadcn + Radix Button: no Radix part, the shadcn file is the starting point', async () => {
  const s = await spec('shadcnRadixUmbrella', 'Button');
  assert.equal(s.parts.length, 0);
  assert.ok(s.wrapper?.parts.some((w) => w.name === 'Button'));
  assert.match(s.notes[0] ?? '', /Radix has no Button part/);
});

test('other base: no sources to read', async () => {
  const r = await readBase({ ...PROFILES.radix, base: 'other', baseLabel: 'Chakra UI', packages: [] }, 'Tooltip', { fetchText: fixtureFetch });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.error.kind, 'no-sources');
});

test('cache: a second read of the same package@version fetches nothing', async () => {
  const cache = memoryCache();
  let count = 0;
  const counting: FetchText = (url) => {
    count++;
    return fixtureFetch(url);
  };
  const first = await readBase(PROFILES.shadcnBaseUi, 'Tooltip', { fetchText: counting, cache, now: NOW });
  const afterFirst = count;
  assert.ok(afterFirst > 5);
  const second = await readBase(PROFILES.shadcnBaseUi, 'Tooltip', { fetchText: counting, cache, now: NOW });
  assert.equal(count, afterFirst);
  assert.deepEqual(second, first);
  assert.ok([...cache.store.keys()].some((k) => k.includes('@base-ui/react@1.9.0:tooltip')));
});

test('network failure is reported as such', async () => {
  const down: FetchText = async () => ({ ok: false, status: 0 });
  const r = await readBase(PROFILES.shadcnBaseUi, 'Tooltip', { fetchText: down });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.error.message, 'Couldn’t reach data.jsdelivr.com. Check the connection and try again.');
});

test('version ranges jsDelivr understands', () => {
  assert.equal(cleanRange('^1.4.1'), '^1.4.1');
  assert.equal(cleanRange(''), 'latest');
  assert.equal(cleanRange('workspace:*'), 'latest');
  assert.equal(cleanRange('workspace:^1.2.0'), '^1.2.0');
  assert.equal(cleanRange('npm:@base-ui/react@1.4.1'), '1.4.1');
});

test('Toast on shadcn + Base UI with sonner (packages/ui): reads sonner’s Toaster and shadcn’s sonner.json', async () => {
  const s = await spec('shadcnBaseUiSonner', 'Toast');
  assert.equal(s.package.name, 'sonner');
  assert.equal(s.package.range, '2.0.7');
  assert.equal(s.package.version, '2.0.7');
  const toaster = part(s, 'Toaster');
  const position = toaster.props.find((p) => p.name === 'position');
  assert.equal(position?.kind, 'enum');
  assert.ok(position?.values.includes('bottom-left'));
  assert.ok(propNames(toaster).includes('closeButton'));
  assert.ok(propNames(toaster).includes('richColors'));
  assert.deepEqual(s.wrapper?.parts.find((w) => w.name === 'Toaster')?.wraps, ['Toaster'], '<Sonner> is sonner’s Toaster');
  assert.ok(s.sources.some((x) => x.kind === 'registry' && x.url.endsWith('/base-nova/sonner.json')));
  assert.match(s.notes.join(' '), /wraps the third-party sonner package/);
});

test('Toast on shadcn + Base UI without sonner: Base UI’s own Toast and shadcn’s toast.json', async () => {
  const s = await spec('shadcnBaseUiNoSonner', 'Toast');
  assert.equal(s.package.name, '@base-ui/react');
  for (const n of ['Provider', 'Viewport', 'Root', 'Title', 'Description', 'Close', 'Action']) part(s, `Toast.${n}`);
  assert.ok(s.sources.some((x) => x.url.endsWith('/base-nova/toast.json')));
});

test('Alert on shadcn + Base UI: no base part, only the shadcn file', async () => {
  const s = await spec('shadcnBaseUi', 'Alert');
  assert.equal(s.parts.length, 0);
  assert.ok(s.wrapper?.parts.some((w) => w.name === 'AlertTitle'));
  assert.match(s.notes[0] ?? '', /Base UI has no Alert part/);
});

test('Avatar on shadcn + Base UI', async () => {
  const s = await spec('shadcnBaseUi', 'Avatar');
  for (const n of ['Root', 'Image', 'Fallback']) part(s, `Avatar.${n}`);
  assert.deepEqual(s.wrapper?.parts.find((w) => w.name === 'AvatarImage')?.wraps, ['Avatar.Image']);
});
