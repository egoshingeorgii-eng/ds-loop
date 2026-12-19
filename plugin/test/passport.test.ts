import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { add, node, openPlugin, world } from './harness/figmaMock.ts';
import {
  mergeInspection,
  passportPrompt,
  readPassport,
  report,
  review,
  syncBlocker,
  validInspection,
  validStates,
  type Decision,
} from '../src/shared/passport.ts';
import { renderPassport, editorFor } from '../src/ui/passport.ts';

import { sample, states } from './passportFixture.ts';
const decisions: Decision[] = [
  { id: 'copy', choice: 'apply', option: '', reason: '' },
  { id: 'focus', choice: 'keep', option: '', reason: 'Shared focus style' },
  { id: 'pair', choice: 'apply', option: 'Nested tags', reason: '' },
  { id: 'docs', choice: 'apply', option: '', reason: '' },
];
test('contract example, boolean states, question and evidence validation', () => {
  const example = readFileSync(new URL('../../CONTRACT.md', import.meta.url), 'utf8')
    .split('## 6. Component passport')[1]!
    .split('```json')[1]!
    .split('```')[0]!;
  assert.ok(validInspection(JSON.parse(example)));
  assert.ok(validStates(states));
  const i = structuredClone(sample());
  assert.ok(validInspection(i));
  i.targets[0]!.states.rows[0]!.ref = '';
  assert.ok(!validInspection(i));
  assert.equal(readPassport('{'), undefined);
  const dup = sample();
  dup.rows[1]!.id = 'copy';
  assert.ok(!validInspection(dup));
});
test('inspection language follows the plugin UI independently of the brief and chat', async () => {
  const { conversionPrompt, prepareSyncPrompt } = await import('../src/shared/passport.ts');
  const p = review(mergeInspection(undefined, sample(), 'audit1'), decisions, 'r2');
  const { fileKey, nodeId } = p.inspection;
  const brief = 'Проверь размеры';
  const audit = passportPrompt('audit', fileKey, nodeId, brief);
  assert.match(audit, /DS Loop interface language: English/);
  assert.ok(audit.includes(brief));
  for (const prompt of [
    passportPrompt('sync', fileKey, nodeId, '', p, 'ru-RU'),
    passportPrompt('verify', fileKey, nodeId, '', p, 'ru'),
    conversionPrompt(fileKey, nodeId, 'Check sizes', 'No mapping', p, 'ru'),
    prepareSyncPrompt(p, 'ru'),
  ]) {
    assert.match(prompt, /DS Loop interface language: Russian/);
    assert.match(prompt, /Keep chat replies in the conversation language/);
  }
});

