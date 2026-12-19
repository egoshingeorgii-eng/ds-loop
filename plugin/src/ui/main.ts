import { shortPrompt, type Run, type RunKind } from '../shared/run.ts';
import { auditedProduct, rebuildType, outputName, type RebuildMode } from '../shared/rebuild.ts';
import { dirty, icon, editorFor, renderPassport, type Editor } from './passport.ts';
import { ReplyError, prepareSyncPrompt, planContext, conversionPrompt, pastedInspection, passportPrompt, report, review } from '../shared/passport.ts';
// Plugin UI (iframe). Plain DOM, no framework: "setup" (what the product is
// built on), "home" (selection → type → "What I want" + references → Copy plan
// prompt; the v2 and its plan board once the agent built them, or New
// component tiles) and "picking" (adding references from the canvas).
import {
  BASE_LABELS,
  buildRequest,
  CONTRACT_VERSION,
  integrationsOf,
  lookOf,
  targetOf,
  type BaseId,
  type DecidedHow,
  type ProjectProfile,
  type Reference,
  type RequestLook,
  type RequestTarget,
  type RequestRecord,
  type TypeHow,
} from '../shared/contract.ts';
import { detectBase, toRawGithubUrl, type Detection } from '../shared/detectBase.ts';
import {
  COMPONENT_TYPES,
  guessType,
  resolveTypedType,
  type KnownType,
} from '../shared/guessType.ts';
import type { FileInfo, MainToUi, PickedNode, SelectionInfo, UiToMain } from '../shared/messages.ts';
import { findDraft, type DraftLookup, type RowLine } from '../shared/draft.ts';
import { buildCodePrompt, buildNewPlanPrompt, buildPlanPrompt, nodeUrl, parseFileKey, type V2Summary } from '../shared/prompt.ts';
import type { BaseSpec, PartSpec, PropSpec, ReadBaseError, WrapperPart } from '../shared/baseSpec.ts';
import { readBase, type Cache, type FetchText } from '../shared/readBase.ts';
import { buildProfile, componentsFolderFrom, componentsPathOf, detectionSummary } from '../shared/profile.ts';
import { bridgeReminder, INTEGRATION_OPTIONS, integrationsStatus, setMark, type IntegrationKey } from '../shared/integrations.ts';

/** The components field's placeholder: the folder a package.json link gives, else an example. */
function componentsHint(source: string): string {
  const folder = componentsFolderFrom(source);
  return folder === '' ? 'e.g. packages/ui' : `${folder} (from the link)`;
}
import { GLYPHS } from './glyphs.ts';

// ---------- state ----------

interface SetupState {
  choice: BaseId | undefined;
  otherText: string;
  componentsPath: string;
  githubUrl: string;
  detection: (Detection & { how: DecidedHow; source: string }) | undefined;
  error: string;
  /** A package.json or link was tried and could not be read: Save waits for a pick by hand. */
  readFailed: boolean;
  loading: boolean;
}

/** The base library read for the current type. Step 3 builds its prompt from `spec`. */
type BaseState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading'; readonly key: string; readonly type: string }
  | { readonly status: 'ready'; readonly key: string; readonly spec: BaseSpec }
  | { readonly status: 'error'; readonly key: string; readonly type: string; readonly error: ReadBaseError };

type PromptKind = 'plan' | 'code';

/** "What I want", references and whose look wins, as being written for one component. */
interface DraftRequest {
  text: string;
  references: Reference[];
  look: RequestLook;
  target: RequestTarget;
}

interface State {
  ready: boolean;
  profile: ProjectProfile | undefined;
  selection: SelectionInfo;
  view: 'setup' | 'home';
  setup: SetupState;
  newType: string | undefined;
  /** Type being changed on the selected component. */
  editingType: boolean;
  base: BaseState;
  file: FileInfo;
  /** The draft lookup for one source component (main thread sends it after each selection). */
  draft:
    | {
        readonly sourceNodeId: string;
        readonly lookup: DraftLookup;
        readonly layout: readonly string[];
        readonly v2Summary: V2Summary | undefined;
        readonly legacyStates?: ComponentSel['legacyStates'];
      }
    | undefined;
  /** Last "Copy … prompt": which one, the text, and whether copying worked. */
  copied: { readonly kind: PromptKind; readonly forNode: string; readonly text: string; readonly prompt: string; readonly ok: boolean } | undefined;
  /** Pasted link that did not parse. */
  fileLinkError: string;
  /** "What I want" + references being written, per designer's component (seeded from its stored `request`). */
  requests: Map<string, DraftRequest>;
  /** Picking references on the canvas for one component. */
  picking: { readonly subjectNodeId: string; readonly subjectName: string; nodes: readonly PickedNode[] } | undefined;
  /**
   * Text typed into short fields (type, new type, file link). Kept here so a
   * re-render — the base finishing its read, a reply from the main thread —
   * doesn't wipe what is being typed and leave Set with an empty field.
   */
  fields: Record<string, string>;
  /** "Saved · read from package.json · …" after Save, until the next selection or Change. */
  notice: string | undefined;
  /** New component tiles: all types, not only the first row of common ones. */
  showAllTypes: boolean;
}

const emptySetup = (profile?: ProjectProfile): SetupState => ({
  choice: profile?.base,
  otherText: profile?.base === 'other' ? profile.baseLabel : '',
  componentsPath: profile?.componentsPath ?? '',
  githubUrl: '',
  detection: undefined,
  error: '',
  readFailed: false,
  loading: false,
});

const state: State = {
  ready: false,
  profile: undefined,
  selection: { kind: 'none' },
  view: 'home',
  setup: emptySetup(),
  newType: undefined,
  editingType: false,
  base: { status: 'idle' },
  file: { fileKey: undefined, how: 'missing' },
  draft: undefined,
  copied: undefined,
  fileLinkError: '',
  requests: new Map(),
  picking: undefined,
  fields: {},
  notice: undefined,
  showAllTypes: false,
};

// ---------- messaging ----------

const inFigma = window.parent !== window;

function send(msg: UiToMain) {
  if (inFigma) parent.postMessage({ pluginMessage: msg }, '*');
  else mockMain(msg);
}

type Route = 'Passport' | 'Rebuild' | 'Create';
let route: Route = 'Passport';
const editors = new Map<string, Editor>();
function waitingKey(sel:ComponentSel) {
  return 'waiting:'+state.file.fileKey+':'+sel.nodeId;
}
function editor(sel: ComponentSel) {
  let draft = editors.get(sel.nodeId);
  if (!draft || draft.revision !== (sel.passport?.revision ?? '')) {
    draft = editorFor(sel.passport);
    editors.set(sel.nodeId, draft);
    const current = draft;
    if (state.file.fileKey) void storage.get(waitingKey(sel)).then(value=>{
      const saved=value as {revision?:string; action?:string} | undefined;
      if (current.waiting===undefined && saved?.revision===current.revision &&
          (saved.action==='prepare'||saved.action==='sync'||saved.action==='verify'||saved.action==='audit')) {
        current.waiting=saved.action;
        render();
      }
    });
  }
  return draft;
}

let comparison: import('../shared/messages.ts').Comparison | undefined;
function receive(msg: MainToUi) {
  switch (msg.type) {
    case 'run-result': {
      if (pendingRun?.run.id !== msg.id) return;
      const { run, deliver } = pendingRun;
      pendingRun = undefined;
      if (msg.error && !msg.fallback) {
        send({ type: 'notify', message: msg.error });
        send({ type: 'refresh' });
        return;
      }
      deliver(msg.fallback ? run.prompt : shortPrompt(run), !!msg.fallback);
      return;
    }
    case 'passport-result': {
      const draft = editors.get(msg.nodeId);
      if (draft) {
        draft.busy = false;
        draft.message = msg.error ?? 'Passport saved';
        draft.output = undefined;
      }
      break;
    }
    case 'comparison':
      if (route !== 'Rebuild' || state.selection.kind !== 'component' ||
          (state.selection.draftOf?.nodeId ?? state.selection.nodeId) !== msg.source) return;
      comparison = msg;
      break;
    case 'init':
      state.ready = true;
      if (msg.selection.kind === 'component' && msg.selection.draftOf && !msg.selection.imported) route = 'Rebuild';
      state.profile = msg.profile;
      state.selection = msg.selection;
      seedRequest(msg.selection);
      state.view = msg.profile === undefined ? 'setup' : 'home';
      state.setup = emptySetup(msg.profile);
      state.file = msg.file;
      break;
    case 'selection':
      if (!sameSubject(state.selection, msg.selection)) {
        pendingRun = undefined;
        if (msg.selection.kind === 'component' && !state.picking && route !== 'Rebuild')
          route = msg.selection.draftOf ? 'Rebuild' : 'Passport';
        comparison = undefined;
        flushSave();
        state.editingType = false;
        state.copied = undefined;
        delete state.fields.typeText;
        state.notice = undefined;
      }
      state.selection = msg.selection;
      if (msg.selection.kind === 'component') {
        if (msg.selection.imported) route = 'Passport';
        const draft = editors.get(msg.selection.nodeId);
        if (draft && draft.revision !== (msg.selection.passport?.revision ?? '')) {
          pendingRun = undefined;
          if (draft.waiting) route = 'Passport';
        } else if (draft?.checking) {
          draft.checking = false;
          draft.message = msg.selection.pendingAt ? undefined : 'No new results in Figma yet.';
        }
      }
      seedRequest(msg.selection);
      // A type picked under New component carries over to the component
      // selected next, as the proposed type (unless it already has one).
      if (
        msg.selection.kind === 'board' ||
        (msg.selection.kind === 'component' && (msg.selection.stored !== undefined || msg.selection.draftOf !== undefined))
      ) {
        state.newType = undefined;
      }
      break;
    case 'pick-selection':
      if (state.picking) state.picking.nodes = msg.nodes;
      break;
    case 'draft': {
      const previous = lookupFor(msg.sourceNodeId);
      if (previous?.kind === 'found' && (msg.lookup.kind !== 'found' ||
          previous.nodeId !== msg.lookup.nodeId || previous.draft.updatedAt !== msg.lookup.draft.updatedAt ||
          previous.draft.type !== msg.lookup.draft.type)) comparison = undefined;
      // The draft just arrived: the copied prompt has done its job, hide it.
      if (
        msg.lookup.kind === 'found' &&
        lookupFor(msg.sourceNodeId)?.kind !== 'found' &&
        state.copied?.kind === 'plan' &&
        state.copied.forNode === msg.sourceNodeId
      ) {
        state.copied = undefined;
      }
      state.draft = {
        sourceNodeId: msg.sourceNodeId,
        lookup: msg.lookup,
        layout: msg.layout,
        v2Summary: msg.v2Summary,
        legacyStates: msg.legacyStates,
      };
      break;
    }
    case 'file':
      state.file = msg.file;
      send({ type: 'refresh' });
      state.fileLinkError = '';
      break;
    case 'profile-saved':
      state.profile = msg.profile;
      state.view = 'home';
      state.notice = `Saved · ${profileSourceLine(msg.profile)}`;
      send({ type: 'notify', message: state.notice });
      break;
    case 'profile':
      // Rewritten outside the setup screen: the Base panel re-reads (its key has the packages).
      if (msg.profile !== undefined) state.profile = msg.profile;
      break;
    case 'profile-error':
      state.view = 'setup';
      state.setup.loading = false;
      state.setup.error = msg.message;
      break;
    case 'cache-value':
      cacheReplies.get(msg.id)?.(msg.value);
      cacheReplies.delete(msg.id);
      return;
  }
  render();
  if ((msg.type === 'selection' && msg.selection.kind === 'component' && msg.selection.imported) ||
      (msg.type === 'passport-result' && !msg.error && state.selection.kind === 'component' &&
       state.selection.nodeId === msg.nodeId)) app.querySelector('.screen')?.scrollTo(0, 0);
  if (msg.type === 'comparison') requestAnimationFrame(() =>
    app.querySelector('.rb-compare')?.scrollIntoView({ block: 'center' }));
}

window.onmessage = (event: MessageEvent) => {
  const data = (event.data as { pluginMessage?: MainToUi } | null)?.pluginMessage;
  if (data !== undefined) receive(data);
};

// Coming back to the plugin (e.g. after pasting the prompt to the agent): look again.
window.addEventListener('focus', () => {
  if (state.ready) send({ type: 'refresh' });
});

/** Same thing selected (a refresh repeats it): keep the typed text and the copied prompt. */
function sameSubject(a: SelectionInfo, b: SelectionInfo): boolean {
  if (a.kind === 'component' || a.kind === 'board' || a.kind === 'place') {
    return b.kind === a.kind && b.nodeId === a.nodeId;
  }
  return b.kind === 'none' || b.kind === 'not-component';
}

/** First time a component is seen: start its request from what was copied last time. */
function seedRequest(sel: SelectionInfo) {
  if (sel.kind !== 'component') return;
  // A v2 is selected: its source's request is what the code prompt is built from.
  const owner = sel.draftOf ? { nodeId: sel.draftOf.nodeId, request: sel.draftOf.request } : sel;
  if (state.requests.has(owner.nodeId)) return;
  state.requests.set(owner.nodeId, {
    text: owner.request?.text ?? '',
    references: [...(owner.request?.references ?? [])],
    look: lookOf(owner.request),
    target: targetOf(owner.request),
  });
}

// The request is saved on the component as it is written (CONTRACT §4a), not
// only on Copy: the plugin window can be closed at any moment, and whatever
// lived only here would be gone when it opens again.
const SAVE_DELAY_MS = 400;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let pendingSave: string | undefined;

/** Save `nodeId`'s request after a short pause in typing (0 = now). */
function scheduleSave(nodeId: string, delay = SAVE_DELAY_MS) {
  if (pendingSave !== undefined && pendingSave !== nodeId) flushSave();
  pendingSave = nodeId;
  if (saveTimer !== undefined) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, delay);
}

function flushSave() {
  if (saveTimer !== undefined) clearTimeout(saveTimer);
  saveTimer = undefined;
  const nodeId = pendingSave;
  pendingSave = undefined;
  const r = nodeId === undefined ? undefined : state.requests.get(nodeId);
  if (nodeId === undefined || r === undefined) return;
  send({ type: 'save-request', nodeId, record: buildRequest(r.text, r.references, r.look, r.target) });
}

function requestFor(nodeId: string): DraftRequest {
  let r = state.requests.get(nodeId);
  if (r === undefined) {
    r = { text: '', references: [], look: 'repo', target: 'v2' };
    state.requests.set(nodeId, r);
  }
  return r;
}

// ---------- helpers ----------

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const app = document.getElementById('app') as HTMLElement;

const isKnown = (t: string): t is KnownType =>
  (COMPONENT_TYPES as readonly string[]).includes(t);

