// Builds dist/code.js (Figma main thread) and dist/ui.html (one file: Figma
// loads the UI as a single HTML string, so CSS and JS are inlined).
import { build, context } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const watch = process.argv.includes('--watch');

const codeOptions = {
  entryPoints: ['src/code.ts'],
  bundle: true,
  outfile: 'dist/code.js',
  target: 'es2017',
  format: 'iife',
  logLevel: 'info',
};

const uiOptions = {
  entryPoints: ['src/ui/main.ts'],
  bundle: true,
  write: false,
  target: 'es2020',
  format: 'iife',
  minify: !watch,
  logLevel: 'info',
};

async function writeUi(result) {
  const js = result.outputFiles[0].text;
  const [html, css] = await Promise.all([
    readFile('src/ui/index.html', 'utf8'),
    readFile('src/ui/styles.css', 'utf8'),
  ]);
  const out = html
    .replace('/* @inline-css */', () => css)
    .replace('/* @inline-js */', () => js.replace(/<\/script/gi, '<\\/script'));
  await writeFile('dist/ui.html', out);
}

await mkdir('dist', { recursive: true });

if (watch) {
  const code = await context(codeOptions);
  const ui = await context({
    ...uiOptions,
    plugins: [
      {
        name: 'inline-ui',
        setup(b) {
          b.onEnd((r) => (r.errors.length ? undefined : writeUi(r)));
        },
      },
    ],
  });
  await Promise.all([code.watch(), ui.watch()]);
} else {
  await build(codeOptions);
  await writeUi(await build(uiOptions));
  console.log('dist/ui.html written');
}