test('prompts separate scope, require architecture, consent and dependencies', () => {
  const p = mergeInspection(undefined, sample(), 'audit1');
  assert.match(passportPrompt('audit', 'DsLoopExample', '3:4', 'two references'), /Approved edits .*\[\]/);
  assert.throws(() => passportPrompt('sync', 'DsLoopExample', '3:4', '', p));
  assert.throws(() => review(p, [{ ...decisions[1]!, reason: '' }], 'bad'));
  assert.throws(() => review(p, [{ ...decisions[2]!, option: '' }], 'bad'));
  assert.ok(syncBlocker(review(p, [decisions[2]!], 'bad')));
  const q = review(p, decisions, 'r2');
  const prompt = passportPrompt('sync', 'DsLoopExample', '3:4', '', q);
  assert.match(prompt, /Nested tags/);
  assert.doesNotMatch(prompt, /Use old focus/);
  assert.match(passportPrompt('verify', 'DsLoopExample', '3:4', '', q), /Approved edits .*\[\]/);
  assert.throws(() => passportPrompt('sync', 'DsLoopExample', '4:8', '', q));
});
test('re-audit carries intentional differences only, reports resolution vs disappearance and keeps verification history', () => {
  const p = review(mergeInspection(undefined, sample(), 'audit1'), decisions, 'r2');
  const i = sample();
  i.basedOn = 'r2';
  i.mode = 'sync';
  i.checks = ['Instances checked'];
  i.rows[0] = { ...i.rows[0]!, figma: 'copyable', status: 'match', edit: undefined, proposal: undefined };
  i.targets[1]!.nodeId = '4:4';
  i.targets[1]!.fingerprint = 'def';
  for (const index of [2, 3])
    i.rows[index] = {
      ...i.rows[index]!,
      status: 'match',
      edit: undefined,
      proposal: undefined,
      options: undefined,
      requires: undefined,
    };
  i.rows.pop();
  const next = mergeInspection(p, i, 'r3');
  assert.deepEqual(next.decisions, [decisions[1]]);
  assert.deepEqual(next.history[0]!.resolved, ['Copy', 'Structure', 'Examples']);
  assert.deepEqual(next.history[0]!.removed, ['Digits']);
  assert.match(report(next), /accepted difference.*Shared focus style/);
  assert.match(report(next), /unchecked/);
  assert.match(report(next), /Instances checked/);
  assert.throws(() => mergeInspection(next, i, 'stale'));
  const again = structuredClone(i);
  again.basedOn = 'r3';
  again.rows[1]!.code = 'another';
  assert.deepEqual(mergeInspection(next, again, 'r4').decisions, []);
});
test('bundle imports inspection on original without setup or v2, persists review, refuses stale saves and stale incoming results', async () => {
  const w = world(),
    tag = add(w, node('3:4', 'COMPONENT_SET', 'Tag', w.page));
  w.page.selection = [tag];
  const i = sample(),
    raw = JSON.stringify(states);
  tag.setSharedPluginData('ds_loop', 'states', raw);
  tag.setSharedPluginData('ds_loop', 'inspection', JSON.stringify(i));
  const first = openPlugin(w, i.fileKey);
  await first.send({ type: 'ready' });
  assert.equal((first.posted[0]!.selection as { passport: { inspection: { at: string } } }).passport.inspection.at, i.at);
  const save = { type: 'save-passport', nodeId: tag.id, revision: '', decisions: [] };
  await first.send({ type: 'refresh' });
  const read = () => readPassport(tag.getSharedPluginData('ds_loop', 'passport'))!;
  assert.equal(read().history.length, 1);
  const revision = read().revision;
  assert.equal(tag.getSharedPluginData('ds_loop', 'inspection'), '');
  await first.send({ ...save, revision, decisions });
  await first.send({ ...save, revision });
  assert.match(String(first.posted.slice(-1)[0]?.error), /changed/);
  const again = openPlugin(w, i.fileKey);
  await again.send({ type: 'ready' });
  assert.deepEqual(read().decisions, decisions);
  assert.equal(tag.getSharedPluginData('ds_loop', 'states'), raw);
  assert.equal(tag.getSharedPluginData('ds_loop', 'draft'), '');
  tag.setSharedPluginData('ds_loop', 'inspection', JSON.stringify(i));
  await again.send({ ...save, revision: read().revision, importAt: i.at });
  assert.match(String(again.posted.slice(-1)[0]?.error), /stale/);
  assert.deepEqual(read().decisions, decisions);
});
test('UI escapes references and presents state evidence, architecture and history', () => {
  const i = sample();
  i.rows[0]!.ref = '<script>';
  const p = review(mergeInspection(undefined, i, '1'), decisions, '2');
  const html = renderPassport(
    {
      kind: 'component',
      nodeId: i.nodeId,
      name: 'Tag',
      variantCount: 4,
      pageName: 'Library',
      shape: 'set',
      stored: undefined,
      request: undefined,
      draftOf: undefined,
      properties: [],
      passport: p,
    },
    editorFor(p),
    ''
  );
  for (const text of ['Nested tags', 'Wrap?', '&#60;script&#62;', 'Copy sync prompt · 3', 'History', 'copied timer'])
    assert.ok(html.includes(text));
  assert.doesNotMatch(html, /<script>/);
});
test('MCP preflight detects changed geometry, version, commit and a broadened allowlist', async () => {
  const w = world(),
    tag = add(w, node('3:4', 'COMPONENT_SET', 'Tag', w.page));
  const source = readFileSync(new URL('../../skill/passport-figma.js', import.meta.url), 'utf8');
  const guard = runInNewContext(source + '; PassportGuard', {
    figma: { fileKey: 'DsLoopExample', getNodeByIdAsync: (id: string) => w.byId.get(id) },
  });
  const i = sample();
  i.targets[0]!.fingerprint = guard.fingerprint(tag);
  const p = review(mergeInspection(undefined, i, '1'), decisions, '2');
  tag.setSharedPluginData('ds_loop', 'passport', JSON.stringify(p));
  const approved = JSON.parse(
    passportPrompt('sync', i.fileKey, i.nodeId, '', p).split('allowlist) ')[1]!.split('\n')[0]!
  );
  const run = (rev = '2', sha = i.commit, edits = approved) => guard.preflight(tag, rev, sha, edits);
  assert.equal((await run()).length, 3);
  await assert.rejects(run('1'), /Stale/);
  await assert.rejects(run('2', '1234567'), /Stale/);
  await assert.rejects(run('2', i.commit, [...approved, approved[0]]), /Selection/);
  Object.assign(tag, { width: 120 });
  await assert.rejects(run(), /Component changed/);
});