const ICON_SET = `<svg class="kind-icon" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 .8 8.2 3 6 5.2 3.8 3zM3 3.8 5.2 6 3 8.2.8 6zM9 3.8 11.2 6 9 8.2 6.8 6zM6 6.8 8.2 9 6 11.2 3.8 9z" fill="none" stroke="currentColor"/></svg>`;
const ICON_COMPONENT = `<svg class="kind-icon" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1 11 6 6 11 1 6z" fill="none" stroke="currentColor"/></svg>`;
const ICON_FILE = `<svg class="file-glyph" width="20" height="24" viewBox="0 0 20 24" aria-hidden="true"><path d="M3.5.5h9l6 6v15a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-19a2 2 0 0 1 2-2z" fill="none" stroke="currentColor"/><path d="M12.5.5v6h6" fill="none" stroke="currentColor"/><text x="10" y="18" text-anchor="middle" font-size="5.5" font-weight="600" fill="currentColor">{ }</text></svg>`;
const ICON_CURSOR = `<svg class="cursor" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 2.5 12.5 8 8.2 8.9 6 12.8z" fill="none" stroke="currentColor" stroke-linejoin="round"/></svg>`;

// ---------- base library ----------

const cacheReplies = new Map<number, (value: unknown) => void>();
let cacheSeq = 0;

/** figma.clientStorage through the main thread. */
const storage: Cache = {
  get: (key) =>
    new Promise((resolve) => {
      const id = ++cacheSeq;
      cacheReplies.set(id, resolve);
      send({ type: 'cache-get', id, key });
      // Never hang on a lost reply: treat it as a miss.
      setTimeout(() => {
        if (cacheReplies.delete(id)) resolve(undefined);
      }, 2000);
    }),
  set: async (key, value) => send({ type: 'cache-set', key, value }),
};

