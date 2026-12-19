// A small stand-in for the Figma main-thread API, enough to run dist/code.js
// (the real bundle) in a vm: nodes with shared plugin data, a page with a
// selection, the UI channel. Data lives on the node objects, so a second run
// of the bundle on the same nodes is "closing and reopening the plugin".
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

type Data = Map<string, string>;

export interface MockNode {
  id: string;
  name: string;
  type: string;
  parent: MockNode | null;
  children: MockNode[];
  shared: Data;
  componentPropertyDefinitions?: Record<string, unknown>;
  getSharedPluginDataKeys(ns: string): string[];
  getSharedPluginData(ns: string, key: string): string;
  setSharedPluginData(ns: string, key: string, value: string): void;
  getPluginData(key: string): string;
  setPluginData(key: string, value: string): void;
}

export function node(id: string, type: string, name: string, parent: MockNode | null = null): MockNode {
  const shared: Data = new Map();
  const own: Data = new Map();
  const n: MockNode = {
    id,
    name,
    type,
    parent,
    children: [],
    shared,
    componentPropertyDefinitions: type === 'COMPONENT_SET' || type === 'COMPONENT' ? {} : undefined,
    getSharedPluginDataKeys: ns => [...shared].filter(([key, value]) => key.startsWith(ns + '/') && value).map(([key]) => key.slice(ns.length + 1)),
    getSharedPluginData: (ns, key) => shared.get(`${ns}/${key}`) ?? '',
    setSharedPluginData: (ns, key, value) => void shared.set(`${ns}/${key}`, value),
    getPluginData: (key) => own.get(key) ?? '',
    setPluginData: (key, value) => void own.set(key, value),
  };
  parent?.children.push(n);
  return n;
}

export interface World {
  root: MockNode;
  page: MockNode & { selection: MockNode[] };
  byId: Map<string, MockNode>;
}

export function world(): World {
  const root = node('0:0', 'DOCUMENT', 'DS');
  const page = Object.assign(node('0:1', 'PAGE', 'Tooltips', root), { selection: [] as MockNode[] });
  return { root, page, byId: new Map([[root.id, root], [page.id, page]]) };
}

export function add(w: World, n: MockNode): MockNode {
  w.byId.set(n.id, n);
  return n;
}

/** Runs the plugin bundle once ("opens the plugin"). */
export function openPlugin(w: World, fileKey = 'DsLoopMockFileKey00000000') {
  const posted: Array<Record<string, unknown>> = [];
  const handlers = new Map<string, () => void>();
  type Change = { id: string; node: MockNode; type: string; properties: string[] };
  let documentHandler: ((event: { documentChanges: Change[] }) => void) | undefined;
  const ui = {
    postMessage: (m: Record<string, unknown>) => void posted.push(m),
    onmessage: undefined as undefined | ((m: unknown) => Promise<void>),
  };
  const page = Object.assign(w.page, {
    on: () => undefined,
    off: () => undefined,
    findAllWithCriteria: ({ sharedPluginData }: { sharedPluginData: { namespace: string; keys: string[] } }) =>
      [...w.byId.values()].filter((n) => sharedPluginData.keys.some((k) => n.getSharedPluginData(sharedPluginData.namespace, k) !== '')),
  });
  const figma = {
    showUI: () => undefined,
    base64Encode: (bytes: Uint8Array) => Buffer.from(bytes).toString('base64'),
    ui,
    root: w.root,
    fileKey,
    currentPage: page,
    loadAllPagesAsync: async () => undefined,
    on: (ev: string, fn: () => void) => {
      if (ev === 'documentchange') documentHandler = fn;
      else handlers.set(ev, fn);
    },
    notify: () => undefined,
    getNodeByIdAsync: async (id: string) => w.byId.get(id) ?? null,
    setCurrentPageAsync: async () => undefined,
    viewport: { scrollAndZoomIntoView: () => undefined },
    clientStorage: { getAsync: async () => undefined, setAsync: async () => undefined },
  };
  const code = readFileSync(new URL('../../dist/code.js', import.meta.url), 'utf8');
  runInNewContext(code, { figma, __html__: '', setTimeout, clearTimeout, console });
  const send = async (m: Record<string, unknown>) => {
    await ui.onmessage?.(m);
    await new Promise((r) => setTimeout(r, 0));
  };
  const select = async (...nodes: MockNode[]) => {
    w.page.selection = nodes;
    handlers.get('selectionchange')?.();
    await new Promise((r) => setTimeout(r, 0));
  };
  const change = async (node: MockNode, ...properties: string[]) => {
    if (!documentHandler) throw Error('No documentchange listener');
    documentHandler({ documentChanges: [{ id: node.id, node, type: 'PROPERTY_CHANGE', properties }] });
    await new Promise(r => setTimeout(r, 0));
  };
  return { posted, send, select, change };
}
