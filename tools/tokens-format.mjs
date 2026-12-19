export const SCHEMA = 'https://www.designtokens.org/schemas/2025.10/';
export const EXT = 'dev.ds-loop';
export const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const token = (x) => object(x) && (Object.hasOwn(x, '$value') || Object.hasOwn(x, '$ref'));
export const own = (x, key) => x && Object.hasOwn(x, key) ? x[key] : undefined;
export const slug = (s) => s.trim().replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const pointerPart = (s) => encodeURIComponent(s.replaceAll('~', '~0').replaceAll('/', '~1'));
export const json = (x) => JSON.stringify(x, null, 2) + '\n';
export const metadata = (x) => x?.$extensions?.[EXT];

export function atPointer(root, pointer) {
  if (pointer === '#') return root;
  if (!pointer.startsWith('#/')) throw Error('Unsupported JSON pointer ' + pointer);
  const value = decodeURIComponent(pointer.slice(2)).split('/').reduce((x, key) =>
    own(x, key.replaceAll('~1', '/').replaceAll('~0', '~')), root);
  if (value === undefined) throw Error('Unresolved JSON pointer ' + pointer);
  return value;
}

export function put(root, parts, entry) {
  let group = root;
  for (const part of parts) {
    if (part.startsWith('$') && part !== '$root' || /[.{}]/.test(part) || !part)
      throw Error('Invalid DTCG name ' + part);
    if (token(group)) throw Error('Token path conflicts with group ' + parts.join('.'));
    if (!Object.hasOwn(group, part)) Object.defineProperty(group, part, { value: {}, enumerable: true, writable: true });
    group = group[part];
  }
  if (Object.keys(group).length) throw Error('Duplicate token path ' + parts.join('.'));
  Object.assign(group, entry);
}

function mergeGroups(base, overlay) {
  const merged = { ...base };
  for (const [key, value] of Object.entries(overlay)) {
    const old = own(base, key);
    const next = !key.startsWith('$') && object(old) && object(value) && !token(old) && !token(value)
      ? mergeGroups(old, value) : value;
    Object.defineProperty(merged, key, { value: next, enumerable: true, writable: true, configurable: true });
  }
  return merged;
}

function expandGroups(document) {
  function expand(group, stack = []) {
    if (stack.includes(group)) throw Error('Circular DTCG group extension');
    let tree = group;
    if (Object.hasOwn(group, '$extends')) {
      const ref = group.$extends;
      const inherited = ref.startsWith('#') ? atPointer(document, ref) :
        /^\{[^{}]+\}$/.test(ref) ? ref.slice(1, -1).split('.').reduce(own, document) : undefined;
      if (!object(inherited) || token(inherited)) throw Error('Invalid DTCG group reference ' + ref);
      const { $extends, ...local } = group;
      tree = mergeGroups(expand(inherited, [...stack, group]), local);
    }
    return Object.fromEntries(Object.entries(tree).map(([key, v]) =>
      [key, !key.startsWith('$') && object(v) && !token(v) ? expand(v, [...stack, group]) : v]));
  }
  return expand(document);
}

// Resolver sources can be inline, point to a set, or be read through a local-file loader.
function resolverEntries(doc, load) {
  function deref(x, root, read, stack = []) {
    if (!x?.$ref) return { x, root, read, stack };
    const { $ref, ...rest } = x;
    if (stack.some((edge) => edge[0] === root && edge[1] === $ref)) throw Error('Circular resolver reference ' + $ref);
    const [file, fragment = ''] = $ref.split('#', 2);
    if (file && !read) throw Error('External resolver source needs a local loader ' + $ref);
    const next = file ? read(file) : { doc: root, load: read };
    if (fragment.startsWith('/resolutionOrder/')) throw Error('Invalid resolver reference ' + $ref);
    const ref = deref(atPointer(next.doc, '#' + fragment), next.doc, next.load, [...stack, [root, $ref]]);
    return { ...ref, x: { ...ref.x, ...rest } };
  }
  function sourcesToTree(sources, root, read, stack) {
    if (!Array.isArray(sources)) throw Error('Invalid resolver sources');
    return sources.reduce((tree, source) => {
      const ref = deref(source, root, read, stack);
      if (!object(ref.x) || ref.x.contexts) throw Error('Invalid resolver source');
      return mergeGroups(tree, ref.x.sources ? sourcesToTree(ref.x.sources, ref.root, ref.read, ref.stack) : ref.x);
    }, {});
  }
  return doc.resolutionOrder.map((entry) => {
    const { x, root, read, stack } = deref(entry, doc, load);
    const name = x.name ?? entry.$ref?.split('/').at(-1);
    if (!x.contexts) return { name, tree: sourcesToTree(x.sources, root, read, stack) };
    const contexts = Object.entries(x.contexts).map(([label, sources]) => [label, sourcesToTree(sources, root, read, stack)]);
    if (!contexts.length || x.default !== undefined && !Object.hasOwn(x.contexts, x.default))
      throw Error('Invalid resolver contexts or default');
    return { name, contexts, default: x.default ?? contexts[0][0] };
  });
}