const fetchText: FetchText = async (url) => {
  try {
    const res = await fetch(url);
    return res.ok ? { ok: true, text: await res.text() } : { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
};

/** The confirmed type the Base panel is about, if any. */
function confirmedType(): string | undefined {
  const sel = state.selection;
  if (route === 'Create') return state.newType;
  if (sel.kind === 'component') return state.editingType || productOf(sel) ? undefined : typeOf(sel);
  return state.newType;
}

const baseKey = (p: ProjectProfile, type: string) =>
  `${p.base}|${[...p.packages, ...(p.extras ?? [])].map((x) => `${x.name}@${x.version}`).join(',')}|${type.toLowerCase()}`;

/** Starts reading the base when the type or the profile changed. */
function ensureBase(force = false) {
  const type = confirmedType();
  const p = state.profile;
  if (type === undefined || p === undefined) {
    // No type any more (another component selected, tile unpicked): drop the
    // old read, so its panel doesn't show under the wrong component and its
    // late result doesn't re-render the screen while the designer types.
    state.base = { status: 'idle' };
    return;
  }
  const key = baseKey(p, type);
  if (!force && state.base.status !== 'idle' && state.base.key === key) return;
  state.base = { status: 'loading', key, type };
  void readBase(p, type, { fetchText, cache: storage })
    .then((r) => {
      if (state.base.status !== 'loading' || state.base.key !== key) return; // superseded
      state.base = r.ok ? { status: 'ready', key, spec: r.value } : { status: 'error', key, type, error: r.error };
    })
    .catch(() => {
      if (state.base.status !== 'loading' || state.base.key !== key) return;
      state.base = {
        status: 'error',
        key,
        type,
        error: { kind: 'network', message: 'Something went wrong while reading the sources. Try again.' },
      };
    })
    .then(render);
}

// ---------- render ----------

/** The markup last written into `app`, to skip re-renders that change nothing. */
let lastHtml = '';

// A click is mousedown + mouseup on the same element. Replies come in between
// (the first click into the plugin focuses the window → refresh → reply; the
// base finishes reading; the main thread answers a selection change), and a
// render then replaces the button under the pointer, so no click fires
// ("Add" / "Set" did nothing, or needed two clicks). While a pointer is down
// over the plugin, renders wait; they run right after the click.
let pointerDown = false;
let renderWaiting = false;
let pointerTimer: ReturnType<typeof setTimeout> | undefined;
window.addEventListener('pointerdown', () => {
  pointerDown = true;
  // Never hold renders for long if the pointerup is lost (e.g. a native dialog took it).
  if (pointerTimer !== undefined) clearTimeout(pointerTimer);
  pointerTimer = setTimeout(releasePointer, 1500);
}, true);
function releasePointer() {
  if (!pointerDown) return;
  pointerDown = false;
  // After the click handler (click fires right after pointerup/mouseup).
  setTimeout(() => {
    if (renderWaiting) {
      renderWaiting = false;
      render();
    }
  }, 0);
}
window.addEventListener('pointerup', releasePointer, true);
window.addEventListener('pointercancel', releasePointer, true);
window.addEventListener('blur', releasePointer);

const protectedReviews = new Set<string>();
function render() {
  const subject = state.selection;
  if (inFigma && subject.kind === 'component') {
    const current = editors.get(subject.nodeId);
    const protect = !!current && current.revision === (subject.passport?.revision ?? '') &&
      (dirty(current, subject.passport) || !!current.pasted);
    if (protectedReviews.has(subject.nodeId) !== protect) {
      if (protect) protectedReviews.add(subject.nodeId);
      else protectedReviews.delete(subject.nodeId);
      send({ type: 'protect-review', nodeId: subject.nodeId, dirty: protect });
    }
  }
  if (pointerDown && state.ready) {
    renderWaiting = true;
    return;
  }
  renderWaiting = false;
  if (!state.ready) {
    app.innerHTML = `<div class="screen"><p class="muted">Loading…</p></div>`;
    lastHtml = '';
    return;
  }
  // The screen scrolls, not the page (styles.css #app).
  const scroll = app.querySelector('.screen')?.scrollTop ?? 0;
  const open = new Set(
    [...app.querySelectorAll<HTMLDetailsElement>('details[data-key][open]')].map((d) => d.dataset.key)
  );
  const sel = state.selection;
  const tabs = sel.kind === 'component' && !state.picking;
  const passport = tabs && route === 'Passport';
  if (!passport && state.view === 'home') ensureBase();
  // Re-renders come while the designer types (window focus → refresh → reply):
  // keep the focused field and its caret.
  const active = document.activeElement;
  const focusKey =
    active instanceof HTMLElement && active.dataset.field
      ? `[data-field="${active.dataset.field}"]${active.dataset.index ? `[data-index="${active.dataset.index}"]` : ''}`
      : active instanceof HTMLElement && active.dataset.action === 'set-look'
        ? `[data-action="set-look"][data-look="${active.dataset.look ?? ''}"]`
        : active instanceof HTMLElement && active.dataset.action === 'set-target'
          ? `[data-action="set-target"][data-target="${active.dataset.target ?? ''}"]`
          : active instanceof HTMLElement && active.dataset.action === 'set-mark'
            ? `[data-action="set-mark"][data-mark="${active.dataset.mark ?? ''}"]`
            : undefined;
  const caret =
    active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement
      ? [active.selectionStart, active.selectionEnd] as const
      : undefined;
  const nav = tabs
    ? '<div class="ps-nav">' +
      (['Passport', 'Rebuild', 'Create'] as const)
        .map(
          (r) =>
            '<button data-action="route" data-route="' + r + '" aria-pressed="' + (route === r) + '">' + icon(r) + r + '</button>'
        )
        .join('') +
      '</div>'
    : '';
  app.classList.toggle('studio', !passport);
  let body: string;
  if (passport && sel.kind === 'component') {
    const legacy = state.draft?.sourceNodeId === sel.nodeId ? state.draft.legacyStates : undefined;
    const result = lookupFor(sel.nodeId);
    const ready = result?.kind === 'found' && state.profile && !sel.draftOf
      ? `<button class="btn btn-secondary" data-action="route" data-route="Rebuild">View ${esc(result.name)}${result.board ? ' and plan' : ''}</button>`
      : '';
    body = renderPassport(sel, editor(sel), state.file.fileKey ? '' : renderPromptBox(sel), legacy, ready);
  } else if (tabs && route === 'Rebuild' && sel.kind === 'component' && !sel.draftOf && !state.profile) {
    const header = studioHeader('Rebuild', sel.name, 'Choose what to do in Figma') + modePicker(sel);
    body = renderSetup(header);
  } else if (state.view === 'setup') {
    const hint =
      !tabs && !state.profile
        ? '<p class="ps-start">Select a component to audit it without setting up a library.</p>'
        : '';
    body = hint + renderSetup();
  } else if (tabs && route === 'Create' && sel.kind === 'component') {
    body = renderNothingSelected(createPlace(sel));
  } else {
    body = renderHome();
  }
  const html = nav + body;
  // The first click into the plugin focuses the window → refresh → the main
  // thread replies with what the UI already shows. Replacing the DOM then,
  // between mousedown and mouseup, swallows the click ("Add" needed two).
  // Same markup → leave the DOM alone.
  if (html === lastHtml && app.innerHTML !== '') return;
  lastHtml = html;
  app.innerHTML = html;
  if (focusKey) {
    const el = app.querySelector<HTMLElement>(focusKey);
    if (el) {
      el.focus({ preventScroll: true });
      if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && caret && caret[0] !== null && caret[1] !== null) {
        el.setSelectionRange(caret[0], caret[1]);
      }
    }
  }
  // Keep expanded parts and the scroll position across re-renders.
  for (const d of app.querySelectorAll<HTMLDetailsElement>('details[data-key]')) {
    if (open.has(d.dataset.key)) d.open = true;
  }
  const screen = app.querySelector('.screen');
  if (screen) screen.scrollTop = scroll;
}

const SETUP_CHOICES: ReadonlyArray<{ id: BaseId; sub: string }> = [
  { id: 'shadcn-radix', sub: 'Radix primitives' },
  { id: 'shadcn-baseui', sub: 'Base UI primitives' },
  { id: 'react-aria', sub: 'Adobe' },
  { id: 'mui', sub: 'Material UI' },
  { id: 'other', sub: '' },
];

function renderSetup(header = ''): string {
  const s = state.setup;
  const choices = [...SETUP_CHOICES];
  // Detected a base that is not one of the five (e.g. plain Base UI): offer it first.
  if (s.detection && !choices.some((c) => c.id === s.detection?.base)) {
    choices.unshift({ id: s.detection.base, sub: 'without shadcn' });
  }

  const rows = choices
    .map((c) => {
      const on = s.choice === c.id;
      const detected = s.detection?.base === c.id;
      const label = BASE_LABELS[c.id];
      const other =
        c.id === 'other' && on
          ? `<input class="input other-input" data-field="otherText" placeholder="Name of the library, e.g. Chakra UI" value="${esc(s.otherText)}" />`
          : '';
      return `<label class="choice${on ? ' is-on' : ''}">
        <input type="radio" name="base" value="${c.id}" ${on ? 'checked' : ''} data-action="choose" />
        <span><span class="label">${esc(label)}</span>${c.sub ? ` <span class="sub">${esc(c.sub)}</span>` : ''}</span>
        ${detected ? '<span class="tag">Detected</span>' : '<span></span>'}
        ${other}
      </label>`;
    })
    .join('');

  let result = '';
  if (s.loading) {
    result = `<div class="result"><span class="muted">Reading…</span></div>`;
  } else if (s.error) {
    result = `<div class="result is-error" role="alert">${esc(s.error)}</div>`;
  } else if (s.detection) {
    const d = s.detection;
    const where = d.packageName && d.how === 'package.json' ? `${d.source} (${d.packageName})` : d.source;
    const differs = s.choice !== d.base;
    result = `<div class="result is-found" role="status">
      <span><span class="muted">Found in</span> <span class="label">${esc(where)}</span></span>
      <span class="found">${esc(detectionSummary(d))}</span>
      ${d.note ? `<span class="muted">${esc(d.note)}</span>` : ''}
      ${differs ? `<span class="muted">You picked another base by hand — Save keeps your pick, not the file.</span>` : ''}
    </div>`;
  }

  const changing = state.profile !== undefined;
  // Nothing new read on this screen yet: say where the saved answer came from.
  const saved = result === '' && state.profile !== undefined ? renderSavedSource(state.profile, s.choice) : '';

  const selected = state.selection;
  const intro = selected.kind==='component' && route==='Rebuild' && selected.passport && !selected.draftOf;
  return `<div class="screen">
    ${header}
    ${intro ? (header ? '' : studioHeader('Rebuild',selected.name,'Audit attached')) + briefField(selected) : ''}
    <div class="group">
      <h1>Choose your UI library</h1>
      <p class="muted">We’ll use its components for new designs. You only need to choose once per file.</p>
    </div>

    <div class="choices" role="radiogroup" aria-label="Base library">${rows}</div>

    ${saved}

    <div class="group">
      <div class="or">or read it from package.json</div>
      <div class="drop" data-drop>
        ${ICON_FILE}
        <div class="text">
          <div class="label">Drop package.json here</div>
          <div class="caption">The plugin picks the base from its dependencies.</div>
        </div>
        <button class="btn btn-secondary" data-action="pick-file">Choose…</button>
      </div>
      <div class="row">
        <input class="input" data-field="githubUrl" placeholder="Or paste a public GitHub link to it" value="${esc(s.githubUrl)}" />
        <button class="btn btn-secondary" data-action="read-github" ${s.githubUrl.trim() ? '' : 'disabled'}>Read</button>
      </div>
      <details class="hint-box" data-key="paste-pkg">
        <summary>Or paste its contents</summary>
        <textarea class="input paste-pkg" data-field="pkgText" rows="4" spellcheck="false" placeholder="Open package.json, select all, copy, paste here">${esc(state.fields.pkgText ?? '')}</textarea>
        <div class="row"><span style="flex:1"></span><button class="btn btn-secondary" data-action="read-pasted" ${(state.fields.pkgText ?? '').trim() ? '' : 'disabled'}>Read</button></div>
      </details>
      <details class="hint-box">
        <summary>Where is package.json?</summary>
        <ul>
          <li>At the root of the code repository.</li>
          <li>In a monorepo, take the one of the component library — e.g. <code>packages/ui/package.json</code>.</li>
          <li>Private repository: a link will not open; upload the file instead.</li>
        </ul>
      </details>
      ${result}
    </div>

    <div class="group">
      <label class="label" for="components-path">Where do components live? <span class="muted">Optional</span></label>
      <input id="components-path" class="input" data-field="componentsPath" placeholder="${esc(componentsHint(s.detection?.source ?? state.profile?.decidedBy.source ?? ''))}" value="${esc(s.componentsPath)}" />
      <p class="hint">Empty: the folder of the GitHub package.json link, else the agent finds it in the repo.</p>
    </div>
  </div>
  <div class="foot">
    <span class="hint">${esc(saveWillWrite())}</span>
    ${changing ? '<button class="btn btn-secondary" data-action="cancel-setup">Cancel</button>' : ''}
    <button class="btn btn-primary" data-action="save-profile" ${canSave() ? '' : 'disabled'}>Save</button>
  </div>`;
}

/** "Read from packages/ui/package.json · @base-ui/react ^1.4.1" — or that the base was picked by hand. */
function renderSavedSource(p: ProjectProfile, choice: BaseId | undefined): string {
  const pkgs = [...p.packages, ...(p.extras ?? [])]
    .map((x) => (x.version === '' ? x.name : `${x.name} ${x.version}`));
  const shown = pkgs.slice(0, 4).join(', ') + (pkgs.length > 4 ? ` +${pkgs.length - 4}` : '');
  const when = p.updatedAt ? ` <span class="muted">· saved ${esc(p.updatedAt.slice(0, 10))}</span>` : '';
  const differs = choice !== undefined && choice !== p.base
    ? `<span class="muted">You picked another base — Save switches to it and drops what the file said.</span>`
    : '';
  if (p.decidedBy.how === 'picked') {
    return `<div class="result is-saved" role="status">
      <span><span class="label">Picked by hand</span> — no package.json read yet${when}</span>
      <span class="muted">Versions come from the repo’s lockfile. Drop package.json below to pin them${p.base.startsWith('shadcn') ? ' — and to see which extra libraries shadcn wraps (sonner for Toast)' : ''}.</span>
      ${differs}
    </div>`;
  }
  const where = p.decidedBy.how === 'github'
    ? `<a href="${esc(p.decidedBy.source)}" target="_blank" rel="noreferrer">${esc(p.decidedBy.source.replace(/^https:\/\/(www\.)?github\.com\//, ''))}</a>`
    : `<span class="label">${esc(p.decidedBy.source || 'package.json')}</span>`;
  return `<div class="result is-found" role="status">
    <span><span class="muted">Read from</span> ${where}${when}</span>
    <span class="found">${esc(shown === '' ? p.baseLabel : `${p.baseLabel} · ${shown}`)}</span>
    ${p.decidedBy.note ? `<span class="muted">${esc(p.decidedBy.note)}</span>` : ''}
    ${p.extras === undefined ? '<span class="muted">Read before extra libraries were noted — drop it again to add them (e.g. sonner for Toast).</span>' : ''}
    <span class="muted">Drop another package.json or paste a link to replace it.</span>
    ${differs}
  </div>`;
}

/** Setup asked with a component selected: show it was seen. */
function studioHeader(symbol:'Create'|'Rebuild',name:string,sub:string){
  return `<div class="ps-heading"><span class="ps-emblem">${icon(symbol)}</span><div><h2>${esc(name)}</h2><span class="caption">${esc(sub)}</span></div></div>`;
}
function briefField(sel:ComponentSel) {
  return `<div class="group"><label class="want-label" for="want-text">What I want</label>
    <textarea id="want-text" class="want-text" data-field="wantText" rows="4" spellcheck="true"
      placeholder="What should change? What should stay the same?">${esc(requestFor(sel.nodeId).text)}</textarea></div>`;
}
function librarySettings() {
  const p=state.profile;
  if(!p) return '';
  const failed=state.base.status==='error' && state.base.error.kind==='network';
  return `<details class="studio-library" data-key="library" ${failed?'open':''}>
    <summary>${icon('Rebuild')} Library settings <span class="caption">${esc(p.baseLabel)}</span>${icon('down')}</summary>
    ${renderBaseStrip()}${renderBasePanel()}</details>`;
}

function renderBaseStrip(): string {
  const p = state.profile;
  if (!p) return '';
  const notice = state.notice
    ? `<div class="saved-notice" role="status"><span class="check" aria-hidden="true">✓</span><span>${esc(state.notice)}</span>
        <button class="icon-btn" data-action="dismiss-notice" aria-label="Dismiss" title="Dismiss">${ICON_CLOSE}</button></div>`
    : '';
  return `<div class="base-strip has-marks">
    <span>Built on <strong>${esc(p.baseLabel)}</strong>${componentsPathOf(p) ? ` · <code>${esc(componentsPathOf(p))}</code>` : ''}</span>
    <span class="spacer"></span>
    <button class="link" data-action="change-base">Change</button>
  </div>${renderIntegrations(p)}${notice}`;
}

const MARK_CAPTIONS: Record<IntegrationKey, string> = {
  codeConnect: 'The code run then writes a .figma.ts file for you to publish.',
  console: 'The agent checks the v2 and the code against the design system. Needs Figma Desktop Bridge open.',
};

/**
 * The designer's integration marks (CONTRACT §1 `profile.integrations`): the
 * plugin can't detect either one, so the designer says. Status at a glance;
 * the checkboxes open under it.
 */
function renderIntegrations(p: ProjectProfile): string {
  const on = integrationsOf(p);
  const boxes = INTEGRATION_OPTIONS.map(
    (o) => `<label class="mark">
      <input type="checkbox" data-action="set-mark" data-mark="${o.key}" ${on[o.key] ? 'checked' : ''} />
      <span><span class="label">${esc(o.label)}</span><span class="caption">${esc(MARK_CAPTIONS[o.key])}</span></span>
    </label>`
  ).join('');
  return `<details class="integrations" data-key="integrations">
    <summary><span class="caption">${esc(integrationsStatus(p))}</span>${ICON_CHEVRON}</summary>
    <div class="marks">${boxes}<p class="caption">Your marks for this file — the plugin can’t check them. The prompts tell the agent.</p></div>
  </details>`;
}

/** "Open Figma Desktop Bridge…" beside Copy plan / code prompt when Console is marked on. */
function reminderLine(): string {
  const r = bridgeReminder(state.profile);
  return r === undefined ? '' : `<span class="reminder">${esc(r)}</span>`;
}

/** "read from package.json · @base-ui/react ^1.4.1, sonner 2.0.7" or "picked by hand — no package.json". */
function profileSourceLine(p: ProjectProfile): string {
  if (p.decidedBy.how === 'picked') return `${p.baseLabel}, picked by hand — no package.json`;
  const pkgs = [...p.packages, ...(p.extras ?? [])].map((x) => (x.version === '' ? x.name : `${x.name} ${x.version}`));
  const shown = pkgs.slice(0, 3).join(', ') + (pkgs.length > 3 ? ` +${pkgs.length - 3}` : '');
  const from = p.decidedBy.how === 'github' ? 'a GitHub link' : p.decidedBy.source || 'package.json';
  return `read from ${from}${shown ? ` · ${shown}` : ''}`;
}

function renderHome(): string {
  if (state.picking) return renderPicking(state.picking);
  const sel = state.selection;
  const body =
    sel.kind === 'component'
      ? renderSubject(sel)
      : sel.kind === 'board'
        ? renderBoardSubject(sel)
        : renderNothingSelected(sel);
  return sel.kind==='component' && sel.draftOf || sel.kind==='board' ? renderBaseStrip()+body : body;
}

const modes = new Map<string, RebuildMode>();
function modeOf(sel: ComponentSel) {
  return modes.get(sel.nodeId) ?? 'draft';
}
function productOf(sel: ComponentSel) {
  return sel.draftOf ? sel.draftOf.product : auditedProduct(sel.passport);
}
function typeOf(sel: ComponentSel) {
  return rebuildType(sel.name, sel.stored, productOf(sel));
}
function modePicker(sel: ComponentSel) {
  const options = [
    ['draft', 'Create a draft', 'Keep the layout and compare changes.'],
    ['scratch', 'Rebuild from scratch', 'Build a separate component from the code.'],
  ];
  return `<div class="rb-modes" role="group" aria-label="In Figma">${options.map(([id,title,detail]) =>
    `<button data-action="rebuild-mode" data-mode="${id}" aria-pressed="${modeOf(sel) === id}"><b>${title}</b><span class="caption">${detail}</span></button>`
  ).join('')}</div>`;
}
function renderSubject(sel: Extract<SelectionInfo, { kind: 'component' }>): string {
  if (sel.draftOf) return renderDraftSubject(sel, sel.draftOf);
  const product = productOf(sel);
  const type = typeOf(sel);
  const header = studioHeader('Rebuild',sel.name, product ? 'In code · ' + product.type + ' (from audit)' : 'Choose what to do in Figma') + modePicker(sel);
  // Picked under New component before selecting this one: that's the proposal.
  const fromTile = type === undefined && !sel.passport ? state.newType : undefined;
  const guessed = fromTile ?? (sel.passport ? undefined : guessType(sel.name));
  let question: string;
  if (product) {
    question = `<details class="rb-ref" data-key="product"><summary>Later in code · Update ${esc(product.type)}</summary>${esc(product.ref)}</details>`;
  } else if (type && !state.editingType) {
    question = `<div class="question">
      <div class="confirmed"><span class="check" aria-hidden="true">✓</span><span>In code · <span class="label">${esc(type)}</span></span>
      <span class="spacer" style="flex:1"></span><button class="link" data-action="edit-type">Change</button></div>
    </div>`;
  } else {
    const ask = fromTile
      ? `<p class="ask">Make it a <b>${esc(fromTile)}</b>? <span class="caption">You picked it under New component.</span></p>`
      : guessed
        ? `<p class="ask">Looks like a <b>${esc(guessed)}</b> — right?</p>`
        : `<p class="ask">Which component should we use in code?</p>`;
    const yes = guessed
      ? `<button class="btn btn-primary" data-action="confirm-guess" data-type="${esc(guessed)}" data-how="${fromTile ? 'picked' : 'guessed'}">Yes, ${esc(guessed)}</button>`
      : '';
    question = `<div class="question">
      ${ask}
      <div class="row">
        ${yes}
        <input class="input" data-field="typeText" list="known-types" placeholder="${guessed ? 'No — type it' : 'e.g. Toast'}" value="${esc(state.fields.typeText ?? '')}" />
        <button class="btn btn-secondary" data-action="set-typed">Set</button>
      </div>
      <datalist id="known-types">${COMPONENT_TYPES.map((t) => `<option value="${esc(t)}"></option>`).join('')}</datalist>
    </div>`;
  }

  const early=!type || state.editingType;

  return `<div class="screen">
    ${header}
    ${question}
    ${lookupFor(sel.nodeId)?.kind === 'found' ? renderDraftSection(sel) : ''}
    ${early ? briefField(sel) : renderRequest(sel)}
    ${lookupFor(sel.nodeId)?.kind !== 'found' ? renderDraftSection(sel) : ''}
    ${librarySettings()}
  </div>
  ${renderFoot(!!type, sel)}`;
}

// ---------- v2 and its plan board ----------

const ICON_DRAFT_READY = `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor"/><path d="M5.2 8.2 7.1 10l3.7-4" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_WAIT = `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-dasharray="2.5 2.2"/></svg>`;
const ICON_PLUS = `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2v8M2 6h8" fill="none" stroke="currentColor" stroke-linecap="round"/></svg>`;
const ICON_CLOSE = `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="m3 3 6 6M9 3 3 9" fill="none" stroke="currentColor" stroke-linecap="round"/></svg>`;
const ICON_FRAME = `<svg class="ref-icon" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3.5 1v10M8.5 1v10M1 3.5h10M1 8.5h10" fill="none" stroke="currentColor"/></svg>`;
const ICON_IMAGE = `<svg class="ref-icon" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><rect x="1.5" y="2" width="9" height="8" rx="1" fill="none" stroke="currentColor"/><path d="m2 9 3-3 2 2 1.5-1.5L10 8" fill="none" stroke="currentColor" stroke-linejoin="round"/></svg>`;

type ComponentSel = Extract<SelectionInfo, { kind: 'component' }>;
type BoardSel = Extract<SelectionInfo, { kind: 'board' }>;
type FoundLookup = Extract<DraftLookup, { kind: 'found' }>;

function lookupFor(nodeId: string): DraftLookup | undefined {
  return state.draft?.sourceNodeId === nodeId ? state.draft.lookup : undefined;
}

const SOURCE_TAG: Record<RowLine['source'], string> = {
  base: '',
  extension: '<span class="tag" title="A new part of ours, composed on top of the base">ours</span>',
  styling: '<span class="tag is-look" title="A look that differs from the repo’s component — classes change, no new part">look</span>',
};

function renderTable(lookup: FoundLookup): string {
  if (lookup.rows === undefined) {
    return `<p class="caption">The table isn’t on the v2 yet — the agent writes it last.</p>`;
  }
  if (lookup.rows.length === 0) return `<p class="caption">The table is empty.</p>`;
  return `<ul class="map-rows">${lookup.rows
    .map(
      (r) => `<li class="map-row${r.source === 'base' ? '' : ` is-${r.source}`}">
        <span class="map-figma">${esc(r.figma)}</span>
        <span class="map-arrow" aria-hidden="true">→</span>
        <code class="map-code">${esc(r.code)}</code>${SOURCE_TAG[r.source]}
        ${r.note ? `<span class="map-note">${esc(r.note)}</span>` : ''}
      </li>`
    )
    .join('')}</ul>`;
}

function rowsCount(lookup: FoundLookup): string {
  if (lookup.rows === undefined) return 'no table yet';
  return `${lookup.rows.length} row${lookup.rows.length === 1 ? '' : 's'}`;
}

const LOOK_TEXT: Record<string, string> = {
  designer: 'your look',
  repo: 'look from the code',
  base: 'the base’s look',
};

/** "10 rows · your look · read 1.4.1" */
function v2Meta(lookup: FoundLookup): string {
  const d = lookup.draft;
  const look = d.look !== undefined ? LOOK_TEXT[d.look] : undefined;
  const version = d.resolvedVersion ? `read ${d.resolvedVersion}` : undefined;
  return [rowsCount(lookup), look, version].filter((x) => x !== undefined).join(' · ');
}

/** "Show plan" — or why there is none. */
function planButton(lookup: FoundLookup): string {
  return lookup.board
    ? `<button class="btn btn-secondary" data-action="show-node" data-node="${esc(lookup.board.nodeId)}">Show plan</button>`
    : `<button class="btn btn-secondary" disabled title="No plan board for this v2 on this page">Show plan</button>`;
}

/** The table, folded: the card stays short so "What I want" leads. */
function tableDetails(lookup: FoundLookup, open = false): string {
  return `<details class="map-details" data-key="table:${esc(lookup.nodeId)}"${open ? ' open' : ''}>
    <summary>${ICON_CHEVRON}<span>Figma → code</span><span class="caption">${esc(rowsCount(lookup))}</span></summary>
    ${renderTable(lookup)}
  </details>`;
}

/** Above "What I want": is there a v2 of this component yet? */
function comparisonPanel(source: string, result: FoundLookup, compact = false) {
  if (source === result.nodeId) return '';
  const c = comparison;
  const button = `<button class="btn btn-secondary" data-action="compare" data-source="${esc(source)}" data-draft="${esc(result.nodeId)}">${c?.draft===result.nodeId ? 'Refresh comparison' : 'Compare before &amp; after'}</button>`;
  if (!c || c.source !== source || c.draft !== result.nodeId) return compact ? '' : button;
  const side = (label: string, image: typeof c.before) => `<div><b>${label}</b>
    ${image ? `<button data-action="show-node" data-node="${esc(image.id)}" title="Show in Figma">
      ${image.png ? `<img alt="${label}" src="data:image/png;base64,${esc(image.png)}">` : 'Show in Figma'}</button>
      <span class="caption">${esc(image.size)}</span>` : '<p>Not present</p>'}</div>`;
  return `<div class="group">
    <select class="input" aria-label="Compare variant" data-compare="${esc(source)}" data-draft="${esc(c.draft)}">
      ${c.names.map((n,i)=>`<option value="${i}" ${i===c.index?'selected':''}>${esc(n)}</option>`).join('')}
    </select>
    <div class="rb-compare">${side('Before',c.before)}${side('After',c.after)}</div>
    ${button}</div>`;
}

app.addEventListener('change', event => {
  const el = event.target;
  if (el instanceof HTMLSelectElement && el.dataset.compare && el.dataset.draft) {
    send({type:'compare',source:el.dataset.compare,draft:el.dataset.draft,index:Number(el.value)});
  }
});

function renderDraftSection(sel: ComponentSel): string {
  if (!typeOf(sel) || state.editingType) return '';
  const lookup = lookupFor(sel.nodeId);
  if (lookup?.kind === 'found') {
    const mismatch = typeOf(sel) !== lookup.draft.type;
    const inFooter = !promptBlocker(true, sel) && !codeBlocker(sel.nodeId);
    const more = lookup.others > 0 ? `<p class="caption">Showing the latest of ${lookup.others + 1} results.</p>` : '';
    return `<section class="draft-card ${mismatch ? 'rb-conflict' : 'is-ready'}" aria-live="polite">
      <div class="draft-head">
        <span class="draft-icon">${mismatch ? icon('difference') : ICON_DRAFT_READY}</span>
        <div class="draft-title"><div class="label">${esc(lookup.name)}</div><div class="caption">${esc(mismatch ? codeBlocker(sel.nodeId) || '' : v2Meta(lookup))}</div></div>
      </div>
      <div class="row">
        <button class="btn btn-secondary" data-action="show-node" data-node="${esc(lookup.nodeId)}">Show result</button>
        ${planButton(lookup)}
      </div>
      ${comparisonPanel(sel.nodeId, lookup, inFooter)}
      ${tableDetails(lookup)}
      ${mismatch || inFooter ? '' : codeStep(sel)}
      ${more}
    </section>`;
  }
  if (lookup?.kind === 'newer') {
    return `<section class="draft-card" role="status">
      <div class="draft-head"><span class="draft-icon">${ICON_WAIT}</span>
      <div class="draft-title"><div class="label">A newer v2 format</div><div class="caption">“${esc(lookup.name)}” was written by a newer skill — update the plugin to read it.</div></div></div>
    </section>`;
  }
  if (lookup?.kind === 'same') {
    return `<section class="draft-card" role="status">
      <div class="draft-head"><span class="draft-icon">${ICON_WAIT}</span>
      <div class="draft-title"><div class="label">The v2 is your component itself</div><div class="caption">The agent wrote the v2 onto “${esc(lookup.name)}”. Copy the plan prompt again: it builds the v2 as a separate copy beside it.</div></div></div>
    </section>
    ${codeStep(sel)}`;
  }
  if (state.copied?.kind !== 'plan' || state.copied.forNode !== sel.nodeId) return '';
  return `<section class="draft-card" aria-live="polite">
    <div class="draft-head">
      <span class="draft-icon is-wait">${ICON_WAIT}</span>
      <div class="draft-title"><div class="label">Waiting for ${esc(outputName(sel.name,modeOf(sel) === 'scratch' ? 'scratch' : 'draft'))}</div><div class="caption">Paste the prompt to your agent. The comparison will appear here when ready.</div></div>
    </div>
  </section>`;
}

/** Why "Copy code prompt" can't be used yet; undefined when it can. */
function codeBlocker(sourceNodeId: string): string | undefined {
  const lookup = lookupFor(sourceNodeId);
  if (lookup?.kind === 'newer') return 'Update the plugin to read this v2.';
  if (lookup?.kind === 'same') return 'The v2 is your component itself: run the plan prompt again.';
  if (lookup?.kind !== 'found') return 'Run the plan prompt first.';
  const sel = state.selection;
  if (sel.kind === 'component') {
    if (sel.draftOf?.unavailable) return 'Open the original and check its passport first.';
    if (sel.draftOf && sel.nodeId !== lookup.nodeId) return 'Open the latest result first.';
    if (typeof lookup.draft.type !== 'string' || !lookup.draft.type.trim()) return 'Refresh this draft to confirm its code target.';
    const expected = sel.draftOf ? sel.draftOf.product?.type : typeOf(sel);
    if (!sel.draftOf && (sel.passportError || sel.pendingAt)) return 'Finish reviewing the audit first.';
    if (!sel.draftOf && !expected) return 'Confirm the component in code first.';
    if (expected && lookup.draft.type !== expected) return 'This draft uses ' + lookup.draft.type + '. Make a new draft for ' + expected + ' first.';
  }
  if (lookup.rows === undefined) return 'Wait for the table on the v2 — the agent writes it last.';
  if (state.file.fileKey === undefined) return 'Paste the link to this file first.';
  if (state.profile === undefined) return 'Choose the base first.';
  return undefined;
}

/** "Copy code prompt" — on the v2 card when there is a v2, a quiet line with the reason when not. */
function codeStep(sel: ComponentSel): string {
  const blocker = codeBlocker(sel.nodeId);
  const where = (state.profile && componentsPathOf(state.profile)) || 'the repo';
  const caption = blocker ?? `The agent writes it in ${where}, with a Storybook page.`;
  const button = `<button class="btn btn-secondary" data-action="copy-code-prompt" ${blocker === undefined ? '' : 'disabled'}>Copy code prompt</button>`;
  return `<div class="code-step${blocker === undefined ? '' : ' is-off'}">${button}<span class="caption">${esc(caption)}</span>${blocker === undefined ? reminderLine() : ''}</div>`;
}

/** The main thing on the screen: what the designer wants, in words, and what to look at. */
function renderRequest(sel: ComponentSel): string {
  if (!typeOf(sel) || state.editingType) return '';
  const r = requestFor(sel.nodeId);
  const refs = r.references
    .map(
      (ref, i) => `<li class="ref">
        <div class="ref-head">${ICON_FRAME}<span class="ref-name" title="${esc(ref.name)}">${esc(ref.name)}</span>
          <button class="icon-btn" data-action="remove-ref" data-index="${i}" aria-label="Remove ${esc(ref.name)}" title="Remove">${ICON_CLOSE}</button>
        </div>
        <input class="input input-quiet" data-field="refOnly" data-index="${i}" placeholder="Take only… e.g. the shortcut chip" value="${esc(ref.takeOnly)}" aria-label="Take only from ${esc(ref.name)}" />
      </li>`
    )
    .join('');
  return `<section class="want">
    ${briefField(sel)}
    ${renderLook(r.look)}
    ${productOf(sel) ? '' : renderTarget(r.target)}
    <div class="refs">

      ${refs ? `<ul class="ref-list">${refs}</ul>` : ''}
      <div><button class="btn btn-ghost" data-action="pick-refs">${ICON_PLUS}Add references</button></div>
    </div>
    ${renderPromptBox(sel)}
  </section>`;
}

const LOOK_OPTIONS: readonly { readonly look: RequestLook; readonly label: string; readonly caption: string }[] = [
  { look: 'repo', label: 'Product', caption: 'Use the colors, spacing and type from the product.' },
  { look: 'designer', label: 'My design', caption: 'Keep the styling of your selected component.' },
];

/** Whose look the v2 keeps (CONTRACT §4a `request.look`): two options, the code's by default. */
function renderLook(look: RequestLook): string {
  const on = LOOK_OPTIONS.find((o) => o.look === look) ?? LOOK_OPTIONS[0];
  const buttons = LOOK_OPTIONS.map(
    (o) => `<button class="seg-btn" data-action="set-look" data-look="${o.look}" aria-pressed="${o.look === look}">${esc(o.label)}</button>`
  ).join('');
  return `<div class="look">
    <div class="look-row">
      <span class="label" id="look-label">Style</span>
      <div class="seg" role="group" aria-labelledby="look-label">${buttons}</div>
    </div>
    <p class="caption">${esc(on?.caption ?? '')}</p>
  </div>`;
}

const TARGET_OPTIONS: readonly { readonly target: RequestTarget; readonly label: string; readonly caption: string }[] = [
  { target: 'v2', label: 'New version', caption: 'Existing screens keep their current component.' },
  {
    target: 'existing',
    label: 'Update',
    caption: 'Update the component used by existing screens. Review any breaking changes first.',
  },
];

/** What the code run produces (CONTRACT §4a `request.target`): a new v2 by default. */
function renderTarget(target: RequestTarget): string {
  const on = TARGET_OPTIONS.find((o) => o.target === target) ?? TARGET_OPTIONS[0];
  const buttons = TARGET_OPTIONS.map(
    (o) =>
      `<button class="seg-btn" data-action="set-target" data-target="${o.target}" aria-pressed="${o.target === target}">${esc(o.label)}</button>`
  ).join('');
  return `<div class="look target">
    <div class="look-row">
      <span class="label" id="target-label">Later in code</span>
      <div class="seg" role="group" aria-labelledby="target-label">${buttons}</div>
    </div>
    <p class="caption">${esc(on?.caption ?? '')}</p>
  </div>`;
}

/** Picking references: the canvas selection is what gets added. */
function renderPicking(p: NonNullable<State['picking']>): string {
  const already = new Set(requestFor(p.subjectNodeId).references.map((r) => r.nodeId));
  const fresh = p.nodes.filter((n) => !already.has(n.nodeId));
  const list =
    p.nodes.length === 0
      ? `<div class="prompt-empty">${ICON_CURSOR}<div><div class="label">Nothing selected yet</div><div class="caption">Shift-click to select several. Any page of this file.</div></div></div>`
      : `<ul class="ref-list">${p.nodes
          .map(
            (n) => `<li class="ref is-picked"><div class="ref-head">${n.nodeType === 'RECTANGLE' ? ICON_IMAGE : ICON_FRAME}<span class="ref-name">${esc(n.name)}</span>${
              already.has(n.nodeId) ? '<span class="caption">added</span>' : ''
            }</div></li>`
          )
          .join('')}</ul>`;
  return `<div class="screen">
    <div class="group">
      <h1>Add references</h1>
      <p class="muted">Select frames, components or pasted images on the canvas for <strong>${esc(p.subjectName)}</strong>. You can say what to take from each one next.</p>
    </div>
    ${list}
  </div>
  <div class="foot">
    <span class="hint"></span>
    <button class="btn btn-secondary" data-action="pick-cancel">Cancel</button>
    <button class="btn btn-primary" data-action="pick-add" ${fresh.length > 0 ? '' : 'disabled'}>${
      fresh.length > 1 ? `Add ${fresh.length}` : 'Add'
    }</button>
  </div>`;
}

/** File link field (when the plugin can't read it) and the copied prompt text. */
function renderPromptBox(sel: { readonly nodeId: string }): string {
  const parts: string[] = [];
  if (state.file.fileKey === undefined) {
    parts.push(`<div class="group">
      <label class="label" for="file-link">Link to this file</label>
      <div class="row">
        <input id="file-link" class="input" data-field="fileLink" placeholder="Share → Copy link, paste here" value="${esc(state.fields.fileLink ?? '')}" />
        <button class="btn btn-secondary" data-action="save-file-link">Save</button>
      </div>
      ${state.fileLinkError ? `<p class="caption is-error" role="alert">${esc(state.fileLinkError)}</p>` : '<p class="caption">The agent opens the file by it. Asked once per file.</p>'}
    </div>`);
  }
  const c = state.copied;
  if (c && c.forNode === sel.nodeId) {
    parts.push(`<div class="group">
      <p class="copy-status${c.ok ? ' is-ok' : ''}" role="status">${
        c.ok ? '✓ Copied — paste it to your agent' : 'Couldn’t copy automatically — click the text, then ⌘C.'
      }</p>
      ${!c.ok && c.text !== c.prompt ? `<textarea class="prompt-text" readonly rows="3" data-prompt spellcheck="false">${esc(c.text)}</textarea>` : ''}
      <details class="prompt-preview" data-key="preview" ${!c.ok && c.text === c.prompt ? 'open' : ''}><summary>View full prompt</summary>
      <textarea class="prompt-text" readonly rows="8" data-prompt spellcheck="false">${esc(c.prompt)}</textarea></details>
    </div>`);
  }
  if (state.file.how === 'pasted' && state.file.fileKey) {
    parts.push(`<p class="caption">File: <a href="${esc(nodeUrl(state.file.fileKey, sel.nodeId))}" target="_blank" rel="noreferrer">${esc(state.file.fileKey)}</a> <button class="link" data-action="forget-file-link">Change</button></p>`);
  }
  return parts.join('');
}

/** The selection is a v2 itself: say whose, show the table, offer the plan and the way back. */
function renderDraftSubject(sel: ComponentSel, of: { nodeId: string; name: string }): string {
  const lookup = lookupFor(of.nodeId);
  const mine = lookup?.kind === 'found' && lookup.nodeId === sel.nodeId ? lookup : undefined;
  // The v2 is where the next step lives: the code prompt (it is built from the component this v2 belongs to).
  const blocker = lookup === undefined ? 'Reading the draft…' : codeBlocker(of.nodeId);
  return `<div class="screen">
    <div class="subject">
      <div class="thumb"><span class="draft-icon">${blocker ? ICON_WAIT : ICON_DRAFT_READY}</span></div>
      <div>
        <div class="name">${esc(sel.name)}</div>
        <div class="caption">Draft of “${esc(of.name)}” · built by the agent${mine ? ` · ${esc(v2Meta(mine))}` : ''}</div>
      </div>
    </div>
    <div class="row">
      <button class="btn btn-secondary" data-action="show-node" data-node="${esc(of.nodeId)}">Back to ${esc(of.name)}</button>
      ${mine ? planButton(mine) : ''}
    </div>
    <section class="draft-card is-ready">
      ${mine ? comparisonPanel(of.nodeId,mine) : ''}
      ${mine ? tableDetails(mine, true) : '<p class="caption">Reading the table…</p>'}
    </section>
    <p class="caption">To change it, select ${esc(of.name)}, say what you want and copy the plan prompt again.</p>
    ${renderPromptBox({ nodeId: of.nodeId })}
  </div>
  <div class="foot">
    <span class="hint">${esc(blocker ?? `The agent writes it in ${(state.profile && componentsPathOf(state.profile)) || 'the repo'}, with a Storybook page.`)}${blocker === undefined ? reminderLine() : ''}</span>
    <button class="btn btn-primary" data-action="copy-code-prompt" ${blocker === undefined ? '' : 'disabled'}>Copy code prompt</button>
  </div>`;
}

/** A plan board is selected: whose it is, and the way to the v2 and back. */
function renderBoardSubject(sel: BoardSel): string {
  const lookup = sel.sourceNodeId ? lookupFor(sel.sourceNodeId) : undefined;
  const v2 = lookup?.kind === 'found' ? lookup : undefined;
  return `<div class="screen">
    <div class="subject">
      <div class="thumb"><span class="draft-icon">${ICON_FRAME}</span></div>
      <div>
        <div class="name">${esc(sel.name)}</div>
        <div class="caption">Plan board of “${esc(sel.sourceName)}” · what changed, open questions, what’s in the code</div>
      </div>
    </div>
    <div class="row">
      ${sel.sourceNodeId ? `<button class="btn btn-secondary" data-action="show-node" data-node="${esc(sel.sourceNodeId)}">Back to ${esc(sel.sourceName)}</button>` : ''}
      ${v2 ? `<button class="btn btn-secondary" data-action="show-node" data-node="${esc(v2.nodeId)}">Show result</button>` : ''}
    </div>
  </div>
  <div class="foot"><span class="hint">Answer the questions in your agent’s chat. Then go back to ${esc(sel.sourceName)} and copy the code prompt.</span></div>`;
}

// ---------- Base panel ----------
// Says, in a designer's words, what the component is built from:
// the components your code exports (shadcn file) → the base parts each one
// renders → what each part lets you set. A part is usually a layer in Figma,
// a setting usually a component property.

const ICON_CHEVRON = `<svg class="chev" width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M2.5 1.5 5 4 2.5 6.5" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_LINK = `<svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M3 1.5h3.5V5M6.5 1.5 1.5 6.5" fill="none" stroke="currentColor" stroke-linecap="round"/></svg>`;
/** A base part: drawn like a frame in Figma's layers panel. */
const ICON_PART = `<svg class="part-icon" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8" rx="1.5" fill="none" stroke="currentColor"/></svg>`;
/** A component your code exports: Figma's component diamond. */
const ICON_EXPORT = `<svg class="export-icon" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1 11 6 6 11 1 6z" fill="none" stroke="currentColor"/></svg>`;
const ICON_SETTING = `<svg class="setting-icon" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4h8M2 8h8" stroke="currentColor" stroke-linecap="round"/><circle cx="4.5" cy="4" r="1.5" fill="var(--bg)" stroke="currentColor"/><circle cx="7.5" cy="8" r="1.5" fill="var(--bg)" stroke="currentColor"/></svg>`;

/** "on / off", "3 options" — what kind of setting it is, in plain words. */
function settingKind(p: PropSpec): string {
  if (p.kind === 'enum') return `${p.values.length} option${p.values.length === 1 ? '' : 's'}`;
  if (p.kind === 'boolean') return 'on / off';
  return p.kind === 'number' ? 'number' : 'text';
}

/** A boolean's default reads better as on/off. */
const plainValue = (p: PropSpec, v: string) => (p.kind === 'boolean' ? (v === 'true' ? 'on' : v === 'false' ? 'off' : v) : v);

/** One line per setting: name, what it does, its choices with the default marked. */
function settingRow(p: PropSpec): string {
  const choices =
    p.kind === 'enum'
      ? p.values.map((v) => `<span class="set-val${v === p.defaultValue ? ' is-default' : ''}"${v === p.defaultValue ? ' title="Default"' : ''}>${esc(v)}</span>`).join('')
      : `<span class="set-kind">${settingKind(p)}</span>${p.defaultValue ? `<span class="set-val is-default" title="Default">${esc(plainValue(p, p.defaultValue))}</span>` : ''}`;
  return `<div class="setting-row">
    <code class="setting-name">${esc(p.name)}</code>
    <div class="setting-body">
      ${p.description ? `<span class="setting-doc">${esc(p.description)}</span>` : ''}
      <span class="set-choices">${choices}</span>
    </div>
  </div>`;
}

/** "Renders a <div> element." means nothing in Figma: keep only what the part is. */
const designerDoc = (d: string) => {
  const kept = d.replace(/\s*(Renders an? |Doesn't render )[^.]*\.?/g, '').trim();
  return kept.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? kept; // first sentence: the summary stays short
};

/** A base part: name, what it is, and its settings as chips; opens for the details. */
function renderPart(part: PartSpec, key: string): string {
  const about = designerDoc(part.description);
  const doc = about ? `<p class="part-doc">${esc(about)}</p>` : '';
  if (part.props.length === 0) {
    return `<div class="part-card is-bare">
      <div class="part-line">${ICON_PART}<code class="part-name">${esc(part.name)}</code><span class="part-count">look only</span></div>
      ${doc}
    </div>`;
  }
  const chips = part.props
    .map((p) => `<span class="setting-chip" title="${esc(p.description)}"><code>${esc(p.name)}</code><span class="chip-kind">${esc(settingKind(p))}</span></span>`)
    .join('');
  const n = part.props.length;
  return `<details class="part-card" data-key="${esc(key)}">
    <summary>
      <div class="part-line">${ICON_PART}<code class="part-name">${esc(part.name)}</code><span class="part-count">${n} setting${n === 1 ? '' : 's'}${ICON_CHEVRON}</span></div>
      ${doc}
      <div class="setting-chips">${chips}</div>
    </summary>
    <div class="settings">${part.props.map(settingRow).join('')}</div>
  </details>`;
}

/** A base part the shadcn file renders but the plugin has no types for (Portal and the like). */
const renderPlainPart = (name: string) =>
  `<div class="part-card is-bare is-plain"><div class="part-line">${ICON_PART}<code class="part-name">${esc(name)}</code><span class="part-count">no settings for design</span></div></div>`;

/** One component your code exports, with the base parts it is made of. */
function renderExport(w: WrapperPart, byName: ReadonlyMap<string, PartSpec>): string {
  const defaults = Object.entries(w.defaults);
  const preset = defaults.length
    ? `<p class="export-preset"><span class="caption">Your code presets</span>${defaults
        .map(([k, v]) => `<span class="preset"><code>${esc(k)}</code> <b>${esc(v)}</b></span>`)
        .join('')}</p>`
    : '';
  const parts = w.wraps.length
    ? w.wraps.map((x) => {
        const part = byName.get(x);
        return part ? renderPart(part, `part:${w.name}:${x}`) : renderPlainPart(x);
      }).join('')
    : `<p class="caption export-plain">No base part — plain HTML with your styles.</p>`;
  return `<section class="export-card">
    <div class="export-head">${ICON_EXPORT}<code class="export-name">${esc(w.name)}</code><span class="export-tag">in your code</span></div>
    ${preset}
    <div class="export-parts">${parts}</div>
  </section>`;
}

function renderBasePanel(): string {
  const b = state.base;
  if (b.status === 'idle') return '';
  const head = (right: string) => `<div class="panel-head"><span class="eyebrow">Built from</span>${right}</div>`;

  if (b.status === 'loading') {
    const pkg = state.profile?.packages[0];
    return `<section class="base-panel" aria-busy="true">
      ${head(`<span class="caption">Reading ${esc(b.type)}${pkg ? ` from <code>${esc(pkg.name)}</code>` : ''}…</span>`)}
      <div class="skeleton"><span></span><span></span><span></span><span></span></div>
    </section>`;
  }

  if (b.status === 'error') {
    const retry = b.error.kind === 'network' ? `<button class="btn btn-secondary" data-action="retry-base">Try again</button>` : '';
    return `<section class="base-panel">
      ${head('')}
      <div class="result${b.error.kind === 'network' ? ' is-error' : ''}" role="${b.error.kind === 'network' ? 'alert' : 'status'}">
        <span>${esc(b.error.message)}</span>${retry}
      </div>
    </section>`;
  }

  const s = b.spec;
  const version = s.package.range && s.package.range !== s.package.version
    ? `Your package.json asks for <code>${esc(s.package.range)}</code>, so the plugin read the newest match.`
    : s.package.range === '' ? 'No version in your setup, so the plugin read the latest.' : '';
  const pkg = `<span class="pkg-chip"${version ? ` title="${esc(version.replace(/<[^>]+>/g, ''))}"` : ''}><code>${esc(s.package.name)}</code><span class="ver">${esc(s.package.version)}</span></span>`;

  const lead = `<p class="base-lead">The code pieces a ${esc(s.type)} is made of.
    A <span class="legend is-part">${ICON_PART}part</span> is usually a layer in Figma,
    a <span class="legend is-setting">${ICON_SETTING}setting</span> a component property.</p>`;

  const byName = new Map(s.parts.map((p) => [p.name, p] as const));
  let body: string;
  if (s.wrapper) {
    const used = new Set(s.wrapper.parts.flatMap((w) => w.wraps));
    const unused = s.parts.filter((p) => !used.has(p.name));
    body = `<div class="group">
        <div class="sub-head"><span class="label">Your components</span><span class="caption">from the shadcn file · ${esc(s.wrapper.style)}</span></div>
        <div class="exports">${s.wrapper.parts.map((w) => renderExport(w, byName)).join('')}</div>
      </div>
      ${unused.length
        ? `<div class="group">
            <div class="sub-head"><span class="label">Also in the base</span><span class="caption">your code doesn’t use ${unused.length === 1 ? 'it' : 'them'} yet</span></div>
            <div class="parts">${unused.map((p) => renderPart(p, `part:${p.name}`)).join('')}</div>
          </div>`
        : ''}`;
  } else {
    body = `<div class="group">
        <div class="sub-head"><span class="label">Parts</span><span class="caption">${s.parts.length} in ${esc(s.baseLabel)}</span></div>
        <div class="parts">${s.parts.map((p) => renderPart(p, `part:${p.name}`)).join('')}</div>
      </div>`;
  }

  const notes = s.notes.map((n) => `<p class="base-note">${esc(n)}</p>`).join('');
  const sources = `<details class="sources" data-key="sources">
      <summary>${ICON_CHEVRON}<span>Where this comes from</span><span class="caption">${s.sources.length} file${s.sources.length === 1 ? '' : 's'} read</span></summary>
      ${version ? `<p class="caption sources-version">${version}</p>` : ''}
      <ul>${s.sources
        .map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noreferrer">${esc(x.label)}${ICON_LINK}</a></li>`)
        .join('')}</ul>
    </details>`;

  return `<section class="base-panel">
    ${head(pkg)}
    ${lead}
    ${notes}
    ${body}
    ${sources}
  </section>`;
}

/** Tiles shown before "More types": the common ones. */
const COMMON_TILES = 12;
/** Key for the in-memory request and the copied prompt of a component built from scratch. */
const NEW_KEY = 'new';

type PlaceSel = Extract<SelectionInfo, { kind: 'none' | 'not-component' | 'place' }>;

/** Where the new component goes, from the selection: the page, and the selected section or empty frame. */
function placeOf(sel: PlaceSel): { pageId: string; pageName: string; container: { nodeId: string; name: string; nodeType: string } | undefined } | undefined {
  const page = sel.page;
  if (page === undefined) return undefined;
  return {
    pageId: page.id,
    pageName: page.name,
    container: sel.kind === 'place' ? { nodeId: sel.nodeId, name: sel.name, nodeType: sel.nodeType } : undefined,
  };
}

function renderNothingSelected(sel: PlaceSel): string {
  const destination = sel.kind==='place' ? sel.name : sel.page?.name;
  const title = state.newType ? 'New '+state.newType : 'Create a component';
  const lead = studioHeader('Create',title,sel.kind==='not-component'?'Select a section or click the canvas':destination?'In '+destination:'On this page');
  const selectedHidden =
    state.newType !== undefined && COMPONENT_TYPES.indexOf(state.newType as KnownType) >= COMMON_TILES;
  const all = state.showAllTypes || selectedHidden;
  const shown = all ? COMPONENT_TYPES : COMPONENT_TYPES.slice(0, COMMON_TILES);
  const tiles = shown.map(
    (t) => `<button class="tile" data-action="pick-new" data-type="${esc(t)}" aria-pressed="${state.newType === t}">
      ${GLYPHS[t]}<span class="name">${esc(t)}</span>
    </button>`
  ).join('');
  const more = all
    ? ''
    : `<button class="btn btn-ghost tiles-more" data-action="more-types">Show ${COMPONENT_TYPES.length - COMMON_TILES} more types ${icon('down')}</button>`;

  const want = state.newType
    ? `<section class="want">
        <label class="want-label" for="new-want">What I want</label>
        <textarea id="new-want" class="want-text" data-field="newWant" rows="4" spellcheck="true"
          placeholder="Where will you use it? Which states and sizes do you need?">${esc(state.fields.newWant ?? '')}</textarea>
        ${renderPromptBox({ nodeId: NEW_KEY })}
      </section>`
    : '';

  return `<div class="screen">
    ${lead}
    ${state.newType?`<div class="question confirmed-type"><span>Type · <b>${esc(state.newType)}</b></span>
      <button class="link" data-action="pick-new" data-type="${esc(state.newType)}">Change</button></div>`: `<div class="group">
      <span class="want-label">Choose a type</span>
      <div class="tiles">${tiles}</div>
      ${more}
      <div class="row">
        <input class="input" data-field="newTypeText" list="known-types-new" placeholder="Or enter a custom type" value="${esc(state.fields.newTypeText ?? (state.newType && !isKnown(state.newType) ? state.newType : ''))}" />
        <button class="btn btn-secondary" data-action="set-new-typed">Set</button>
      </div>
      <datalist id="known-types-new">${COMPONENT_TYPES.map((t) => `<option value="${esc(t)}"></option>`).join('')}</datalist>
    </div>`}
    ${want}
    ${librarySettings()}
  </div>
  ${renderNewFoot(sel)}`;
}

/** Why "Copy plan prompt" can't be used for a new component yet; undefined when it can. */
function newBlocker(sel: PlaceSel): string | undefined {
  if (state.newType === undefined) return 'Choose a component type.';
  if (sel.kind === 'not-component') return 'Select a section or an empty frame to put it in — or nothing, for this page.';
  if (placeOf(sel) === undefined) return 'Click the canvas once, then come back — the plugin needs the page.';
  if (state.base.status === 'loading') return 'Reading the base…';
  if (state.base.status === 'error' && state.base.error.kind === 'network') return 'The base couldn’t be read — try again above.';
  if (state.file.fileKey === undefined) return 'Paste the link to this file first.';
  return undefined;
}

function renderNewFoot(sel: PlaceSel): string {
  const blocker = newBlocker(sel);
  const place = placeOf(sel);
  const where = place?.container ? `in “${place.container.name}”` : place ? `on page “${place.pageName}”` : '';
  const hint =
    blocker !== undefined
      ? esc(blocker)
      : `New draft ${esc(where)}.`;
  return `<div class="foot">
    <span class="hint">${hint}${blocker === undefined ? reminderLine() : ''}</span>
    <button class="btn btn-primary" data-action="copy-new-prompt" ${blocker === undefined ? '' : 'disabled'}>Copy plan prompt</button>
  </div>`;
}

/** Why "Copy plan prompt" can't be used yet; undefined when it can. */
function promptBlocker(typeSet: boolean, sel: ComponentSel | undefined): string | undefined {
  if (sel === undefined) return 'Draw or select your component — the v2 goes next to it.';
  if (sel.remote) return 'Open the main component in its library.';
  if (sel.passportError || sel.pendingAt || dirty(editor(sel),sel.passport)) return 'Finish the review in Passport first.';
  if (!typeSet || state.editingType) return 'Confirm the type to continue.';
  if (state.base.status === 'loading') return 'Reading the base…';
  // No open sources (e.g. "Other") is fine — the agent reads the library in the repo.
  if (state.base.status === 'error' && state.base.error.kind === 'network') return 'The base couldn’t be read — try again above.';
  if (state.file.fileKey === undefined) return 'Paste the link to this file first.';
  return undefined;
}

function renderFoot(typeSet: boolean, sel: ComponentSel): string {
  const blocker = promptBlocker(typeSet, sel);
  const result = lookupFor(sel.nodeId);
  if (!blocker && result?.kind === 'found' && !codeBlocker(sel.nodeId)) {
    const compared = comparison?.source === sel.nodeId && comparison.draft === result.nodeId;
    const next = compared
      ? '<button class="btn btn-primary" data-action="copy-code-prompt">Copy code prompt</button>'
      : `<button class="btn btn-primary" data-action="compare" data-source="${esc(sel.nodeId)}" data-draft="${esc(result.nodeId)}">Compare changes</button>`;
    return `<div class="foot"><button class="btn btn-secondary" data-action="copy-prompt">Copy plan prompt</button>${next}</div>`;
  }
  const hint = blocker ?? outputName(sel.name, modeOf(sel)) + ' · Original unchanged';
  return `<div class="foot">
    <span class="hint">${esc(hint)}${blocker === undefined ? reminderLine() : ''}</span>
    <button class="btn btn-primary" data-action="copy-prompt" ${blocker === undefined ? '' : 'disabled'}>Copy plan prompt</button>
  </div>`;
}

// ---------- copy ----------

/** Figma's iframe usually blocks navigator.clipboard; execCommand on a hidden textarea works there. */
function copyText(text: string): boolean {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '-1000px';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

type Deliver = (text: string, fallback: boolean) => void;
let pendingRun: { run: Run; deliver: Deliver } | undefined;

// Only expose a link once the main thread has confirmed the exact stored JSON.
function publish(kind: RunKind, nodeId: string, revision: string, prompt: string, deliver: Deliver) {
  const fileKey = state.file.fileKey;
  if (!inFigma || !fileKey) return deliver(prompt, false);
  const id = kind + '-' + Array.from(crypto.getRandomValues(new Uint8Array(10)), b => b.toString(16).padStart(2, '0')).join('');
  const run: Run = { v: 1, id, kind, nodeId, fileKey, revision, prompt };
  pendingRun = { run, deliver };
  send({ type: 'save-run', run });
}

function publishPlanOrCode(kind: PromptKind, forNode: string, nodeId: string, revision: string, prompt: string) {
  publish(kind, nodeId, revision, prompt, (text, fallback) => {
    copyAndShow(kind, forNode, text, prompt, fallback);
  });
}

function copyPrompt() {
  const sel = state.selection;
  if (sel.kind !== 'component' || state.profile === undefined || state.base.status === 'loading') return;
  const type = typeOf(sel);
  const mode = modeOf(sel);
  if (!type || promptBlocker(true, sel)) return;
  const product = productOf(sel);
  const request = saveRequestNow(sel.nodeId, !!product);
  const text = buildPlanPrompt({
    mode, product,
    profile: state.profile,
    type,
    source: {
      nodeId: sel.nodeId,
      name: sel.name,
      pageName: sel.pageName,
      shape: sel.shape,
      variantCount: sel.variantCount,
      properties: sel.properties,
    },
    fileKey: state.file.fileKey,
    spec: state.base.status === 'ready' ? state.base.spec : undefined,
    request,
  });
  const evidence = sel.passport ? '\n\n'+planContext(sel.passport) : '';
  publishPlanOrCode('plan', sel.nodeId, sel.nodeId, sel.passport?.revision ?? '', text + evidence);
}

function createPlace(sel: ComponentSel): PlaceSel {
  return { kind: 'none', page: { id: sel.pageId ?? '0:1', name: sel.pageName } };
}
function copyNewPrompt() {
  const sel =
    route === 'Create' && state.selection.kind === 'component' ? createPlace(state.selection) : state.selection;
  if (sel.kind === 'component' || sel.kind === 'board' || state.profile === undefined) return;
  if (state.newType === undefined || newBlocker(sel) !== undefined) return;
  const target = placeOf(sel);
  if (target === undefined) return;
  const text = buildNewPlanPrompt({
    profile: state.profile,
    type: state.newType,
    target,
    fileKey: state.file.fileKey,
    spec: state.base.status === 'ready' ? state.base.spec : undefined,
    request: buildRequest(state.fields.newWant ?? '', []),
  });
  publishPlanOrCode('plan', NEW_KEY, target.container?.nodeId ?? target.pageId, '', text);
}

/** Copies, shows the text under "What I want", and says so. */
function copyAndShow(kind: PromptKind, forNode: string, text: string, prompt: string, fallback: boolean) {
  let ok = copyText(text);
  state.copied = { kind, forNode, text, prompt, ok };
  render();
  if (!ok && navigator.clipboard) {
    // Outside Figma (browser preview) the async API may work where execCommand did not.
    navigator.clipboard.writeText(text).then(
      () => {
        if (state.copied?.text !== text) return;
        ok = true;
        state.copied = { kind, forNode, text, prompt, ok };
        render();
      },
      () => undefined
    );
  }
  app.querySelector('.copy-status')?.scrollIntoView({ block: 'center' });
  if (fallback) send({ type: 'notify', message: ok ? 'Couldn’t save a link. Full prompt copied.' : 'Copy the full prompt below.' });
  else if (ok) send({ type: 'notify', message: `${kind === 'plan' ? 'Plan' : 'Code'} prompt copied — paste it to your agent` });
}

/** The latest request, saved on the component now (a pending typing save is folded in). */
function saveRequestNow(nodeId: string, existing = false): RequestRecord {
  const r = requestFor(nodeId);
  if (existing) r.target = 'existing';
  const request = buildRequest(r.text, r.references, r.look, r.target);
  if (pendingSave === nodeId) {
    if (saveTimer !== undefined) clearTimeout(saveTimer);
    saveTimer = undefined;
    pendingSave = undefined;
  }
  send({ type: 'save-request', nodeId, record: request });
  return request;
}

/** From the component, or from its v2 (then the source is `draftOf`). */
function copyCodePrompt() {
  const sel = state.selection;
  if (sel.kind !== 'component') return;
  const sourceId = sel.draftOf?.nodeId ?? sel.nodeId;
  const sourceName = sel.draftOf?.name ?? sel.name;
  if (state.profile === undefined || codeBlocker(sourceId) !== undefined) return;
  const lookup = lookupFor(sourceId);
  if (lookup?.kind !== 'found') return;
  const product = productOf(sel);
  const request = saveRequestNow(sourceId, !!product);
  const text = buildCodePrompt({
    profile: state.profile,
    type: lookup.draft.type,
    product,
    source: { nodeId: sourceId, name: sourceName },
    fileKey: state.file.fileKey,
    v2: { nodeId: lookup.nodeId, name: lookup.name, resolvedVersion: lookup.draft.resolvedVersion, summary: state.draft?.v2Summary },
    board: lookup.board,
    rows: lookup.rows,
    request,
    layout: state.draft?.layout ?? [],
  });
  publishPlanOrCode('code', sourceId, sourceId, (sel.draftOf ? sel.draftOf.revision : sel.passport?.revision) ?? '', text);
}

// ---------- actions ----------

function saveType(type: string, how: TypeHow) {
  const sel = state.selection;
  if (sel.kind !== 'component' || type.trim() === '') return;
  state.editingType = false;
  state.newType = undefined;
  delete state.fields.typeText;
  delete state.fields.newTypeText;
  send({ type: 'save-type', nodeId: sel.nodeId, record: { v: CONTRACT_VERSION, type, how } });
}

/** Foot of the setup screen: what Save will store, so a file that was never read can't pass unnoticed. */
function saveWillWrite(): string {
  const s = state.setup;
  if (s.choice === undefined) return 'Pick a base or read package.json.';
  const d = s.detection;
  if (d !== undefined && d.base === s.choice) {
    const extras = d.extras.some((x) => x.name === 'sonner') ? ' + sonner' : '';
    return `Saves: from ${d.source}${extras}.`;
  }
  if (state.profile !== undefined && state.profile.base === s.choice && state.profile.decidedBy.how !== 'picked') {
    return 'Saves: unchanged — still from the file read before.';
  }
  return 'Saves: picked by hand — no package.json.';
}

function canSave(): boolean {
  const s = state.setup;
  if (s.loading || s.readFailed) return false;
  return s.choice !== undefined && (s.choice !== 'other' || s.otherText.trim() !== '');
}

function readFailed(message: string) {
  const s = state.setup;
  s.loading = false;
  s.detection = undefined;
  s.error = message;
  s.readFailed = true;
  render();
}

function applyDetection(text: string, how: DecidedHow, source: string) {
  const s = state.setup;
  const result = detectBase(text);
  if (!result.ok) {
    readFailed(`${source}: ${result.error.message}`);
    return;
  }
  s.loading = false;
  s.error = '';
  s.readFailed = false;
  s.detection = { ...result.value, how, source };
  s.choice = result.value.base;
  delete state.fields.pkgText;
  if (result.value.base === 'other') s.otherText = '';
  render();
}

/** File → text. `Blob.text()` where there is one, FileReader otherwise. */
function fileText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsText(file);
  });
}

async function readFile(file: File) {
  const s = state.setup;
  s.loading = true;
  s.error = '';
  s.readFailed = false;
  s.detection = undefined;
  render();
  let text: string;
  try {
    text = await fileText(file);
  } catch {
    readFailed(`Couldn’t read ${file.name}. Try Choose… again, or pick the base by hand.`);
    return;
  }
  try {
    applyDetection(text, 'package.json', file.name);
  } catch (e) {
    readFailed(`Couldn’t read ${file.name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function readGithub() {
  const s = state.setup;
  const raw = toRawGithubUrl(s.githubUrl);
  if (raw === undefined) {
    s.error = 'That doesn’t look like a GitHub link. Paste the link to a package.json or to the repository.';
    render();
    return;
  }
  s.loading = true;
  s.error = '';
  s.readFailed = false;
  s.detection = undefined;
  render();
  try {
    const res = await fetch(raw);
    if (!res.ok) {
      readFailed(
        res.status === 404
          ? 'Not found. Check the link — and if the repository is private, upload the file instead.'
          : `GitHub answered ${res.status}. Try again, or upload the file.`
      );
      return;
    }
    applyDetection(await res.text(), 'github', s.githubUrl.trim());
  } catch {
    readFailed('Couldn’t reach GitHub. Check the connection, or upload the file.');
  }
}

function saveProfile() {
  const s = state.setup;
  if (s.choice === undefined || !canSave()) return;
  const prev = state.profile;
  if (s.detection === undefined && prev !== undefined && prev.base === s.choice && prev.decidedBy.how !== 'picked') {
    // Nothing new read: keep what the earlier file said, only the path may change.
    send({ type: 'save-profile', profile: { ...prev, componentsPath: s.componentsPath.trim(), updatedAt: new Date().toISOString() } });
    return;
  }
  const next = buildProfile({ choice: s.choice, otherText: s.otherText, componentsPath: s.componentsPath, detection: s.detection });
  // A new base doesn't change what is set up for this file: the marks stay.
  send({ type: 'save-profile', profile: prev?.integrations === undefined ? next : { ...next, integrations: prev.integrations } });
}

function fieldValue(name: string): string {
  return (app.querySelector(`[data-field="${name}"]`) as HTMLInputElement | null)?.value ?? '';
}

app.addEventListener('click', (e) => {
  const finding = (e.target as Element).closest('.ps-finding > summary')?.parentElement;
  if (finding instanceof HTMLDetailsElement && !finding.open) {
    // Wait for native disclosure, then reveal the comparison without hiding its title.
    requestAnimationFrame(() => {
      const screen = finding.closest('.screen');
      if (!screen || !finding.open) return;
      const bounds = finding.getBoundingClientRect();
      const viewport = screen.getBoundingClientRect();
      if (bounds.bottom > viewport.bottom || bounds.top < viewport.top) {
        finding.scrollIntoView({ block: 'start' });
      }
    });
  }
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  if (action==='evidence' && state.selection.kind==='component') {
    const row=state.selection.passport?.inspection.rows[Number(el.dataset.index)];
    if(row && el.dataset.node && !(el.tagName==='SUMMARY' && el.parentElement?.hasAttribute('open'))) {
      send({type:'focus-evidence',anchor:state.selection.nodeId,finding:row.id,nodeId:el.dataset.node});
    }
    return;
  }
  if ((action==='decision' || action==='filter') && state.selection.kind==='component' && state.selection.passport) {
    const draft=editor(state.selection);
    draft.showResults = false;
    if (action==='filter') {
      draft.filter=el.dataset.filter as Editor['filter'];
    } else {
      const r=state.selection.passport.inspection.rows[Number(el.dataset.index)]!;
      const old=draft.decisions.find(d=>d.id===r.id);
      const choice=el.dataset.choice as 'apply'|'keep'|'skip';
      draft.decisions=draft.decisions.filter(d=>d.id!==r.id);
      if (choice!==old?.choice) draft.decisions.push({id:r.id,choice,reason:old?.reason ?? '',option:''});
    }
    draft.message=draft.output=undefined;
    render();
    return;
  }
  if (action === 'route') {
    if (state.selection.kind==='component' && state.selection.evidenceNode) {
      send({type:'show-node',nodeId:state.selection.nodeId});
    }
    pendingRun = undefined;
    route = el.dataset.route as Route;
    state.copied = undefined;
    render();
    app.querySelector('.screen')?.scrollTo(0, 0);
    return;
  }
  if (action?.startsWith('pass-') && state.selection.kind === 'component') {
    passportAction(action.slice(5), state.selection);
    return;
  }
  switch (action) {
    case 'choose': {
      state.setup.choice = (el as HTMLInputElement).value as BaseId;
      // A pick by hand answers the question even if the file could not be read.
      if (state.setup.readFailed) {
        state.setup.readFailed = false;
        state.setup.error = '';
      }
      render();
      if (state.setup.choice === 'other') {
        (app.querySelector('[data-field="otherText"]') as HTMLInputElement | null)?.focus();
      }
      return;
    }
    case 'pick-file':
      lastFile = undefined;
      fileInput.value = '';
      fileInput.click();
      return;
    case 'read-github':
      void readGithub();
      return;
    case 'save-profile':
      saveProfile();
      return;
    case 'cancel-setup':
      state.view = 'home';
      render();
      return;
    case 'set-mark': {
      const key = el.dataset.mark;
      if (state.profile === undefined || (key !== 'codeConnect' && key !== 'console')) return;
      const integrations = setMark(state.profile, key, (el as HTMLInputElement).checked);
      // Show it at once; the main thread replies with the profile as stored.
      state.profile = { ...state.profile, integrations };
      send({ type: 'save-integrations', integrations });
      render();
      return;
    }
    case 'dismiss-notice':
      state.notice = undefined;
      render();
      return;
    case 'read-pasted': {
      const text = state.fields.pkgText ?? '';
      if (text.trim() === '') return;
      applyDetection(text, 'package.json', 'pasted package.json');
      return;
    }
    case 'change-base':
      state.notice = undefined;
      state.setup = emptySetup(state.profile);
      state.view = 'setup';
      render();
      return;
    case 'confirm-guess':
      saveType(el.dataset.type ?? '', el.dataset.how === 'picked' ? 'picked' : 'guessed');
      return;
    case 'set-typed': {
      const t = fieldValue('typeText').trim();
      if (t === '') {
        (app.querySelector('[data-field="typeText"]') as HTMLInputElement | null)?.focus();
        return;
      }
      saveType(t, isKnown(t) ? 'picked' : 'typed');
      return;
    }
    case 'edit-type':
      state.editingType = true;
      render();
      return;
    case 'pick-new': {
      const t = el.dataset.type ?? '';
      state.newType = state.newType === t ? undefined : t;
      delete state.fields.newTypeText;
      if (state.copied?.forNode === NEW_KEY) state.copied = undefined;
      render();
      app.querySelector('.screen')?.scrollTo(0,0);
      return;
    }
    case 'copy-prompt':
      copyPrompt();
      return;
    case 'copy-new-prompt':
      copyNewPrompt();
      return;
    case 'more-types':
      state.showAllTypes = true;
      render();
      return;
    case 'copy-code-prompt':
      copyCodePrompt();
      return;
    case 'pick-refs': {
      const sel = state.selection;
      if (sel.kind !== 'component') return;
      state.picking = { subjectNodeId: sel.nodeId, subjectName: sel.name, nodes: [] };
      send({ type: 'pick-start', subjectNodeId: sel.nodeId });
      render();
      return;
    }
    case 'pick-add':
    case 'pick-cancel': {
      const p = state.picking;
      if (!p) return;
      if (action === 'pick-add') {
        const refs = requestFor(p.subjectNodeId).references;
        for (const n of p.nodes) {
          if (!refs.some((r) => r.nodeId === n.nodeId)) refs.push({ nodeId: n.nodeId, name: n.name, takeOnly: '' });
        }
        scheduleSave(p.subjectNodeId, 0);
      }
      state.picking = undefined;
      send({ type: 'pick-end', subjectNodeId: p.subjectNodeId });
      render();
      return;
    }
    case 'compare':
      if (el.dataset.source && el.dataset.draft) send({type:'compare',source:el.dataset.source,draft:el.dataset.draft,index:comparison?.draft===el.dataset.draft ? comparison.index : 0});
      return;
    case 'rebuild-mode': {
      const sel = state.selection;
      const mode = el.dataset.mode;
      if (sel.kind !== 'component' || (mode !== 'scratch' && mode !== 'draft')) return;
      modes.set(sel.nodeId, mode);
      comparison = undefined;
      state.copied = undefined;
      render();
      return;
    }
    case 'set-look': {
      const sel = state.selection;
      const look = el.dataset.look;
      if (sel.kind !== 'component' || (look !== 'repo' && look !== 'designer')) return;
      const r = requestFor(sel.nodeId);
      if (r.look === look) return;
      r.look = look;
      scheduleSave(sel.nodeId, 0);
      render();
      return;
    }
    case 'set-target': {
      const sel = state.selection;
      const target = el.dataset.target;
      if (sel.kind !== 'component' || (target !== 'v2' && target !== 'existing')) return;
      const r = requestFor(sel.nodeId);
      if (r.target === target) return;
      r.target = target;
      scheduleSave(sel.nodeId, 0);
      render();
      return;
    }
    case 'remove-ref': {
      const sel = state.selection;
      if (sel.kind !== 'component') return;
      requestFor(sel.nodeId).references.splice(Number(el.dataset.index), 1);
      scheduleSave(sel.nodeId, 0);
      render();
      return;
    }
    case 'show-node':
      if (el.dataset.node) send({ type: 'show-node', nodeId: el.dataset.node });
      return;
    case 'save-file-link': {
      const key = parseFileKey(fieldValue('fileLink'));
      if (key === undefined) {
        state.fileLinkError = 'That isn’t a Figma file link. In Figma: Share → Copy link.';
        render();
        return;
      }
      delete state.fields.fileLink;
      send({ type: 'save-file-key', fileKey: key });
      return;
    }
    case 'forget-file-link':
      state.file = { fileKey: undefined, how: 'missing' };
      render();
      return;
    case 'retry-base':
      ensureBase(true);
      render();
      return;
    case 'set-new-typed': {
      const t = resolveTypedType(fieldValue('newTypeText'));
      state.newType = t || undefined;
      render();
      app.querySelector('.screen')?.scrollTo(0,0);
      return;
    }
  }
});

function passportAction(action: string, sel: ComponentSel) {
  const draft = editor(sel),
    p = sel.passport;
  draft.output = undefined;
  draft.message = undefined;
  try {
    if (action === 'review' && p) {
      draft.showResults = false;
      draft.filter = 'difference';
      const pending = p.inspection.rows.flatMap((row, index) =>
        row.status === 'difference' && !draft.decisions.some(d => d.id === row.id) ? [index] : []);
      const next = pending.find(index => !app.querySelector(`[data-key="finding-${index}"][open]`));
      const index = next ?? pending[0] ?? p.inspection.rows.findIndex(r => r.status === 'difference');
      render();
      const finding = app.querySelector<HTMLDetailsElement>(`[data-key="finding-${index}"]`);
      if (finding) {
        finding.open = true;
        finding.querySelector('summary')?.focus({ preventScroll: true });
        finding.scrollIntoView({ block: 'start' });
      }
      return;
    } else if (action === 'confirm' && p) {
      review(p, draft.decisions, p.revision);
      draft.confirming = true;
    } else if (action === 'edit') {
      draft.confirming = false;
    } else if (action === 'results' || action === 'overview') {
      draft.showResults = action === 'results';
    } else if (action==='cancel') {
      draft.waiting=false;
      draft.pasting=false;
      void storage.set(waitingKey(sel),false);
    } else if (action === 'paste' || action === 'back') {
      draft.pasting = action === 'paste';
      draft.recovery = draft.pasteError = undefined;
    } else if (action === 'convert') {
      const text = conversionPrompt(state.file.fileKey!, sel.nodeId, draft.context, draft.pasted ?? '', p, document.documentElement.lang);
      if (copyText(text)) draft.message = 'Request copied. Paste it into the same chat.';
      else draft.output = text;
    } else if (action === 'refresh') {
      draft.checking = true;
      draft.message = 'Checking Figma…';
      send({ type: 'refresh' });
    }
    else if (action === 'discard') editors.delete(sel.nodeId);
    else if (action === 'save' || action === 'import' || action === 'manual') {
      if (action === 'manual') {
        if (!draft.pasted?.trim()) throw Error('Paste the agent reply first.');
        pastedInspection(draft.pasted, state.file.fileKey!, sel.nodeId, draft.revision);
        draft.recovery = draft.pasteError = undefined;
      }
      if (action === 'save' && p) review(p, draft.decisions, p.revision);
      draft.busy = true;
      send({
        type: 'save-passport',
        nodeId: sel.nodeId,
        revision: draft.revision,
        decisions: draft.decisions,
        pasted: action === 'manual' ? draft.pasted : undefined,
        importAt: action === 'import' ? sel.pendingAt : undefined,
      });
    } else if (action === 'report' || action === 'prepare' || action === 'audit' || action === 'sync' || action === 'verify') {
      const text =
        action === 'report'
          ? report(p!)
          : action === 'prepare' ? prepareSyncPrompt(p!, document.documentElement.lang) : passportPrompt(
              action,
              state.file.fileKey!,
              sel.nodeId,
              action === 'audit' ? draft.context : p!.inspection.context,
              p,
              document.documentElement.lang
            );
      if (action === 'report') {
        if (copyText(text)) draft.message = 'Report copied';
        else draft.output = text;
      } else {
        publish(action === 'prepare' ? 'audit' : action, sel.nodeId, draft.revision, text, (value, fallback) => {
          if (editors.get(sel.nodeId) !== draft) return;
          const copied = copyText(value);
          draft.pasting = false;
          draft.recovery = draft.pasteError = undefined;
          draft.pasted = undefined;
          draft.waiting = action;
          draft.fullPrompt = text;
          draft.message = copied
            ? fallback ? 'Couldn’t save a link. Full prompt copied.' : 'Prompt copied · Paste into your agent'
            : 'Select and copy the text below.';
          draft.output = copied ? undefined : value;
          void storage.set(waitingKey(sel), { revision: draft.revision, action });
          render();
          app.querySelector('.screen')?.scrollTo(0, 0);
          send({ type: 'refresh' });
        });
      }
    }
  } catch (err) {
    if (action === 'manual') {
      draft.pasteError = (err as Error).message;
      draft.recovery = err instanceof ReplyError ? err.recovery : undefined;
    }
    else draft.message = String(err);
  }
  render();
  if (action === 'paste') app.querySelector<HTMLTextAreaElement>('#agent-reply')?.focus();
  if (['confirm', 'edit', 'results', 'overview'].includes(action) || draft.output || (draft.waiting && !draft.pasting) || action === 'paste' || action === 'back') app.querySelector('.screen')?.scrollTo(0, 0);
}
app.addEventListener('change', (event) => {
  const el = event.target as HTMLSelectElement,
    sel = state.selection;
  if (!el.dataset.pass || sel.kind !== 'component' || !sel.passport) return;
  const r = sel.passport.inspection.rows[Number(el.dataset.index)]!;
  const draft = editor(sel);
  const old = draft.decisions.find((d) => d.id === r.id);
  if (old && el.dataset.pass === 'option') old.option = el.value;
  draft.message = undefined;
  draft.output = undefined;
  render();
});

// Text fields update state without re-rendering (keeps focus and caret).
app.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  const field = el.dataset.field;
  const sel = state.selection;
  if (sel.kind === 'component' && field === 'passPaste') {
    const draft = editor(sel);
    draft.pasted = el.value;
    draft.recovery = undefined;
    draft.pasteError = draft.output = draft.message = undefined;
    render();
    return;
  }
  if (sel.kind === 'component' && field === 'passContext') {
    editor(sel).context = el.value;
    return;
  }
  if (sel.kind === 'component' && field === 'passNote') {
    const id = sel.passport!.inspection.rows[Number(el.dataset.index)]!.id;
    const draft = editor(sel);
    draft.decisions = draft.decisions.filter((d) => d.id !== id);
    if (el.value.trim()) draft.decisions.push({ id, choice: 'note', reason: el.value, option: '' });
    render();
    return;
  }
  if (sel.kind === 'component' && field === 'passReason') {
    const id = sel.passport?.inspection.rows[Number(el.dataset.index)]?.id;
    const d = editor(sel).decisions.find((d) => d.id === id);
    if (d) {
      d.reason = el.value;
      render();
    }
    return;
  }
  if (sel.kind === 'component' && (field === 'wantText' || field === 'refOnly')) {
    const r = requestFor(sel.nodeId);
    if (field === 'wantText') r.text = el.value;
    else {
      const ref = r.references[Number(el.dataset.index)];
      if (ref) r.references[Number(el.dataset.index)] = { ...ref, takeOnly: el.value };
    }
    scheduleSave(sel.nodeId);
    return;
  }
  if (field === 'typeText' || field === 'newTypeText' || field === 'fileLink' || field === 'pkgText' || field === 'newWant') {
    state.fields[field] = el.value;
    if (field === 'pkgText') {
      const b = app.querySelector<HTMLButtonElement>('[data-action="read-pasted"]');
      if (b) b.disabled = el.value.trim() === '';
    }
    return;
  }
  const s = state.setup;
  if (field === 'otherText') s.otherText = el.value;
  else if (field === 'componentsPath') s.componentsPath = el.value;
  else if (field === 'githubUrl') s.githubUrl = el.value;
  else return;
  // Enable/disable buttons that depend on text.
  const read = app.querySelector<HTMLButtonElement>('[data-action="read-github"]');
  if (read) read.disabled = s.githubUrl.trim() === '';
  const save = app.querySelector<HTMLButtonElement>('[data-action="save-profile"]');
  if (save) save.disabled = !canSave();
});

app.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const field = (e.target as HTMLElement).dataset.field;
  const action =
    field === 'githubUrl'
      ? 'read-github'
      : field === 'fileLink'
        ? 'save-file-link'
        : field === 'typeText'
        ? 'set-typed'
        : field === 'newTypeText'
          ? 'set-new-typed'
          : undefined;
  if (action) app.querySelector<HTMLElement>(`[data-action="${action}"]`)?.click();
});

