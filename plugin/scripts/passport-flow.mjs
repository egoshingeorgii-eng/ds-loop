import assert from 'node:assert/strict';
import fs from 'node:fs';
// Optional smoke test. Run from the repository root with Node 24 and Playwright.
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const { chromium } = await import(process.env.DS_LOOP_PLAYWRIGHT || 'playwright');
const { sample } = await import(root + '/plugin/test/passportFixture.ts');
const { world, openPlugin, node, add } = await import(root + '/plugin/test/harness/figmaMock.ts');
const w = world();
const i = sample();
const tag = add(w, node('3:4', 'COMPONENT_SET', 'Tag', w.page));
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
  const act = async (a) => frame.locator('[data-action="pass-' + a + '"]').click();
  const shot = async (n) => {
    if (process.env.DS_LOOP_SHOTS) await page.screenshot({ path: process.env.DS_LOOP_SHOTS + '/dsps-' + n + '.png' });
    assert.ok(await frame.locator('.screen').evaluate((s) => s.scrollWidth <= 340));
  };
  await frame.locator('[data-field="passContext"]').fill(i.context);
  assert.equal(await frame.locator('[data-action="pass-paste"]').count(), 0);
  await act('audit');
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
  await act('cancel');
  await frame.getByText('Continue to Rebuild →').click();
  await frame.locator('[data-field="wantText"]').fill('Keep my layout');
  await shot('rebuild');
  await frame.locator('[data-route="Passport"]').click();
  await shot('review');
  await frame.locator('[data-key="comparison"] > summary').click();
  for (const [k, v] of ['apply', 'keep', 'apply', 'apply'].entries())
    await frame.locator('[data-pass="choice"][data-index="' + k + '"]').selectOption(v);
  await frame.locator('[data-field="passReason"][data-index="1"]').fill('Shared focus');
  await frame.locator('[data-pass="option"]').selectOption('Nested tags');
  await act('save');
  await act('sync');
  await act('sync');
  await act('cancel');
  const pass = () => JSON.parse(tag.getSharedPluginData('ds_loop', 'passport'));
  assert.equal(pass().decisions[1].reason, 'Shared focus');
  await frame.locator('[data-key="comparison"] > summary').click();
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
  tag.setSharedPluginData('ds_loop', 'inspection', JSON.stringify(j));
  await frame.locator('body').evaluate((el) => el.ownerDocument.defaultView.dispatchEvent(new Event('focus')));
  await act('import');
  await frame.locator('[data-key="latest"] summary').click();
  await frame.locator('.screen').evaluate((el) => (el.scrollTop = 0));
  await shot('after');
  await act('report');
  await act('verify');
  assert.equal(pass().decisions.length, 1);
  assert.equal(pass().history[0].resolved.length, 3);
  await frame.locator('[data-route="Create"]').click();
  await frame.locator('[data-route="Rebuild"]').click();
  await frame.locator('[data-route="Passport"]').click();
  await frame.locator('[data-action="pass-paste"]').waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'Both bundles passed, including import, saved decisions, sync prompt, verification import, report, navigation'
  );
} finally {
  await browser.close();
}
