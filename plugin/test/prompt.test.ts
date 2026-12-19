import { fitsEntry, shortPrompt, type Run } from '../src/shared/run.ts';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
// "Prompt: plan" (CONTRACT §5). Snapshot built from the synthetic Sample DS
// (test/sampleDs.ts) + the real Base UI sources (fixtures):
// test/snapshots/plan-prompt-ds-popover.txt — rewrite it with
// UPDATE_SNAPSHOTS=1 npm test after an intended change.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import { buildRequest, readRequestRecord, type ProjectProfile, type RequestRecord } from '../src/shared/contract.ts';
import { readBase, type FetchText } from '../src/shared/readBase.ts';
import { buildPlanPrompt, fileListUrl, nodeUrl, parseFileKey, promptSources, SKILL_PATH } from '../src/shared/prompt.ts';
import { DS_FILE_KEY, DS_PROFILE, DS_REQUEST, DS_SOURCE } from './sampleDs.ts';
import { FILE_KEY, PROFILE, SOURCE } from './figmaTooltip.ts';
import { fixtureFetch } from './fixtureFetch.ts';

const SNAPSHOT = new URL('./snapshots/plan-prompt-ds-popover.txt', import.meta.url);
const EMPTY: RequestRecord = { v: 1, text: '', references: [], updatedAt: '' };

/** No version declared → the plugin reads "latest"; pinned to 1.9.0 here so the snapshot doesn't move with npm. */
const latestIs190: FetchText = async (url) =>
  url.endsWith('/@base-ui/react/resolved?specifier=latest') ? { ok: true, text: '{"version":"1.9.0"}' } : fixtureFetch(url);

async function spec(profile: ProjectProfile, type = 'Tooltip') {
  const r = await readBase(profile, type, { fetchText: latestIs190, now: () => new Date('2026-03-03T12:00:00.000Z') });
  if (!r.ok) assert.fail(r.error.message);
  return r.value;
}

const dsPrompt = async (request: RequestRecord = DS_REQUEST, fileKey: string | null = DS_FILE_KEY) =>
  buildPlanPrompt({ profile: DS_PROFILE, type: 'Popover', source: DS_SOURCE, fileKey: fileKey ?? undefined, spec: await spec(DS_PROFILE, 'Popover'), request });

test('plan prompt for the Sample DS Popover matches the snapshot', async () => {
  const prompt = await dsPrompt();
  if (process.env.UPDATE_SNAPSHOTS === '1') await writeFile(SNAPSHOT, prompt);
  assert.equal(prompt, await readFile(SNAPSHOT, 'utf8'));
});

test('plan prompt follows CONTRACT §5', async () => {
  const prompt = await dsPrompt();
  const lines = prompt.split('\n');
  assert.equal(lines[0], '[ds-loop v1 · plan]');
  for (const piece of [
    `Rebuild the designer's Popover as "Popover · Draft" in Figma and put a plan board next to it.`,
    `Read and follow \`${SKILL_PATH}\``,
    'File: https://www.figma.com/design/DsLoopExampleFileKey01',
    `The designer's component: "Popover" (node 204:118) on page "04 · Overlays"`,
    '  Link: https://www.figma.com/design/DsLoopExampleFileKey01?node-id=204-118',
    'Component set, 18 variants; properties: Show close button (boolean), Header (variant: None / Title / Title + description)',
    // Profile saved with `packages: []` (picked by hand): the base's main package, never "(—)".
    'Base: shadcn + Base UI (@base-ui/react); components live in not set — find the UI library in the repo (under libs/ or packages/, with components.json) and say which',
    'Version: no version is declared for @base-ui/react (base picked by hand). Resolve the exact version from the repo\'s lockfile',
    "Base sources (starting points; list the version's real files before reading):",
    'What I want:\nKeep my spacing. Close button in the header, top right. Density=Compact — decide if it should stay a popover.\n',
    'References:\n- https://www.figma.com/design/DsLoopExampleFileKey01?node-id=204-131 "Header=Title, Placement=Below, Density=Comfortable" — take only the header spacing\n- https://www.figma.com/design/DsLoopExampleFileKey01?node-id=388-9 "Moodboard — filter panel"\n',
    'only refresh a separate result matching the source ID, product, mode and output name.',
    '"draft" and "mapping" on the v2, "board" on the plan board.',
    "5. Do not touch the designer's component or any other node.",
    'Reply with links to the v2 and the board, a short list of changes, and the questions.',
  ]) {
    assert.ok(prompt.includes(piece), `missing: ${piece}`);
  }
  for (const gone of ['(—)', '"baseVersion":"—"', 'Only what the base has', '· v2 draft', '[ds-loop v1 · draft]']) {
    assert.ok(!prompt.includes(gone), `still there: ${gone}`);
  }
});