// Leaving a field saves at once (the next click may close the plugin).
app.addEventListener('focusout', (e) => {
  const field = (e.target as HTMLElement).dataset.field;
  if (field === 'wantText' || field === 'refOnly') flushSave();
});
// Best effort when the window goes away with a save still waiting.
window.addEventListener('pagehide', flushSave);

// The prompt text: one click selects all of it, ready for ⌘C.
app.addEventListener('focusin', (e) => {
  const el = e.target as HTMLElement;
  if (el instanceof HTMLTextAreaElement && el.dataset.prompt !== undefined) el.select();
});

// The file input lives outside #app: render() replaces #app's contents, and in
// Figma it runs while the file dialog is open (the window regains focus →
// "refresh" → selection reply → render), so an input inside #app was detached
// before its `change` fired and the file never got read.
const fileInput = document.createElement('input');
fileInput.type = 'file';
fileInput.accept = '.json,application/json';
// Visually hidden rather than `hidden` (display: none): some embedded
// browsers don't deliver `change` for a display:none file input.
fileInput.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;';
fileInput.tabIndex = -1;
fileInput.dataset.file = '';
document.body.append(fileInput);
let lastFile: File | undefined;
const onFilePicked = () => {
  const file = fileInput.files?.[0];
  if (file === undefined || file === lastFile) return;
  lastFile = file;
  void readFile(file);
};
fileInput.addEventListener('change', onFilePicked);
fileInput.addEventListener('input', onFilePicked);

