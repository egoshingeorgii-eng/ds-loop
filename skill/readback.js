// ds-loop read-back check (CONTRACT §3). Built into the helpers as H.readback(id)
// (tools/build-helpers.mjs) — use that. Standalone fallback: paste into a read-only
// use_figma call with DRAFT_ID set. Returns { ok, errors, rows, board }.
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
    // figma.variants (optional): only variants whose values match every listed property.
    const only = r.figma.variants;
    const okShape = only === undefined || (typeof only === 'object' && only !== null && !Array.isArray(only));
    if (!okShape) errors.push(`${r.id}: figma.variants is not an object`);
    else if (only) for (const [p, vals] of Object.entries(only)) {
      const d = props[p];
      if (!d || d.type !== 'VARIANT') errors.push(`${r.id}: figma.variants: no VARIANT property "${p}"`);
      else for (const val of vals || []) if (!(d.variantOptions || []).includes(val)) errors.push(`${r.id}: figma.variants: "${val}" is not a value of ${p}`);
    }
    const scoped = okShape && only
      ? variants.filter((v) => Object.entries(only).every(([p, vals]) => (vals || []).includes((v.variantProperties || {})[p])))
      : variants;
    if (okShape && only && scoped.length === 0) errors.push(`${r.id}: figma.variants matches no variant`);
    for (const v of scoped) {
      let cur = v;
      for (const seg of r.figma.path.split('/'))
        cur = cur && 'children' in cur ? cur.children.find((c) => c.name === seg) : null;
      if (!cur) errors.push(`${r.id}: "${r.figma.path}" not found in ${v.name}`);
    }
  } else if (r.figma?.kind === 'property') {
    const d = props[r.figma.name];
    if (!d) errors.push(`${r.id}: no property "${r.figma.name}"`);
    else for (const val of r.figma.values || [])
      if (!(d.variantOptions || []).includes(val)) errors.push(`${r.id}: "${val}" is not a value of ${r.figma.name}`);
  } else errors.push(`${r.id}: figma.kind`);
}
return { ok: errors.length === 0, errors, rows: ids.size, board };