test('guard compares overrides, IDs and explicit inverted values', () => {
  const source = readFileSync(new URL('../../skill/passport-figma.js', import.meta.url), 'utf8');
  const guard = runInNewContext(source + '; PassportGuard');
  const before = [
    {
      id: '1:1',
      component: '1:2',
      props: { 'Disabled#3:4': { type: 'BOOLEAN', value: true } },
      overrides: [{ id: '1:5', overriddenFields: ['characters'] }],
    },
  ];
  const mapped = [{ from: 'Disabled#3:4', to: 'copyable#3:4', invert: true }];
  const after = [{ ...before[0]!, props: { 'copyable#3:4': { type: 'BOOLEAN', value: false } } }];
  assert.equal(guard.instanceChanges(before, after, mapped).length, 0);
  assert.equal(guard.instanceChanges(before, after).length, 1);
  assert.equal(guard.instanceChanges(before, [{ ...after[0], overrides: [] }], mapped).length, 1);
  assert.equal(guard.instanceChanges(before, [], mapped).length, 1);
});
test('state evidence history and a note on typography persist across checks', () => {
  const i = structuredClone(sample());
  const p = review(
    mergeInspection(undefined, i, 'one'),
    [{ id: 'tnum', choice: 'note', reason: 'Check numeric font features', option: '' }],
    'two'
  );
  const j = structuredClone(i);
  j.basedOn = 'two';
  j.targets[0]!.states.rows[0]!.storybook = { status: 'ok', ref: 'Copied story' };
  const next = mergeInspection(p, j, 'three');
  assert.equal(next.decisions[0]?.choice, 'note');
  assert.match(report(next), /unchecked → ok \/ ok \/ ok/);
  j.rows[4]!.status = 'match';
  assert.ok(!validInspection(j));
});

test('source selection exposes an existing v2 state matrix without creating a passport', async () => {
  const w = world(),
    tag = add(w, node('3:4', 'COMPONENT_SET', 'Tag', w.page));
  const v2 = add(w, node('3:5', 'COMPONENT_SET', 'Tag v2', w.page));
  v2.setSharedPluginData(
    'ds_loop',
    'draft',
    JSON.stringify({
      v: 1,
      sourceNodeId: tag.id,
      sourceName: 'Tag',
      type: 'Tag',
      base: 'other',
      baseVersion: '',
      builtFrom: [],
      createdAt: '2026-12-08T12:00:00Z',
    })
  );
  v2.setSharedPluginData('ds_loop', 'states', JSON.stringify(states));
  w.page.selection = [tag];
  const p = openPlugin(w);
  await p.send({ type: 'ready' });
  assert.deepEqual(JSON.parse(JSON.stringify(p.posted.find((m) => m.type === 'draft')?.legacyStates)), states);
  assert.equal(tag.getSharedPluginData('ds_loop', 'passport'), '');
});