app.addEventListener('dragover', (e) => {
  const drop = (e.target as HTMLElement).closest('[data-drop]');
  if (!drop) return;
  e.preventDefault();
  drop.classList.add('is-over');
});
app.addEventListener('dragleave', (e) => {
  (e.target as HTMLElement).closest('[data-drop]')?.classList.remove('is-over');
});
// A file dropped outside the zone must not navigate the iframe away.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  // Dropped outside the zone on the setup screen: read it anyway.
  if (state.view !== 'setup' || (e.target as HTMLElement | null)?.closest?.('[data-drop]')) return;
  const file = e.dataTransfer?.files[0];
  if (file) void readFile(file);
});
app.addEventListener('drop', (e) => {
  const drop = (e.target as HTMLElement).closest('[data-drop]');
  if (!drop) return;
  e.preventDefault();
  drop.classList.remove('is-over');
  const file = e.dataTransfer?.files[0];
  if (file) void readFile(file);
});

// ---------- browser preview (outside Figma) ----------
// Open dist/ui.html directly: ?sel=none|set|other, ?profile=1 to skip setup.

/** ?profile=1 (shadcn + Base UI), radix, aria, mui, other. */
function previewProfile(which: string | null): ProjectProfile | undefined {
  const make = (base: BaseId, packages: ProjectProfile['packages'], label = BASE_LABELS[base]): ProjectProfile => ({
    v: 1,
    base,
    baseLabel: label,
    packages,
    componentsPath: base === 'shadcn-baseui' ? 'packages/ui' : '',
    decidedBy: { how: 'picked', source: '', note: '' },
    updatedAt: new Date().toISOString(),
  });
  switch (which) {
    case '1':
      // As if packages/ui/package.json was dropped: Base UI plus sonner.
      return {
        ...make('shadcn-baseui', [{ name: '@base-ui/react', version: '^1.4.1' }]),
        extras: [{ name: 'sonner', version: '2.0.7' }],
        decidedBy: { how: 'package.json', source: 'package.json', note: 'Also uses 20 Radix packages — mixed; Base UI chosen.' },
      };
    case 'picked':
      return make('shadcn-baseui', [{ name: '@base-ui/react', version: '' }]);
    case 'radix':
      return make('shadcn-radix', [{ name: 'radix-ui', version: '^1.4.3' }]);
    case 'aria':
      return make('react-aria', [{ name: 'react-aria-components', version: '^1.13.0' }]);
    case 'mui':
      return make('mui', [{ name: '@mui/material', version: '^7.0.0' }]);
    case 'other':
      return make('other', [], 'Chakra UI');
    default:
      return undefined;
  }
}

