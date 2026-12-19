import assert from 'node:assert/strict';
import fs from 'node:fs';
import { runInNewContext } from 'node:vm';
import { allowedFile, assemble } from '../../skill/short-run.mjs';
// Optional smoke test. Run from the repository root with Node 24 and Playwright.
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const { chromium } = await import(process.env.DS_LOOP_PLAYWRIGHT || 'playwright');
const { sample } = await import(root + '/plugin/test/passportFixture.ts');
const { world, openPlugin, node, add } = await import(root + '/plugin/test/harness/figmaMock.ts');
const w = world();
const i = sample();
i.targets[0].code = 'ui/TagV2.tsx#TagV2';
Object.assign(i.rows[0], {
  title: 'Copy behavior',
  impact: 'Turning the switch on stops copying in Figma but allows it in the product.',
  display: {
    title: 'Copying a tag',
    figma: 'On means people can’t copy the tag.',
    product: 'On lets people copy the tag.',
    change: 'Make the switch work the same way in both places.',
  },
  layers: [
    { nodeId: '3:7', label: 'Copy switch' },
    { nodeId: '3:8', label: 'Tag label' },
  ],
  figma: 'Disabled turns off copying and the hover effect.',
  code: 'The tag copies its value when copyable is true.',
  proposal: 'Rename Disabled to copyable and invert the values.',
});
Object.assign(i.rows[1], { title: 'Keyboard focus', impact: 'The focus ring is thinner in the product.' });
Object.assign(i.rows[2], { title: 'Paired tags', impact: 'The product can show two related tags together.' });
Object.assign(i.rows[3], { title: 'Usage examples', impact: 'Add table and header examples to the library.' });
i.rows.push({ ...i.rows[4], id: 'padding', title: 'Horizontal spacing', status: 'match', figma: '8px', code: '8px' });
const tag = add(w, node('3:4', 'COMPONENT_SET', 'Tag', w.page));
const variant = add(w, node('3:6', 'COMPONENT', 'Size=Small', tag));
add(w, node('3:7', 'RECTANGLE', 'Copy switch', variant));
add(w, node('3:8', 'TEXT', 'Tag label', variant));
w.root.setSharedPluginData(
  'ds_loop',
  'profile',
  JSON.stringify({
    v: 1,
    base: 'other',
    baseLabel: 'Custom UI',
    packages: [],
    componentsPath: 'ui',
    decidedBy: { how: 'picked', source: '', note: '' },
    updatedAt: i.at,
  })
);
tag.setSharedPluginData('ds_loop', 'type', JSON.stringify({ v: 1, type: 'Badge', how: 'guessed' }));
w.page.selection = [tag];
const p = openPlugin(w, i.fileKey);
const browser = await chromium.launch({
  executablePath: process.env.DS_LOOP_BROWSER,
  headless: true,
  args: ['--disable-background-networking', '--disable-extensions'],
});
try {
  const page = await browser.newPage({ viewport: { width: 340, height: 560 } });
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e));
  await page.route('https://**', (r) => r.abort());
  await page.exposeFunction('plugin', async (msg) => {
    await p.send(msg);
    return p.posted.splice(0);
  });
  await page.setContent('<style>body{margin:0}iframe{border:0;width:340px;height:560px}</style><iframe></iframe>');
  await page.evaluate(
    (html) => {
      const frame = document.querySelector('iframe');
      window.onmessage = async (e) => {
        for (const m of await window.plugin(e.data.pluginMessage))
          frame.contentWindow.postMessage({ pluginMessage: m }, '*');
      };
      frame.srcdoc = html;
    },
    fs.readFileSync(root + 'plugin/dist/ui.html', 'utf8')
  );
  const frame = page.frameLocator('iframe');
  const act = async (a) => {
    if (['sync','verify','audit'].includes(a)) await html.evaluate(el => delete el.dataset.promptCopy);
    await frame.locator('[data-action="pass-' + a + '"]').click();
    if (['sync','verify','audit'].includes(a)) await frame.locator('html[data-prompt-copy]').waitFor();
  };
  const shot = async (n) => {
    if (process.env.DS_LOOP_SHOTS) await page.screenshot({ path: process.env.DS_LOOP_SHOTS + '/dsps-' + n + '.png' });
    assert.ok(await frame.locator('.screen').evaluate((s) => s.scrollWidth <= 340));
  };
  const html = frame.locator('html');
  await html.evaluate((el) => {
    el.ownerDocument.addEventListener('copy', () => {
      el.dataset.promptCopy = el.ownerDocument.activeElement.value;
    });
  });
  const resolveRun = runInNewContext(fs.readFileSync(root + 'skill/read-run.js', 'utf8') + '\nreadRun', {
    figma: { fileKey: i.fileKey, getNodeByIdAsync: async id => w.byId.get(id) },
  });
  let lastId;
  async function readRun(kind, anchor = tag) {
    await frame.locator('html[data-prompt-copy]').waitFor();
    const line = await html.getAttribute('data-prompt-copy');
    const run = JSON.parse(anchor.getSharedPluginData('ds_loop', 'run'));
    assert.equal(run.kind, kind);
    assert.equal(run.revision, JSON.parse(anchor.getSharedPluginData('ds_loop', 'passport') || '{}').revision ?? '');
    assert.notEqual(run.id, lastId);
    lastId = run.id;
    assert.equal(line, `[ds-loop v1 · run ${run.id}] https://www.figma.com/design/${i.fileKey}?node-id=${anchor.id.replace(':','-')}`);
    await html.evaluate(el => delete el.dataset.promptCopy);
    assert.ok(run.prompt.startsWith('[ds-loop v1 · ' + kind + ']'));
    assert.equal(allowedFile(line, 'Short prompts: ' + i.fileKey), i.fileKey);
    const parts = [];
    let offset = 0;
    do {
      const part = await resolveRun(line, offset);
      assert.equal(part.offset, offset);
      assert.equal(part.chunk.length, Math.min(2048, part.length - offset));
      parts.push(part);
      offset += part.chunk.length;
    } while (offset < parts[0].length);
    const prompt = assemble(line, parts);
    assert.equal(prompt, run.prompt);
    return prompt;
  }
  const context = frame.locator('[data-field="passContext"]');
  await shot('initial');
  await context.fill('Проверь размеры');
  await act('audit');
  const copied = await readRun('audit');
  assert.match(copied, /DS Loop interface language: English/);
  assert.ok(copied.includes('Проверь размеры'));
  await act('cancel');
  const originalRun = tag.getSharedPluginData('ds_loop', 'run');
  await context.fill('я'.repeat(50000));
  await act('audit');
  const full = await html.getAttribute('data-prompt-copy');
  assert.ok(full.startsWith('[ds-loop v1 · audit]') && full.includes('я'.repeat(50000)));
  assert.equal(tag.getSharedPluginData('ds_loop', 'run'), originalRun);
  await act('cancel');
  await context.fill(i.context);
  assert.equal(await frame.locator('[data-action="pass-paste"]').count(), 0);
  await act('audit');
  await readRun('audit');
  await act('refresh');
  await frame.getByText('No new results in Figma yet.').waitFor();
  await shot('start');
  await act('paste');
  const reply = frame.locator('#agent-reply');
  await reply.fill('The copy flag is inverted.');
  await act('manual');
  await shot('paste');
  await act('convert');
  assert.equal(tag.getSharedPluginData('ds_loop', 'passport'), '');
  await reply.fill('Here is the result.\n```json\n' + JSON.stringify(i) + '\n```');
  await act('manual');
  await frame.locator('[data-key="comparison"]').waitFor();
  assert.equal(await frame.locator('[data-action="pass-paste"]').count(), 0);
  await act('audit');
  await act('audit');
  await act('cancel');
  await act('verify');
  await readRun('verify');
  await act('cancel');
  await frame.getByText('Review 4 changes').click();
  await frame.locator('[data-key="finding-0"][open]').waitFor();
  await frame.locator('.ps-nav [data-route="Rebuild"]').click();
  await frame.locator('[data-field="wantText"]').fill('Keep my layout');
  await shot('rebuild');
  await html.evaluate(el => delete el.dataset.promptCopy);
  await frame.locator('[data-action="copy-prompt"]').click();
  const plan = await readRun('plan');
  assert.ok(plan.includes('Tag.tsx#TagProps') && plan.includes('Keep my layout'));
  assert.match(plan, /Product component: TagV2 at ui\/TagV2.tsx#TagV2/);
  assert.match(plan, /Tag · Draft/);
  assert.doesNotMatch(plan, /Badge|TagV2V2/);
  assert.ok(plan.includes('Result: update the existing one'));
  const mode = async name => frame.locator('[data-mode="' + name + '"]').click();
  await mode('scratch');
  await html.evaluate(el => delete el.dataset.promptCopy);
  await frame.locator('[data-action="copy-prompt"]').click();
  const fresh = await readRun('plan');
  assert.ok(fresh.includes('Tag · Rebuild') && fresh.includes('Do not clone'));
  assert.equal(await frame.locator('[data-mode="update"]').count(), 0);
  await shot('scratch');
  await mode('draft');
  await frame.locator('[data-route="Create"]').click();
  await shot('create');
  await frame.locator('[data-type="Tooltip"]').click();
  await frame.locator('[data-field="newWant"]').fill('Show a short hint when someone points at the icon.');
  await shot('create-draft');
  await frame.locator('[data-action="copy-new-prompt"]').click();
  assert.ok((await readRun('plan', w.page)).includes('short hint'));
  await frame.locator('.ps-nav [data-route="Passport"]').click();
  await shot('review');
  await frame.locator('html').evaluate((el) => {
    el.className = 'figma-dark';
    el.style.cssText = '--bg:#1e1e1e;--ink:#f0f0f0;--line:#383838;--bg-hover:#333;--bg-sunken:#282828;--ink-2:#bcbcbc';
  });
  await page.waitForTimeout(180);
  await shot('dark');
  await frame.locator('html').evaluate((el) => {
    el.className = '';
    el.style.cssText = '';
  });
  const filter = async (status) => frame.locator('[data-filter="' + status + '"]').click();
  await filter('match');
  await frame.getByText('Horizontal spacing', { exact: true }).waitFor();
  await filter('unchecked');
  await frame.getByText('Digits', { exact: true }).waitFor();
  await shot('checks');
  await filter('difference');
  for (const [k, v] of ['apply', 'keep', 'apply', 'apply'].entries()) {
    const item = frame.locator('[data-key="finding-' + k + '"]');
    await item.locator('> summary').click();
    if (k === 0) {
      await item.locator('.ps-options').waitFor();
      await shot('detail');
      await item.locator('.ps-proof summary').click();
      await item.getByText('Tag label', { exact: true }).waitFor();
      await frame.getByText('Back to Tag', { exact: true }).waitFor();
      assert.equal(w.page.selection[0].id, '3:7');
      await item.getByText('Tag label', { exact: true }).click();
      await item.locator('.ps-proof button[aria-pressed="true"]').filter({ hasText: 'Tag label' }).waitFor();
      await item.locator('.ps-proof').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await shot('evidence');
      assert.equal(w.page.selection[0].id, '3:8');
      await frame.getByText('Back to Tag', { exact: true }).click();
      await frame.locator('body').evaluate((el) => el.ownerDocument.defaultView.dispatchEvent(new Event('focus')));
      await frame.getByText('Back to Tag', { exact: true }).waitFor({ state: 'hidden' });
      assert.equal(w.page.selection[0].id, tag.id);
    }
    await item.locator('[data-choice="' + v + '"]').click();
  }
  await frame.locator('[data-field="passReason"][data-index="1"]').fill('Shared focus');
  await frame.locator('[data-pass="option"]').selectOption('Nested tags');
  await shot('selected');
  await act('confirm');
  await shot('update');
  await act('edit');
  await act('confirm');
  await act('save');
  await frame.locator('[data-action="pass-sync"]').waitFor();
  await shot('saved');
  await act('sync');
  await shot('sync');
  assert.match(await readRun('sync'), /Approved edits .*Nested tags/);
  await act('sync');
  await act('cancel');
  const pass = () => JSON.parse(tag.getSharedPluginData('ds_loop', 'passport'));
  assert.equal(pass().decisions[1].reason, 'Shared focus');

  await frame.locator('[data-key="states-tag"] summary').click();
  await frame.locator('[data-key="states-tag"]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot('states');
  const j = structuredClone(i);
  j.basedOn = pass().revision;
  j.mode = 'sync';
  j.checks = ['Example verification · local overrides checked'];
  j.targets[1].nodeId = '4:4';
  j.targets[1].fingerprint = 'def';
  for (const index of [0, 2, 3]) {
    const r = j.rows[index];
    j.rows[index] = {
      ...r,
      figma: r.code,
      status: 'match',
      edit: undefined,
      proposal: undefined,
      options: undefined,
      requires: undefined,
    };
  }
  await act('sync');
  const syncLine = await html.getAttribute('data-prompt-copy');
  tag.setSharedPluginData('ds_loop', 'inspection', JSON.stringify(j));
  await p.select(variant);
  await page.evaluate(messages => {
    for (const m of messages) document.querySelector('iframe').contentWindow.postMessage({ pluginMessage: m }, '*');
  }, p.posted.splice(0));
  await frame.locator('[data-key="latest"]').waitFor();
  assert.equal(tag.getSharedPluginData('ds_loop', 'inspection'), '');
  await assert.rejects(resolveRun(syncLine), /fresh prompt/);
  await frame.locator('[data-key="latest"] summary').click();
  await frame.locator('.screen').evaluate((el) => (el.scrollTop = 0));
  await shot('after');
  await act('results');
  await frame.getByText('3 fixed · 1 remaining').waitFor();
  await shot('results');
  await act('overview');
  await act('report');
  await act('verify');
  assert.equal(pass().decisions.length, 1);
  assert.equal(pass().history[0].resolved.length, 3);
  await frame.locator('[data-route="Create"]').click();
  await frame.locator('.ps-nav [data-route="Rebuild"]').click();
  await frame.locator('.ps-nav [data-route="Passport"]').click();
  await frame.locator('[data-action="pass-paste"]').waitFor();
  await act('cancel');
  const longer = structuredClone(j);
  longer.basedOn = pass().revision;
  longer.mode = 'audit';
  longer.rows.push({
    id: 'avatar',
    title: 'Avatar and person layouts',
    target: 'tag',
    area: 'Anatomy',
    kind: 'composition',
    figma:
      'An avatar can appear next to the label. A group shows the remaining count. A person has an optional note and a remove button.',
    code: 'There is no dedicated avatar layout or independent remove action. The product equivalent still needs verification.',
    status: 'difference',
    ref: 'ui/Tag.tsx#TagProps',
  });
  tag.setSharedPluginData('ds_loop', 'inspection', JSON.stringify(longer));
  await frame.locator('body').evaluate((el) => el.ownerDocument.defaultView.dispatchEvent(new Event('focus')));

  const lastItem = frame.locator('[data-key="finding-6"]');
  await lastItem.locator('> summary').click();
  await lastItem.locator('.ps-options').waitFor();
  assert.equal(await lastItem.locator('[data-choice="apply"]').count(), 0);
  await shot('long');
  const old = add(w, node('7:1', 'COMPONENT_SET', 'Tag · Legacy', w.page));
  const oldSmall = add(w, node('7:2', 'COMPONENT', variant.name, old));
  const exportAsync = async () => Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+Xw4xAAAAAElFTkSuQmCC','base64');
  Object.assign(oldSmall, {width:80,height:24,exportAsync});
  Object.assign(variant, {width:72,height:24,exportAsync});
  add(w, node('7:3', 'COMPONENT', 'Size=Large', old));
  const writeDraft = type => old.setSharedPluginData('ds_loop','draft',JSON.stringify({v:1,type,sourceNodeId:tag.id,sourceName:tag.name}));
  writeDraft('Badge');
  old.setSharedPluginData('ds_loop','mapping',JSON.stringify({v:1,rows:[]}));
  const refresh = () => frame.locator('body').evaluate(el => el.ownerDocument.defaultView.dispatchEvent(new Event('focus')));
  await refresh();
  await frame.locator('.ps-nav [data-route="Rebuild"]').click();
  await mode('draft');
  await frame.getByText(/This draft uses Badge/).waitFor();
  const code = frame.locator('[data-action="copy-code-prompt"]');
  assert.equal(await code.count(), 0);
  await frame.locator('[data-action="compare"]').click();
  await frame.getByText('80 × 24').waitFor();
  assert.equal(await frame.locator('.rb-compare img').count(), 2);
  await frame.locator('.rb-compare').evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await shot('comparison');
  await frame.locator('[data-compare]').selectOption('1');
  await frame.getByText('Not present').waitFor();
  const board = add(w, node('7:4', 'FRAME', 'Tag plan', w.page));
  board.setSharedPluginData('ds_loop', 'board', JSON.stringify({v:1, sourceNodeId:tag.id, draftNodeId:old.id, updatedAt:i.at}));
  writeDraft('TagV2');
  await refresh();
  await mode('scratch');
  await mode('draft');
  await frame.getByText('Compare changes', { exact: true }).waitFor();
  await frame.locator('[data-node="7:4"]').first().waitFor();
  await shot('before-compare');
  await frame.getByText('Compare changes', { exact: true }).click();
  await frame.locator('.foot [data-action="copy-code-prompt"]:enabled').waitFor();
  await shot('ready');
  await html.evaluate(el => delete el.dataset.promptCopy);
  await frame.locator('.foot [data-action="copy-code-prompt"]').click();
  await shot('code');
  assert.ok((await readRun('code')).includes('Verified product target: ui/TagV2.tsx#TagV2'));
  await frame.locator('.ps-nav [data-route="Passport"]').click();
  tag.setSharedPluginData('ds_loop', 'inspection', JSON.stringify(i));
  await refresh();
  await frame.getByText('Copy new audit prompt').waitFor();
  await shot('retry');
  await act('audit');
  await act('paste');
  await reply.fill(JSON.stringify(i));
  await act('manual');
  await frame.getByText('Copy new audit prompt').click();
  await act('paste');
  await reply.fill(JSON.stringify({ ...i, basedOn: pass().revision, at: '2026-12-18T14:00:00Z' }));
  await act('manual');
  await frame.getByText('Review 3 changes').waitFor();
  assert.equal(pass().decisions[0].choice, 'keep');
  await shot('recovered');
  assert.equal(tag.getSharedPluginData('ds_loop', 'inspection'), '');
  await html.evaluate(el => { el.ownerDocument.execCommand = () => false; });
  await frame.locator('[data-action="pass-audit"]').click();
  const manualCopy = frame.locator('.passport > textarea[readonly]');
  await manualCopy.waitFor();
  assert.match(await manualCopy.inputValue(), /^\[ds-loop v1 · run audit-/);
  assert.deepEqual(errors, []);
  console.log(
    'Both bundles and skill reader passed, including short runs, stale rejection, auto-import, JSON, clipboard and size fallback'
  );
} finally {
  await browser.close();
}
