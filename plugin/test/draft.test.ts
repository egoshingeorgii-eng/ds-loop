// Finding the v2 draft for a component (CONTRACT §3) on the test file's real data.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findBoard, findDraft, readBoardRecord, type DraftCandidate } from '../src/shared/draft.ts';
import { DRAFT } from './figmaTooltip.ts';
import { DS_BOARD, DS_V2 } from './sampleDs.ts';

const other: DraftCandidate = {
  nodeId: '9:1',
  name: 'Popover · v2 draft',
  draft: '{"v":1,"sourceNodeId":"7:7","sourceName":"Popover","type":"Popover","base":"shadcn-baseui","baseVersion":"","builtFrom":[],"createdAt":"2026-11-20T10:00:00.000Z"}',
  mapping: '',
};

test('finds the draft of the test file Tooltip and reads its table', () => {
  const r = findDraft('1:26', [other, DRAFT]);
  assert.equal(r.kind, 'found');
  if (r.kind !== 'found') return;
  assert.equal(r.nodeId, '3:35');
  assert.equal(r.name, 'Tooltip · v2 draft');
  assert.equal(r.others, 0);
  assert.deepEqual(
    r.rows?.map((x) => `${x.figma} → ${x.code}`),
    [
      'Content → Tooltip.Popup',
      'Content/Text → children on Tooltip.Popup',
      'Content/Arrow → Tooltip.Arrow',
      'Side = Top / Bottom / Left / Right → side on Tooltip.Positioner',
      'Text → children on Tooltip.Popup',
    ]
  );
});

test('no draft for a component nobody drafted', () => {
  assert.deepEqual(findDraft('5:5', [other, DRAFT]), { kind: 'none' });
  assert.deepEqual(findDraft('1:26', []), { kind: 'none' });
});

test('a v2 record on the designer component itself is "same", never found', () => {
  const onSource: DraftCandidate = { ...DRAFT, nodeId: '1:26', name: 'Tooltip' };
  assert.deepEqual(findDraft('1:26', [onSource]), { kind: 'same', nodeId: '1:26', name: 'Tooltip' });
  // A real v2 beside it still wins.
  const r = findDraft('1:26', [onSource, DRAFT]);
  assert.equal(r.kind, 'found');
  if (r.kind === 'found') assert.equal(r.nodeId, '3:35');
});

test('draft without a table yet: found, rows undefined', () => {
  const r = findDraft('1:26', [{ ...DRAFT, mapping: '' }]);
  assert.equal(r.kind, 'found');
  assert.equal(r.kind === 'found' ? r.rows : 'x', undefined);
});

test('two drafts for one component: the newest wins, the rest are counted', () => {
  const older = { ...DRAFT, nodeId: '2:2', draft: DRAFT.draft.replace('2026-11-20T13:04', '2026-11-19T09:00') };
  const r = findDraft('1:26', [DRAFT, older]);
  assert.equal(r.kind === 'found' && r.nodeId, '3:35');
  assert.equal(r.kind === 'found' && r.others, 1);
});

test('css and extension rows read plainly; malformed rows are dropped', () => {
  const mapping = JSON.stringify({
    v: 1,
    rows: [
      { id: 'r1', figma: { kind: 'property', name: 'State', values: ['Hover'] }, code: { kind: 'css' }, source: 'base' },
      { id: 'r2', figma: { kind: 'layer', path: 'Content/Shortcut' }, code: { kind: 'part', name: 'TooltipShortcut' }, source: 'extension' },
      { id: 'r3', figma: { kind: 'layer' }, code: { kind: 'part', name: 'X' }, source: 'base' },
    ],
  });
  const r = findDraft('1:26', [{ ...DRAFT, mapping }]);
  assert.equal(r.kind, 'found');
  if (r.kind !== 'found') return;
  assert.deepEqual(r.rows, [
    { id: 'r1', figma: 'State = Hover', code: 'none — CSS', source: 'base', note: '' },
    { id: 'r2', figma: 'Content/Shortcut', code: 'TooltipShortcut', source: 'extension', note: '' },
  ]);
});

test('a draft written by a newer skill is reported, not guessed', () => {
  const r = findDraft('1:26', [{ ...DRAFT, draft: DRAFT.draft.replace('"v":1', '"v":2') }]);
  assert.deepEqual(r, { kind: 'newer', nodeId: '3:35', name: 'Tooltip · v2 draft' });
  const m = findDraft('1:26', [{ ...DRAFT, mapping: DRAFT.mapping.replace('"v":1', '"v":2') }]);
  assert.equal(m.kind, 'newer');
});

test('bad JSON in plugin data is ignored', () => {
  assert.deepEqual(findDraft('1:26', [{ ...DRAFT, draft: '{oops' }]), { kind: 'none' });
});

