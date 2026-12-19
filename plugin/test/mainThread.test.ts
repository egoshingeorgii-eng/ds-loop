// The real bundle (dist/code.js — run `npm run build` first) against a mocked
// Figma: the request typed in the plugin is saved on the designer's component
// and comes back when the plugin is opened again.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { add, node, openPlugin, world } from './harness/figmaMock.ts';

// Synthetic nodes (the Sample DS Popover, test/sampleDs.ts).
function popoverWorld() {
  const w = world();
  const set = add(w, node('204:118', 'COMPONENT_SET', 'Popover', w.page));
  const variant = add(w, node('204:131', 'COMPONENT', 'Header=Title', set));
  const moodboard = add(w, node('388:9', 'RECTANGLE', 'Moodboard — filter panel', w.page));
  return { w, set, variant, moodboard };
}

const record = (text: string) => ({
  v: 1,
  text,
  references: [{ nodeId: '388:9', name: 'Moodboard — filter panel', takeOnly: 'the close button' }],
  updatedAt: '2026-03-03T09:00:00.000Z',
});

const selectionOf = (posted: Array<Record<string, unknown>>) => {
  const last = [...posted].reverse().find((m) => m.type === 'init' || m.type === 'selection');
  return last?.selection as Record<string, unknown> | undefined;
};

test('request saved on the set comes back on reopen — set or a variant selected', async () => {
  const { w, set, variant } = popoverWorld();
  w.page.selection = [variant];
  const first = openPlugin(w);
  await first.send({ type: 'ready' });
  await first.send({ type: 'save-request', nodeId: '204:118', record: record('Keep my spacing.') });
  assert.ok(set.getSharedPluginData('ds_loop', 'request').includes('Keep my spacing.'));

  const again = openPlugin(w);
  await again.send({ type: 'ready' });
  assert.deepEqual((selectionOf(again.posted)?.request as { text: string }).text, 'Keep my spacing.');

  w.page.selection = [set];
  const third = openPlugin(w);
  await third.send({ type: 'ready' });
  // JSON round-trip: the vm's objects come from another realm.
  // A record saved without a look or a target reads back with the defaults (CONTRACT §4a).
  assert.deepEqual(JSON.parse(JSON.stringify(selectionOf(third.posted)?.request)), { ...record('Keep my spacing.'), look: 'repo', target: 'v2' });
});

test('"Result: Update existing" is saved on the component and comes back on reopen', async () => {
  const { w, set } = popoverWorld();
  w.page.selection = [set];
  const first = openPlugin(w);
  await first.send({ type: 'ready' });
  await first.send({ type: 'save-request', nodeId: '204:118', record: { ...record('Keep the API.'), target: 'existing' } });
  assert.equal(JSON.parse(set.getSharedPluginData('ds_loop', 'request')).target, 'existing');

  const again = openPlugin(w);
  await again.send({ type: 'ready' });
  assert.equal((selectionOf(again.posted)?.request as { target: string }).target, 'existing');
});

test('selecting the component again after something else sends its request', async () => {
  const { w, set, moodboard } = popoverWorld();
  set.setSharedPluginData('ds_loop', 'request', JSON.stringify(record('Close button on the right.')));
  w.page.selection = [moodboard];
  const p = openPlugin(w);
  await p.send({ type: 'ready' });
  assert.equal(selectionOf(p.posted)?.kind, 'not-component');
  await p.select(set);
  assert.equal((selectionOf(p.posted)?.request as { text: string }).text, 'Close button on the right.');
});

test('a v2 on the page: the draft message carries layout rules read from its auto layout', async () => {
  // Root (vertical, hug, one child) has nothing notable, so it is left out.
  const { w, set } = popoverWorld();
  const v2 = add(w, node('1310:42', 'COMPONENT_SET', 'Popover · v2', w.page));
  const variant = Object.assign(add(w, node('1310:43', 'COMPONENT', 'Side=Bottom', v2)), {
    layoutMode: 'VERTICAL', layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG',
  });
  const header = Object.assign(add(w, node('1310:44', 'FRAME', 'Header', variant)), {
    layoutMode: 'HORIZONTAL', layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG', itemSpacing: 8,
    paddingTop: 4, paddingBottom: 4, paddingLeft: 16, paddingRight: 16,
  });
  Object.assign(add(w, node('1310:45', 'TEXT', 'Title', header)), { textAutoResize: 'WIDTH_AND_HEIGHT' });
  add(w, node('1310:46', 'INSTANCE', 'Close', header));
  v2.setSharedPluginData('ds_loop', 'draft', JSON.stringify({ v: 1, sourceNodeId: '204:118', sourceName: 'Popover', type: 'Popover', base: 'shadcn-baseui', baseVersion: '', builtFrom: [], createdAt: '2026-03-03T09:00:00.000Z' }));
  v2.setSharedPluginData('ds_loop', 'mapping', JSON.stringify({ v: 1, rows: [] }));
  w.page.selection = [set];
  const p = openPlugin(w);
  await p.send({ type: 'ready' });
  const draft = [...p.posted].reverse().find((m) => m.type === 'draft');
  assert.deepEqual(JSON.parse(JSON.stringify(draft?.layout)), [
    '- Header: horizontal, hug width, hug height, no wrap, gap 8, padding 4 16 — Title and Close stay on one line',
    '- Header/Title: text, one line, grows in width (no wrap)',
  ]);  assert.deepEqual(JSON.parse(JSON.stringify(draft?.v2Summary)), { shape: 'set', variantCount: 1, properties: [] });
});

