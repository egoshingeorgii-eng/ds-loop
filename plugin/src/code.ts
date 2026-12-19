import { fitsEntry, type Run } from './shared/run.ts';
import {
  evidenceLayers,
  mergeInspection,
  pastedInspection,
  readPassport,
  review,
  validInspection,
  validStates,
  type Decision,
  type Inspection,
  type States,
} from './shared/passport.ts';
// Figma main thread: reads the selection, reads/writes shared plugin data.
// No network and no UI here — the iframe (src/ui) does that; it stores the
// base-library cache through this thread (figma.clientStorage).
import {
  isComponentTypeRecord,
  isProjectProfile,
  Keys,
  NAMESPACE,
  parseStored,
  readRequestRecord,
  type ProjectProfile,
} from './shared/contract.ts';
import { auditedProduct } from './shared/rebuild.ts';
import { withMarks } from './shared/integrations.ts';
import {
  findDraft,
  readBoardRecord,
  readDraftRecord,
  type BoardCandidate,
  type DraftCandidate,
} from './shared/draft.ts';
import { layoutRules, type LayoutNode } from './shared/layout.ts';
import type { FileInfo, MainToUi, PickedNode, SelectionInfo, UiToMain } from './shared/messages.ts';
import type { PropertySummary, V2Summary } from './shared/prompt.ts';

figma.showUI(__html__, { themeColors: true, width: 340, height: 560 });

const post = (msg: MainToUi) => figma.ui.postMessage(msg);

function readProfile(): ProjectProfile | undefined {
  const value = parseStored(figma.root.getSharedPluginData(NAMESPACE, Keys.profile));
  return isProjectProfile(value) ? value : undefined;
}

/** Component set (or standalone component) that the node belongs to. */
async function owningComponent(
  node: SceneNode
): Promise<ComponentSetNode | ComponentNode | undefined> {
  if (node.type === 'COMPONENT_SET') return node;
  if (node.type === 'COMPONENT') {
    return node.parent?.type === 'COMPONENT_SET' ? node.parent : node;
  }
  if (node.type === 'INSTANCE') {
    const main = await node.getMainComponentAsync();
    if (main === null) return undefined;
    return main.parent?.type === 'COMPONENT_SET' ? main.parent : main;
  }
  // A layer inside a component: walk up.
  let parent = node.parent;
  while (parent !== null && parent.type !== 'PAGE' && parent.type !== 'DOCUMENT') {
    if (parent.type === 'COMPONENT_SET') return parent;
    if (parent.type === 'COMPONENT') {
      return parent.parent?.type === 'COMPONENT_SET' ? parent.parent : parent;
    }
    parent = parent.parent;
  }
  return undefined;
}

type Anchor = ComponentSetNode | ComponentNode;

function passportInfo(n: Anchor) {
  const raw = n.getSharedPluginData(NAMESPACE, Keys.passport);
  const passport = readPassport(raw);
  const file = fileInfo().fileKey;
  if (raw && (!passport || passport.inspection.nodeId !== n.id || passport.inspection.fileKey !== file)) {
    return {
      passportError: 'Passport belongs to another component or is invalid. Check the file link and stored data.',
    };
  }
  const incoming = n.getSharedPluginData(NAMESPACE, Keys.inspection);
  const i = parseStored(incoming) as Inspection;
  if (
    incoming &&
    (!validInspection(i) ||
      i.fileKey !== file ||
      i.nodeId !== n.id ||
      i.basedOn !== (passport?.revision ?? '') ||
      (!passport && i.mode !== 'audit'))
  ) {
    return { passport, invalidInspection: true, passportError: 'Invalid or stale agent result. Request a fresh audit.' };
  }
  return { passport, pendingAt: i?.at };
}