test('empty request: "What I want" and References are a dash', async () => {
  const prompt = await dsPrompt(EMPTY);
  assert.ok(prompt.includes('What I want:\n—\n\nReferences:\n—\n'));
});

test('multi-line text is kept as typed; take-only trimmed, empty one left out', async () => {
  const request = buildRequest('  Keep my spacing.\nКнопка закрытия справа.  ', [
    { nodeId: '1:2', name: 'Mine', takeOnly: '  the chip ' },
    { nodeId: '3:4', name: 'Theirs', takeOnly: '   ' },
  ]);
  const prompt = await dsPrompt(request);
  assert.ok(prompt.includes('What I want:\nKeep my spacing.\nКнопка закрытия справа.\n'));
  assert.ok(prompt.includes('node-id=1-2 "Mine" — take only the chip\n'));
  assert.ok(prompt.includes('node-id=3-4 "Theirs"\n'));
});

test('without a file key: File and Link are a dash, references by node id', async () => {
  const prompt = await dsPrompt(DS_REQUEST, null);
  assert.match(prompt, /^File: —$/m);
  assert.match(prompt, /^ {2}Link: —$/m);
  assert.ok(!prompt.includes('node-id='));
  assert.ok(prompt.includes('- node 388:9 "Moodboard — filter panel"'));
});

test('sources: shadcn file, the entry at the version read, the file list — no deep paths', async () => {
  const s = await spec(DS_PROFILE, 'Popover');
  assert.ok(s.sources.some((x) => x.url.includes('/internals/useAnchorPositioning.d.ts')), 'the plugin did read the shared file');
  assert.deepEqual(
    promptSources(s).map((x) => x.url),
    [
      'https://ui.shadcn.com/r/styles/base-nova/popover.json',
      'https://cdn.jsdelivr.net/npm/@base-ui/react@1.9.0/popover/index.parts.d.ts',
      'https://data.jsdelivr.com/v1/packages/npm/@base-ui/react@1.9.0?structure=flat',
    ]
  );
  const prompt = await dsPrompt();
  assert.ok(!prompt.includes('internals/') && !prompt.includes('utils/'), 'no version-dependent shared paths');
  assert.ok(prompt.includes('The links below are for 1.9.0 (the latest).'));
  assert.ok(prompt.includes("don't just swap the version into a link"));
});

test('declared range: version line names it and the newest match the links are for', async () => {
  const prompt = buildPlanPrompt({ profile: PROFILE, type: 'Tooltip', source: SOURCE, fileKey: FILE_KEY, spec: await spec(PROFILE), request: EMPTY });
  assert.ok(prompt.includes('Base: shadcn + Base UI (@base-ui/react ^1.4.1); components live in packages/ui'));
  assert.ok(prompt.includes("Version: the project declares @base-ui/react ^1.4.1. Resolve the exact version from the repo's lockfile and read every source at that version."));
  assert.ok(prompt.includes('The links below are for 1.9.0 (the newest matching ^1.4.1).'));
});

test('other bases: Radix entry file, React Aria and MUI component files, each with its file list', async () => {
  const { PROFILES } = await import('./cases.ts');
  const urls = async (p: ProjectProfile) => {
    const r = await readBase(p, 'Tooltip', { fetchText: fixtureFetch });
    if (!r.ok) return assert.fail(r.error.message);
    return promptSources(r.value).map((x) => x.url);
  };
  assert.deepEqual(await urls(PROFILES.radix), [
    'https://cdn.jsdelivr.net/npm/@radix-ui/react-tooltip@1.2.8/dist/index.d.ts',
    fileListUrl('@radix-ui/react-tooltip', '1.2.8'),
  ]);
  assert.deepEqual(await urls(PROFILES.reactAria), [
    'https://cdn.jsdelivr.net/npm/react-aria-components@1.22.1/dist/types/src/Tooltip.d.ts',
    fileListUrl('react-aria-components', '1.22.1'),
  ]);
  assert.deepEqual(await urls(PROFILES.mui), [
    'https://cdn.jsdelivr.net/npm/@mui/material@7.3.5/Tooltip/Tooltip.d.ts',
    fileListUrl('@mui/material', '7.3.5'),
  ]);
});

