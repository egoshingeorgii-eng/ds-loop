// Trusted local source for use_figma. Only the pasted line supplies the locator.
async function readRun(line, offset = 0, limit = 2048) {
  const match = /^\[ds-loop v1 · run ((audit|sync|verify|plan|code)-[a-zA-Z0-9-]+)\] https:\/\/www\.figma\.com\/design\/([a-zA-Z0-9]+)\?node-id=(\d+-\d+)$/.exec(line.trim());
  const stale = () => { throw Error('Copy a fresh prompt from DS Loop.'); };
  // 2,048 UTF-16 units cost at most 12,288 bytes as JSON, even for controls.
  // Bound metadata too, leaving room for the MCP envelope under 20 kB.
  if (!match || match[1].length > 128 || !Number.isSafeInteger(offset) || offset < 0 ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 2048) stale();
  const [, id, kind, fileKey, linkId] = match;
  const nodeId = linkId.replace('-', ':');
  const node = await figma.getNodeByIdAsync(nodeId);
  if (!node || node.id !== nodeId || node.remote || (figma.fileKey && figma.fileKey !== fileKey)) stale();
  const component = node.type === 'COMPONENT' || node.type === 'COMPONENT_SET';
  if (!component && !(kind === 'plan' && ['PAGE', 'SECTION', 'FRAME'].includes(node.type))) stale();
  const raw = node.getSharedPluginData('ds_loop', 'passport');
  const passport = raw ? JSON.parse(raw) : undefined;
  if (raw && (!component || !passport || passport.v !== 1 || typeof passport.revision !== 'string' ||
      !passport.revision || !passport.inspection || passport.inspection.nodeId !== nodeId ||
      passport.inspection.fileKey !== fileKey)) stale();
  const run = JSON.parse(node.getSharedPluginData('ds_loop', 'run') || 'null');
  if (!run || run.v !== 1 || run.id !== id || run.kind !== kind || run.fileKey !== fileKey ||
      run.nodeId !== nodeId || run.revision !== (passport ? passport.revision : '') ||
      typeof run.prompt !== 'string' || !run.prompt.startsWith('[ds-loop v1 · ' + kind + ']\n')) stale();
  const lines = run.prompt.split('\n');
  const url = 'https://www.figma.com/design/' + fileKey;
  if (kind === 'plan' || kind === 'code') {
    const source = lines.find(l => l.startsWith("The designer's component: "));
    if (lines.find(l => l.startsWith('File: ')) !== 'File: ' + url ||
        lines.find(l => l.startsWith('  Link: ')) !== '  Link: ' + url + '?node-id=' + linkId ||
        !source || source.startsWith("The designer's component: none —") === component) stale();
  } else if ((!passport && kind !== 'audit') ||
      lines.find(l => l.startsWith('Anchor ')) !== 'Anchor ' + url + '/?node-id=' + linkId ||
      lines.find(l => l.startsWith('Expected revision ')) !== 'Expected revision ' + JSON.stringify(run.revision)) stale();
  if (run.revision.length > 128 || offset >= run.prompt.length) stale();
  return {
    id, kind, revision: run.revision, length: run.prompt.length, hash: promptHash(run.prompt),
    offset, chunk: run.prompt.slice(offset, offset + limit),
  };
}

// SHA-256 over UTF-8 (FIPS 180-4). The Figma sandbox lacks crypto.subtle
// and TextEncoder. The local reader independently checks with node:crypto.
function promptHash(text) {
  const bytes = [];
  for (const ch of text) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 128) bytes.push(cp);
    else if (cp < 2048) bytes.push(192 | cp >> 6, 128 | cp & 63);
    else if (cp < 65536) bytes.push(224 | cp >> 12, 128 | cp >> 6 & 63, 128 | cp & 63);
    else bytes.push(240 | cp >> 18, 128 | cp >> 12 & 63, 128 | cp >> 6 & 63, 128 | cp & 63);
  }
  const bits = bytes.length * 8; // shared entries are at most 100 kB
  bytes.push(128);
  while (bytes.length % 64 !== 56) bytes.push(0);
  bytes.push(0, 0, 0, 0, bits >>> 24, bits >>> 16 & 255, bits >>> 8 & 255, bits & 255);
  const state = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const k = [
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
  ];
  const rotate = (x, n) => x >>> n | x << (32 - n);
  const w = [];
  for (let pos = 0; pos < bytes.length; pos += 64) {
    let [a,b,c,d,e,f,g,h] = state;
    for (let i = 0; i < 64; i++) {
      if (i < 16) {
        const j = pos + 4*i;
        w[i] = bytes[j] << 24 | bytes[j+1] << 16 | bytes[j+2] << 8 | bytes[j+3];
      } else {
        const x = w[i-15], y = w[i-2];
        w[i] = (w[i-16] + (rotate(x,7) ^ rotate(x,18) ^ x >>> 3) + w[i-7] +
          (rotate(y,17) ^ rotate(y,19) ^ y >>> 10)) | 0;
      }
      const t1 = h + (rotate(e,6) ^ rotate(e,11) ^ rotate(e,25)) + ((e & f) ^ (~e & g)) + k[i] + w[i];
      const t2 = (rotate(a,2) ^ rotate(a,13) ^ rotate(a,22)) + ((a & b) ^ (a & c) ^ (b & c));
      h = g; g = f; f = e; e = (d + t1) | 0;
      d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    const block = [a,b,c,d,e,f,g,h];
    for (let i = 0; i < 8; i++) state[i] = (state[i] + block[i]) | 0;
  }
  return state.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