async function savePassport(msg: Extract<UiToMain, { type: 'save-passport' }>) {
  const n = await figma.getNodeByIdAsync(msg.nodeId);
  if (
    !n ||
    (n.type !== 'COMPONENT' && n.type !== 'COMPONENT_SET') ||
    n.remote ||
    lastSelection.kind !== 'component' ||
    lastSelection.nodeId !== n.id
  )
    throw Error('Select the original local component.');
  const info = passportInfo(n);
  const { passport, pendingAt, passportError, invalidInspection } = info;
  // A validated manual result can replace a rejected inspection, never an invalid passport.
  const replacingInvalid = invalidInspection && msg.pasted !== undefined;
  if ((passportError && !replacingInvalid) || (passport?.revision ?? '') !== msg.revision || pendingAt !== msg.importAt)
    throw Error(passportError || 'Results changed. Refresh before saving.');
  persistPassport(n, info, msg.decisions, msg.pasted);
}

function persistPassport(n: Anchor, info: ReturnType<typeof passportInfo>, decisions: Decision[], pasted?: string) {
  const { passport, pendingAt, invalidInspection } = info;
  const replacingInvalid = invalidInspection && pasted !== undefined;
  const revision = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  if (pendingAt && pasted !== undefined) throw Error('A result is already waiting. Refresh first.');
  const incoming = pasted !== undefined
    ? pastedInspection(pasted, fileInfo().fileKey ?? '', n.id, passport?.revision ?? '')
    : pendingAt ? parseStored(n.getSharedPluginData(NAMESPACE, Keys.inspection)) as Inspection : undefined;
  const next = incoming
    ? mergeInspection(passport, incoming, revision)
    : review(passport!, decisions, revision);
  const data = JSON.stringify(next);
  if (!fitsEntry(Keys.passport, data)) throw Error('Passport exceeds 100 kB. Ask for a more compact inspection.');
  n.setSharedPluginData(NAMESPACE, Keys.passport, data);
  if (n.getSharedPluginData(NAMESPACE, Keys.passport) !== data) throw Error('Could not confirm the saved passport.');
  if (pendingAt || replacingInvalid) n.setSharedPluginData(NAMESPACE, Keys.inspection, '');
}

const editing = new Set<string>();
function importPending(n: Anchor) {
  const info = passportInfo(n);
  if (!info.pendingAt || n.remote || editing.has(n.id)) return info;
  try {
    persistPassport(n, info, []);
    return { ...passportInfo(n), imported: true };
  } catch (err) {
    return { ...info, passportError: String(err) };
  }
}

// A slower lookup from a previous click must not replace a newer request.
let publishSeq = 0;
async function saveRun(run: Run) {
  const ticket = ++publishSeq;
  const seq = selectionSeq;
  const n = await figma.getNodeByIdAsync(run.nodeId).catch(() => null);
  if (ticket !== publishSeq) return;
  const sel = lastSelection;
  const stale = () => post({ type: 'run-result', id: run.id, error: 'Selection or results changed. Refresh and copy again.' });
  if (seq !== selectionSeq || !n || run.fileKey !== fileInfo().fileKey || run.v !== 1 ||
      !run.prompt.startsWith('[ds-loop v1 · ' + run.kind + ']\n')) return stale();
  if (n.type === 'COMPONENT' || n.type === 'COMPONENT_SET') {
    if (n.remote || sel.kind !== 'component' ||
        (run.kind === 'code' ? sel.draftOf?.nodeId ?? sel.nodeId : sel.nodeId) !== n.id) return stale();
    const info = passportInfo(n);
    if ((info.passport?.revision ?? '') !== run.revision || info.pendingAt ||
        (info.passportError && !(info.invalidInspection && run.kind === 'audit'))) return stale();
  } else if (run.kind !== 'plan' || run.revision !== '' ||
      !(n.id === figma.currentPage.id || (sel.kind === 'place' && n.id === sel.nodeId))) return stale();

  const previous = parseStored(n.getSharedPluginData(NAMESPACE, Keys.run)) as { v?: number } | undefined;
  if (previous?.v && previous.v > 1) {
    post({ type: 'run-result', id: run.id, error: 'Update DS Loop to use this newer request.' });
    return;
  }
  const data = JSON.stringify(run);
  try {
    if (!fitsEntry(Keys.run, data)) throw Error('Request exceeds 100 kB.');
    n.setSharedPluginData(NAMESPACE, Keys.run, data);
    if (n.getSharedPluginData(NAMESPACE, Keys.run) !== data) throw Error('Could not confirm the request.');
    post({ type: 'run-result', id: run.id });
  } catch (err) {
    post({ type: 'run-result', id: run.id, fallback: true, error: String(err) });
  }
}