test('manual import accepts fenced JSON only for the selected anchor and current revision', async () => {
  const w = world(),
    i = sample();
  const tag = add(w, node(i.nodeId, 'COMPONENT_SET', 'Tag', w.page));
  w.page.selection = [tag];
  const app = openPlugin(w, i.fileKey);
  await app.send({ type: 'ready' });
  const save = { type: 'save-passport', nodeId: tag.id, revision: '', decisions: [] };
  for (const pasted of [
    'text',
    JSON.stringify({ ...i, nodeId: '4:5' }),
    JSON.stringify({ ...i, fileKey: 'Other' }),
    JSON.stringify({ ...i, basedOn: 'old' }),
  ]) {
    await app.send({ ...save, pasted });
    assert.equal(tag.getSharedPluginData('ds_loop', 'passport'), '');
  }
  await app.send({ ...save, pasted: 'Reply\n```json\n' + JSON.stringify(i) + '\n```\nDone' });
  const p = readPassport(tag.getSharedPluginData('ds_loop', 'passport'))!;
  assert.deepEqual(p.inspection, i);
  assert.deepEqual(p.decisions, []);
});

test('audit asks for a repository census and separates story evidence from React parity', () => {
  const prompt = passportPrompt('audit', 'DsLoopExample', '3:4', '');
  for (const term of [
    'entire repository',
    'hand-built copies',
    'JSX sites',
    'Usage rows',
    'runtime checks',
    'Figma sets',
    'passport access is blocked',
  ]) {
    assert.ok(prompt.includes(term));
  }
});

test('follow-up includes buried uncertainties, preparation is read-only and rebuild gets decisions', async () => {
  const { openChecks, prepareSyncPrompt, planContext } = await import('../src/shared/passport.ts');
  const i = sample();
  i.rows[0]!.code = 'No direct equivalent. Product usage remains unchecked.';
  delete i.rows[0]!.edit;
  delete i.rows[2]!.requires;
  const p = review(mergeInspection(undefined, i, '1'), [decisions[1]!], '2');
  assert.ok(openChecks(p).some((s) => s.includes('Copy')));
  assert.match(passportPrompt('verify', i.fileKey, i.nodeId, '', p), /Tag · Copy/);
  assert.match(prepareSyncPrompt(p), /Approved edits .*\[\]/);
  assert.match(prepareSyncPrompt(p), /differences: \["copy"\]/);
  assert.match(planContext(p), /Shared focus style/);
});

test('designer copy and layer links preserve the raw evidence for the agent', async () => {
  const { evidenceLayers, planContext } = await import('../src/shared/passport.ts');
  const i = sample();
  const f = i.rows[0]!;
  f.display = { title: 'Copying', figma: 'The switch turns copying off.', product: 'The switch allows copying.' };
  f.layers = [{ nodeId: '3:7', label: 'Copy switch' }];
  assert.ok(validInspection(i));
  const text = planContext(mergeInspection(undefined, i, 'a'));
  assert.ok(text.includes(f.ref) && text.includes(f.code) && text.includes('3:7'));
  assert.deepEqual(evidenceLayers(f), f.layers);
  f.layers[0]!.nodeId = 'not-a-layer';
  assert.ok(!validInspection(i));
  delete f.layers;
  f.ref = '3:7, 3:8 / ui/Tag.tsx:7:1';
  assert.deepEqual(
    evidenceLayers(f).map((l) => l.nodeId),
    ['3:7', '3:8']
  );
  f.ref = 'ui/Tag.tsx:7:1';
  assert.deepEqual(evidenceLayers(f), []);
});