export function bundleResolver(doc, load) {
  if (!Array.isArray(doc.resolutionOrder)) return doc;
  if (doc.version !== '2025.10') throw Error('Expected DTCG Resolver version 2025.10');
  const resolutionOrder = resolverEntries(doc, load).map((entry, i) => {
    const name = entry.name ?? 'set-' + i;
    return entry.contexts ? { type: 'modifier', name, default: entry.default,
      contexts: Object.fromEntries(entry.contexts.map(([key, tree]) => [key, [tree]])) } :
      { type: 'set', name, sources: [entry.tree] };
  });
  return { $schema: SCHEMA + 'resolver.json', version: doc.version, resolutionOrder };
}

export function views(doc, load) {
  const entries = Array.isArray(doc.resolutionOrder) ? resolverEntries(doc, load) : [{ tree: doc }];
  function treeFor(mode) {
    return expandGroups(entries.reduce((tree, entry) => {
      const context = entry.contexts?.find(([label]) => slug(label) === mode) ??
        entry.contexts?.find(([label]) => label === entry.default);
      return mergeGroups(tree, entry.tree ?? context[1]);
    }, {}));
  }
  const modes = new Set(['']);
  for (const entry of entries) for (const [label] of entry.contexts ?? []) modes.add(slug(label));
  return new Map([...modes].map((mode) => [mode, readTokens(treeFor(mode))]));
}

export function readTokens(tree) {
  const entries = new Map();
  function visit(group, parts, inherited) {
    for (const [key, x] of Object.entries(group)) {
      if (key.startsWith('$') && key !== '$root' || !object(x)) continue;
      const path = [...parts, key];
      const id = path.join('.');
      if (token(x) || metadata(x)?.native) {
        entries.set(id, { path, name: metadata(x)?.name ?? path.filter((p) => p !== '$root').join('/'),
          type: x.$type ?? group.$type ?? inherited, raw: x.$value, ref: x.$ref, meta: metadata(x) });
      }
      if (!token(x)) visit(x, path, group.$type ?? inherited);
    }
  }
  visit(tree, []);
  const resolving = new Set();
  function resolve(e) {
    if (Object.hasOwn(e, 'value') || e.error) return e.value;
    if (resolving.has(e)) throw Error('Circular alias ' + e.path.join('.'));
    resolving.add(e);
    const lookup = (id) => {
      const target = entries.get(id);
      if (!target) throw Error('Unresolved alias ' + id);
      const value = resolve(target);
      if (target.error) throw Error(target.error);
      return value;
    };
    const pointer = (ref) => {
      const path = decodeURIComponent(ref.slice(2)).split('/').map((x) => x.replaceAll('~1', '/').replaceAll('~0', '~'));
      const valueKey = path.indexOf('$value');
      if (valueKey < 0) return lookup(path.join('.'));
      return path.slice(valueKey + 1).reduce(own, lookup(path.slice(0, valueKey).join('.')));
    };
    function unpack(v) {
      if (typeof v === 'string' && /^\{[^{}]+\}$/.test(v)) return lookup(v.slice(1, -1));
      if (Array.isArray(v)) return v.map(unpack);
      if (object(v)) return typeof v.$ref === 'string' ? pointer(v.$ref) :
        Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unpack(x)]));
      return v;
    }
    try {
      if (e.meta?.native) throw Error(e.meta.native.reason ?? 'No DTCG equivalent');
      e.value = e.ref ? pointer(e.ref) : unpack(e.raw);
      if (e.value === undefined) throw Error('Token reference has no value');
      const alias = typeof e.raw === 'string' && /^\{[^{}]+\}$/.test(e.raw) ? entries.get(e.raw.slice(1, -1)) : undefined;
      const refToken = e.ref?.startsWith('#/') && entries.get(decodeURIComponent(e.ref.slice(2)).split('/')
        .filter((key) => key !== '$value').map((key) => key.replaceAll('~1', '/').replaceAll('~0', '~')).join('.'));
      e.type ??= alias?.type ?? refToken?.type;
      if (!e.type) throw Error('Missing DTCG type');
    } catch (error) {
      e.error = error.message;
    } finally {
      resolving.delete(e);
    }
    return e.value;
  }
  for (const e of entries.values()) resolve(e);
  return entries;
}

export function resolver(base, contexts, defaultMode) {
  if (!Object.keys(contexts).length) return { $schema: SCHEMA + 'format.json', ...base };
  return { $schema: SCHEMA + 'resolver.json', version: '2025.10', resolutionOrder: [
    { type: 'set', name: 'base', sources: [base] },
    { type: 'modifier', name: 'theme', default: defaultMode, contexts },
  ] };
}

export function combineFigma(batches) {
  const order = new Map();
  for (const batch of batches) {
    if (!Array.isArray(batch.resolutionOrder)) throw Error('Expected a Figma token batch');
    for (const entry of batch.resolutionOrder) {
      const old = order.get(entry.name);
      if (!old) order.set(entry.name, entry);
      else if (entry.contexts && old.contexts && old.default === entry.default &&
        JSON.stringify(Object.keys(old.contexts)) === JSON.stringify(Object.keys(entry.contexts))) {
        order.set(entry.name, { ...old, contexts: Object.fromEntries(Object.entries(old.contexts)
          .map(([label, sources]) => [label, [...sources, ...entry.contexts[label]]])) });
      } else if (old.sources && entry.sources) order.set(entry.name, { ...old, sources: [...old.sources, ...entry.sources] });
      else throw Error('Figma modes changed during export. Repeat the inventory and export.');
    }
  }
  return { $schema: SCHEMA + 'resolver.json', version: '2025.10', resolutionOrder: [...order.values()] };
}