// Keep the review anchored while the designer inspects another layer.
let evidence: {anchor: Anchor; nodeId:string; page:{id:string;name:string}} | undefined;
let navigating=false;
async function describeSelection(seq: number): Promise<SelectionInfo> {
  const selected=figma.currentPage.selection;
  if(evidence && (selected.length!==1 || selected[0]?.id!==evidence.nodeId || evidence.anchor.removed)) evidence=undefined;
  const selection=evidence ? [evidence.anchor] : selected;
  const page = { id: figma.currentPage.id, name: figma.currentPage.name };
  if (selection.length === 0) return { kind: 'none', page };

  // A section, or an empty frame outside any component: where a new one goes.
  const [first] = selection;
  if (selection.length === 1 && first !== undefined && (await owningComponent(first)) === undefined) {
    if (first.type === 'SECTION' || (first.type === 'FRAME' && first.children.length === 0)) {
      if (readBoardRecord(first.getSharedPluginData(NAMESPACE, Keys.board)) === undefined) {
        return { kind: 'place', nodeId: first.id, name: first.name, nodeType: first.type, page };
      }
    }
  }

  // A plan board (or a layer inside it).
  if (selection.length === 1 && selection[0] !== undefined) {
    const board = await boardAround(selection[0]);
    if (board !== undefined) return board;
  }

  const owners = new Map<string, ComponentSetNode | ComponentNode>();
  for (const node of selection) {
    const owner = await owningComponent(node);
    if (owner !== undefined) owners.set(owner.id, owner);
  }
  const [only] = owners.values();
  if (owners.size !== 1 || only === undefined) {
    return { kind: 'not-component', count: selection.length, page };
  }

  const legacy = parseStored(only.getSharedPluginData(NAMESPACE, Keys.states)) as States;
  const stored = parseStored(only.getSharedPluginData(NAMESPACE, Keys.type));
  const request = readRequestRecord(parseStored(only.getSharedPluginData(NAMESPACE, Keys.request)));
  const draft = readDraftRecord(only.getSharedPluginData(NAMESPACE, Keys.draft));
  const draftSource = draft && draft.sourceNodeId !== '' && draft.sourceNodeId !== only.id ? draft : undefined;
  const sourceNode = draftSource ? await figma.getNodeByIdAsync(draftSource.sourceNodeId) : null;
  const sourceInfo = sourceNode && (sourceNode.type === 'COMPONENT' || sourceNode.type === 'COMPONENT_SET')
    ? passportInfo(sourceNode) : undefined;
  const sourceRequest = sourceNode ? readRequestRecord(parseStored(sourceNode.getSharedPluginData(NAMESPACE, Keys.request))) : undefined;
  return {
    kind: 'component',
    nodeId: only.id,
    ...(seq === selectionSeq ? importPending(only) : passportInfo(only)),
    remote: !!only.remote,
    legacyStates: validStates(legacy) ? legacy : undefined,
    name: only.name,
    evidenceNode:evidence?.nodeId,
    pageName: evidence?.page.name ?? figma.currentPage.name,
    pageId: evidence?.page.id ?? figma.currentPage.id,
    shape: only.type === 'COMPONENT_SET' ? 'set' : 'single',
    variantCount: only.type === 'COMPONENT_SET' ? only.children.length : 1,
    properties: propertiesOf(only),
    stored: isComponentTypeRecord(stored) ? stored : undefined,
    request,
    // A component built new from the base (sourceNodeId "") is the designer's own from now on.
    // A v2 record on the component itself (sourceNodeId = its own id) is not a v2: findDraft reports "same".
    draftOf: draftSource
      ? { revision: sourceInfo?.passport?.revision, product: auditedProduct(sourceInfo?.passport),
          unavailable: !sourceInfo || !!sourceInfo.passportError || !!sourceInfo.pendingAt,
          nodeId: draftSource.sourceNodeId, name: draftSource.sourceName || 'the component', request: sourceRequest }
      : undefined,
  };
}

