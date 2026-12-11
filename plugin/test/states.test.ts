// The states record (CONTRACT §3a): H.readback's checks, H.statesCard's lines and gather's
// "states styled" scan. Synthetic data only — the Sample DS Popover (test/sampleDs.ts): the
// designer's set 204:118, its "Popover · v2" 1310:42 and the plan board 1316:7.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DS_BOARD, DS_V2 } from './sampleDs.ts';

const skill = new URL('../../skill/', import.meta.url);

// The helpers exactly as tools/build-helpers.mjs joins them (helpers + readback.js), unminified.
type Helpers = {
  readback: (id: string) => Promise<{ ok: boolean; errors: string[]; rows: number; board: string | null; states: number | null }>;
  statesCard: (st: unknown) => { title: string; lines: Array<string | { cols: string[]; head?: boolean }> };
};
function loadHelpers(figma: unknown): Helpers {
  const helpers = readFileSync(new URL('figma-helpers.js', skill), 'utf8');
  const readback = readFileSync(new URL('readback.js', skill), 'utf8')
    .split('\n').filter((l) => !/^const DRAFT_ID\b/.test(l)).join('\n');
  const body = helpers.replace('/*READBACK*/', readback).replace('__VERSION__', 'htest');
  return new Function('figma', body)(figma) as Helpers;
}

interface FNode {
  id: string;
  name: string;
  type: string;
  children: FNode[];
  data: Map<string, string>;
  variantProperties?: Record<string, string>;
  componentPropertyDefinitions?: Record<string, { type: string; variantOptions?: string[] }>;
  getSharedPluginData(ns: string, key: string): string;
  findAll?: () => FNode[];
}
const fnode = (id: string, type: string, name: string, children: FNode[] = []): FNode => {
  const data = new Map<string, string>();
  return { id, name, type, children, data, getSharedPluginData: (ns, key) => data.get(`${ns}/${key}`) ?? '' };
};
const panel = (n: number) =>
  fnode(`1310:${n}`, 'FRAME', 'Panel', [
    fnode(`1310:${n + 1}`, 'FRAME', 'Header', [fnode(`1310:${n + 2}`, 'TEXT', 'Title'), fnode(`1310:${n + 3}`, 'INSTANCE', 'Close')]),
    fnode(`1310:${n + 4}`, 'FRAME', 'Arrow'),
  ]);

/** The Sample DS Popover v2 with two variants, its source and its board; `states` set when given. */
function popoverFile(states?: unknown) {
  const bottom = fnode('1310:43', 'COMPONENT', 'Side=Bottom, Align=Center', [panel(50)]);
  bottom.variantProperties = { Side: 'Bottom', Align: 'Center' };
  const top = fnode('1310:44', 'COMPONENT', 'Side=Top, Align=Start', [panel(60)]);
  top.variantProperties = { Side: 'Top', Align: 'Start' };
  const v2 = fnode(DS_V2.nodeId, 'COMPONENT_SET', DS_V2.name, [bottom, top]);
  v2.componentPropertyDefinitions = {
    Side: { type: 'VARIANT', variantOptions: ['Top', 'Bottom', 'Left', 'Right'] },
    Align: { type: 'VARIANT', variantOptions: ['Start', 'Center', 'End'] },
    'Show arrow#12:0': { type: 'BOOLEAN' },
    'Show close button#12:1': { type: 'BOOLEAN' },
    'Title#12:2': { type: 'TEXT' },
  };
  v2.data.set('ds_loop/draft', DS_V2.draft);
  v2.data.set('ds_loop/mapping', DS_V2.mapping);
  if (states !== undefined) v2.data.set('ds_loop/states', JSON.stringify(states));
  const board = fnode(DS_BOARD.nodeId, 'FRAME', DS_BOARD.name);
  board.data.set('ds_loop/board', DS_BOARD.board);
  board.findAll = () => [];
  const source = fnode('204:118', 'COMPONENT_SET', 'Popover');
  const byId = new Map([v2, board, source].map((n) => [n.id, n]));
  return loadHelpers({ getNodeByIdAsync: async (id: string) => byId.get(id) ?? null, mixed: Symbol('mixed') });
}

