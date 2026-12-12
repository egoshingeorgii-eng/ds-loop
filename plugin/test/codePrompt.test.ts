// "Prompt: code" (CONTRACT §5). Snapshot built from the synthetic Sample DS
// after a first `· plan` run (test/sampleDs.ts: the v2 1310:42, its mapping
// and plan board) + synthetic layout rules (test/layoutFixtures.ts):
// test/snapshots/code-prompt-ds-popover.txt — rewrite it with
// UPDATE_SNAPSHOTS=1 npm test after an intended change.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import type { RequestRecord } from '../src/shared/contract.ts';
import { findDraft } from '../src/shared/draft.ts';
import { layoutRules } from '../src/shared/layout.ts';
import { buildCodePrompt, codeResultLine, mappingLine, SKILL_PATH, type CodePromptInput, type V2Summary } from '../src/shared/prompt.ts';
import { DS_BOARD, DS_FILE_KEY, DS_PROFILE, DS_REQUEST, DS_SOURCE, DS_V2 } from './sampleDs.ts';
import { POPOVER_V2 } from './layoutFixtures.ts';

const SNAPSHOT = new URL('./snapshots/code-prompt-ds-popover.txt', import.meta.url);
/** Synthetic: the properties the Sample DS v2's table names (Side × Align = 12 variants). */
const DS_V2_SUMMARY: V2Summary = {
  shape: 'set',
  variantCount: 12,
  properties: [
    { name: 'Side', kind: 'variant', values: ['Top', 'Bottom', 'Left', 'Right'] },
    { name: 'Align', kind: 'variant', values: ['Start', 'Center', 'End'] },
    { name: 'Show arrow', kind: 'boolean', values: [] },
    { name: 'Show close button', kind: 'boolean', values: [] },
    { name: 'Title', kind: 'text', values: [] },
  ],
};
const EMPTY: RequestRecord = { v: 1, text: '', references: [], updatedAt: '' };

function dsInput(over: Partial<CodePromptInput> = {}): CodePromptInput {
  const lookup = findDraft(DS_SOURCE.nodeId, [DS_V2], [DS_BOARD]);
  if (lookup.kind !== 'found') return assert.fail('the DS v2 must be found');
  return {
    profile: DS_PROFILE,
    type: 'Popover',
    source: { nodeId: DS_SOURCE.nodeId, name: DS_SOURCE.name },
    fileKey: DS_FILE_KEY,
    v2: { nodeId: lookup.nodeId, name: lookup.name, resolvedVersion: lookup.draft.resolvedVersion, summary: DS_V2_SUMMARY },
    board: lookup.board,
    rows: lookup.rows,
    request: DS_REQUEST,
    layout: layoutRules(POPOVER_V2),
    ...over,
  };
}

test('code prompt for the Sample DS Popover matches the snapshot', async () => {
  const prompt = buildCodePrompt(dsInput());
  if (process.env.UPDATE_SNAPSHOTS === '1') await writeFile(SNAPSHOT, prompt);
  assert.equal(prompt, await readFile(SNAPSHOT, 'utf8'));
});

test('code prompt follows CONTRACT §5', () => {
  const prompt = buildCodePrompt(dsInput());
  assert.equal(prompt.split('\n')[0], '[ds-loop v1 · code]');
  for (const piece of [
    `Write the designer's Popover in code from "Popover · v2", on shadcn + Base UI, in the repo's components folder (find it).`,
    `Read and follow \`${SKILL_PATH}\``,
    'File: https://www.figma.com/design/DsLoopExampleFileKey01',
    `The designer's component: "Popover" (node 204:118)\n  Link: https://www.figma.com/design/DsLoopExampleFileKey01?node-id=204-118`,
    `v2: "Popover · v2" (node 1310:42)\n  Link: https://www.figma.com/design/DsLoopExampleFileKey01?node-id=1310-42\n  Component set, 12 variants; properties: Side (variant: Top / Bottom / Left / Right), Align (variant: Start / Center / End), Show arrow (boolean), Show close button (boolean), Title (text)\n`,
    `Plan board: "Popover · v2 plan" (node 1316:7)\n  Link: https://www.figma.com/design/DsLoopExampleFileKey01?node-id=1316-7`,
    'Base: shadcn + Base UI (profile.base "shadcn-baseui"); packages: @base-ui/react (no range declared); components live in not set — find the UI library in the repo (under libs/ or packages/, with components.json) and say which',
    "1. Folder and branch per the skill's step 2: the pipeline's one folder, a branch per component (never main).",
    'Version: the v2 was built from @base-ui/react 1.4.1',
    '- Panel → Popover.Popup · base\n',
    '- Panel/Header/Close → IconButton · extension — top right of the header, 24×24, ghost;',
    '- Side = Top / Bottom / Left / Right → side on Popover.Positioner · base\n',
    '- Panel → none — CSS · styling — padding 16 (code: 12);',
    "What I want (latest):\nKeep my spacing. Close button in the header, top right. Density=Compact — decide if it should stay a popover.\n",
    'References:\n- https://www.figma.com/design/DsLoopExampleFileKey01?node-id=204-131 "Header=Title, Placement=Below, Density=Comfortable" — take only the header spacing\n',
    "Layout rules from the v2's auto layout (layer paths as in the table):\nDefault variant \"Side=Bottom, Align=Center\"",
    '- Panel/Header: horizontal, fill width, hug height, no wrap, gap 8, vertically centered — Title and Close stay on one line',
    'Storybook page with an "In context" section',
    'Figma and Storybook screenshots side by side.',
  ]) {
    assert.ok(prompt.includes(piece), `missing: ${piece}`);
  }
  assert.ok(!/node-id=\d+:\d+/.test(prompt), 'links use - not :');
});