/** The plan board the node is (or sits in), as a selection. */
async function boardAround(node: SceneNode): Promise<SelectionInfo | undefined> {
  let n: BaseNode | null = node;
  while (n !== null && n.type !== 'PAGE' && n.type !== 'DOCUMENT') {
    const board = readBoardRecord(n.getSharedPluginData(NAMESPACE, Keys.board));
    if (board !== undefined) {
      const v2 = await figma.getNodeByIdAsync(board.draftNodeId);
      const draft = readDraftRecord(v2?.getSharedPluginData(NAMESPACE, Keys.draft) ?? '');
      const sourceNodeId = board.sourceNodeId || draft?.sourceNodeId || '';
      const source = sourceNodeId === '' ? null : await figma.getNodeByIdAsync(sourceNodeId);
      const sourceName = draft?.sourceName || source?.name || v2?.name || 'the component';
      return { kind: 'board', nodeId: n.id, name: n.name, sourceNodeId: sourceNodeId || (draft ? board.draftNodeId : ''), sourceName };
    }
    n = n.parent;
  }
  return undefined;
}

const PROPERTY_KINDS = {
  VARIANT: 'variant',
  TEXT: 'text',
  BOOLEAN: 'boolean',
  INSTANCE_SWAP: 'instance',
} as const;