// Preview data — synthetic example ("Sample DS", made up): a Popover set,
// "Popover · v2" and its plan board (same data as test/sampleDs.ts, rows shortened).
const SRC_ID = '204:118';
const V2_ID = '1310:42';
const BOARD_ID = '1316:7';
const PREVIEW_DRAFT = {
  nodeId: V2_ID,
  name: 'Popover · v2',
  draft: JSON.stringify({ v: 1, sourceNodeId: SRC_ID, sourceName: 'Popover', type: 'Popover', base: 'shadcn-baseui', baseVersion: '^1.4.1', resolvedVersion: '1.4.1', builtFrom: [], look: 'designer', createdAt: '2026-03-02T14:05:00.000Z', updatedAt: '2026-03-03T08:45:00.000Z', boardNodeId: BOARD_ID }),
  mapping: JSON.stringify({
    v: 1,
    rows: [
      { id: 'r1', figma: { kind: 'layer', path: 'Panel' }, code: { kind: 'part', name: 'Popover.Popup' }, source: 'base' },
      { id: 'r2', figma: { kind: 'layer', path: 'Panel/Header/Title' }, code: { kind: 'part', name: 'Popover.Title' }, source: 'base' },
      { id: 'r3', figma: { kind: 'layer', path: 'Panel/Header/Close' }, code: { kind: 'part', name: 'IconButton' }, source: 'extension', note: 'top right of the header, 24×24, ghost; wraps Popover.Close' },
      { id: 'r4', figma: { kind: 'layer', path: 'Panel/Arrow' }, code: { kind: 'part', name: 'Popover.Arrow' }, source: 'base', note: 'the current popover draws no arrow' },
      { id: 'r5', figma: { kind: 'layer', path: 'Panel' }, code: { kind: 'css' }, source: 'styling', note: 'padding 16 (code: 12); radius 12 (code: 8); shadow-md (code: shadow-lg)' },
      { id: 'r6', figma: { kind: 'property', name: 'Side', values: ['Top', 'Bottom', 'Left', 'Right'] }, code: { kind: 'prop', name: 'side', on: 'Popover.Positioner' }, source: 'base' },
      { id: 'r7', figma: { kind: 'property', name: 'Align', values: ['Start', 'Center', 'End'] }, code: { kind: 'prop', name: 'align', on: 'Popover.Positioner' }, source: 'base', note: 'designer\'s Placement=Beside → Side=Right, Align=Start' },
      { id: 'r9', figma: { kind: 'property', name: 'Show close button' }, code: { kind: 'part', name: 'IconButton' }, source: 'extension' },
    ],
  }),
};
/** What layoutOf (code.ts) sends for the preview v2 — synthetic. */
const PREVIEW_LAYOUT: readonly string[] = [
  'Default variant "Side=Bottom, Align=Center" (all 8 variants lay out the same):',
  '- Root: vertical, hug width, hug height, horizontally centered',
  '- Panel: vertical, hug width up to max 320, hug height, gap 12, padding 16',
  '- Panel/Header: horizontal, fill width, hug height, no wrap, gap 8, vertically centered — Title and Close stay on one line',
  '- Panel/Header/Title: text, wraps at the frame’s width, height grows',
];