test('legacy citations focus only layers belonging to the reviewed components', async () => {
  const w = world(),
    i = sample();
  const anchor = add(w, node(i.nodeId, 'COMPONENT_SET', 'Tag', w.page));
  const child = add(w, node('3:7', 'COMPONENT', 'Small', anchor));
  add(w, node('3:8', 'FRAME', 'Unrelated', w.page));
  i.rows[0]!.ref = '3:7, 3:8 / ui/Tag.tsx';
  anchor.setSharedPluginData('ds_loop', 'passport', JSON.stringify(mergeInspection(undefined, i, 'rev')));
  w.page.selection = [anchor];
  const app = openPlugin(w, i.fileKey);
  await app.send({ type: 'ready' });
  const msg = { type: 'focus-evidence', anchor: anchor.id, finding: i.rows[0]!.id };
  await app.send({ ...msg, nodeId: '3:8' });
  assert.equal(w.page.selection[0], anchor);
  await app.send({ ...msg, nodeId: child.id });
  assert.equal(w.page.selection[0], child);
  await app.send({ type: 'refresh' });
  const last = app.posted.filter((x) => x.type === 'selection').pop()!.selection as {
    nodeId: string;
    evidenceNode: string;
  };
  assert.equal(last.nodeId, anchor.id);
  assert.equal(last.evidenceNode, child.id);
});

test('reselect imports once, protects unsaved decisions, supports manual import and keeps failed writes pending', async () => {
  const w = world(), i = sample();
  const tag = add(w, node(i.nodeId, 'COMPONENT_SET', 'Tag', w.page));
  const p = openPlugin(w, i.fileKey);
  await p.send({ type: 'ready' });
  const incoming = () => tag.getSharedPluginData('ds_loop', 'inspection');
  const current = () => readPassport(tag.getSharedPluginData('ds_loop', 'passport'))!;
  tag.setSharedPluginData('ds_loop', 'inspection', JSON.stringify(i));
  await p.select(tag);
  assert.equal(current().history.length, 1);
  assert.equal(incoming(), '');
  const revision = current().revision;
  const next = JSON.stringify({ ...i, basedOn: revision });
  await p.send({ type: 'protect-review', nodeId: tag.id, dirty: true });
  tag.setSharedPluginData('ds_loop', 'inspection', next);
  await p.select(tag);
  assert.equal(incoming(), next);
  assert.equal(current().revision, revision);
  await p.send({ type: 'save-passport', nodeId: tag.id, revision, importAt: i.at, decisions: [] });
  assert.equal(incoming(), '');
  assert.equal(current().history.length, 2);
  await p.send({ type: 'protect-review', nodeId: tag.id, dirty: false });
  const last = JSON.stringify({ ...i, basedOn: current().revision });
  tag.setSharedPluginData('ds_loop', 'inspection', last);
  const write = tag.setSharedPluginData;
  tag.setSharedPluginData = () => { throw Error('No space'); };
  await p.select(tag);
  assert.equal(incoming(), last);
  assert.equal(current().history.length, 2);
  tag.setSharedPluginData = write;
  await p.send({ type: 'refresh' });
  assert.equal(incoming(), '');
  assert.equal(current().history.length, 3);
  tag.setSharedPluginData('ds_loop', 'inspection', next);
  await p.select(tag);
  assert.equal(incoming(), next);
  assert.equal(current().history.length, 3);
});

test('auto-import refuses foreign, invalid, remote and oversized inspections', async () => {
  const w = world(), i = sample();
  const tag = add(w, node(i.nodeId, 'COMPONENT_SET', 'Tag', w.page));
  w.page.selection = [tag];
  for (const result of [{ ...i, nodeId: '4:1' }, { ...i, fileKey: 'Another' }, { ...i, v: 2 },
    { ...i, context: '😀'.repeat(25000) }, i]) {
    Object.assign(tag, { remote: result === i });
    const raw = JSON.stringify(result);
    tag.setSharedPluginData('ds_loop', 'inspection', raw);
    await openPlugin(w, i.fileKey).send({ type: 'ready' });
    assert.equal(tag.getSharedPluginData('ds_loop', 'passport'), '');
    assert.equal(tag.getSharedPluginData('ds_loop', 'inspection'), raw);
  }
});