// A plan run's record for the Sample DS Popover: synthetic rows, one of each source.
const planStates = () => ({
  v: 1,
  codeFrom: 'repo:packages/ui/src/components/popover.tsx',
  rows: [
    { id: 's1', state: 'open', kind: 'state', source: 'base', ref: 'Popover.Root open', figma: { status: 'ok', layer: 'Panel' }, code: { status: 'ok', ref: 'data-open:animate-in' } },
    { id: 's2', state: 'focus-visible', kind: 'state', source: 'apg', ref: 'every type: visible focus ring', figma: { status: 'n/a', ref: 'trigger not drawn' }, code: { status: 'ok', ref: 'focus-visible:ring-2' } },
    { id: 's3', state: 'with close button', kind: 'content', source: 'figma', ref: 'Show close button', figma: { status: 'ok', property: 'Show close button', value: true } },
    { id: 's4', state: 'arrow on top', kind: 'state', source: 'base', ref: 'Popover.Arrow, Side', figma: { status: 'ok', property: 'Side', value: 'Top' } },
    { id: 's5', state: 'long text', kind: 'content', source: 'repo', ref: 'w-72 on PopoverContent', figma: { status: 'gap', q: 'q1' }, code: { status: 'gap' } },
    { id: 's6', state: 'Esc closes', kind: 'keyboard', source: 'apg', ref: 'APG disclosure: Esc closes, focus returns', figma: { status: 'n/a', ref: 'behaviour' }, code: { status: 'ok', ref: 'Popover.Root (base)' } },
  ],
  questions: [{ id: 'q1', rows: ['s5'], text: 'A title longer than one line: wrap or truncate? → wrap' }],
});

test('a plan-run states record on the Sample DS Popover v2 reads back ok', async () => {
  const res = await popoverFile(planStates()).readback(DS_V2.nodeId);
  assert.deepEqual(res.errors, []);
  assert.equal(res.ok, true);
  assert.equal(res.states, 6);
  assert.equal(res.rows, 10); // the mapping still reads back as before
});

test('a v2 without a states record still reads back ok, states null', async () => {
  const res = await popoverFile().readback(DS_V2.nodeId);
  assert.equal(res.ok, true);
  assert.equal(res.states, null);
});

test('readback names each broken states row', async () => {
  const st = planStates();
  const rows = st.rows as Array<Record<string, unknown>>;
  rows.push({ ...rows[0], state: 'open again' }); // duplicate id s1
  rows.push({ id: 's7', state: 'hover', kind: 'state', source: 'guess', ref: '', figma: { status: 'ok', property: 'Side' } });
  rows.push({ id: 's8', state: 'left', kind: 'state', source: 'base', ref: 'Side', figma: { status: 'ok', property: 'Side', value: 'Middle' } });
  rows.push({ id: 's9', state: 'loading', kind: 'content', source: 'repo', ref: 'Spinner', figma: { status: 'ok', property: 'Loading', value: true } });
  rows.push({ id: 's10', state: 'error', kind: 'content', source: 'base', ref: 'x', figma: { status: 'ok', layer: 'Panel/Error' } });
  rows.push({ id: 's11', state: 'top start', kind: 'state', source: 'base', ref: 'x', figma: { status: 'ok', layer: 'Panel/Arrow', variants: { Side: ['Left'] } } });
  rows.push({ id: 's12', state: 'pressed', kind: 'hover', source: 'base', ref: 'x', figma: { status: 'gap', q: 'q9' } });
  rows.push({ id: 's13', state: 'hidden', kind: 'state', source: 'base', ref: 'x' });
  st.questions.push({ id: 'q2', rows: ['s99'], text: 'Which?' });
  const { ok, errors } = await popoverFile(st).readback(DS_V2.nodeId);
  assert.equal(ok, false);
  const expect = [
    'states: duplicate row id s1',
    'states s7: source "guess"',
    'states s7: ref (the evidence for the row) missing',
    'states s7: Side is a VARIANT — name the value',
    'states s8: "Middle" is not a value of Side',
    'states s9: no property "Loading"',
    'states s10: "Panel/Error" not found in Side=Bottom, Align=Center',
    'states s11: figma.variants matches no variant',
    'states s12: kind "hover"',
    'states s12: figma.q "q9" is not a question',
    'states s13: figma missing',
    'states q2: row "s99" not found',
  ];
  for (const e of expect) assert.ok(errors.includes(e), `expected "${e}" in ${JSON.stringify(errors)}`);
});

test('after a code run, verified needs a commit sha and every row its Code and Storybook cells', async () => {
  const st: Record<string, unknown> = { ...planStates(), verified: { commit: 'not a sha', at: 'yesterday' } };
  const bad = await popoverFile(st).readback(DS_V2.nodeId);
  assert.ok(bad.errors.includes('states.verified.commit is not a commit sha'));
  assert.ok(bad.errors.includes('states.verified.at is not a date'));
  assert.ok(bad.errors.includes('states s3: code missing'));
  assert.ok(bad.errors.includes('states s1: storybook missing'));

  const done = planStates();
  for (const r of done.rows as Array<Record<string, unknown>>) {
    r.code ??= { status: 'ok', ref: 'PopoverV2Content' };
    r.storybook = { status: r.kind === 'keyboard' ? 'n/a' : 'ok', ref: 'Examples · 1 · Open' };
  }
  const good = await popoverFile({ ...done, codeFrom: 'repo:packages/ui/src/components/PopoverV2.tsx', verified: { commit: 'a1b2c3d', at: '2026-03-04T10:00:00.000Z' } }).readback(DS_V2.nodeId);
  assert.deepEqual(good.errors, []);
  assert.equal(good.states, 6);
});