const PREVIEW_BOARD = {
  nodeId: BOARD_ID,
  name: 'Popover · v2 plan',
  board: JSON.stringify({ v: 1, draftNodeId: V2_ID, sourceNodeId: SRC_ID, updatedAt: '2026-03-03T08:45:00.000Z' }),
};
/** What "selecting on the canvas" gives while picking references in the preview. */
const PREVIEW_PICKED: readonly PickedNode[] = [
  { nodeId: '388:9', name: 'Moodboard — filter panel', nodeType: 'RECTANGLE' },
  { nodeId: '204:131', name: 'Header=Title, Placement=Below', nodeType: 'COMPONENT' },
];

let previewFile: FileInfo | undefined;
/** Saved in sessionStorage, so a reload of the preview is "closing and reopening the plugin". */
const PREVIEW_REQUEST_KEY = 'ds_loop:preview:request';
let previewRequest: RequestRecord | undefined = (() => {
  try {
    const raw = sessionStorage.getItem(PREVIEW_REQUEST_KEY);
    return raw === null ? undefined : (JSON.parse(raw) as RequestRecord);
  } catch {
    return undefined;
  }
})();

function previewSelection(q: URLSearchParams): SelectionInfo {
  const sel = q.get('sel');
  const page = { id: '0:1', name: 'Toast' };
  if (sel === 'other') return { kind: 'not-component', count: 2, page };
  if (sel === 'section') return { kind: 'place', nodeId: '95:1', name: 'Notifications', nodeType: 'SECTION', page };
  if (sel === 'board') return { kind: 'board', nodeId: BOARD_ID, name: PREVIEW_BOARD.name, sourceNodeId: SRC_ID, sourceName: 'Popover' };
  if (sel === 'draft') {
    return { kind: 'component', nodeId: V2_ID, name: PREVIEW_DRAFT.name, pageName: '04 · Overlays', shape: 'set', variantCount: 8, properties: [], stored: undefined, request: undefined, draftOf: { nodeId: SRC_ID, name: 'Popover', request: undefined } };
  }
  if (sel === 'toast') {
    return {
      kind: 'component',
      nodeId: '90:1',
      name: 'Toast',
      pageName: 'Toast',
      shape: 'set',
      variantCount: 3,
      properties: [{ name: 'Type', kind: 'variant', values: ['Success', 'Error', 'Info'] }],
      stored: q.get('type') ? { v: 1, type: q.get('type') ?? '', how: 'picked' } : undefined,
      request: undefined,
      draftOf: undefined,
    };
  }
  if (sel === 'frame') {
    // A freshly drawn component whose name says nothing.
    return { kind: 'component', nodeId: '91:1', name: 'Frame 12', pageName: 'Toast', shape: 'single', variantCount: 1, properties: [], stored: undefined, request: undefined, draftOf: undefined };
  }
  if (sel !== 'set') return { kind: 'none', page };
  return {
    kind: 'component',
    nodeId: SRC_ID,
    name: 'Popover',
    pageName: '04 · Overlays',
    shape: 'set',
    variantCount: 18,
    properties: [
      { name: 'Show close button', kind: 'boolean', values: [] },
      { name: 'Header', kind: 'variant', values: ['None', 'Title', 'Title + description'] },
      { name: 'Placement', kind: 'variant', values: ['Above', 'Below', 'Beside'] },
      { name: 'Density', kind: 'variant', values: ['Compact', 'Comfortable'] },
    ],
    stored: q.get('type') ? { v: 1, type: q.get('type') ?? '', how: 'picked' } : undefined,
    request: previewRequest,
    draftOf: undefined,
  };
}

