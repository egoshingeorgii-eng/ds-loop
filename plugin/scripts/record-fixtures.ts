// Fetches the real sources once and saves them to test/fixtures/.
// Run: node scripts/record-fixtures.ts  (needs network)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readBase, type FetchText } from '../src/shared/readBase.ts';
import { CASES, PROFILES } from '../test/cases.ts';
import { FIXTURES, fixtureName } from '../test/fixtureFetch.ts';

mkdirSync(FIXTURES, { recursive: true });

const recording: FetchText = async (url) => {
  const res = await fetch(url);
  const file = join(FIXTURES, fixtureName(url));
  if (res.status === 404 || res.status === 403) {
    writeFileSync(`${file}.404`, '');
    return { ok: false, status: res.status };
  }
  if (!res.ok) return { ok: false, status: res.status };
  const text = await res.text();
  writeFileSync(file, text);
  return { ok: true, text };
};

for (const [p, type] of CASES) {
  const r = await readBase(PROFILES[p], type, { fetchText: recording });
  if (r.ok) {
    console.log(`${p} ${type}: ${r.value.package.name}@${r.value.package.version}`);
    for (const part of r.value.parts) console.log(`   ${part.name}: ${part.props.map((x) => x.name + (x.values.length ? `[${x.values.join('|')}]` : `:${x.kind}`)).join(', ')}`);
    if (r.value.wrapper) for (const w of r.value.wrapper.parts) console.log(`   ~ ${w.name} → ${w.wraps.join(' › ')} ${JSON.stringify(w.defaults)}`);
    for (const n of r.value.notes) console.log(`   note: ${n}`);
    console.log(`   ${r.value.sources.length} sources`);
  } else console.log(`${p} ${type}: ERROR ${r.error.message}`);
}