test('missing values are a dash', () => {
  const prompt = buildCodePrompt(
    dsInput({ fileKey: undefined, board: undefined, rows: undefined, request: EMPTY, layout: [], v2: { nodeId: '1310:42', name: 'Popover · v2' } })
  );
  assert.match(prompt, /^File: —$/m);
  assert.ok(prompt.includes('v2: "Popover · v2" (node 1310:42)\n  Link: —\n  —\n'));
  assert.match(prompt, /^Plan board: —$/m);
  assert.ok(prompt.includes('Mapping table on the v2 (Figma → code · source — note):\n—\n'));
  assert.ok(prompt.includes('What I want (latest):\n—\n\nReferences:\n—\n'));
  assert.ok(prompt.includes("(layer paths as in the table):\n—\n"));
  assert.ok(prompt.includes("Version: take the base's exact version from the repo's lockfile."));
  assert.ok(!prompt.includes('node-id='));
});

test('components path from the profile', () => {
  const prompt = buildCodePrompt(dsInput({ profile: { ...DS_PROFILE, componentsPath: 'packages/ui', packages: [{ name: '@base-ui/react', version: '^1.4.1' }] } }));
  assert.ok(prompt.includes('on shadcn + Base UI, in packages/ui.'));
  assert.ok(prompt.includes('Base: shadcn + Base UI (profile.base "shadcn-baseui"); packages: @base-ui/react ^1.4.1; components live in packages/ui'));
  assert.ok(prompt.includes('3. Write the Popover in packages/ui:'));
});

test('mapping line without a note', () => {
  assert.equal(mappingLine({ id: 'r1', figma: 'Panel', code: 'Popover.Popup', source: 'base', note: '' }), '- Panel → Popover.Popup · base');
});

test('look line: the code\'s by default, the designer\'s when chosen', () => {
  const repo = buildCodePrompt(dsInput());
  assert.ok(repo.includes(`\nLook: the code's — keep our component's current classes; change only what the "styling" rows ask.\nResult: `));
  const designer = buildCodePrompt(dsInput({ request: { ...DS_REQUEST, look: 'designer' } }));
  assert.ok(designer.includes(`\nLook: the designer's — the v2 carries the designer's look; the "styling" rows change our component's classes to match.\nResult: `));
  assert.equal(designer.match(/^Look: /gm)?.length, 1);
});

test('result line: a new v2 by default, the existing one on its own branch when chosen', () => {
  const v2 = buildCodePrompt(dsInput());
  assert.ok(v2.includes(`\nResult: a new v2 next to it — PopoverV2 beside our current Popover; leave the old one and its callers alone.\nIntegrations: Code Connect off · Console off\n\nWhat I want (latest):\n`));
  const existing = buildCodePrompt(dsInput({ request: { ...DS_REQUEST, target: 'existing' } }));
  assert.ok(
    existing.includes(
      `\nResult: update the existing one — change our current Popover in place on branch ds/popover-update; keep its exports and props except the breaks the designer OK'd on the plan board; check every caller.\nIntegrations: Code Connect off · Console off\n\nWhat I want (latest):\n`
    )
  );
  assert.equal(existing.match(/^Result: /gm)?.length, 1);
  const strip = (p: string) => p.split('\n').filter((l) => !l.startsWith('Result: ')).join('\n');
  assert.equal(strip(existing), strip(v2));
});

test('result line: multi-word types get a kebab branch and a Pascal v2 name', () => {
  const req = { ...DS_REQUEST, target: 'existing' as const };
  assert.match(codeResultLine(req, 'Date picker'), /branch ds\/date-picker-update;/);
  assert.match(codeResultLine(DS_REQUEST, 'Date picker'), /— DatePickerV2 beside our current Date picker;/);
});
