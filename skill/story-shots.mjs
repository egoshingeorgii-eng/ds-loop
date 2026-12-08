// ds-loop: screenshots of Storybook stories from a static build, nothing left running.
//
//   node ~/Documents/GitHub/ds-loop/skill/story-shots.mjs <static-dir> <out-dir> <story-id>[@<selector>] …
//
// <static-dir>  output of `storybook build --test -o <dir>` (see SKILL.md, Code step 6)
// <out-dir>     where the PNGs go: <story-id>.png, or <story-id>--<selector-slug>.png for a crop
// <story-id>    as in the Storybook URL (`?path=/story/<id>`); `@<selector>` crops to that
//               element instead of the story root plus anything portaled into <body>
//
// The static files are served by an http server inside this process, on a free port,
// and closed in `finally` — when the script exits, nothing keeps running. Playwright
// comes from the product repo: the root or the first workspace package that depends on it
// (usually the Storybook app); browsers in ~/Library/Caches/ms-playwright.
import { createReadStream, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';

const [staticDir, outDir, ...specs] = process.argv.slice(2);
if (!staticDir || !outDir || specs.length === 0) {
  console.error('usage: story-shots.mjs <static-dir> <out-dir> <story-id>[@<selector>] …');
  process.exit(2);
}
const root = resolve(staticDir);
if (!existsSync(join(root, 'iframe.html'))) {
  console.error(`${root} has no iframe.html — build Storybook first`);
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });

// Find the repo root (pnpm-workspace.yaml, else .git) from the current directory.
let repo = process.cwd();
while (!existsSync(join(repo, 'pnpm-workspace.yaml')) && !existsSync(join(repo, '.git')) && repo !== '/') repo = resolve(repo, '..');
// Playwright: from the root, else from a workspace package (apps/*, packages/*, libs/*) that lists it.
function findPlaywright() {
  const homes = [repo];
  for (const top of ['apps', 'packages', 'libs']) {
    const dir = join(repo, top);
    if (existsSync(dir)) for (const name of readdirSync(dir)) homes.push(join(dir, name));
  }
  for (const home of homes) {
    const pkg = join(home, 'package.json');
    if (!existsSync(pkg)) continue;
    try { return createRequire(pkg)('playwright'); } catch {}
  }
  console.error('playwright not found in the repo root or any workspace package — add it to the Storybook app (`pnpm add -D playwright`, then `npx playwright install chromium`)');
  process.exit(2);
}
const { chromium } = findPlaywright();

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2',
  '.woff': 'font/woff', '.ttf': 'font/ttf', '.ico': 'image/x-icon',
};
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = join(root, path);
  if (!file.startsWith(root)) return res.writeHead(403).end();
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});

let browser;
let failed = 0;
try {
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  for (const spec of specs) {
    const at = spec.indexOf('@');
    const id = at === -1 ? spec : spec.slice(0, at);
    const selector = at === -1 ? null : spec.slice(at + 1);
    // Two crops of one story get two files: <id>--section-nth-1.png
    const slug = selector ? `--${selector.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')}` : '';
    const out = join(outDir, `${id}${slug}.png`);
    try {
      await page.goto(`${base}/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`, { waitUntil: 'networkidle' });
      await page.waitForSelector('#storybook-root > *', { timeout: 15000 });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(400); // open animations (tooltips, popovers) settle
      if (selector) {
        await page.locator(selector).first().screenshot({ path: out, animations: 'disabled' });
      } else {
        // The story root plus everything portaled into <body> (tooltip / popover popups).
        const box = await page.evaluate(() => {
          const els = [document.querySelector('#storybook-root'), ...document.body.children]
            .filter((el) => el && el.id !== 'storybook-docs' && el.tagName !== 'SCRIPT');
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          for (const el of els) {
            for (const n of [el, ...el.querySelectorAll('*')]) {
              const r = n.getBoundingClientRect();
              if (r.width === 0 || r.height === 0) continue;
              x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top);
              x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom);
            }
          }
          return { x0, y0, x1, y1, w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight };
        });
        const pad = 16;
        const x = Math.max(0, box.x0 - pad), y = Math.max(0, box.y0 - pad);
        const clip = { x, y, width: Math.min(box.w, box.x1 + pad) - x, height: Math.min(box.h, box.y1 + pad) - y };
        await page.screenshot({ path: out, clip, fullPage: true, animations: 'disabled' });
      }
      console.log(`ok   ${out}`);
    } catch (e) {
      failed++;
      console.log(`FAIL ${id}: ${e.message.split('\n')[0]}`);
    }
  }
} finally {
  await browser?.close();
  server.close();
}
process.exit(failed ? 1 : 0);
