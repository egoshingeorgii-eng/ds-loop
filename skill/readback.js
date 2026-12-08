// ds-loop read-back check (CONTRACT §3). Built into the helpers as H.readback(id)
// (tools/build-helpers.mjs) — use that. Standalone fallback: paste into a read-only
// use_figma call with DRAFT_ID set. Returns { ok, errors, rows, board, states }
// (`states`: the states record's row count, null when the v2 has none — CONTRACT §3a).
const DRAFT_ID = '0:0';

const node = await figma.getNodeByIdAsync(DRAFT_ID);
const errors = [];
const parse = (n, key) => {
  try { return JSON.parse(n.getSharedPluginData('ds_loop', key)); }
  catch (e) { errors.push(`${key}: not JSON`); return null; }
};
const draft = parse(node, 'draft');
const mapping = parse(node, 'mapping');
if (!draft || !mapping) return { ok: false, errors };

if (draft.v !== 1) errors.push('draft.v is not 1');
if (mapping.v !== 1) errors.push('mapping.v is not 1');
// New from the base (CONTRACT §5): sourceNodeId and sourceName are "" — the node is its own
// source, named <Type>, and carries a `type` record.
const fresh = draft.sourceNodeId === '';
for (const k of ['sourceNodeId', 'sourceName', 'type', 'base', 'baseVersion', 'builtFrom', 'createdAt'])
  if (draft[k] === undefined || (draft[k] === '' && !(fresh && (k === 'sourceNodeId' || k === 'sourceName')))) errors.push(`draft.${k} missing`);
if (draft.look !== undefined && !['repo', 'designer', 'base'].includes(draft.look)) errors.push('draft.look');
if (fresh) {
  if (draft.sourceName !== '') errors.push('draft.sourceName must be "" when sourceNodeId is ""');
  if (/ · v2( draft)?$/.test(node.name)) errors.push(`name "${node.name}": a new component is named <Type>, not " · v2"`);
  const ty = (() => { try { return JSON.parse(node.getSharedPluginData('ds_loop', 'type')); } catch (e) { return null; } })();
  if (!ty || ty.v !== 1 || !ty.type) errors.push('type record missing on the new component');
} else {
  if (!(await figma.getNodeByIdAsync(draft.sourceNodeId))) errors.push('source node not found');
  // `· v2` is the name since 2026-11-21; `· v2 draft` still passes.
  if (!/ · v2( draft)?$/.test(node.name)) errors.push(`name "${node.name}" does not end with " · v2"`);
}

let board = null;
if (draft.boardNodeId) {
  const b = await figma.getNodeByIdAsync(draft.boardNodeId);
  if (!b) errors.push('board node not found');
  else {
    const bd = parse(b, 'board');
    if (bd && bd.v !== 1) errors.push('board.v is not 1');
    if (bd && bd.draftNodeId !== node.id) errors.push('board.draftNodeId does not point back');
    if (bd && bd.sourceNodeId !== draft.sourceNodeId) errors.push('board.sourceNodeId differs');
    board = b.name;
    // Every board text keeps a text style (a property set after
    // setTextStyleIdAsync detaches it).
    if ('findAll' in b) {
      // A line with a bold run has a mixed style id; it passes when every range has a style.
      const loose = b.findAll((n) => n.type === 'TEXT' && (!n.textStyleId ||
        (n.textStyleId === figma.mixed && n.getStyledTextSegments(['textStyleId']).some((s) => !s.textStyleId))));
      for (const t of loose.slice(0, 5)) errors.push(`board text "${t.characters.slice(0, 30)}" has no text style`);
      if (loose.length > 5) errors.push(`…and ${loose.length - 5} more board texts without a text style`);
    }
  }
}