test('statesCard: a table grouped by kind, gaps point at their question, questions last', () => {
  const card = popoverFile().statesCard(planStates());
  assert.equal(card.title, 'States');
  assert.equal(card.lines[0], '~Code: the current component, packages/ui/src/components/popover.tsx. Storybook: filled by the code run.');
  assert.deepEqual(card.lines[1], { cols: ['State', 'Figma', 'Code', 'Storybook'], head: true });
  const cols = card.lines.filter((l): l is { cols: string[] } => typeof l === 'object' && !('head' in l && l.head));
  assert.deepEqual(cols.map((l) => l.cols[0]), ['open · base', 'focus-visible · APG', 'arrow on top · base', 'with close button · Figma', 'long text · repo', 'Esc closes · APG']);
  assert.deepEqual(cols[0]!.cols, ['open · base', 'layer Panel', 'data-open:animate-in', '~not yet']);
  assert.deepEqual(cols[3]!.cols.slice(0, 3), ['with close button · Figma', 'Show close button = on', '~—']);
  assert.deepEqual(cols[4]!.cols.slice(1, 3), ['**gap** → Q1', '**gap**']);
  const text = card.lines.filter((l): l is string => typeof l === 'string');
  assert.deepEqual(text.slice(1), ['**States**', '**Content**', '**Keyboard**', '**Questions**', '**Q1** A title longer than one line: wrap or truncate? → wrap']);
});

test('statesCard labels a question by the number in its id, so it continues the board\'s numbering', () => {
  const st = planStates();
  st.rows[4]!.figma = { status: 'gap', q: 'q3' };
  st.questions = [{ id: 'q3', rows: ['s5'], text: 'A title longer than one line: wrap or truncate? → wrap' }];
  const card = popoverFile().statesCard(st);
  const cols = card.lines.filter((l): l is { cols: string[] } => typeof l === 'object' && !('head' in l && l.head));
  assert.equal(cols[4]!.cols[1], '**gap** → Q3');
  assert.equal(card.lines[card.lines.length - 1], '**Q3** A title longer than one line: wrap or truncate? → wrap');
});

test('statesCard after a code run says which commit it was checked on', () => {
  const card = popoverFile().statesCard({ ...planStates(), codeFrom: 'repo:packages/ui/src/components/PopoverV2.tsx', questions: [], verified: { commit: 'a1b2c3d4e5f6', at: '2026-03-04T10:00:00.000Z' } });
  assert.equal(card.lines[0], '~Code and Storybook checked on commit a1b2c3d4e, 2026-03-04 — packages/ui/src/components/PopoverV2.tsx.');
  assert.equal(card.lines[card.lines.length - 1], '~No open questions about states.');
});

test("gather's states-styled scan: state prefixes, not layout ones, and long-text classes", async () => {
  const spec: string = '../../tools/states-styled.mjs';
  const { statesStyled, fmtStates } = (await import(spec)) as {
    statesStyled: (c: string[]) => { states: Array<[string, number]>; longText: string[] };
    fmtStates: (r: { states: Array<[string, number]>; longText: string[] }) => string;
  };
  const r = statesStyled([
    'flex h-9 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50',
    'aria-invalid:border-destructive data-[disabled]:pointer-events-none data-placeholder:text-muted',
    'sm:text-sm dark:bg-input/30 data-[side=top]:slide-in-from-bottom-2 [&_svg]:size-4 has-[>svg]:px-3',
    'group-data-[disabled=true]/item:opacity-50 truncate',
  ]);
  assert.deepEqual(r.states, [['focus-visible', 2], ['hover', 1], ['disabled', 1], ['aria-invalid', 1], ['data-[disabled]', 1], ['data-placeholder', 1], ['data-[disabled=true]', 1]]);
  assert.deepEqual(r.longText, ['truncate']);
  assert.equal(fmtStates(statesStyled(['p-2 rounded-md'])), '');
  assert.equal(fmtStates({ states: [['hover', 2]], longText: ['truncate'] }), 'hover 2 · long text: truncate');
});