// ---------- a `· plan` run in the synthetic Sample DS ----------

test('Sample DS: finds "Popover · v2", its look, version and plan board', () => {
  const r = findDraft('204:118', [other, DS_V2], [DS_BOARD]);
  assert.equal(r.kind, 'found');
  if (r.kind !== 'found') return;
  assert.equal(r.name, 'Popover · v2');
  assert.equal(r.draft.look, 'designer');
  assert.equal(r.draft.resolvedVersion, '1.4.1');
  assert.deepEqual(r.board, { nodeId: '1316:7', name: 'Popover · v2 plan' });
  assert.equal(r.rows?.length, 10);
});

test('Sample DS: styling and extension rows keep their source and note', () => {
  const r = findDraft('204:118', [DS_V2], [DS_BOARD]);
  if (r.kind !== 'found' || r.rows === undefined) return assert.fail('no rows');
  const styling = r.rows.find((x) => x.id === 'r5');
  assert.equal(styling?.source, 'styling');
  assert.equal(styling?.code, 'none — CSS');
  assert.match(styling?.note ?? '', /^padding 16 \(code: 12\)/);
  const close = r.rows.find((x) => x.id === 'r3');
  assert.equal(close?.source, 'extension');
  assert.match(close?.note ?? '', /top right of the header/);
  assert.equal(r.rows.find((x) => x.id === 'r9')?.note, '', 'no note → ""');
  assert.deepEqual(
    r.rows.map((x) => x.source),
    ['base', 'base', 'extension', 'base', 'styling', 'base', 'base', 'base', 'extension', 'base']
  );
});

test('an unknown row source reads as base', () => {
  const mapping = JSON.stringify({ v: 1, rows: [{ id: 'r1', figma: { kind: 'layer', path: 'X' }, code: { kind: 'css' }, source: 'paint' }] });
  const r = findDraft('204:118', [{ ...DS_V2, mapping }]);
  assert.equal(r.kind === 'found' && r.rows?.[0]?.source, 'base');
});

test('board lookup: boardNodeId first, else a board pointing at the v2, else none', () => {
  // boardNodeId names a node that exists (it is among the candidates).
  assert.deepEqual(findBoard('1310:42', '1316:7', [DS_BOARD]), { nodeId: '1316:7', name: 'Popover · v2 plan' });
  // The named board was deleted; another frame on the page carries `board` for this v2.
  const moved = { ...DS_BOARD, nodeId: '8000:1', name: 'Popover · v2 plan (copy)' };
  assert.deepEqual(findBoard('1310:42', '1316:7', [moved]), { nodeId: '8000:1', name: 'Popover · v2 plan (copy)' });
  // A node named by boardNodeId counts even without its own `board` data.
  assert.deepEqual(findBoard('1310:42', '1316:7', [{ nodeId: '1316:7', name: 'Plan', board: '' }]), { nodeId: '1316:7', name: 'Plan' });
  // Boards of other v2s, newer formats and junk are not it.
  const foreign = { ...DS_BOARD, nodeId: '9:9', board: DS_BOARD.board.replace('1310:42', '1:1') };
  const newer = { ...DS_BOARD, nodeId: '9:8', board: DS_BOARD.board.replace('"v":1', '"v":2') };
  assert.equal(findBoard('1310:42', undefined, [foreign, newer, { nodeId: '9:7', name: 'x', board: '{oops' }]), undefined);
  // Two boards for one v2: the newest updatedAt.
  const old = { ...DS_BOARD, nodeId: '9:6', board: DS_BOARD.board.replace('2026-03-03', '2026-03-01') };
  assert.equal(findBoard('1310:42', undefined, [old, { ...DS_BOARD, nodeId: '9:5' }])?.nodeId, '9:5');
});

test('v2 without a board on the page: found, board undefined', () => {
  const r = findDraft('204:118', [DS_V2], []);
  assert.equal(r.kind === 'found' && r.board, undefined);
});

test('newest v2 by updatedAt, falling back to createdAt', () => {
  const rebuilt = { ...DS_V2, nodeId: '1:1' }; // updatedAt 2026-03-03
  const older = { ...DS_V2, nodeId: '1:2', draft: DS_V2.draft.replace(/,"updatedAt":"[^"]+"/, '') }; // created 2026-03-02
  const r = findDraft('204:118', [older, rebuilt]);
  assert.equal(r.kind === 'found' && r.nodeId, '1:1');
});

test('board record on the frame', () => {
  assert.deepEqual(readBoardRecord(DS_BOARD.board), { draftNodeId: '1310:42', sourceNodeId: '204:118' });
  assert.equal(readBoardRecord(''), undefined);
  assert.equal(readBoardRecord('{"v":1}'), undefined);
});