/** ?draft=1 — the v2 is on the page; &board=0 — without its plan board. */
function previewDraft(q: URLSearchParams, selection: SelectionInfo): MainToUi | undefined {
  const sourceNodeId =
    selection.kind === 'component' ? (selection.draftOf?.nodeId ?? selection.nodeId) : selection.kind === 'board' ? selection.sourceNodeId : undefined;
  if (sourceNodeId === undefined) return undefined;
  const drafts = q.get('draft') === '1' ? [PREVIEW_DRAFT] : [];
  const boards = q.get('board') === '0' ? [] : [PREVIEW_BOARD];
  const lookup = findDraft(sourceNodeId, drafts, boards);
  const found = lookup.kind === 'found';
  return {
    type: 'draft',
    sourceNodeId,
    lookup,
    layout: found ? PREVIEW_LAYOUT : [],
    v2Summary: found ? { shape: 'set', variantCount: 8, properties: [{ name: 'Side', kind: 'variant', values: ['Top', 'Bottom', 'Left', 'Right'] }] } : undefined,
  };
}

function mockMain(msg: UiToMain) {
  const q = new URLSearchParams(location.search);
  const reply = (m: MainToUi) => setTimeout(() => receive(m), 0);
  previewFile ??= q.get('file') === '0' ? { fileKey: undefined, how: 'missing' } : { fileKey: 'DsLoopTestFileKey00001', how: 'api' };
  if (msg.type === 'ready') {
    const selection = previewSelection(q);
    reply({ type: 'init', fileName: 'Preview', profile: previewProfile(q.get('profile')), selection, file: previewFile });
    const d = previewDraft(q, selection);
    if (d) reply(d);
  } else if (msg.type === 'refresh') {
    // Like code.ts: the selection again, then its v2.
    if (!state.picking) reply({ type: 'selection', selection: state.selection });
    const d = previewDraft(q, state.selection);
    if (d) reply(d);
  } else if (msg.type === 'show-node' || msg.type === 'pick-end') {
    const id = msg.type === 'show-node' ? msg.nodeId : msg.subjectNodeId;
    const next = new URLSearchParams(q);
    next.set('sel', id === V2_ID ? 'draft' : id === BOARD_ID ? 'board' : 'set');
    if (id === SRC_ID) next.set('type', 'Popover');
    history.replaceState(null, '', `?${next.toString()}`);
    const selection = previewSelection(next);
    reply({ type: 'selection', selection });
    const d = previewDraft(next, selection);
    if (d) reply(d);
  } else if (msg.type === 'pick-start') {
    reply({ type: 'pick-selection', nodes: [] });
    setTimeout(() => receive({ type: 'pick-selection', nodes: PREVIEW_PICKED }), 900);
  } else if (msg.type === 'save-passport' && state.selection.kind === 'component' && state.selection.passport) {
    reply({
      type: 'selection',
      selection: { ...state.selection, passport: review(state.selection.passport, msg.decisions, String(Date.now())) },
    });
    reply({ type: 'passport-result', nodeId: msg.nodeId });
  } else if (msg.type === 'save-request') {
    previewRequest = msg.record;
    try {
      sessionStorage.setItem(PREVIEW_REQUEST_KEY, JSON.stringify(msg.record));
    } catch {
      /* preview only */
    }
  } else if (msg.type === 'save-file-key') {
    previewFile = { fileKey: msg.fileKey, how: 'pasted' };
    reply({ type: 'file', file: previewFile });
  } else if (msg.type === 'cache-get') {
    let value: unknown;
    try {
      const raw = sessionStorage.getItem(msg.key);
      value = raw === null ? undefined : (JSON.parse(raw) as unknown);
    } catch {
      value = undefined;
    }
    reply({ type: 'cache-value', id: msg.id, value });
  } else if (msg.type === 'cache-set') {
    try {
      sessionStorage.setItem(msg.key, JSON.stringify(msg.value));
    } catch {
      /* preview only */
    }
  } else if (msg.type === 'save-profile') {
    reply({ type: 'profile-saved', profile: msg.profile });
  } else if (msg.type === 'save-integrations' && state.profile !== undefined) {
    reply({ type: 'profile', profile: { ...state.profile, integrations: msg.integrations } });
  } else if (msg.type === 'save-type' && state.selection.kind === 'component') {
    reply({ type: 'selection', selection: { ...state.selection, stored: msg.record } });
  }
}

// Preview only: lets a browser console play the main thread.
if (!inFigma) (window as unknown as { dsLoopReceive: typeof receive }).dsLoopReceive = receive;

render();
send({ type: 'ready' });