test('token findings use ordinary review decisions and sync only the approved local variable mode', async () => {
  const w = world();
  const tag = add(w, node('3:4', 'COMPONENT_SET', 'Tag', w.page));
  const values = { light: 6, dark: 8 };
  const v = {
    id: 'VariableID:1:1', name: 'Radius/Small', resolvedType: 'FLOAT', variableCollectionId: 'VariableCollectionId:1:1',
    valuesByMode: values,
    setValueForMode(mode: keyof typeof values, value: number) { values[mode] = value; },
  };
  const collection = { id: v.variableCollectionId, modes: [{ modeId: 'light' }, { modeId: 'dark' }], variableIds: [v.id] };
  const source = readFileSync(new URL('../../skill/passport-figma.js', import.meta.url), 'utf8');
  const guard = runInNewContext(source + '; PassportGuard', {
    figma: {
      fileKey: 'DsLoopExample', getNodeByIdAsync: (id: string) => w.byId.get(id),
      variables: {
        getVariableByIdAsync: (id: string) => id === v.id ? v : null,
        getVariableCollectionByIdAsync: (id: string) => id === collection.id ? collection : null,
      },
    },
  });
  const i = sample();
  i.targets = i.targets.slice(0, 1);
  i.targets[0]!.fingerprint = guard.fingerprint(tag);
  const edit = { kind: 'value', id: v.id, collectionId: collection.id, modeId: 'dark', before: 8, after: 10 } as const;
  i.rows = [{
    id: 'token-test-value', target: 'tag', title: 'Radius in dark', area: 'Tokens', kind: 'css', figma: '8px',
    code: '10px', ref: 'theme.css:3', status: 'difference', edit: 'update', proposal: 'Update dark mode',
    token: { reason: 'value', figma: 'Radius.Small', code: 'radius-small', mode: 'dark', edit },
  }, {
    id: 'token-test-missing', target: 'tag', title: 'Missing in code', area: 'Tokens', kind: 'css', figma: '4px',
    code: 'Missing', ref: 'Figma Radius/Extra', status: 'difference', token: { reason: 'missing-code', figma: 'Radius.Extra' },
  }];
  const p = review(mergeInspection(undefined, i, '1'), [
    { id: 'token-test-value', choice: 'apply', option: '', reason: '' },
    { id: 'token-test-missing', choice: 'keep', option: '', reason: 'Used in another theme' },
  ], '2');
  assert.ok(validInspection(i));
  assert.ok(readPassport(JSON.stringify(p)));
  tag.setSharedPluginData('ds_loop', 'passport', JSON.stringify(p));
  const approved = JSON.parse(passportPrompt('sync', i.fileKey, i.nodeId, '', p).split('allowlist) ')[1]!.split('\n')[0]!);
  assert.deepEqual(approved[0].tokenEdit, edit);
  await assert.rejects(guard.preflight(tag, '2', i.commit, [{ ...approved[0], tokenEdit: { ...edit, after: 11 } }]), /Approval/);
  const work = await guard.preflight(tag, '2', i.commit, approved);
  values.dark = 9;
  await assert.rejects(guard.applyTokens(work), /changed/);
  values.dark = 8;
  assert.deepEqual(Array.from(await guard.applyTokens(work)), [v.id]);
  assert.deepEqual(values, { light: 6, dark: 10 });
  await assert.rejects(guard.preflight(tag, '2', i.commit, approved), /changed/);
  const next = structuredClone(i);
  next.mode = 'verify';
  next.basedOn = '2';
  next.checks = ['Dark radius verified'];
  const row = next.rows[0]!;
  row.figma = row.code;
  row.status = 'match';
  delete row.edit;
  delete row.proposal;
  delete row.token!.edit;
  row.token!.reason = 'match';
  const merged = mergeInspection(p, next, '3');
  assert.deepEqual(merged.history[0]!.resolved, ['Radius in dark']);
  assert.deepEqual(merged.decisions, [p.decisions[1]]);
});
