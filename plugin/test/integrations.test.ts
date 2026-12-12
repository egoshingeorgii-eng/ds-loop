// The designer's integration marks (CONTRACT §1 `profile.integrations`):
// the validator, the prompts' line, and what the plugin shows for them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  integrationsOf,
  isIntegrations,
  isProjectProfile,
  marksOf,
  NO_INTEGRATIONS,
  parseStored,
  type ProjectProfile,
} from '../src/shared/contract.ts';
import {
  BRIDGE_REMINDER,
  bridgeReminder,
  INTEGRATION_OPTIONS,
  integrationsLine,
  integrationsStatus,
  setMark,
  withMarks,
} from '../src/shared/integrations.ts';
import { buildCodePrompt, buildNewPlanPrompt, buildPlanPrompt } from '../src/shared/prompt.ts';
import { DS_PROFILE, DS_REQUEST, DS_SOURCE } from './sampleDs.ts';
import { add, node, openPlugin, world } from './harness/figmaMock.ts';

const both = (codeConnect: boolean, console: boolean): ProjectProfile => ({ ...DS_PROFILE, integrations: { codeConnect, console } });

test('validator: both flags must be booleans', () => {
  assert.equal(isIntegrations({ codeConnect: true, console: false }), true);
  assert.equal(isIntegrations({ codeConnect: true }), false);
  assert.equal(isIntegrations({ codeConnect: 'yes', console: false }), false);
  assert.equal(isIntegrations(null), false);
  assert.equal(isIntegrations([]), false);
});

test('a profile saved before the field still reads, as "not marked" = off', () => {
  const old = parseStored(JSON.stringify(DS_PROFILE));
  assert.ok(isProjectProfile(old));
  assert.equal(marksOf(old), undefined);
  assert.deepEqual(integrationsOf(old), NO_INTEGRATIONS);
});

test('a malformed integrations field never fails the profile; it reads as off', () => {
  const bad = parseStored(JSON.stringify({ ...DS_PROFILE, integrations: { codeConnect: 1 } }));
  assert.ok(isProjectProfile(bad));
  assert.equal(marksOf(bad), undefined);
  assert.deepEqual(integrationsOf(bad), NO_INTEGRATIONS);
});

test('marks round-trip through JSON; extra keys are dropped', () => {
  const stored = parseStored(JSON.stringify({ ...DS_PROFILE, integrations: { codeConnect: true, console: false, extra: 1 } }));
  assert.deepEqual(marksOf(stored as ProjectProfile), { codeConnect: true, console: false });
});

test('prompt line: on / off for each, off when not marked', () => {
  assert.equal(integrationsLine(DS_PROFILE), 'Integrations: Code Connect off · Console off');
  assert.equal(integrationsLine(both(true, false)), 'Integrations: Code Connect on · Console off');
  assert.equal(integrationsLine(both(false, true)), 'Integrations: Code Connect off · Console on');
  assert.equal(integrationsLine(both(true, true)), 'Integrations: Code Connect on · Console on');
});

test('the plan, new-plan and code prompts all carry the line', () => {
  const profile = both(true, false);
  const line = 'Integrations: Code Connect on · Console off';
  const plan = buildPlanPrompt({ profile, type: 'Popover', source: DS_SOURCE, fileKey: undefined, spec: undefined, request: DS_REQUEST });
  const fresh = buildNewPlanPrompt({
    profile,
    type: 'Toast',
    target: { pageId: '0:1', pageName: 'Overlays', container: undefined },
    fileKey: undefined,
    spec: undefined,
    request: DS_REQUEST,
  });
  const code = buildCodePrompt({
    profile,
    type: 'Popover',
    source: { nodeId: DS_SOURCE.nodeId, name: DS_SOURCE.name },
    fileKey: undefined,
    v2: { nodeId: '1310:42', name: 'Popover · v2' },
    board: undefined,
    rows: undefined,
    request: DS_REQUEST,
    layout: [],
  });
  for (const p of [plan, fresh, code]) assert.equal(p.split('\n').filter((l) => l === line).length, 1);
});

test('UI status line under "Built on …"', () => {
  assert.equal(integrationsStatus(DS_PROFILE), 'Code Connect — · Console audits —');
  assert.equal(integrationsStatus(both(true, false)), 'Code Connect ✓ · Console audits —');
  assert.equal(integrationsStatus(both(false, true)), 'Code Connect — · Console audits ✓');
});

test('UI reminder beside Copy prompt: only when Console is marked on', () => {
  assert.equal(bridgeReminder(undefined), undefined);
  assert.equal(bridgeReminder(DS_PROFILE), undefined);
  assert.equal(bridgeReminder(both(true, false)), undefined);
  assert.equal(bridgeReminder(both(false, true)), BRIDGE_REMINDER);
  assert.equal(BRIDGE_REMINDER, 'Open Figma Desktop Bridge before you paste the prompt.');
});

test('UI checkboxes: two, in order; ticking one keeps the other', () => {
  assert.deepEqual(INTEGRATION_OPTIONS.map((o) => o.label), [
    'Code Connect is set up in the repo',
    'Use Figma Console audits',
  ]);
  assert.deepEqual(setMark(DS_PROFILE, 'console', true), { codeConnect: false, console: true });
  assert.deepEqual(setMark(both(true, false), 'console', true), { codeConnect: true, console: true });
  assert.deepEqual(setMark(both(true, true), 'codeConnect', false), { codeConnect: false, console: true });
  const p = withMarks(DS_PROFILE, { codeConnect: true, console: false });
  assert.deepEqual({ ...p, integrations: undefined }, { ...DS_PROFILE, integrations: undefined });
});

test('main thread: save-integrations merges into the stored profile and keeps the rest', async () => {
  // The real bundle (dist/code.js — run `npm run build` first).
  const w = world();
  add(w, node('204:118', 'COMPONENT_SET', 'Popover', w.page));
  // The agent rewrote componentsPath after the plugin last read the profile.
  w.root.setSharedPluginData('ds_loop', 'profile', JSON.stringify({ ...DS_PROFILE, componentsPath: 'packages/ui' }));
  const p = openPlugin(w);
  await p.send({ type: 'ready' });
  await p.send({ type: 'save-integrations', integrations: { codeConnect: false, console: true } });
  const stored = JSON.parse(w.root.getSharedPluginData('ds_loop', 'profile'));
  assert.deepEqual(stored.integrations, { codeConnect: false, console: true });
  assert.equal(stored.componentsPath, 'packages/ui');
  const last = p.posted[p.posted.length - 1] as { type: string; profile: { integrations: unknown } };
  assert.equal(last.type, 'profile');
  assert.deepEqual(JSON.parse(JSON.stringify(last.profile.integrations)), { codeConnect: false, console: true });
});

test('main thread: save-integrations with no profile saved does nothing', async () => {
  const w = world();
  const p = openPlugin(w);
  await p.send({ type: 'ready' });
  await p.send({ type: 'save-integrations', integrations: { codeConnect: true, console: true } });
  assert.equal(w.root.getSharedPluginData('ds_loop', 'profile'), '');
});