test('no open sources ("Other"): prompt still builds, says so', () => {
  const other: ProjectProfile = { ...PROFILE, base: 'other', baseLabel: 'Chakra UI', packages: [] };
  const prompt = buildPlanPrompt({ profile: other, type: 'Tooltip', source: SOURCE, fileKey: FILE_KEY, spec: undefined, request: EMPTY });
  assert.ok(prompt.includes('Base: Chakra UI (—)'));
  assert.ok(prompt.includes('Version: take the base library and its exact version from the repo'));
  assert.ok(prompt.includes('- — (the plugin found no open sources; read the library in the repo)'));
});

test('request record: built trimmed, read back, malformed references dropped', () => {
  const now = new Date('2026-11-21T12:00:00.000Z');
  const r = buildRequest(' hi ', [{ nodeId: '1:2', name: 'A', takeOnly: ' x ' }], 'designer', 'existing', now);
  assert.deepEqual(r, {
    v: 1,
    text: 'hi',
    references: [{ nodeId: '1:2', name: 'A', takeOnly: 'x' }],
    look: 'designer',
    target: 'existing',
    updatedAt: '2026-11-21T12:00:00.000Z',
  });
  assert.deepEqual(readRequestRecord(JSON.parse(JSON.stringify(r))), r);
  // A record saved before `look` and `target` existed reads as today: the repo's look, a new v2.
  assert.deepEqual(
    readRequestRecord({ v: 1, text: 't', references: [{ nodeId: '1:2', name: 'A' }, { name: 'no id' }, 7] }),
    { v: 1, text: 't', references: [{ nodeId: '1:2', name: 'A', takeOnly: '' }], look: 'repo', target: 'v2', updatedAt: '' }
  );
  assert.equal(readRequestRecord({ v: 1, text: 't', references: [], look: 'base' })?.look, 'repo');
  assert.equal(readRequestRecord({ v: 1, text: 't', references: [], target: 'replace' })?.target, 'v2');
  assert.equal(buildRequest('t', []).look, 'repo');
  assert.equal(buildRequest('t', []).target, 'v2');
  assert.equal(readRequestRecord({ v: 2, text: 't', references: [] }), undefined);
  assert.equal(readRequestRecord(undefined), undefined);
});

test('file keys from links', () => {
  assert.equal(parseFileKey('https://www.figma.com/design/DsLoopTestFileKey00001/DS-Loop-%E2%80%94-test?node-id=0-1&t=x'), FILE_KEY);
  assert.equal(parseFileKey('https://figma.com/file/DsLoopTestFileKey00001/x'), FILE_KEY);
  assert.equal(parseFileKey(FILE_KEY), FILE_KEY);
  assert.equal(parseFileKey('https://example.com/design/DsLoopTestFileKey00001'), undefined);
  assert.equal(parseFileKey('hello'), undefined);
  assert.equal(nodeUrl(FILE_KEY, '3:35'), 'https://www.figma.com/design/DsLoopTestFileKey00001?node-id=3-35');
});