/** Component properties as the designer sees them (`Text#1:0` → `Text`). */
function propertiesOf(node: ComponentSetNode | ComponentNode): PropertySummary[] {
  let defs: ComponentPropertyDefinitions;
  try {
    defs = node.componentPropertyDefinitions;
  } catch {
    return []; // a set with errors throws here
  }
  return Object.entries(defs)
    .filter(([, d]) => d.type in PROPERTY_KINDS)
    .map(([key, d]) => ({
      name: key.replace(/#[^#]*$/, ''),
      kind: PROPERTY_KINDS[d.type as keyof typeof PROPERTY_KINDS],
      values: d.type === 'VARIANT' ? [...(d.variantOptions ?? [])] : [],
    }));
}

// ---------- the v2 draft (CONTRACT §3) ----------

/** Every node on the current page that carries a `ds_loop` draft record. */
function draftCandidates(): DraftCandidate[] {
  return figma.currentPage
    .findAllWithCriteria({ sharedPluginData: { namespace: NAMESPACE, keys: [Keys.draft] } })
    .map((n) => ({
      nodeId: n.id,
      name: n.name,
      draft: n.getSharedPluginData(NAMESPACE, Keys.draft),
      mapping: n.getSharedPluginData(NAMESPACE, Keys.mapping),
    }));
}

/**
 * Possible plan boards: every node on the page with `board` data, plus the
 * nodes the drafts' `boardNodeId` name, when they still exist.
 */
async function boardCandidates(drafts: readonly DraftCandidate[]): Promise<BoardCandidate[]> {
  const out = new Map<string, BoardCandidate>();
  for (const n of figma.currentPage.findAllWithCriteria({ sharedPluginData: { namespace: NAMESPACE, keys: [Keys.board] } })) {
    out.set(n.id, { nodeId: n.id, name: n.name, board: n.getSharedPluginData(NAMESPACE, Keys.board) });
  }
  for (const d of drafts) {
    const id = readDraftRecord(d.draft)?.boardNodeId;
    if (typeof id !== 'string' || out.has(id)) continue;
    const node = await figma.getNodeByIdAsync(id);
    if (node !== null && node.type !== 'PAGE' && node.type !== 'DOCUMENT') {
      out.set(id, { nodeId: id, name: node.name, board: node.getSharedPluginData(NAMESPACE, Keys.board) });
    }
  }
  return [...out.values()];
}

/** The v2 of the selected component — or, when a v2 or its board is selected, of its source. */
async function sendDraft(selection: SelectionInfo) {
  const sourceNodeId =
    selection.kind === 'component'
      ? (selection.draftOf?.nodeId ?? selection.nodeId)
      : selection.kind === 'board'
        ? selection.sourceNodeId
        : '';
  if (sourceNodeId === '') return;
  const drafts = draftCandidates();
  const lookup = findDraft(sourceNodeId, drafts, await boardCandidates(drafts));
  const layout = lookup.kind === 'found' ? await layoutOf(lookup.nodeId) : [];
  const v2Summary = lookup.kind === 'found' ? await summaryOf(lookup.nodeId) : undefined;
  const legacy = lookup.kind === 'found' ? await figma.getNodeByIdAsync(lookup.nodeId) : undefined;
  const states = parseStored(legacy?.getSharedPluginData(NAMESPACE, Keys.states) ?? '') as States;
  if (selection !== lastSelection) return;
  post({
    type: 'draft',
    sourceNodeId,
    lookup,
    layout,
    v2Summary,
    legacyStates: validStates(states) ? states : undefined,
  });
}

/** Shape, variant count and properties of the v2, as for the designer's component. */
async function summaryOf(v2NodeId: string): Promise<V2Summary | undefined> {
  const v2 = await figma.getNodeByIdAsync(v2NodeId);
  if (v2 === null || (v2.type !== 'COMPONENT_SET' && v2.type !== 'COMPONENT')) return undefined;
  return {
    shape: v2.type === 'COMPONENT_SET' ? 'set' : 'single',
    variantCount: v2.type === 'COMPONENT_SET' ? v2.children.length : 1,
    properties: propertiesOf(v2),
  };
}

// ---------- layout rules for the code prompt ----------

const LAYOUT_FIELDS = [
  'width', 'height', 'layoutMode', 'layoutWrap', 'layoutSizingHorizontal', 'layoutSizingVertical',
  'layoutPositioning', 'itemSpacing', 'counterAxisSpacing', 'paddingTop', 'paddingRight', 'paddingBottom',
  'paddingLeft', 'primaryAxisAlignItems', 'counterAxisAlignItems', 'minWidth', 'maxWidth', 'minHeight',
  'maxHeight', 'textAutoResize', 'textTruncation', 'maxLines',
] as const;

/** A plain copy of the fields layout.ts reads; a getter that throws (mixed values) is left out. */
function snapshot(node: SceneNode, depth = 0): LayoutNode {
  const out: Record<string, unknown> = { type: node.type, name: node.name, visible: node.visible };
  const src = node as unknown as Record<string, unknown>;
  for (const f of LAYOUT_FIELDS) {
    try {
      const v = src[f];
      if (typeof v === 'string' || typeof v === 'number' || v === null) out[f] = v;
    } catch {
      /* not this node's field */
    }
  }
  // Instances are not entered (layout.ts); 12 levels is deeper than any real component.
  if ('children' in node && node.type !== 'INSTANCE' && depth < 12) {
    out.children = node.children.map((c) => snapshot(c, depth + 1));
  }
  return out as unknown as LayoutNode;
}

async function layoutOf(v2NodeId: string): Promise<string[]> {
  const v2 = await figma.getNodeByIdAsync(v2NodeId);
  if (v2 === null) return [];
  try {
    if (v2.type === 'COMPONENT_SET') {
      const variants = v2.children.filter((c): c is ComponentNode => c.type === 'COMPONENT');
      let def: ComponentNode | undefined;
      try {
        def = v2.defaultVariant;
      } catch {
        def = undefined; // a set with errors throws
      }
      const defaultIndex = Math.max(0, variants.findIndex((v) => v.id === def?.id));
      return layoutRules({ shape: 'set', variants: variants.map((v) => snapshot(v)), defaultIndex });
    }
    if (v2.type === 'COMPONENT' || v2.type === 'FRAME') {
      return layoutRules({ shape: 'single', variants: [snapshot(v2)], defaultIndex: 0 });
    }
  } catch {
    return [];
  }
  return [];
}

// ---------- picking references ----------

/** Set while the designer picks references: the component they are for. */
let picking: string | undefined;

function sendPicked() {
  const nodes: PickedNode[] = figma.currentPage.selection
    .filter((n) => n.id !== picking)
    .map((n) => ({ nodeId: n.id, name: n.name, nodeType: n.type }));
  post({ type: 'pick-selection', nodes });
}

// ---------- the file's link ----------

const FILE_KEY = 'fileKey'; // private plugin data on figma.root (plugin-only, not in the contract)

function fileInfo(): FileInfo {
  // figma.fileKey needs "enablePrivatePluginApi" (private / development plugins).
  if (typeof figma.fileKey === 'string' && figma.fileKey !== '') return { fileKey: figma.fileKey, how: 'api' };
  const pasted = figma.root.getPluginData(FILE_KEY);
  return pasted ? { fileKey: pasted, how: 'pasted' } : { fileKey: undefined, how: 'missing' };
}

let selectionSeq = 0;
let lastSelection: SelectionInfo = { kind: 'none' };
async function sendSelection() {
  if (navigating) return;
  if (picking !== undefined) {
    sendPicked();
    return;
  }
  const seq = ++selectionSeq;
  const selection = await describeSelection(seq);
  if (seq !== selectionSeq) return;
  lastSelection = selection;
  sendProfileIfChanged();
  post({ type: 'selection', selection });
  await sendDraft(selection);
}

/** The profile as last sent to the UI; the agent may rewrite it (CONTRACT §1). */
let sentProfile = '';
function sendProfileIfChanged() {
  const raw = figma.root.getSharedPluginData(NAMESPACE, Keys.profile);
  if (raw === sentProfile) return;
  sentProfile = raw;
  post({ type: 'profile', profile: readProfile() });
}

figma.on('selectionchange', () => void sendSelection());

const resultKeys = new Set<string>([Keys.inspection, Keys.run, Keys.passport, Keys.draft, Keys.board]);
let draftTimer: ReturnType<typeof setTimeout> | undefined;
function onNodeChange(changes: readonly NodeChange[]) {
  const sel = lastSelection;
  if (!changes.length || (sel.kind !== 'component' && sel.kind !== 'board')) return;
  const watched = new Set(figma.currentPage.selection.map(n => n.id));
  watched.add(sel.nodeId);
  const anchor = sel.kind === 'board' ? sel.sourceNodeId : sel.draftOf?.nodeId;
  if (anchor) watched.add(anchor);
  const refresh = changes.some(change => {
    if (watched.has(change.id)) return true;
    // Figma reports pluginData, without the namespace or individual key.
    if (change.type === 'DELETE' || change.node.removed ||
        (change.type === 'PROPERTY_CHANGE' && !change.properties.includes('pluginData'))) return false;
    return change.node.getSharedPluginDataKeys(NAMESPACE).some(key => resultKeys.has(key));
  });
  if (draftTimer !== undefined) clearTimeout(draftTimer);
  if (refresh) {
    draftTimer = undefined;
    void sendSelection();
    return;
  }
  // Keep coalescing unrelated edits for the layout and draft scan only.
  draftTimer = setTimeout(() => {
    draftTimer = undefined;
    if (lastSelection === sel && !picking && !navigating) void sendDraft(sel);
  }, 700);
}

// Dynamic-page manifests require loadAllPagesAsync before documentchange.
// Keep the page listener active until registration succeeds, including offline.
let watchedPage: PageNode | undefined = figma.currentPage;
const pageChanges = (event: NodeChangeEvent) => onNodeChange(event.nodeChanges);
watchedPage.on('nodechange', pageChanges);
figma.on('currentpagechange', () => {
  if (watchedPage) {
    watchedPage.off('nodechange', pageChanges);
    watchedPage = figma.currentPage;
    watchedPage.on('nodechange', pageChanges);
  }
  void sendSelection();
});
void figma.loadAllPagesAsync().then(() => {
  figma.on('documentchange', event => {
    onNodeChange(event.documentChanges.filter((c): c is NodeChange =>
      c.type === 'CREATE' || c.type === 'DELETE' || c.type === 'PROPERTY_CHANGE'));
  });
  watchedPage?.off('nodechange', pageChanges);
  watchedPage = undefined;
}).catch(() => { /* Continue watching the current page. */ });

/** Go to the node's page, select it and zoom to it. */
async function showNode(node: SceneNode) {
  let page: BaseNode | null = node.parent;
  while (page !== null && page.type !== 'PAGE') page = page.parent;
  if (page !== null && page.type === 'PAGE' && page.id !== figma.currentPage.id) {
    await figma.setCurrentPageAsync(page);
  }
  figma.currentPage.selection = [node];
  figma.viewport.scrollAndZoomIntoView([node]);
}

let comparisonSeq = 0;
figma.ui.onmessage = async (msg: UiToMain) => {
  switch (msg.type) {
    case 'protect-review':
      if (msg.dirty) editing.add(msg.nodeId);
      else editing.delete(msg.nodeId);
      return;
    case 'save-run':
      await saveRun(msg.run);
      return;
    case 'save-passport': {
      try {
        await savePassport(msg);
        await sendSelection();
        post({ type: 'passport-result', nodeId: msg.nodeId });
      } catch (err) {
        post({ type: 'passport-result', nodeId: msg.nodeId, error: String(err) });
      }
      return;
    }
    case 'ready': {
      let seq = ++selectionSeq;
      let selection = await describeSelection(seq);
      while (seq !== selectionSeq) {
        seq = selectionSeq;
        selection = await describeSelection(seq);
      }
      lastSelection = selection;
      sentProfile = figma.root.getSharedPluginData(NAMESPACE, Keys.profile);
      post({ type: 'init', profile: readProfile(), selection, fileName: figma.root.name, file: fileInfo() });
      await sendDraft(selection);
      return;
    }
    case 'pick-start':
      picking = msg.subjectNodeId;
      sendPicked();
      return;
    case 'pick-end': {
      picking = undefined;
      const node = await figma.getNodeByIdAsync(msg.subjectNodeId);
      if (node !== null && (node.type === 'COMPONENT_SET' || node.type === 'COMPONENT')) {
        await showNode(node);
      }
      await sendSelection();
      return;
    }
    case 'save-request': {
      const node = await figma.getNodeByIdAsync(msg.nodeId);
      if (node !== null && (node.type === 'COMPONENT_SET' || node.type === 'COMPONENT')) {
        try {
          node.setSharedPluginData(NAMESPACE, Keys.request, JSON.stringify(msg.record));
        } catch {
          figma.notify('Could not save the brief in Figma.', { error: true });
        }
      }
      return;
    }
    case 'compare': {
      const seq = ++comparisonSeq;
      const sel = lastSelection;
      if (sel.kind !== 'component' || (sel.draftOf?.nodeId ?? sel.nodeId) !== msg.source) return;
      const [a,b] = await Promise.all([figma.getNodeByIdAsync(msg.source),figma.getNodeByIdAsync(msg.draft)]);
      const component = (n: BaseNode | null): n is Anchor => n?.type === 'COMPONENT_SET' || n?.type === 'COMPONENT';
      if (!component(a) || !component(b) || a === b ||
          readDraftRecord(b.getSharedPluginData(NAMESPACE, Keys.draft))?.sourceNodeId !== a.id) {
        figma.notify('Select the original again to refresh the comparison.');
        return;
      }
      const variants = (node: Anchor) => new Map<string, SceneNode>(node.type === 'COMPONENT_SET'
        ? node.children.filter(n=>n.type === 'COMPONENT').map(n=>[n.name,n])
        : [['Single component',node]]);
      const left = variants(a), right = variants(b);
      const names = [...new Set([...left.keys(), ...right.keys()])];
      const index = names[msg.index] === undefined ? 0 : msg.index;
      const name = names[index] ?? '';
      const preview = async (node?: SceneNode) => {
        if (!node) return;
        const info = { id: node.id, size: Math.round(node.width) + ' × ' + Math.round(node.height) };
        try {
          const scale = Math.min(2, 640 / Math.max(node.width,node.height,1));
          const bytes = await node.exportAsync({format:'PNG', constraint:{type:'SCALE',value:scale}});
          return {...info, png:figma.base64Encode(bytes)};
        } catch { return info; }
      };
      const [before,after] = await Promise.all([preview(left.get(name)),preview(right.get(name))]);
      if (seq !== comparisonSeq) return;
      post({type:'comparison',source:a.id,draft:b.id,names,index,before,after});
      return;
    }
    case 'refresh':
      await sendSelection();
      return;
    case 'focus-evidence': {
      if (navigating || lastSelection.kind!=='component' || lastSelection.nodeId!==msg.anchor) return;
      const source=lastSelection;
      const row=source.passport?.inspection.rows.find(r=>r.id===msg.finding);
      if(!row || !evidenceLayers(row).some(l=>l.nodeId===msg.nodeId && (!l.fileKey || l.fileKey===fileInfo().fileKey))) return;
      const anchor=await figma.getNodeByIdAsync(msg.anchor);
      const target=await figma.getNodeByIdAsync(msg.nodeId);
      if(!anchor || (anchor.type!=='COMPONENT_SET' && anchor.type!=='COMPONENT') ||
        !target || target.type==='DOCUMENT' || target.type==='PAGE' || ('remote' in target && target.remote)) {
        figma.notify('Layer unavailable. Run the audit again to update this link.');
        return;
      }
      if(!row.layers && msg.nodeId!==row.scope){
        let parent:BaseNode|null=target;
        const targets=source.passport!.inspection.targets.map(t=>t.nodeId);
        while(parent && !targets.includes(parent.id)) parent=parent.parent;
        if(!parent) { figma.notify('Could not verify this layer. Run the audit again.'); return; }
      }
      navigating=true;
      selectionSeq++;
      try {
        evidence={anchor,nodeId:target.id,page:{id:source.pageId ?? figma.currentPage.id,name:source.pageName}};
        await showNode(target);
        if(figma.currentPage.selection[0]?.id!==target.id) throw Error();
      } catch {
        evidence=undefined;
        figma.notify('Figma could not select this layer.');
      } finally {
        navigating=false;
        await sendSelection();
      }
      return;
    }
    case 'show-node': {
      evidence=undefined;
      const node = await figma.getNodeByIdAsync(msg.nodeId);
      if (node === null || node.type === 'PAGE' || node.type === 'DOCUMENT') {
        figma.notify('That layer is gone — it may have been deleted.');
        return;
      }
      await showNode(node);
      return;
    }
    case 'save-file-key':
      figma.root.setPluginData(FILE_KEY, msg.fileKey);
      post({ type: 'file', file: fileInfo() });
      return;
    case 'save-profile': {
      // Read it back, so the UI shows what is really stored, not what it sent.
      const sent = JSON.stringify(msg.profile);
      try {
        figma.root.setSharedPluginData(NAMESPACE, Keys.profile, sent);
      } catch (e) {
        post({ type: 'profile-error', message: `Couldn’t save: ${e instanceof Error ? e.message : String(e)}` });
        return;
      }
      const stored = readProfile();
      if (stored === undefined || figma.root.getSharedPluginData(NAMESPACE, Keys.profile) !== sent) {
        post({ type: 'profile-error', message: 'Saved, but reading it back gave something else. Try Save again.' });
        return;
      }
      sentProfile = sent;
      post({ type: 'profile-saved', profile: stored });
      return;
    }
    case 'save-integrations': {
      // Only the marks change; the rest of the profile stays as stored now.
      const current = readProfile();
      if (current === undefined) return;
      const sent = JSON.stringify(withMarks(current, msg.integrations));
      try {
        figma.root.setSharedPluginData(NAMESPACE, Keys.profile, sent);
      } catch (e) {
        figma.notify(`Couldn’t save: ${e instanceof Error ? e.message : String(e)}`, { error: true });
      }
      // What is stored now, saved or not: the checkboxes show the truth.
      sentProfile = figma.root.getSharedPluginData(NAMESPACE, Keys.profile);
      post({ type: 'profile', profile: readProfile() });
      return;
    }
    case 'save-type': {
      const node = await figma.getNodeByIdAsync(msg.nodeId);
      if (node !== null && (node.type === 'COMPONENT_SET' || node.type === 'COMPONENT')) {
        node.setSharedPluginData(NAMESPACE, Keys.type, JSON.stringify(msg.record));
      }
      await sendSelection();
      return;
    }
    case 'notify':
      figma.notify(msg.message);
      return;
    case 'cache-get': {
      let value: unknown;
      try {
        value = await figma.clientStorage.getAsync(msg.key);
      } catch {
        value = undefined;
      }
      post({ type: 'cache-value', id: msg.id, value });
      return;
    }
    case 'cache-set':
      // Best effort: a full storage only means the next read fetches again.
      await figma.clientStorage.setAsync(msg.key, msg.value).catch(() => undefined);
      return;
  }
};