const owner = node.type === 'COMPONENT_SET' || node.type === 'COMPONENT' ? node : null;
const variants = node.type === 'COMPONENT_SET' ? node.children : [node];
const props = owner
  ? Object.fromEntries(Object.entries(owner.componentPropertyDefinitions)
      .map(([k, d]) => [k.replace(/#[^#]*$/, ''), d]))
  : {};

// A layer path (from the variant root) must exist in every variant the optional
// `variants` scope matches ({ "<VARIANT property>": ["<value>", …] }) — mapping rows and
// states cells alike.
const layerErrors = (id, path, only) => {
  const out = [];
  const okShape = only === undefined || (typeof only === 'object' && only !== null && !Array.isArray(only));
  if (!okShape) return [`${id}: figma.variants is not an object`];
  if (only) for (const [p, vals] of Object.entries(only)) {
    const d = props[p];
    if (!d || d.type !== 'VARIANT') out.push(`${id}: figma.variants: no VARIANT property "${p}"`);
    else for (const val of vals || []) if (!(d.variantOptions || []).includes(val)) out.push(`${id}: figma.variants: "${val}" is not a value of ${p}`);
  }
  const scoped = only
    ? variants.filter((v) => Object.entries(only).every(([p, vals]) => (vals || []).includes((v.variantProperties || {})[p])))
    : variants;
  if (only && scoped.length === 0) out.push(`${id}: figma.variants matches no variant`);
  for (const v of scoped) {
    let cur = v;
    for (const seg of String(path).split('/'))
      cur = cur && 'children' in cur ? cur.children.find((c) => c.name === seg) : null;
    if (!cur) out.push(`${id}: "${path}" not found in ${v.name}`);
  }
  return out;
};

const ids = new Set();
for (const r of mapping.rows || []) {
  if (ids.has(r.id)) errors.push(`duplicate row id ${r.id}`);
  ids.add(r.id);
  if (!['part', 'prop', 'css'].includes(r.code?.kind)) errors.push(`${r.id}: code.kind`);
  if (r.code?.kind === 'prop' && !r.code.on) errors.push(`${r.id}: prop without "on"`);
  if (r.code?.kind !== 'css' && !r.code?.name) errors.push(`${r.id}: code.name`);
  if (!['base', 'extension', 'styling'].includes(r.source)) errors.push(`${r.id}: source "${r.source}"`);
  if (r.note !== undefined && typeof r.note !== 'string') errors.push(`${r.id}: note`);
  if (r.figma?.kind === 'layer') {
    errors.push(...layerErrors(r.id, r.figma.path, r.figma.variants));
  } else if (r.figma?.kind === 'property') {
    const d = props[r.figma.name];
    if (!d) errors.push(`${r.id}: no property "${r.figma.name}"`);
    else for (const val of r.figma.values || [])
      if (!(d.variantOptions || []).includes(val)) errors.push(`${r.id}: "${val}" is not a value of ${r.figma.name}`);
  } else errors.push(`${r.id}: figma.kind`);
}
// States record (CONTRACT §3a, optional): one row per state with where it exists.
let states = null;
const statesRaw = node.getSharedPluginData('ds_loop', 'states');
if (statesRaw) {
  const st = parse(node, 'states');
  if (st) {
    if (st.v !== 1) errors.push('states.v is not 1');
    if (!Array.isArray(st.rows)) errors.push('states.rows is not a list');
    if (st.codeFrom !== undefined && typeof st.codeFrom !== 'string') errors.push('states.codeFrom');
    const qs = new Set();
    for (const q of Array.isArray(st.questions) ? st.questions : []) {
      if (!q || !q.id) { errors.push('states question without id'); continue; }
      if (qs.has(q.id)) errors.push(`states: duplicate question id ${q.id}`);
      qs.add(q.id);
      if (!q.text || typeof q.text !== 'string') errors.push(`states ${q.id}: text`);
    }
    if (st.questions !== undefined && !Array.isArray(st.questions)) errors.push('states.questions is not a list');
    const sids = new Set();
    const STATUS = ['ok', 'gap', 'n/a'];
    const cell = (id, col, c, required) => {
      if (c === undefined) { if (required) errors.push(`states ${id}: ${col} missing`); return; }
      if (!c || !STATUS.includes(c.status)) { errors.push(`states ${id}: ${col}.status "${c && c.status}"`); return; }
      if (c.ref !== undefined && typeof c.ref !== 'string') errors.push(`states ${id}: ${col}.ref`);
      if (c.q !== undefined && !qs.has(c.q)) errors.push(`states ${id}: ${col}.q "${c.q}" is not a question`);
      if (col !== 'figma' || c.status !== 'ok') return;
      // Figma: ok names what draws it — a property (and its value), or a layer.
      if (c.property !== undefined) {
        const d = props[c.property];
        if (!d) errors.push(`states ${id}: no property "${c.property}"`);
        else if (d.type === 'VARIANT') {
          if (c.value === undefined) errors.push(`states ${id}: ${c.property} is a VARIANT — name the value`);
          else if (!(d.variantOptions || []).includes(c.value)) errors.push(`states ${id}: "${c.value}" is not a value of ${c.property}`);
        } else if (c.value !== undefined && d.type === 'BOOLEAN' && typeof c.value !== 'boolean') errors.push(`states ${id}: ${c.property} is a BOOLEAN — value true/false`);
      } else if (c.layer !== undefined) errors.push(...layerErrors(`states ${id}`, c.layer, c.variants));
      else errors.push(`states ${id}: figma ok without property or layer`);
    };
    const verified = st.verified;
    if (verified !== undefined) {
      if (!verified || !/^[0-9a-f]{7,40}$/.test(verified.commit || '')) errors.push('states.verified.commit is not a commit sha');
      if (!verified || Number.isNaN(Date.parse(verified.at))) errors.push('states.verified.at is not a date');
    }
    for (const r of Array.isArray(st.rows) ? st.rows : []) {
      const id = r && r.id;
      if (!id) { errors.push('states row without id'); continue; }
      if (sids.has(id)) errors.push(`states: duplicate row id ${id}`);
      sids.add(id);
      if (!r.state || typeof r.state !== 'string') errors.push(`states ${id}: state`);
      if (!['state', 'content', 'keyboard'].includes(r.kind)) errors.push(`states ${id}: kind "${r.kind}"`);
      // No invented states: every row says where it comes from, with the evidence.
      if (!['base', 'apg', 'figma', 'repo'].includes(r.source)) errors.push(`states ${id}: source "${r.source}"`);
      if (!r.ref || typeof r.ref !== 'string') errors.push(`states ${id}: ref (the evidence for the row) missing`);
      cell(id, 'figma', r.figma, true);
      // After a code run (verified) every row has its Code and Storybook cells.
      cell(id, 'code', r.code, verified !== undefined);
      cell(id, 'storybook', r.storybook, verified !== undefined);
    }
    for (const q of Array.isArray(st.questions) ? st.questions : [])
      for (const rid of q.rows || []) if (!sids.has(rid)) errors.push(`states ${q.id}: row "${rid}" not found`);
    states = sids.size;
  }
}

return { ok: errors.length === 0, errors, rows: ids.size, board, states };
