// ds-loop drawing helpers. This file is the BODY of `new Function('figma', src)`:
// it returns the helper object H. Never paste it into a script by hand —
// `tools/build-helpers.mjs` turns it (plus readback.js) into `helpers-install.js`,
// which stores it once per file in figma.root shared plugin data `ds_loop`/`helpers`.
// Every later script starts with the prelude from plan.md ("Helpers").
//
// Conventions: colours/numbers are given by token NAME ('slate-700', 'radius-md',
// 'Text/sm/medium', 'Shadow/md') or as raw values (a hex string, a number).
// Names match exactly, or by a unique suffix after normalising separators
// ('slate-700' finds 'Colors/slate/700'). A miss throws with the closest names.
const H = { version: '__VERSION__' };
const norm = (s) => String(s).toLowerCase().replace(/[\s_/.\-]+/g, '-');
const r1 = (n) => Math.round(n * 10) / 10;

// ---------- lookup: variables, text styles, effect styles ----------
let idx = null;
async function index() {
  if (idx) return idx;
  const vars = await figma.variables.getLocalVariablesAsync();
  const ts = await figma.getLocalTextStylesAsync();
  const es = await figma.getLocalEffectStylesAsync();
  idx = { vars, ts, es, byId: new Map(vars.map((v) => [v.id, v])), lib: null };
  return idx;
}
function pick(list, q, what) {
  const exact = list.filter((x) => x.name === q);
  if (exact.length === 1) return exact[0];
  const n = norm(q);
  const hits = list.filter((x) => { const m = norm(x.name); return m === n || m.endsWith('-' + n); });
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) {
    // prefer the shortest name (the plainest token), but only when it is unique
    hits.sort((a, b) => a.name.length - b.name.length);
    if (hits[0].name.length < hits[1].name.length) return hits[0];
    throw new Error(`${what} "${q}" is ambiguous: ${hits.slice(0, 6).map((x) => x.name).join(' | ')}`);
  }
  const near = list.filter((x) => norm(x.name).includes(n.split('-').pop())).slice(0, 6).map((x) => x.name);
  throw new Error(`${what} "${q}" not found${near.length ? '; near: ' + near.join(' | ') : ''}`);
}
H.v = async (name) => {
  const { vars } = await index();
  try { return pick(vars, name, 'variable'); } catch (e) {
    // library variables the file uses but does not own
    if (!idx.lib) {
      idx.lib = [];
      try {
        for (const c of await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync())
          for (const lv of await figma.teamLibrary.getVariablesInLibraryCollectionAsync(c.key)) idx.lib.push(lv);
      } catch (_) { /* no library access */ }
    }
    let lv;
    try { lv = pick(idx.lib, name, 'variable'); } catch (_) { throw e; }
    return figma.variables.importVariableByKeyAsync(lv.key);
  }
};
H.textStyle = async (name) => pick((await index()).ts, name, 'text style');
H.effectStyle = async (name) => pick((await index()).es, name, 'effect style');
const hex = (h) => {
  const s = h.replace('#', '');
  const n = parseInt(s.length === 3 ? s.split('').map((c) => c + c).join('') : s.slice(0, 6), 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
};

// ---------- paint and numbers ----------
// paint(node, 'slate-700' | '#fff' | null) → a SolidPaint; bound paints are built on the
// resolved colour (a paint bound on black reads black in some views).
H.paint = async (node, c) => {
  if (c == null) return null;
  if (typeof c === 'string' && c.startsWith('#')) return { type: 'SOLID', color: hex(c) };
  const v = await H.v(c);
  let col = { r: 0, g: 0, b: 0 };
  try { const r = v.resolveForConsumer(node).value; col = { r: r.r, g: r.g, b: r.b }; } catch (_) {}
  // opacity stays 1 on bound paints (api-pitfalls); a tint is a raw hex + opacity instead
  return figma.variables.setBoundVariableForPaint({ type: 'SOLID', color: col, opacity: 1 }, 'color', v);
};
H.fill = async (node, ...cs) => { node.fills = (await Promise.all(cs.map((c) => H.paint(node, c)))).filter(Boolean); return node; };
// stroke(node, 'slate-200', { w: 1, align: 'INSIDE', inLayout: true }) — CSS border-box by default
H.stroke = async (node, c, o = {}) => {
  node.strokes = c ? [await H.paint(node, c)] : [];
  node.strokeWeight = o.w ?? 1;
  if ('strokeAlign' in node) node.strokeAlign = o.align ?? 'INSIDE';
  if ('strokesIncludedInLayout' in node && node.layoutMode && node.layoutMode !== 'NONE') node.strokesIncludedInLayout = o.inLayout ?? true;
  return node;
};
// num(node, 'itemSpacing', 12 | 'spacing-3') — bind a FLOAT variable or set the number
H.num = async (node, field, val) => {
  if (val == null) return;
  if (typeof val === 'number') { node[field] = val; return; }
  node.setBoundVariable(field, await H.v(val));
};
H.radius = async (node, val) => {
  if (val == null) return;
  if (typeof val === 'number') { node.cornerRadius = val; return; }
  const v = await H.v(val);
  for (const f of ['topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius']) node.setBoundVariable(f, v);
};
// pad(node, 12) | [8, 12] (y, x) | [t, r, b, l]; items may be numbers or variable names
H.pad = async (node, p) => {
  if (p == null) return;
  const a = Array.isArray(p) ? p : [p];
  const [t, r, b, l] = a.length === 1 ? [a[0], a[0], a[0], a[0]] : a.length === 2 ? [a[0], a[1], a[0], a[1]] : a;
  await H.num(node, 'paddingTop', t); await H.num(node, 'paddingRight', r);
  await H.num(node, 'paddingBottom', b); await H.num(node, 'paddingLeft', l);
};
// tint(node, 'green-500', { fills: true, strokes: true }) — recolour a cloned icon: every visible
// SOLID stroke / fill of the node's vector-like descendants (and the node itself when it is
// one) bound to the token; weights, align, caps and their bindings stay. Frame / instance
// backgrounds are left alone. Returns how many paints were rebound.
const VECTORISH = ['VECTOR', 'BOOLEAN_OPERATION', 'ELLIPSE', 'RECTANGLE', 'LINE', 'POLYGON', 'STAR'];
H.tint = async (node, token, o = {}) => {
  const p = await H.paint(node, token);
  const targets = [...(VECTORISH.includes(node.type) ? [node] : []), ...('findAll' in node ? node.findAll((x) => VECTORISH.includes(x.type)) : [])];
  let n = 0;
  for (const t of targets) for (const f of ['strokes', 'fills']) {
    if (o[f] === false || !(f in t) || t[f] === figma.mixed || !t[f].length) continue;
    t[f] = t[f].map((q) => (q.type === 'SOLID' && q.visible !== false ? (n++, p) : q));
  }
  return n;
};
H.effect = async (node, name) => { if (name) await node.setEffectStyleIdAsync((await H.effectStyle(name)).id); return node; };

// ---------- sizing ----------
// size(node, { w, h, sizeH, sizeV, maxW, minW }) — sizeH/V: 'HUG' | 'FILL' | 'FIXED'.
// Call after the node is in its parent (FILL needs an auto-layout parent).
// A FILL child inside a HUG frame keeps its current width: nested content under a
// max width needs FIXED at that width (plan.md, build table).
H.size = (node, o = {}) => {
  if (o.w != null || o.h != null) node.resize(o.w ?? node.width, o.h ?? node.height);
  if (o.sizeH) node.layoutSizingHorizontal = o.sizeH;
  if (o.sizeV) node.layoutSizingVertical = o.sizeV;
  if (o.maxW != null) node.maxWidth = o.maxW;
  if (o.minW != null) node.minWidth = o.minW;
  return node;
};

// ---------- frames ----------
// frame({ name, dir: 'H'|'V'|null, pad, gap, align: 'MIN'|'CENTER'|'MAX'|'SPACE_BETWEEN',
//   cross: 'MIN'|'CENTER'|'MAX'|'BASELINE', wrap, fill, stroke, strokeOpts, radius, effect,
//   w, h, sizeH, sizeV, maxW, parent, x, y, abs, component: true, clip })
// Defaults: no fill, clipsContent false, HUG on both axes for auto layout.
H.frame = async (o = {}) => {
  const f = o.component ? figma.createComponent() : figma.createFrame();
  f.name = o.name ?? 'Frame';
  f.fills = [];
  f.clipsContent = o.clip ?? false;
  if (o.dir) {
    f.layoutMode = o.dir === 'H' ? 'HORIZONTAL' : 'VERTICAL';
    if (o.wrap) f.layoutWrap = 'WRAP';
    f.primaryAxisAlignItems = o.align ?? 'MIN';
    f.counterAxisAlignItems = o.cross ?? 'MIN';
    await H.pad(f, o.pad ?? 0);
    await H.num(f, 'itemSpacing', o.gap ?? 0);
    f.layoutSizingHorizontal = 'HUG'; f.layoutSizingVertical = 'HUG';
  }
  if (o.fill) await H.fill(f, ...[].concat(o.fill));
  if (o.radius != null) await H.radius(f, o.radius);
  if (o.effect) await H.effect(f, o.effect);
  if (o.parent) o.parent.appendChild(f);
  if (o.stroke) await H.stroke(f, o.stroke, o.strokeOpts);
  if (o.abs) f.layoutPositioning = 'ABSOLUTE';
  H.size(f, o);
  if (o.x != null) f.x = o.x;
  if (o.y != null) f.y = o.y;
  return f;
};

// ---------- text ----------
// text('Label', { name, style: 'Text/sm/medium', fill: 'slate-700', resize: 'HEIGHT' |
//   'WIDTH_AND_HEIGHT' | 'NONE' | 'TRUNCATE', sizeH, parent, font: {family, style}, size, lh,
//   align: 'LEFT'|'CENTER'|'RIGHT', md: true })
// Order is fixed: font → characters → autoRename off → name → plain props → style LAST
// (any text prop set after setTextStyleIdAsync detaches the style).
// md: true parses **bold** (needs o.bold = a text style name) and [label](#node-id) links.
const fonts = new Set();
const loadFont = async (fn) => { const k = fn.family + '|' + fn.style; if (!fonts.has(k)) { await figma.loadFontAsync(fn); fonts.add(k); } };
// loadFonts(text) — every font the text uses, mixed runs included (a button label with two
// fonts makes figma.loadFontAsync(t.fontName) throw on figma.mixed). setText(text, chars)
// loads them, then sets the characters (style and autoRename untouched).
H.loadFonts = async (t) => {
  if (t.fontName !== figma.mixed) return loadFont(t.fontName);
  for (const sg of t.getStyledTextSegments(['fontName'])) await loadFont(sg.fontName);
};
H.setText = async (t, chars) => { await H.loadFonts(t); t.characters = chars; return t; };
function parseMd(s) {
  const runs = []; let out = ''; const re = /\*\*(.+?)\*\*|\[(.+?)\]\(#([^)]+)\)/g; let m, last = 0;
  while ((m = re.exec(s))) {
    out += s.slice(last, m.index);
    const t = m[1] ?? m[2]; const start = out.length; out += t;
    runs.push(m[1] != null ? { bold: true, start, end: out.length } : { link: m[3], start, end: out.length });
    last = re.lastIndex;
  }
  return { text: out + s.slice(last), runs };
}
H.text = async (chars, o = {}) => {
  const t = figma.createText();
  const st = o.style ? await H.textStyle(o.style) : null;
  const fn = o.font ?? (st ? st.fontName : { family: 'Inter', style: 'Regular' });
  await loadFont(fn);
  t.fontName = fn;
  const { text, runs } = o.md ? parseMd(chars) : { text: chars, runs: [] };
  t.characters = text;
  t.autoRename = false;
  t.name = o.name ?? text.slice(0, 40);
  if (o.size) t.fontSize = o.size;
  if (o.lh) t.lineHeight = { value: o.lh, unit: 'PIXELS' };
  if (o.align) t.textAlignHorizontal = o.align;
  if (o.fill) await H.fill(t, o.fill);
  if (o.parent) o.parent.appendChild(t);
  if (o.resize) t.textAutoResize = o.resize;
  H.size(t, o);
  if (st) await t.setTextStyleIdAsync(st.id);
  if (runs.length) {
    const bold = o.bold ? await H.textStyle(o.bold) : null;
    if (bold) await loadFont(bold.fontName);
    for (const r of runs) {
      if (r.bold && bold) await t.setRangeTextStyleIdAsync(r.start, r.end, bold.id);
      if (r.link) t.setRangeHyperlink(r.start, r.end, { type: 'NODE', value: r.link });
    }
  }
  return t;
};

// ---------- tree helpers ----------
H.find = (root, path) => {
  let cur = root;
  for (const seg of path.split('/')) cur = cur && 'children' in cur ? cur.children.find((c) => c.name === seg) : null;
  return cur;
};
H.vname = (props) => Object.entries(props).map(([k, v]) => `${k}=${v}`).join(', ');
H.vprops = (name) => Object.fromEntries(name.split(',').map((p) => p.trim().split('=')));
H.rect = (n) => ({ x: n.x, y: n.y, w: n.width, h: n.height });

// ---------- arrow ----------
// arrow(box, { side, align, fill, stroke, w: 16, h: 6, inset: 12, name: 'Arrow' })
// `side` is the box's side of the trigger (Base UI): Top → arrow on the box's bottom edge
// pointing down; Left → on its right edge pointing right. `align` Start|Center|End along that
// edge. With `stroke`, the arrow is a frame holding a filled triangle and an open path on
// its two outer edges, overlapping the box border by 1 px (one vector cannot stroke only two
// edges). Absolute inside the box, constraints pinned to its edge.
H.arrow = async (box, o) => {
  const side = String(o.side).toLowerCase(), align = String(o.align ?? 'center').toLowerCase();
  const w = o.w ?? 16, h = o.h ?? 6, inset = o.inset ?? 12;
  const vert = side === 'top' || side === 'bottom';
  const P = {
    top: [`M 0 0 L ${w} 0 L ${w / 2} ${h} Z`, `M 0 0 L ${w / 2} ${h} L ${w} 0`],
    bottom: [`M 0 ${h} L ${w} ${h} L ${w / 2} 0 Z`, `M 0 ${h} L ${w / 2} 0 L ${w} ${h}`],
    left: [`M 0 0 L 0 ${w} L ${h} ${w / 2} Z`, `M 0 0 L ${h} ${w / 2} L 0 ${w}`],
    right: [`M ${h} 0 L ${h} ${w} L 0 ${w / 2} Z`, `M ${h} 0 L 0 ${w / 2} L ${h} ${w}`],
  }[side];
  if (!P) throw new Error(`arrow side "${o.side}"`);
  const fw = vert ? w : h, fh = vert ? h : w;
  const fr = figma.createFrame();
  fr.name = o.name ?? 'Arrow'; fr.fills = []; fr.clipsContent = false; fr.resize(fw, fh);
  const tri = figma.createVector();
  tri.name = 'Fill'; tri.vectorPaths = [{ windingRule: 'NONZERO', data: P[0] }];
  fr.appendChild(tri); tri.x = 0; tri.y = 0;
  await H.fill(tri, o.fill ?? '#ffffff'); tri.strokes = [];
  if (o.stroke) {
    const edge = figma.createVector();
    edge.name = 'Border'; edge.vectorPaths = [{ windingRule: 'NONE', data: P[1] }];
    fr.appendChild(edge); edge.x = 0; edge.y = 0;
    edge.fills = []; await H.stroke(edge, o.stroke, { w: o.strokeW ?? 1, align: 'CENTER' });
    edge.strokeJoin = 'MITER';
  }
  box.appendChild(fr);
  if (box.layoutMode && box.layoutMode !== 'NONE') fr.layoutPositioning = 'ABSOLUTE';
  const along = vert ? box.width : box.height, len = vert ? fw : fh;
  const pos = align === 'start' ? inset : align === 'end' ? along - len - inset : (along - len) / 2;
  const c = align === 'start' ? 'MIN' : align === 'end' ? 'MAX' : 'CENTER';
  if (side === 'top') { fr.x = pos; fr.y = box.height - 1; fr.constraints = { horizontal: c, vertical: 'MAX' }; }
  if (side === 'bottom') { fr.x = pos; fr.y = -fh + 1; fr.constraints = { horizontal: c, vertical: 'MIN' }; }
  if (side === 'left') { fr.x = box.width - 1; fr.y = pos; fr.constraints = { horizontal: 'MAX', vertical: c }; }
  if (side === 'right') { fr.x = -fw + 1; fr.y = pos; fr.constraints = { horizontal: 'MIN', vertical: c }; }
  return fr;
};

// ---------- components and variants ----------
// variantSet(components, { name, parent, x, y, backdrop: 'slate-100', cols, gap: 24, description })
// Combines, names, lays the variants out in a grid, gives the set a backdrop (radius 16).
H.variantSet = async (comps, o = {}) => {
  const set = figma.combineAsVariants(comps, o.parent ?? figma.currentPage);
  set.name = o.name ?? set.name;
  if (o.description) set.description = o.description;
  if (o.backdrop) { await H.fill(set, o.backdrop); set.cornerRadius = 16; }
  set.clipsContent = false;
  H.grid(set, o);
  if (o.x != null) set.x = o.x;
  if (o.y != null) set.y = o.y;
  return set;
};
// grid(set, { cols, gap: 24, pad: 32, rowsBy: 'Type' }) — re-run after variants change size.
// rowsBy starts a new row whenever that property's value changes (keeps types apart).
H.grid = (set, o = {}) => {
  const gap = o.gap ?? 24, pad = o.pad ?? 32, kids = [...set.children];
  const cols = o.cols ?? Math.ceil(Math.sqrt(kids.length));
  let x = pad, y = pad, rowH = 0, col = 0, maxX = 0, prev;
  for (const k of kids) {
    const key = o.rowsBy ? (k.variantProperties || {})[o.rowsBy] : null;
    if (col === cols || (o.rowsBy && prev !== undefined && key !== prev)) { x = pad; y += rowH + gap; rowH = 0; col = 0; }
    k.x = x; k.y = y; x += k.width + gap; rowH = Math.max(rowH, k.height); maxX = Math.max(maxX, x); col++; prev = key;
  }
  set.resizeWithoutConstraints(Math.max(maxX - gap + pad, 1), y + rowH + pad);
  return set;
};
// addProps(set, [{ name, type: 'BOOLEAN'|'TEXT'|'INSTANCE_SWAP', default }]) → { name: key }.
// Reuses a property that already exists under that name (keys survive rebuilds).
H.addProps = (set, defs) => {
  const keys = {};
  const existing = Object.keys(set.componentPropertyDefinitions);
  for (const d of defs) {
    const k = existing.find((e) => e.replace(/#[^#]*$/, '') === d.name);
    keys[d.name] = k ?? set.addComponentProperty(d.name, d.type, d.default);
  }
  return keys;
};
H.propKey = (set, name) => Object.keys(set.componentPropertyDefinitions).find((e) => e.replace(/#[^#]*$/, '') === name);
// wire(set, [{ path: 'Content/Arrow', prop: 'Show arrow', field: 'visible' | 'characters' |
//   'mainComponent' }], { variants }) — sets componentPropertyReferences on every variant that
// has the layer (or only on `variants`). Call after the variants are IN the set.
// Returns { wired, missing: [variant names without the layer] }.
H.wire = (set, refs, o = {}) => {
  let wired = 0; const missing = [];
  for (const v of o.variants ?? set.children) for (const r of refs) {
    const n = r.path ? H.find(v, r.path) : v;
    if (!n) { if (!r.optional) missing.push(`${v.name}: ${r.path}`); continue; }
    const key = H.propKey(set, r.prop);
    if (!key) throw new Error(`no property "${r.prop}" on the set`);
    n.componentPropertyReferences = { ...(n.componentPropertyReferences || {}), [r.field ?? 'visible']: key };
    wired++;
  }
  return { wired, missing: missing.slice(0, 10) };
};
// cloneVariant(set, base, { Side: 'Bottom' }, async (v) => { ...edits }) — clones a built
// variant, renames it from base's properties merged with the swaps, appends it to the set
// (so property references stay valid), then runs `edit`. Build one variant, clone the rest.
H.cloneVariant = async (set, base, swaps, edit) => {
  const c = base.clone();
  c.name = H.vname({ ...H.vprops(base.name), ...swaps });
  set.appendChild(c);
  if (edit) await edit(c);
  return c;
};
// loadPages() — all pages loaded, so getInstancesAsync sees every instance in the file.
H.loadPages = async () => { for (const p of figma.root.children) { try { await p.loadAsync(); } catch (_) {} } };
// retire(oldVariants, pick) — before removing old variants: swap every instance of each
// (anywhere in the file) to pick(oldVariantProps) (a new variant; falsy → the set's default),
// then remove the old variant. Returns { swapped, removed }.
H.retire = async (olds, pick) => {
  await H.loadPages();
  let swapped = 0, removed = 0;
  for (const old of olds) {
    const set = old.parent;
    const target = pick(H.vprops(old.name)) || set.defaultVariant;
    for (const inst of await old.getInstancesAsync()) { inst.swapComponent(target); swapped++; }
    old.remove(); removed++;
  }
  return { swapped, removed };
};

// ---------- placement ----------
// place(source, { w, h, ignore: [ids], margin: 80, gap: 80 }) — a free rectangle of w × h
// inside the source's parent section/frame, next to the source (plan.md step 6): right of the
// source, right of the lowest row's last child, below the lowest child; else grows the section
// down. Coordinates are in the section's space. Returns { x, y, how, grew, hits } or { ok:false }.
H.place = (source, o) => {
  const sec = source.parent, M = o.margin ?? 80, G = o.gap ?? 80;
  const ignore = new Set([...(o.ignore ?? [])]);
  const isSec = sec.type === 'SECTION' || sec.type === 'FRAME';
  const kids = sec.children.filter((k) => !ignore.has(k.id) && k.visible !== false).map(H.rect);
  const S = isSec ? { w: sec.width, h: sec.height } : { w: Infinity, h: Infinity };
  const hit = (r) => kids.some((k) => r.x < k.x + k.w + 40 && r.x + r.w + 40 > k.x && r.y < k.y + k.h + 40 && r.y + r.h + 40 > k.y);
  const inside = (r) => r.x >= M && r.y >= M && r.x + r.w <= S.w - M && r.y + r.h <= S.h - M;
  const s = H.rect(source);
  const maxBottom = Math.max(...kids.map((k) => k.y + k.h));
  const lowRow = kids.filter((k) => k.y + k.h > maxBottom - 200).sort((a, b) => b.x + b.w - (a.x + a.w))[0];
  const cands = [
    { how: 'right of source', x: s.x + s.w + G, y: s.y },
    lowRow && { how: 'right of lowest row', x: lowRow.x + lowRow.w + G, y: lowRow.y },
    { how: 'below', x: s.x, y: maxBottom + 120 },
  ].filter(Boolean);
  for (const c of cands) { const r = { x: c.x, y: c.y, w: o.w, h: o.h }; if (inside(r) && !hit(r)) return { ...c, grew: null }; }
  if (!isSec) return { ...cands[cands.length - 1], grew: null };
  const c = cands[cands.length - 1];
  const newW = Math.max(sec.width, c.x + o.w + M), newH = c.y + o.h + 120;
  const abs = { x: sec.x, y: sec.y, w: newW, h: newH };
  const others = sec.parent.children.filter((n) => n.id !== sec.id).map(H.rect);
  const hits = others.filter((k) => abs.x < k.x + k.w && abs.x + abs.w > k.x && abs.y < k.y + k.h && abs.y + abs.h > k.y).length;
  if (hits) return { ok: false, how: 'grow blocked', hits, need: { w: newW, h: newH } };
  if (!o.dry) sec.resizeWithoutConstraints(newW, newH);
  return { ...c, grew: { w: newW, h: newH } };
};

// placeIn(container, { w, h, ignore, margin: 80 }) — new from the base: a free w × h rectangle
// in a section / frame (empty → at the margin; else below the lowest child, growing the
// container down; refused like place() when growing would hit a neighbour) or on a page
// (right of everything on it, top-aligned with the topmost node; empty page → 0,0).
// Coordinates are in the container's space. Returns { x, y, how, grew } or { ok:false }.
H.placeIn = (box, o) => {
  const M = o.margin ?? 80, ignore = new Set(o.ignore ?? []);
  const kids = box.children.filter((k) => !ignore.has(k.id) && k.visible !== false).map(H.rect);
  if (box.type === 'PAGE') {
    if (!kids.length) return { x: 0, y: 0, how: 'empty page', grew: null };
    return { x: Math.max(...kids.map((k) => k.x + k.w)) + 200, y: Math.min(...kids.map((k) => k.y)), how: 'right of page content', grew: null };
  }
  const c = kids.length ? { how: 'below content', x: M, y: Math.max(...kids.map((k) => k.y + k.h)) + 120 } : { how: 'empty container', x: M, y: M };
  const newW = Math.max(box.width, c.x + o.w + M), newH = Math.max(box.height, c.y + o.h + M);
  if (newW === box.width && newH === box.height) return { ...c, grew: null };
  const abs = { x: box.x, y: box.y, w: newW, h: newH };
  const others = box.parent.children.filter((n) => n.id !== box.id).map(H.rect);
  const hits = others.filter((k) => abs.x < k.x + k.w && abs.x + abs.w > k.x && abs.y < k.y + k.h && abs.y + abs.h > k.y).length;
  if (hits) return { ok: false, how: 'grow blocked', hits, need: { w: newW, h: newH } };
  if (!o.dry) box.resizeWithoutConstraints(newW, newH);
  return { ...c, grew: { w: newW, h: newH } };
};

// ---------- plugin data ----------
H.get = (node, key) => { const s = node.getSharedPluginData('ds_loop', key); try { return s ? JSON.parse(s) : null; } catch (_) { return null; } };
H.set = (node, key, obj) => { node.setSharedPluginData('ds_loop', key, JSON.stringify(obj)); return obj; };
H.patch = (node, key, patch) => H.set(node, key, { ...(H.get(node, key) || {}), ...patch });

// ---------- compact read ----------
// readCompact(node, { depth: 6, shapes: true, text: 40, instances: false })
// A small JSON of the tree instead of get_metadata / get_design_context. For a component set:
// props (VARIANT values, defaults), variant names, and the trees of one variant per value of
// each VARIANT property ("shapes"). Keys (omitted when default/empty):
//   n name · t type (F frame, C component, I instance, T text, V vector, R rect, E ellipse, G group)
//   sz "WxH" · L layout "H|V p<t,r,b,l> g<gap> w:<HUG|FILL|FIXED> h:… max<maxW> wrap" ·
//   fill / st (stroke "<paint> <w> <align>[ +L]") — a bound variable's NAME or a hex ·
//   r radius (var name or number) · fx effect style name · ts text style name ·
//   font "Family Style size/lh" (only without a text style) · tx text (cut) · rz textAutoResize ·
//   abs "x,y H/V-constraints" · hid true · ref {field: property name} · main (instance's
//   component, "Set / Variant") · bv other bound variables {field: name} · k children
H.readCompact = async (node, o = {}) => {
  const depth = o.depth ?? 6, cut = o.text ?? 40;
  const vname = async (id) => { const v = (await index()).byId.get(id) || (await figma.variables.getVariableByIdAsync(id)); return v ? v.name : id; };
  const styleName = async (id) => { if (!id || id === figma.mixed) return id === figma.mixed ? 'mixed' : null; const s = await figma.getStyleByIdAsync(id); return s ? s.name : null; };
  const paints = async (ps) => {
    if (!ps || ps === figma.mixed || !ps.length) return ps === figma.mixed ? 'mixed' : null;
    const out = [];
    for (const p of ps) {
      if (p.visible === false) continue;
      if (p.type !== 'SOLID') { out.push(p.type.toLowerCase()); continue; }
      const b = p.boundVariables && p.boundVariables.color;
      const hx = '#' + [p.color.r, p.color.g, p.color.b].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
      out.push((b ? await vname(b.id) : hx) + (p.opacity != null && p.opacity < 1 ? ` ${Math.round(p.opacity * 100)}%` : ''));
    }
    return out.length ? out.join(' + ') : null;
  };
  const T = { FRAME: 'F', COMPONENT: 'C', COMPONENT_SET: 'SET', INSTANCE: 'I', TEXT: 'T', VECTOR: 'V', RECTANGLE: 'R', ELLIPSE: 'E', GROUP: 'G', SECTION: 'S', LINE: 'L', BOOLEAN_OPERATION: 'B' };
  const props = (set) => {
    const out = {};
    for (const [k, d] of Object.entries(set.componentPropertyDefinitions || {})) {
      const nm = k.replace(/#[^#]*$/, '');
      out[nm] = d.type === 'VARIANT' ? `${d.variantOptions.join('|')} (=${d.defaultValue})` : `${d.type} ${JSON.stringify(d.defaultValue)}`.slice(0, 60);
    }
    return out;
  };
  const one = async (n, d) => {
    const r = { n: n.name, t: T[n.type] || n.type };
    if (n.type !== 'TEXT') r.sz = `${r1(n.width)}x${r1(n.height)}`;
    if (n.visible === false) r.hid = true;
    if ('layoutMode' in n && n.layoutMode && n.layoutMode !== 'NONE') {
      const pd = [n.paddingTop, n.paddingRight, n.paddingBottom, n.paddingLeft];
      const pad = pd.every((x) => x === pd[0]) ? `${pd[0]}` : pd[0] === pd[2] && pd[1] === pd[3] ? `${pd[0]},${pd[1]}` : pd.join(',');
      r.L = `${n.layoutMode[0]} p${pad} g${n.itemSpacing} w:${n.layoutSizingHorizontal} h:${n.layoutSizingVertical}` +
        (n.maxWidth ? ` max${n.maxWidth}` : '') + (n.layoutWrap === 'WRAP' ? ' wrap' : '') +
        (n.primaryAxisAlignItems !== 'MIN' ? ` main:${n.primaryAxisAlignItems}` : '') + (n.counterAxisAlignItems !== 'MIN' ? ` cross:${n.counterAxisAlignItems}` : '');
    } else if (n.parent && n.parent.layoutMode && n.parent.layoutMode !== 'NONE' && 'layoutSizingHorizontal' in n) {
      r.L = `w:${n.layoutSizingHorizontal} h:${n.layoutSizingVertical}`;
    }
    const free = d > 0 && n.parent && ['FRAME', 'COMPONENT', 'INSTANCE'].includes(n.parent.type) && (!n.parent.layoutMode || n.parent.layoutMode === 'NONE');
    if ((n.layoutPositioning === 'ABSOLUTE' || free) && 'constraints' in n)
      r.abs = `${r1(n.x)},${r1(n.y)} ${n.constraints.horizontal}/${n.constraints.vertical}`;
    if ('fills' in n) { const f = await paints(n.fills); if (f) r.fill = f; }
    if ('strokes' in n && n.strokes && n.strokes.length) {
      const s = await paints(n.strokes);
      if (s) r.st = `${s} ${n.strokeWeight === figma.mixed ? 'mixed' : n.strokeWeight} ${n.strokeAlign || ''}${n.strokesIncludedInLayout ? ' +L' : ''}`.trim();
    }
    const bv = n.boundVariables || {};
    if ('cornerRadius' in n) {
      if (bv.topLeftRadius) r.r = await vname(bv.topLeftRadius.id);
      else if (n.cornerRadius === figma.mixed) r.r = [n.topLeftRadius, n.topRightRadius, n.bottomRightRadius, n.bottomLeftRadius].join(',');
      else if (n.cornerRadius) r.r = n.cornerRadius;
    }
    const other = {};
    for (const [f, b] of Object.entries(bv)) {
      if (['fills', 'strokes', 'topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius', 'componentProperties', 'textRangeFills'].includes(f)) continue;
      const one1 = Array.isArray(b) ? b[0] : b;
      if (one1 && one1.id) other[f] = await vname(one1.id);
    }
    if (Object.keys(other).length) r.bv = other;
    if ('effectStyleId' in n && n.effectStyleId) r.fx = await styleName(n.effectStyleId);
    else if ('effects' in n && n.effects.length) r.fx = n.effects.map((e) => e.type).join('+');
    if (n.type === 'TEXT') {
      r.tx = n.characters.length > cut ? n.characters.slice(0, cut) + '…' : n.characters;
      const ts = await styleName(n.textStyleId);
      if (ts) r.ts = ts;
      if (!ts || ts === 'mixed') {
        const fn = n.fontName === figma.mixed ? 'mixed' : `${n.fontName.family} ${n.fontName.style}`;
        const lh = n.lineHeight === figma.mixed ? 'mixed' : n.lineHeight.unit === 'AUTO' ? 'auto' : n.lineHeight.value;
        r.font = `${fn} ${n.fontSize === figma.mixed ? 'mixed' : n.fontSize}/${lh}`;
      }
      if (n.textAutoResize !== 'WIDTH_AND_HEIGHT') r.rz = n.textAutoResize;
    }
    if (n.componentPropertyReferences && Object.keys(n.componentPropertyReferences).length)
      r.ref = Object.fromEntries(Object.entries(n.componentPropertyReferences).map(([k, v]) => [k, v.replace(/#[^#]*$/, '')]));
    if (n.type === 'INSTANCE') {
      const m = await n.getMainComponentAsync();
      r.main = m ? (m.parent && m.parent.type === 'COMPONENT_SET' ? `${m.parent.name} / ${m.name}` : m.name) : '?';
      if (!o.instances) return r;
    }
    if ('children' in n && n.type !== 'COMPONENT_SET') {
      if (d >= depth) r.k = `${n.children.length} children`;
      else if (n.children.length) r.k = await Promise.all(n.children.map((c) => one(c, d + 1)));
    }
    return r;
  };
  if (node.type === 'COMPONENT_SET') {
    const vs = node.children;
    const defs = node.componentPropertyDefinitions;
    const chosen = new Map();
    if (o.shapes !== false)
      for (const [k, d] of Object.entries(defs)) if (d.type === 'VARIANT')
        for (const val of d.variantOptions) { const v = vs.find((x) => (x.variantProperties || {})[k] === val); if (v) chosen.set(v.id, v); }
    // a variant whose name does not parse ("Legacy" next to "State=Success") has no
    // variantProperties for some axis: include it, and name it in `odd`
    const axes = Object.keys(defs).filter((k) => defs[k].type === 'VARIANT');
    const odd = vs.filter((v) => !v.name.includes('=') || axes.some((k) => !(k in (v.variantProperties || {}))));
    for (const v of odd) chosen.set(v.id, v);
    if (!chosen.size && vs[0]) chosen.set(vs[0].id, vs[0]);
    const base = await one(node, 0);
    delete base.k;
    const shapes = H.dedupe(await Promise.all([...chosen.values()].map((v) => one(v, 1))));
    return { ...base, props: props(node), variants: vs.length, names: o.names === false ? undefined : vs.map((v) => v.name), odd: odd.length ? odd.map((v) => v.name) : undefined, shapes };
  }
  const out = await one(node, 0);
  if (node.type === 'COMPONENT' && !(node.parent && node.parent.type === 'COMPONENT_SET')) out.props = props(node);
  return out;
};
// dedupe(shapes) — at any depth, a subtree (JSON over 60 chars) identical to one already seen
// at the same path in an earlier shape becomes { n, same: '<that variant>' }.
H.dedupe = (shapes) => {
  const seen = new Map();
  const walk = (node, path, owner) => {
    if (!Array.isArray(node.k)) return node;
    node.k = node.k.map((c) => {
      const p = path + '/' + c.n, j = JSON.stringify(c);
      const key = p + '|' + j;
      if (j.length > 60 && seen.has(key)) return { n: c.n, same: seen.get(key) };
      if (!seen.has(key)) seen.set(key, owner);
      return walk(c, p, owner);
    });
    return node;
  };
  return shapes.map((s) => walk(s, '', s.n));
};
// ctx(node) — where the node sits: its section/frame and the section's children as
// [name, type, x, y, w, h] (section space), plus the page's other top-level nodes.
H.ctx = (node) => {
  const sec = node.parent;
  const row = (k) => [k.name.slice(0, 40), T2(k), Math.round(k.x), Math.round(k.y), Math.round(k.width), Math.round(k.height), k.id];
  const page = (() => { let p = node; while (p && p.type !== 'PAGE') p = p.parent; return p; })();
  return { node: row(node), parent: sec.type === 'PAGE' ? 'page' : row(sec),
    siblings: sec.children.filter((k) => k.id !== node.id).map(row),
    topLevel: sec.type === 'PAGE' ? undefined : page.children.filter((k) => k.id !== sec.id).map(row) };
};
const T2 = (k) => ({ COMPONENT_SET: 'SET', COMPONENT: 'C', FRAME: 'F', SECTION: 'S', INSTANCE: 'I', TEXT: 'T' }[k.type] || k.type);
// tokens(filter) — the file's variable / text style / effect style names, compact, for building
// the token map cache once (plan.md "Caches"). filter: substring or RegExp on the name.
H.tokens = async (filter) => {
  const { vars, ts, es } = await index();
  const f = filter instanceof RegExp ? (s) => filter.test(s) : filter ? (s) => s.toLowerCase().includes(String(filter).toLowerCase()) : () => true;
  const cols = {};
  for (const v of vars) if (f(v.name)) {
    const c = (await figma.variables.getVariableCollectionByIdAsync(v.variableCollectionId)).name;
    (cols[`${c} (${v.resolvedType[0]})`] ||= []).push(v.name);
  }
  return { vars: cols, text: ts.map((s) => s.name).filter(f), effects: es.map((s) => s.name).filter(f) };
};

// DTCG 2025.10 export. Inventory one kind at a time, then resolve explicit IDs.
// The runner writes the returned JSON to its local cache.
const dtcgSchema = 'https://www.designtokens.org/schemas/2025.10/resolver.json';
const dtcgExt = 'dev.ds-loop';
const styleLists = {
  paint: 'getLocalPaintStylesAsync', text: 'getLocalTextStylesAsync',
  effect: 'getLocalEffectStylesAsync', grid: 'getLocalGridStylesAsync',
  motion: 'getLocalCustomAnimationStylesAsync',
};
const dtcgParts = (name) => name.split('/').map((x) => x.trim().replaceAll('.', '·')
  .replace(/[{}]/g, '-').replace(/^\$/, '_') || '_');
const dtcgPx = (value) => ({ value, unit: 'px' });
const dtcgColor = (x, opacity = 1) => ({
  colorSpace: x.colorSpace === 'DISPLAY_P3' || x.colorSpace === 'display-p3' ? 'display-p3' : 'srgb',
  components: [x.r, x.g, x.b], alpha: (x.a ?? 1) * opacity,
});
function dtcgBounded(result, next) {
  let bytes = 0;
  for (const ch of JSON.stringify(result)) {
    const cp = ch.codePointAt(0);
    bytes += cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4;
  }
  return bytes <= 80 * 1024 ? result : { split: true, bytes, ...next };
}
H.dtcgInventory = async (kind, offset = 0, size = 100) => {
  if (kind !== 'variable' && !Object.hasOwn(styleLists, kind)) throw Error('Unknown token kind ' + kind);
  const list = kind === 'variable' ? await figma.variables.getLocalVariablesAsync() :
    (typeof figma[styleLists[kind]] === 'function' ? await figma[styleLists[kind]]() : []);
  const items = list.slice(offset, offset + size).map(({ id, name }) => ({ id, name }));
  return dtcgBounded({ kind, offset, total: list.length, items, next: offset + size < list.length ? offset + size : null }, { offset });
};

function dtcgEntry(source, meta, pair, native) {
  const [type, value] = pair ?? [];
  return {
    ...(source.description ? { $description: source.description } : {}),
    ...(type ? { $type: type, $value: value } : {}),
    $extensions: { [dtcgExt]: { name: source.name, ...meta, ...(native ? { native } : {}) } },
  };
}
function dtcgSet(tree, parts, entry) {
  let node = tree;
  for (const part of parts) {
    if (!Object.hasOwn(node, part)) Object.defineProperty(node, part, { value: {}, enumerable: true });
    node = node[part];
  }
  if (Object.hasOwn(node, '$extensions')) throw Error('Duplicate token path ' + parts.join('.'));
  Object.assign(node, entry);
}

H.exportDtcg = async (kind, ids) => {
  if (kind !== 'variable' && !Object.hasOwn(styleLists, kind)) throw Error('Unknown token kind ' + kind);
  if (!Array.isArray(ids) || new Set(ids).size !== ids.length) throw Error('Pass unique IDs from the token inventory');
  const [variables, collections] = await Promise.all([
    figma.variables.getLocalVariablesAsync(), figma.variables.getLocalVariableCollectionsAsync(),
  ]);
  const byCollection = new Map(collections.map((c) => [c.id, c]));
  const byId = new Map(variables.map((v) => [v.id, v]));
  const paths = new Map(variables.map((v) => [v.id, dtcgParts(v.name)]));
  const counts = new Map();
  for (const p of paths.values()) counts.set(p.join('.'), (counts.get(p.join('.')) ?? 0) + 1);
  for (const v of variables) {
    const p = paths.get(v.id);
    if (counts.get(p.join('.')) > 1) {
      const collection = byCollection.get(v.variableCollectionId);
      paths.set(v.id, [dtcgParts(collection?.name ?? 'Variables').join('-') + '-' +
        v.variableCollectionId.replace(/[^\w-]+/g, '-'), ...p, '$root-' + v.id.replace(/[^\w-]+/g, '-')]);
    }
  }
  const used = new Set([...paths.values()].map((p) => p.join('.')));
  const parents = new Set([...paths.values()].flatMap((p) => p.slice(1).map((_, i) => p.slice(0, i + 1).join('.'))));
  for (const p of paths.values()) if (parents.has(p.join('.'))) p.push('$root');
  const styleGroup = ['styles'];
  while (used.has(styleGroup[0]) || parents.has(styleGroup[0])) styleGroup[0] += '-figma';

  const alias = (v, type) => {
    if (v?.type !== 'VARIABLE_ALIAS' || (type && (!byId.has(v.id) || typeOf(byId.get(v.id)) !== type))) return undefined;
    const target = paths.get(v.id);
    return target ? '{' + target.join('.') + '}' : undefined;
  };
  const typeOf = (v) => {
    if (v.resolvedType === 'COLOR') return 'color';
    const scopes = v.scopes ?? [];
    const name = norm(v.name);
    if (v.resolvedType === 'STRING' && scopes.includes('FONT_FAMILY')) return 'fontFamily';
    if (v.resolvedType === 'FLOAT') {
      if (scopes.includes('FONT_WEIGHT') || /font-weight/.test(name)) return 'fontWeight';
      if (scopes.some((s) => /^(CORNER_RADIUS|WIDTH_HEIGHT|GAP|STROKE_FLOAT|EFFECT_FLOAT|FONT_SIZE|LETTER_SPACING|PARAGRAPH_SPACING|PARAGRAPH_INDENT)$/.test(s)) ||
        /(?:^|-)(?:spacing|space|size|radius|padding|margin|gap|width|height|stroke-width)(?:-|$)/.test(name)) return 'dimension';
      return 'number';
    }
    return undefined;
  };
  const resolvers = new Map();
  function addVariable(v, c, values) {
    const key = c.id;
    if (!resolvers.has(key)) {
      const label = (m) => c.isExtension ? c.name + ' / ' + m.name : m.name;
      const mode = c.modes.find((m) => m.modeId === c.defaultModeId);
      if (!mode || new Set(c.modes.map((m) => m.name)).size !== c.modes.length) throw Error('Invalid Figma modes ' + c.name);
      const set = { name: key, description: c.name };
      if (c.modes.length > 1 || c.isExtension) {
        const contexts = Object.fromEntries(c.modes.map((m) => [label(m), [{}]]));
        if (c.isExtension) contexts['(inherit ' + c.id + ')'] = [];
        resolvers.set(key, { type: 'modifier', ...set, default: c.isExtension ? '(inherit ' + c.id + ')' : mode.name, contexts });
      } else resolvers.set(key, { type: 'set', ...set, sources: [{}] });
    }
    const entry = resolvers.get(key);
    for (const mode of c.modes) {
      const raw = values[mode.modeId];
      const type = typeOf(v);
      const reference = alias(raw, type);
      const converted = reference ?? (type === 'color' && raw && 'r' in Object(raw) ? dtcgColor(raw) :
        type === 'dimension' && typeof raw === 'number' ? dtcgPx(raw) :
        type === 'fontFamily' && typeof raw === 'string' ? raw :
        ['number', 'fontWeight'].includes(type) && typeof raw === 'number' ? raw : undefined);
      const variable = { id: v.id, type: v.resolvedType, collectionId: c.id, modeId: mode.modeId,
        mode: mode.name, raw, ...(c.isExtension ? { inherited: true } : {}) };
      const meta = { variable };
      if (raw === undefined) throw Error('Missing Figma value for ' + v.name + ' / ' + mode.name);
      const data = type && converted !== undefined
        ? dtcgEntry(v, meta, [type, converted])
        : dtcgEntry(v, meta, null, { value: raw, reason: 'No supported DTCG conversion for Figma ' + v.resolvedType });
      dtcgSet(entry.contexts ? entry.contexts[c.isExtension ? c.name + ' / ' + mode.name : mode.name][0] : entry.sources[0], paths.get(v.id), data);
    }
  }

  const styles = {};
  for (const id of ids) {
    if (kind === 'variable') {
      const v = await figma.variables.getVariableByIdAsync(id);
      if (!v || v.remote || !paths.has(id)) throw Error('Missing local variable ' + id);
      const c = byCollection.get(v.variableCollectionId);
      if (!c) throw Error('Missing local collection for ' + id);
      addVariable(v, c, v.valuesByMode);
      for (const extension of collections) {
        if (extension.isExtension && extension.rootVariableCollectionId === c.id &&
          extension.variableIds.includes(id)) addVariable(v, extension, await v.valuesByModeForCollectionAsync(extension));
      }
      continue;
    }

    const s = await figma.getStyleByIdAsync(id);
    if (!s || s.remote || s.type !== (kind === 'motion' ? 'CUSTOM_ANIMATION' : kind.toUpperCase()))
      throw Error('Missing local ' + kind + ' style ' + id);
    const bound = s.boundVariables ?? {};
    let data, native;
    if (s.type === 'PAINT') {
      const paints = s.paints.filter((p) => p.visible !== false);
      const p = paints[0];
      if (paints.length === 1 && (!p.blendMode || p.blendMode === 'NORMAL')) {
        if (p.type === 'SOLID') {
          const ref = p.boundVariables?.color;
          if (!ref || (alias(ref, 'color') && (p.opacity ?? 1) === 1))
            data = ['color', alias(ref, 'color') ?? dtcgColor(p.color, p.opacity)];
        } else if (p.type.startsWith('GRADIENT_') && p.gradientStops.every((stop) =>
          !stop.boundVariables?.color || alias(stop.boundVariables.color, 'color') && (p.opacity ?? 1) === 1)) {
          data = ['gradient', p.gradientStops.map((stop) => ({
            position: stop.position, color: alias(stop.boundVariables?.color, 'color') ?? dtcgColor(stop.color, p.opacity),
          }))];
        }
      }
      native = { paints: s.paints, bound };
    } else if (s.type === 'TEXT') {
      const name = norm(s.fontName.style).replace(/(?:^|-)(?:italic|oblique)(?:-|$)/g, '').replace(/-/g, '');
      const weight = { thin: 100, extralight: 200, ultralight: 200, light: 300, book: 400, regular: 400, normal: 400,
        medium: 500, semibold: 600, demibold: 600, bold: 700, extrabold: 800, ultrabold: 800, black: 900, heavy: 900 }[name || 'regular'];
      const lineHeight = s.lineHeight.unit === 'AUTO' ? undefined : s.lineHeight.value /
        (s.lineHeight.unit === 'PERCENT' ? 100 : s.fontSize);
      const letterSpacing = s.letterSpacing.unit === 'PERCENT' ? s.letterSpacing.value * s.fontSize / 100 : s.letterSpacing.value;
      const fields = { fontFamily: s.fontName.family, fontSize: dtcgPx(s.fontSize),
        fontWeight: weight, letterSpacing: dtcgPx(letterSpacing), lineHeight };
      const types = { fontFamily: 'fontFamily', fontSize: 'dimension', fontWeight: 'fontWeight',
        letterSpacing: 'dimension', lineHeight: 'number' };
      for (const key of Object.keys(fields)) if (bound[key]) fields[key] = alias(bound[key], types[key]);
      const unsupported = bound.fontStyle || bound.lineHeight || bound.fontSize &&
        (s.lineHeight.unit === 'PIXELS' || s.letterSpacing.unit === 'PERCENT');
      if (!unsupported && Object.values(fields).every((v) => v !== undefined) && Number.isFinite(s.fontSize) && s.fontSize > 0)
        data = ['typography', fields];
      native = { fontName: s.fontName, fontSize: s.fontSize, lineHeight: s.lineHeight, letterSpacing: s.letterSpacing,
        textCase: s.textCase, textDecoration: s.textDecoration, bound };
    } else if (s.type === 'EFFECT') {
      const effects = s.effects.filter((e) => e.visible !== false);
      if (effects.length && effects.every((e) => ['DROP_SHADOW', 'INNER_SHADOW'].includes(e.type) &&
        (!e.blendMode || e.blendMode === 'NORMAL') && Object.entries(e.boundVariables ?? {}).every(([key, ref]) => alias(ref, key === 'color' ? 'color' : 'dimension')))) {
        data = ['shadow', effects.map((e) => {
          const b = e.boundVariables ?? {};
          return { color: alias(b.color, 'color') ?? dtcgColor(e.color), offsetX: alias(b.offsetX, 'dimension') ?? dtcgPx(e.offset.x),
            offsetY: alias(b.offsetY, 'dimension') ?? dtcgPx(e.offset.y), blur: alias(b.radius, 'dimension') ?? dtcgPx(e.radius),
            spread: alias(b.spread, 'dimension') ?? dtcgPx(e.spread ?? 0), ...(e.type === 'INNER_SHADOW' ? { inset: true } : {}) };
        })];
      }
      native = { effects: s.effects, bound };
    } else if (s.type === 'GRID') native = { grids: s.layoutGrids, bound };
    else native = { animations: s.animationEntries.map((e) => ({ id: e.id, name: e.name, props: e.props })) };

    const path = [...styleGroup, kind, ...dtcgParts(s.name), 'id-' + s.id.replace(/[^\w-]/g, '-')];
    const meta = { styleId: s.id, styleType: s.type, figma: native };
    dtcgSet(styles, path, dtcgEntry(s, meta, data, !data ? { reason: 'No supported DTCG conversion for Figma ' + kind + ' style' } : null));
  }
  if (kind !== 'variable') resolvers.set('figma-' + kind, { type: 'set', name: 'figma-' + kind, sources: [styles] });
  return dtcgBounded({ $schema: dtcgSchema, version: '2025.10', resolutionOrder: [...resolvers.values()] }, { kind, ids });
};

// ---------- plan board ----------
// board({ name, parent, x, y, node (existing board to refill), keep, width: 960, styles: { title,
//   cardTitle, body, bold }, colors: { text, title, muted, border }, cards: [{ title, lines:
//   [ '**decision** — why, see [the v2](#123:456)' | { row: ['Label', 'text'] } |
//   { cols: ['cell', '~muted cell', …], widths: [160, 240, 240], head } |
//   { instances: [InstanceNode…], caption } ] }] })
// Builds (or refills, keeping the frame and its id) the board per plan-board.md layout:
// vertical 960, pad 32, gap 24, white, radius 16; cards pad 24, gap 12, radius 12, 1 px border.
// Lines are markdown-lite: **bold** (bold text style range) and [label](#node-id) links.
// keep: true (with node) refills only the cards passed, matched by title, in place; the other
// cards stay as they are and a card not on the board yet is added at the end (the code run
// refreshes the States card this way).
// cols: a table row — fixed-width cells (widths, default 160/240/240), the last one FILL; a
// leading ~ mutes a cell, head: true sets every cell in the bold style.
H.board = async (o) => {
  const st = { title: 'Text/lg/semibold', cardTitle: 'Text/base/semibold', body: 'Text/sm/normal', bold: 'Text/sm/semibold', ...(o.styles || {}) };
  const col = { text: 'slate-700', title: 'slate-900', muted: 'slate-500', border: 'slate-200', bg: 'white', ...(o.colors || {}) };
  let b = o.node;
  const keep = !!(b && o.keep);
  if (b && !keep) { for (const k of [...b.children]) k.remove(); }
  else if (!b) b = await H.frame({ name: o.name, dir: 'V', pad: 32, gap: 24, parent: o.parent, x: o.x, y: o.y });
  if (!keep) {
    b.name = o.name ?? b.name;
    b.layoutMode = 'VERTICAL'; b.clipsContent = false;
    await H.pad(b, 32); b.itemSpacing = 24;
    await H.fill(b, col.bg); b.cornerRadius = 16;
    b.resize(o.width ?? 960, b.height); b.layoutSizingHorizontal = 'FIXED'; b.layoutSizingVertical = 'HUG';
  }
  const cell = async (txt, parent, o2) => {
    const muted = typeof txt === 'string' && txt.startsWith('~');
    return H.text(muted ? txt.slice(1) : String(txt ?? ''), { md: true, bold: st.bold, style: o2.head ? st.bold : st.body, fill: o2.head ? col.title : muted ? col.muted : col.text, parent, resize: 'HEIGHT', ...(o2.fill ? { sizeH: 'FILL' } : {}) });
  };
  let lines = 0;
  for (const c of o.cards) {
    let card = keep ? b.children.find((k) => k.name === c.title && k.type === 'FRAME') : null;
    if (card) { for (const k of [...card.children]) k.remove(); }
    else {
      card = await H.frame({ name: c.title, dir: 'V', pad: 24, gap: 12, fill: col.bg, radius: 12, stroke: col.border, parent: b });
      card.layoutSizingHorizontal = 'FILL';
    }
    const first = b.children.indexOf(card) === 0;
    await H.text(c.title, { name: 'Title', style: first ? st.title : st.cardTitle, fill: col.title, parent: card, resize: 'HEIGHT', sizeH: 'FILL' });
    for (const ln of c.lines || []) {
      if (ln && ln.instances) {
        const row = await H.frame({ name: 'Examples', dir: 'H', gap: 48, pad: [24, 0], cross: 'CENTER', parent: card });
        for (const inst of ln.instances) row.appendChild(inst);
        if (ln.caption) await H.text(ln.caption, { name: 'Caption', style: st.body, fill: col.muted, parent: card, resize: 'HEIGHT', sizeH: 'FILL' });
        continue;
      }
      if (ln && ln.row) {
        const row = await H.frame({ name: ln.row[0], dir: 'H', gap: 16, parent: card });
        row.layoutSizingHorizontal = 'FILL';
        const l = await H.text(ln.row[0], { style: st.bold, fill: col.title, parent: row, resize: 'HEIGHT' });
        l.resize(200, l.height); l.textAutoResize = 'HEIGHT';
        await H.text(ln.row[1], { md: true, bold: st.bold, style: st.body, fill: col.text, parent: row, resize: 'HEIGHT', sizeH: 'FILL' });
        lines++; continue;
      }
      if (ln && ln.cols) {
        const row = await H.frame({ name: String(ln.cols[0]).replace(/^~|\*\*/g, '').slice(0, 40) || 'Row', dir: 'H', gap: 16, parent: card });
        row.layoutSizingHorizontal = 'FILL';
        const widths = ln.widths || [160, 240, 240];
        for (const [i, txt] of ln.cols.entries()) {
          const last = i === ln.cols.length - 1;
          const t = await cell(txt, row, { head: ln.head, fill: last });
          if (!last) { t.resize(widths[i] ?? 160, t.height); t.textAutoResize = 'HEIGHT'; }
        }
        lines++; continue;
      }
      const muted = typeof ln === 'string' && ln.startsWith('~');
      await H.text(muted ? ln.slice(1) : ln, { md: true, bold: st.bold, style: st.body, fill: muted ? col.muted : col.text, parent: card, resize: 'HEIGHT', sizeH: 'FILL' });
      lines++;
    }
  }
  return { id: b.id, w: b.width, h: Math.round(b.height), cards: o.cards.length, lines };
};

// statesCard(states) (sync) — the plan board's "States" card from the states record
// (CONTRACT §3a): pass it to H.board in cards (plan run), or with { node: board, keep: true }
// to refresh only that card (code run). A table State · Figma · Code · Storybook grouped by
// kind, then the record's questions.
H.statesCard = (st) => {
  const SRC = { base: 'base', apg: 'APG', figma: 'Figma', repo: 'repo' };
  // A question is labelled by the number in its id (q3 → Q3), not by its position: the ids continue
  // the board's own Questions card (1, 2…), so the two cards never both say "Q1".
  const qlabel = (q) => { const m = /^q(\d+)$/i.exec(q.id); return m ? `Q${m[1]}` : String(q.id).toUpperCase(); };
  const qn = new Map((st.questions || []).map((q) => [q.id, qlabel(q)]));
  const figmaCell = (c) => {
    if (!c) return '~—';
    if (c.status === 'gap') return `**gap**${c.q && qn.has(c.q) ? ` → ${qn.get(c.q)}` : ''}`;
    if (c.status === 'n/a') return `~n/a${c.ref ? ` — ${c.ref}` : ''}`;
    const what = c.property !== undefined
      ? (c.value === undefined ? c.property : `${c.property} = ${c.value === true ? 'on' : c.value === false ? 'off' : c.value}`)
      : c.layer !== undefined ? `layer ${c.layer}` : '';
    return [what, c.ref].filter(Boolean).join(' — ');
  };
  const other = (c, none) => {
    if (!c) return `~${none}`;
    if (c.status === 'gap') return `**gap**${c.q && qn.has(c.q) ? ` → ${qn.get(c.q)}` : ''}${c.ref ? ` — ${c.ref}` : ''}`;
    if (c.status === 'n/a') return `~n/a${c.ref ? ` — ${c.ref}` : ''}`;
    return c.ref || 'yes';
  };
  const v = st.verified;
  const code = st.codeFrom ? st.codeFrom.replace(/^repo:/, '') : '';
  const lines = [
    v ? `~Code and Storybook checked on commit ${v.commit.slice(0, 9)}, ${String(v.at).slice(0, 10)}${code ? ` — ${code}` : ''}.`
      : `~Code: ${code ? `the current component, ${code}` : 'no component in the repo yet'}. Storybook: filled by the code run.`,
    { cols: ['State', 'Figma', 'Code', 'Storybook'], head: true },
  ];
  const GROUP = { state: 'States', content: 'Content', keyboard: 'Keyboard' };
  for (const kind of ['state', 'content', 'keyboard']) {
    const rows = (st.rows || []).filter((r) => r.kind === kind);
    if (!rows.length) continue;
    lines.push(`**${GROUP[kind]}**`);
    for (const r of rows) lines.push({ cols: [`${r.state} · ${SRC[r.source] || r.source}`, figmaCell(r.figma), other(r.code, (code || v) ? '—' : 'no component'), other(r.storybook, v ? '—' : 'not yet')] });
  }
  const qs = st.questions || [];
  if (qs.length) {
    lines.push('**Questions**');
    for (const q of qs) lines.push(`**${qlabel(q)}** ${q.text}`);
  } else lines.push('~No open questions about states.');
  return { title: 'States', lines };
};

// ---------- checks ----------
// cyrillic(nodes) — TEXT layers with Cyrillic in them (Figma text must be English).
H.cyrillic = (nodes) => {
  const out = [];
  for (const n of nodes) for (const t of ('findAll' in n ? n.findAll((x) => x.type === 'TEXT') : [])) if (/[А-Яа-яЁё]/.test(t.characters)) out.push(t.characters.slice(0, 30));
  return out;
};
// readback(draftId) — the CONTRACT §3 check (readback.js), returns { ok, errors, rows, board }.
H.readback = async (DRAFT_ID) => {
  /*READBACK*/
};
return H;