// Synthetic Toast plan run: the spec was read while the profile had no
// `extras` (latest sonner, 2.0.8); the profile now declares sonner 2.0.7.
const TOAST_SNAPSHOT = new URL('./snapshots/plan-prompt-ds-toast.txt', import.meta.url);
test('Toast: the profile’s extras win over a spec read before them (version line, links, note)', async () => {
  const { PROFILES } = await import('./cases.ts');
  const profile = { ...PROFILES.shadcnBaseUiSonner, componentsPath: 'packages/ui' };
  const r = await readBase(profile, 'Toast', { fetchText: fixtureFetch, now: () => new Date('2026-11-22T12:00:00.000Z') });
  if (!r.ok) assert.fail(r.error.message);
  const fresh = r.value;
  const stale = {
    ...fresh,
    package: { name: 'sonner', range: '', version: '2.0.8' },
    sources: fresh.sources.map((x) => ({ ...x, url: x.url.replace('sonner@2.0.7', 'sonner@2.0.8') })),
    notes: [...fresh.notes, 'sonner isn’t in this file’s profile, so the latest was read. Built on → Change → read package.json again to pin the version.'],
  };
  const source = { nodeId: '520:1', name: 'Toast', pageName: 'Toast', shape: 'set' as const, variantCount: 3, properties: [] };
  const prompt = buildPlanPrompt({ profile, type: 'Toast', source, fileKey: DS_FILE_KEY, spec: stale, request: EMPTY });
  assert.match(prompt, /the project declares sonner 2\.0\.7/);
  assert.match(prompt, /cdn\.jsdelivr\.net\/npm\/sonner@2\.0\.7\//);
  assert.match(prompt, /sonner@2\.0\.7\?structure=flat/);
  assert.doesNotMatch(prompt, /2\.0\.8|picked by hand|isn’t in this file’s profile/);
  assert.equal(prompt, buildPlanPrompt({ profile, type: 'Toast', source, fileKey: DS_FILE_KEY, spec: fresh, request: EMPTY }), 'same as a fresh read');
  if (process.env.UPDATE_SNAPSHOTS === '1') await writeFile(TOAST_SNAPSHOT, prompt);
  assert.equal(prompt, await readFile(TOAST_SNAPSHOT, 'utf8'));

  // Not declared anywhere: the note stays.
  const bare = { ...profile, extras: undefined };
  assert.match(buildPlanPrompt({ profile: bare, type: 'Toast', source, fileKey: DS_FILE_KEY, spec: stale, request: EMPTY }), /isn’t in this file’s profile/);
});

// "New component" with nothing of the designer's (synthetic): Toast from the
// base, placed in a section on a Sample DS page.
const NEW_SNAPSHOT = new URL('./snapshots/plan-prompt-new-toast.txt', import.meta.url);
test('new from the base: no designer component, a place, the type as the name', async () => {
  const { PROFILES } = await import('./cases.ts');
  const { buildNewPlanPrompt } = await import('../src/shared/prompt.ts');
  const profile = { ...PROFILES.shadcnBaseUiSonner, componentsPath: 'packages/ui' };
  const r = await readBase(profile, 'Toast', { fetchText: fixtureFetch, now: () => new Date('2026-11-22T12:00:00.000Z') });
  if (!r.ok) assert.fail(r.error.message);
  const target = { pageId: '510:1', pageName: 'Toast', container: { nodeId: '520:5', name: 'Notifications', nodeType: 'SECTION' } };
  const prompt = buildNewPlanPrompt({ profile, type: 'Toast', target, fileKey: DS_FILE_KEY, spec: r.value, request: buildRequest('Success, error and info kinds.', []) });
  assert.match(prompt, /^\[ds-loop v1 · plan\]\n/);
  assert.match(prompt, /Build a new Toast as "Toast" in Figma from the base/);
  assert.match(prompt, /The designer's component: none — a new Toast from the base/);
  assert.match(prompt, /Place it: page "Toast" \(node 510:1\), inside section "Notifications" \(node 520:5\)/);
  assert.match(prompt, /node-id=520-5/);
  assert.match(prompt, /sourceNodeId "" — no designer component/);
  assert.doesNotMatch(prompt, /· v2|designer's component or/);
  if (process.env.UPDATE_SNAPSHOTS === '1') await writeFile(NEW_SNAPSHOT, prompt);
  assert.equal(prompt, await readFile(NEW_SNAPSHOT, 'utf8'));

  // Nothing selected: the page itself; a typed lowercase type is capitalised for the name.
  const onPage = buildNewPlanPrompt({ profile, type: 'date picker', target: { ...target, container: undefined }, fileKey: DS_FILE_KEY, spec: undefined, request: EMPTY });
  assert.match(onPage, /as "Date picker"/);
  assert.match(onPage, /Place it: page "Toast" \(node 510:1\)\n/);
  assert.match(onPage, /free space on page "Toast"/);
});

test('a component built new from the base is its own v2', async () => {
  const { findDraft } = await import('../src/shared/draft.ts');
  const draft = JSON.stringify({ v: 1, sourceNodeId: '', sourceName: '', type: 'Toast', base: 'shadcn-baseui', baseVersion: '^1.4.1', builtFrom: [], createdAt: '2026-11-22T12:00:00.000Z' });
  const found = findDraft('80:1', [{ nodeId: '80:1', name: 'Toast', draft, mapping: '' }]);
  assert.equal(found.kind, 'found');
  assert.equal(findDraft('81:1', [{ nodeId: '80:1', name: 'Toast', draft, mapping: '' }]).kind, 'none', 'not someone else’s');
});

test('look: the code\'s by default (old records too), the designer\'s when chosen — one line plus Do step 2', async () => {
  const repo = await dsPrompt(); // DS_REQUEST has no `look`: saved before the switch existed
  assert.ok(repo.includes(`\nLook: the code's — keep our repo's current look (the base's if the repo has none); the designer's values only where "What I want" asks.\nResult: `));
  assert.ok(repo.includes(`   look from the repo's component as this file's variables (the designer's look only where "What I want" asks for it),\n`));
  assert.ok(!repo.includes("Look: the designer's"));

  const designer = await dsPrompt({ ...DS_REQUEST, look: 'designer' });
  assert.ok(designer.includes(`\nLook: the designer's — keep "Popover" as drawn (spacing, radius, colours, type); the code changes to match.\nResult: `));
  assert.ok(designer.includes(`   look from the designer's component as drawn, bound to this file's variables (a "styling" row wherever it differs from the repo's),\n`));
  assert.equal(designer.match(/^Look: /gm)?.length, 1);
  // Everything else is the same prompt.
  const strip = (p: string) => p.split('\n').filter((l) => !l.startsWith('Look: ') && !l.startsWith('   look from ')).join('\n');
  assert.equal(strip(designer), strip(repo));
});

test('result: a new v2 by default (old records too), the existing one when chosen — one line, nothing else changes', async () => {
  const v2 = await dsPrompt(); // DS_REQUEST has no `target`: saved before the switch existed
  assert.ok(v2.includes(`\nResult: a new v2 next to it — PopoverV2 beside our current Popover; its callers stay as they are.\nIntegrations: Code Connect off · Console off\n\nWhat I want:\n`));
  assert.ok(!v2.includes('Result: update the existing one'));

  const existing = await dsPrompt({ ...DS_REQUEST, target: 'existing' });
  assert.ok(
    existing.includes(
      `\nResult: update the existing one — our current Popover changes in place and keeps its public API. On the board: the file it changes, its call sites (census), every API change as "kept" or "breaking — needs the designer's OK".\nIntegrations: Code Connect off · Console off\n\nWhat I want:\n`
    )
  );
  assert.equal(existing.match(/^Result: /gm)?.length, 1);
  // The Figma half is the same: the v2 is still built beside the designer's component.
  const strip = (p: string) => p.split('\n').filter((l) => !l.startsWith('Result: ')).join('\n');
  assert.equal(strip(existing), strip(v2));
});

test('short handoff keeps the full plan off the clipboard and rejects stale or unrelated runs', async () => {
  const prompt = await readFile(SNAPSHOT, 'utf8');
  const run: Run = { v: 1, id: 'plan-123', kind: 'plan', prompt, nodeId: DS_SOURCE.nodeId, fileKey: DS_FILE_KEY, revision: '' };
  const line = shortPrompt(run);
  assert.equal(line, '[ds-loop v1 · run plan-123] ' + nodeUrl(DS_FILE_KEY, DS_SOURCE.nodeId));
  const data = { run: JSON.stringify(run), passport: '' };
  const node = { id: run.nodeId, type: 'COMPONENT_SET', getSharedPluginData: (_: string, key: keyof typeof data) => data[key] };
  const resolve = runInNewContext(await readFile(new URL('../../skill/read-run.js', import.meta.url), 'utf8') + '\nreadRun', {
    figma: { getNodeByIdAsync: async () => node, fileKey: DS_FILE_KEY },
  });
  const { assemble, allowedFile } = await import(new URL('../../skill/short-run.mjs', import.meta.url).href);
  assert.equal(allowedFile(line, '- Short prompts: Other, ' + DS_FILE_KEY), DS_FILE_KEY);
  for (const notes of ['', 'Figma DS file key: ' + DS_FILE_KEY, 'Short prompts: *',
    'Short prompts: ' + DS_FILE_KEY + 'More', 'Short prompts: ' + DS_FILE_KEY.toLowerCase(),
    'Short prompts: ' + DS_FILE_KEY + ', *', 'Short prompts: ' + DS_FILE_KEY + '\nShort prompts: Other']) {
    assert.equal(allowedFile(line, notes), undefined);
  }
  const parts = [];
  for (let offset = 0; offset < prompt.length; offset += 2048) parts.push(await resolve(line, offset));
  assert.equal(assemble(line, parts), prompt);
  for (const patch of [{ id: 'plan-456' }, { revision: 'changed' }, { kind: 'code' }, { v: 2 },
    { fileKey: 'OtherFile' }, { nodeId: '9:9' }, { prompt: '[ds-loop v1 · sync]\n' }]) {
    data.run = JSON.stringify({ ...run, ...patch });
    await assert.rejects(resolve(line), /fresh prompt/);
  }
  data.run = JSON.stringify(run);
  data.passport = JSON.stringify({ v: 1, revision: 'changed', inspection: { nodeId: run.nodeId, fileKey: DS_FILE_KEY } });
  await assert.rejects(resolve(line), /fresh prompt/);
  data.run = '';
  await assert.rejects(resolve(line), /fresh prompt/);
});

test('entry size includes namespace, key and UTF-8 JSON bytes', () => {
  const value = JSON.stringify('😀я'.repeat(16664) + 'abcd');
  assert.equal(Buffer.byteLength('ds_looprun' + value), 100000);
  assert.ok(fitsEntry('run', value));
  assert.ok(!fitsEntry('run', value + ' '));
  assert.ok(!fitsEntry('passport', value));
});

test('90 kB run survives JSON transport and rejects tampering in storage or in transit', async () => {
  const { assemble } = await import(new URL('../../skill/short-run.mjs', import.meta.url).href);
  const prefix = await readFile(SNAPSHOT, 'utf8');
  const start = prefix.padEnd(Math.ceil(prefix.length / 2048) * 2048 + 2047, 'x') + '😀Привет\n';
  const prompt = start + 'a'.repeat(90_000 - Buffer.byteLength(start));
  const run: Run = { v: 1, id: 'plan-large', kind: 'plan', prompt, nodeId: DS_SOURCE.nodeId, fileKey: DS_FILE_KEY, revision: '' };
  const line = shortPrompt(run);
  let raw = JSON.stringify(run);
  assert.ok(fitsEntry('run', raw));
  const node = { id: run.nodeId, type: 'COMPONENT_SET', getSharedPluginData: (_: string, k: string) => k === 'run' ? raw : '' };
  const source = await readFile(new URL('../../skill/read-run.js', import.meta.url), 'utf8');
  const { readRun, promptHash } = runInNewContext(source + '\n({readRun, promptHash})', {
    figma: { getNodeByIdAsync: async () => node, fileKey: DS_FILE_KEY },
  });
  const hash = (s: string) => createHash('sha256').update(s).digest('hex');
  for (const n of [0, 1, 55, 56, 57, 63, 64, 65, 120]) {
    assert.equal(promptHash('x'.repeat(n)), hash('x'.repeat(n)));
  }
  const parts: Array<{ chunk: string; offset: number }> = [];
  const expected = hash(prompt);
  for (let offset = 0; offset < prompt.length; offset += 2048) {
    const part = JSON.parse(JSON.stringify(await readRun(line, offset)));
    assert.equal(part.hash, expected);
    assert.equal(part.length, prompt.length);
    assert.equal(part.chunk, prompt.slice(offset, offset + 2048));
    parts.push(part);
  }
  assert.equal(assemble(line, parts), prompt);
  const i = Math.floor(parts.length / 2);
  const middle = parts[i]!;
  const replace = (patch: object) => parts.map((part, j) => j === i ? { ...part, ...patch } : part);
  for (const patch of [{ id: 'plan-other' }, { revision: 'new' }, { hash: 'new' }, { offset: 0 },
    { length: 1 }, { chunk: 'b' + middle.chunk.slice(1) }]) {
    assert.throws(() => assemble(line, replace(patch)), /fresh prompt/);
  }
  raw = JSON.stringify({ ...run, prompt: prompt.slice(0, -1) + 'z' });
  const changed = await readRun(line, middle.offset);
  assert.equal(changed.chunk, middle.chunk);
  assert.throws(() => assemble(line, replace(changed)), /fresh prompt/);
  raw = JSON.stringify({ ...run, prompt: prefix + '\0'.repeat(4096) });
  const worst = await readRun(line, prefix.length);
  assert.ok(Buffer.byteLength(JSON.stringify({ text: JSON.stringify(worst) })) < 20_000);
  assert.equal((await readRun(line, 0, 1)).chunk, '[');
  for (const [offset, limit] of [[-1, 1], [0, 0], [0, 2049], [100000, 1]]) {
    await assert.rejects(readRun(line, offset, limit), /fresh prompt/);
  }
});