test('code from a selected draft writes only on the source, stale copies and storage errors never confirm a link', async () => {
  const { w, set } = popoverWorld();
  const draft = add(w, node('9:9', 'COMPONENT', 'Popover · Draft', w.page));
  draft.setSharedPluginData('ds_loop', 'draft', JSON.stringify({ v: 1, sourceNodeId: set.id, type: 'Popover', sourceName: set.name }));
  const board = add(w, node('9:8', 'FRAME', 'Plan', w.page));
  board.setSharedPluginData('ds_loop', 'board', JSON.stringify({ v: 1, sourceNodeId: set.id, draftNodeId: draft.id }));
  const fileKey = 'DsLoopExample';
  w.page.selection = [draft];
  const p = openPlugin(w, fileKey);
  await p.send({ type: 'ready' });
  const run = { v: 1, id: 'code-1', fileKey, nodeId: set.id, kind: 'code', revision: '', prompt: '[ds-loop v1 · code]\nFull prompt' };
  const save = async (patch = {}) => {
    await p.send({ type: 'save-run', run: { ...run, ...patch } });
    return p.posted[p.posted.length - 1]!;
  };
  assert.equal((await save()).error, undefined);
  assert.deepEqual(JSON.parse(set.getSharedPluginData('ds_loop', 'run')), run);
  assert.equal(draft.getSharedPluginData('ds_loop', 'run'), '');
  assert.ok((await save({ revision: 'stale' })).error);
  assert.ok((await save({ nodeId: draft.id })).error);
  assert.ok((await save({ fileKey: 'AnotherFile' })).error);
  assert.equal((await save({ prompt: run.prompt + '😀'.repeat(25000) })).fallback, true);
  assert.deepEqual(JSON.parse(set.getSharedPluginData('ds_loop', 'run')), run);
  set.setSharedPluginData = () => {};
  assert.equal((await save({ id: 'code-2' })).fallback, true);
  set.setSharedPluginData = () => { throw Error('Denied'); };
  assert.equal((await save({ id: 'code-3' })).fallback, true);
  await p.select(board);
  assert.equal(selectionOf(p.posted)?.kind, 'board');
  await p.select(set);
  const lookup = p.posted[p.posted.length - 1]?.lookup as { nodeId: string; board: { nodeId: string } };
  assert.equal(lookup.nodeId, draft.id);
  assert.equal(lookup.board.nodeId, board.id);
});

test('documentchange skips selection reads for unrelated edits and auto-imports on the selected anchor', async () => {
  const { sample } = await import('./passportFixture.ts');
  const i = sample(), w = world();
  const tag = add(w, node(i.nodeId, 'COMPONENT_SET', 'Tag', w.page));
  const variant = add(w, node('3:5', 'COMPONENT', 'Size=Small', tag));
  const other = add(w, node('5:1', 'FRAME', 'Other', w.page));
  w.page.selection = [variant];
  const p = openPlugin(w, i.fileKey);
  await p.send({ type: 'ready' });
  p.posted.length = 0;
  let reads = 0;
  const get = tag.getSharedPluginData;
  tag.getSharedPluginData = (ns, key) => {
    if (key === 'inspection') reads++;
    return get(ns, key);
  };
  other.setSharedPluginData('other', 'inspection', 'unrelated');
  await p.change(other, 'name');
  await p.change(other, 'pluginData');
  await new Promise(resolve => setTimeout(resolve, 750));
  assert.equal(reads, 0);
  assert.deepEqual(p.posted.map(m => m.type), ['draft']);
  tag.setSharedPluginData('ds_loop', 'inspection', JSON.stringify(i));
  await p.change(tag, 'pluginData');
  assert.equal(get('ds_loop', 'inspection'), '');
  assert.deepEqual(JSON.parse(get('ds_loop', 'passport')).inspection, i);
  assert.equal(selectionOf(p.posted)?.imported, true);
  p.posted.length = 0;
  await p.change(variant, 'name');
  assert.equal(selectionOf(p.posted)?.nodeId, tag.id);
  p.posted.length = 0;
  other.setSharedPluginData('ds_loop', 'board', JSON.stringify({ v: 1, draftNodeId: '4:5' }));
  await p.change(other, 'pluginData');
  assert.equal(selectionOf(p.posted)?.nodeId, tag.id);
});
