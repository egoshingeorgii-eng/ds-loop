import { createHash } from 'node:crypto';
import { object, slug } from './tokens-format.mjs';

const weights = ['thin', 'extralight', 'light', 'normal', 'medium', 'semibold', 'bold', 'extrabold', 'black'];
const tokenId = (e) => e.path.join('.');
const id = (...parts) => 'token-' + createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 20);
const typePrefixes = {
  color: /^(?:colors?|paints?)-/,
  dimension: /^(?:dimensions?|sizing)-/,
  typography: /^(?:typography|text)-/,
  shadow: /^(?:shadows?|effects?)-/,
};
function nameKey(e) {
  const name = slug(e.meta?.css?.slice(2) ?? e.path.filter((s) => s !== '$root').join('-'));
  return name.replace(typePrefixes[e.type] ?? /(?!)$/, '');
}
function names(e) {
  const values = [nameKey(e), slug(e.name), slug(e.name).replace(typePrefixes[e.type] ?? /(?!)$/, '')];
  return new Set(values.filter(Boolean));
}

function rgbFromPolar(space, [h, a, b]) {
  const hue = (h % 360 + 360) % 360;
  if (space === 'hwb') {
    if (a + b >= 1) return [a / (a + b), a / (a + b), a / (a + b)];
    return rgbFromPolar('hsl', [hue, 1, 0.5]).map((v) => v * (1 - a - b) + a);
  }
  const chroma = (1 - Math.abs(2 * b - 1)) * a;
  const x = chroma * (1 - Math.abs((hue / 60) % 2 - 1));
  return [[chroma, x, 0], [x, chroma, 0], [0, chroma, x], [0, x, chroma], [x, 0, chroma], [chroma, 0, x]]
    [Math.floor(hue / 60)].map((v) => v + b - chroma / 2);
}

const multiply = (matrix, vector) => matrix.map((row) => row.reduce((sum, n, i) => sum + n * vector[i], 0));
const linear = (v) => Math.abs(v) <= 0.04045 ? v / 12.92 : Math.sign(v) * ((Math.abs(v) + 0.055) / 1.055) ** 2.4;
const srgb = (v) => Math.abs(v) <= 0.0031308 ? v * 12.92 : Math.sign(v) * (1.055 * Math.abs(v) ** (1 / 2.4) - 0.055);
const xyzToRgb = [[3.24097, -1.53738, -0.49861], [-0.96924, 1.87597, 0.04156], [0.05563, -0.20398, 1.05697]];

function linearRgb({ colorSpace, components }) {
  const c = components.map((v) => v === 'none' ? 0 : v);
  if (colorSpace === 'srgb') return c.map(linear);
  if (colorSpace === 'srgb-linear') return c;
  if (colorSpace === 'hsl' || colorSpace === 'hwb') return rgbFromPolar(colorSpace, [c[0], c[1] / 100, c[2] / 100]).map(linear);
  if (colorSpace === 'display-p3') return multiply(xyzToRgb, multiply(
    [[0.48657, 0.26567, 0.19822], [0.22897, 0.69174, 0.07929], [0, 0.04511, 1.04394]], c.map(linear)));
  if (colorSpace === 'xyz-d65') return multiply(xyzToRgb, c);
  if (colorSpace === 'oklch' || colorSpace === 'oklab') {
    const [l, a, b] = colorSpace === 'oklch' ? [c[0], c[1] * Math.cos(c[2] * Math.PI / 180),
      c[1] * Math.sin(c[2] * Math.PI / 180)] : c;
    const lms = multiply([[1, 0.3963377774, 0.2158037573], [1, -0.1055613458, -0.0638541728],
      [1, -0.0894841775, -1.291485548]], [l, a, b]).map((v) => v ** 3);
    return multiply([[4.0767416621, -3.3077115913, 0.2309699292], [-1.2684380046, 2.6097574011, -0.3413193965],
      [-0.0041960863, -0.7034186147, 1.707614701]], lms);
  }
}

function normalize(x, rootPx) {
  if (Array.isArray(x)) return x.map((v) => normalize(v, rootPx));
  if (!object(x)) return x;
  if (x.colorSpace && Array.isArray(x.components)) {
    const rgb = linearRgb(x);
    return [...(rgb ? ['srgb', ...rgb.map(srgb)] : [x.colorSpace, ...x.components]), x.alpha ?? 1];
  }
  if (x.unit === 'px' || x.unit === 'rem') return x.value * (x.unit === 'rem' ? rootPx : 1);
  if (x.unit === 's' || x.unit === 'ms') return x.value * (x.unit === 's' ? 1000 : 1);
  return Object.fromEntries(Object.entries(x).filter(([k, v]) => k !== 'inset' || v)
    .map(([k, v]) => [k, normalize(v, rootPx)]));
}
function equal(x, y) {
  if (typeof x === 'number' && typeof y === 'number') return Math.abs(x - y) <= 0.00001;
  if (Array.isArray(x) && Array.isArray(y)) return x.length === y.length && x.every((v, i) => equal(v, y[i]));
  if (object(x) && object(y)) return Object.keys(x).length === Object.keys(y).length &&
    Object.keys(x).every((k) => Object.hasOwn(y, k) && equal(x[k], y[k]));
  return x === y;
}

function value(e, rootPx) {
  const v = normalize(e.value, rootPx);
  if (e.type === 'shadow' || e.type === 'fontFamily') return Array.isArray(v) ? v : [v];
  if (e.type === 'fontWeight' && typeof v === 'string') {
    const index = weights.indexOf(slug(v).replaceAll('-', ''));
    return index < 0 ? v : (index + 1) * 100;
  }
  return v;
}
function equalValue(a, b, rootPx) {
  if (!a || !b || a.error || b.error || a.type !== b.type) return false;
  const x = value(a, rootPx), y = value(b, rootPx);
  if (a.type === 'color' && x[0] === 'srgb' && y[0] === 'srgb') {
    // Half an 8-bit sRGB step allows the rounding used by hex literals and Figma.
    return x.slice(1).every((v, i) => Math.abs(v - y[i + 1]) <= 0.5 / 255 + 1e-5);
  }
  return equal(x, y);
}

function indexViews(views) {
  const all = new Map();
  for (const view of views.values()) for (const [key, e] of view) if (!all.has(key)) all.set(key, e);
  return all;
}

function pairByName(figma, code) {
  const pairs = new Map();
  const remaining = new Map(code);
  function pass(keys) {
    const candidates = new Map(), counts = new Map();
    const byName = new Map();
    for (const [key, e] of remaining) for (const name of keys(e)) {
      if (!byName.has(name)) byName.set(name, []);
      byName.get(name).push(key);
    }
    for (const [key, e] of figma) {
      if (pairs.has(key)) continue;
      const hits = [...new Set([...keys(e)].flatMap((name) => byName.get(name) ?? []))];
      for (const hit of hits) counts.set(hit, (counts.get(hit) ?? 0) + 1);
      if (hits.length === 1) candidates.set(key, hits[0]);
    }
    for (const [key, hit] of candidates) if (counts.get(hit) === 1) {
      pairs.set(key, hit);
      remaining.delete(hit);
    }
  }
  pass((e) => [slug(e.path.filter((s) => s !== '$root').join('-'))]);
  pass(names);
  return { pairs, remaining };
}

function at(views, mode, key) {
  return (views.get(mode) ?? views.get('')).get(key);
}
function compareModes(a, b) {
  return [...new Set([...a.keys(), ...b.keys()])].sort();
}
const describe = (e) => !e ? 'Missing' : e.error ? 'Unverified (' + e.error + ')' :
  typeof e.value === 'string' ? e.value : JSON.stringify(e.value);

function changeValue(f, c, rootPx) {
  const v = f?.meta?.variable;
  if (!v || v.inherited || !c || c.error || f.error || f.type !== c.type || typeof f.raw === 'string' && /^\{[^{}]+\}$/.test(f.raw)) return;
  const after = (() => {
    if (c.type === 'color' && v.type === 'COLOR') {
      const rgb = linearRgb(c.value)?.map(srgb);
      if (!rgb || rgb.some((n) => n < -1e-5 || n > 1 + 1e-5)) return;
      const [r, g, b] = rgb.map((n) => Math.min(1, Math.max(0, n)));
      return { r, g, b, a: c.value.alpha ?? 1 };
    }
    if (v.type === 'FLOAT' && ['number', 'dimension', 'fontWeight'].includes(c.type)) return value(c, rootPx);
    if (v.type === 'STRING' && c.type === 'fontFamily' && value(c, rootPx).length === 1) return value(c, rootPx)[0];
  })();
  if (after === undefined || typeof after === 'number' && !Number.isFinite(after)) return;
  return { kind: 'value', id: v.id, collectionId: v.collectionId, modeId: v.modeId, before: v.raw, after };
}

export function diffTokens(figmaViews, codeViews, { target = 'anchor', rootPx = 16, previous = [] } = {}) {
  const modes = compareModes(figmaViews, codeViews);
  const figma = indexViews(figmaViews), code = indexViews(codeViews);
  for (const [key, source] of code) {
    const target = code.get(source.meta?.alias);
    if (target && nameKey(target) === nameKey(source) &&
      modes.every((mode) => at(codeViews, mode, key)?.meta?.alias === tokenId(target))) code.delete(key);
  }
  const { pairs, remaining } = pairByName(figma, code);
  const rows = new Map();
  function add(kind, f, c, mode, edit, identity = kind, knownFigma = f, knownCode = c) {
    const stableFigma = knownFigma?.meta?.variable?.id ?? knownFigma?.meta?.styleId ?? (knownFigma && tokenId(knownFigma));
    const stableMode = mode === undefined ? null : [f?.meta?.variable?.modeId ?? '', mode];
    const key = kind === 'match' ? identity : id(identity, stableFigma ?? (knownCode && tokenId(knownCode)), stableMode);
    const title = kind === 'match' ? (f?.name ?? c.name) + ' · aligned' :
      kind === 'missing-code' ? f.name + ' · missing in code' :
      kind === 'missing-figma' ? c.name + ' · missing in Figma' :
      kind === 'name' ? f.name + ' / ' + c.name + ' · different names' :
      (knownFigma?.name ?? knownCode.name) + ' · ' + (mode || f?.meta?.variable?.mode || 'default') + (kind === 'unchecked' ? ' · unverified' : ' · different values');
    const figmaText = f ? f.name + ' · ' + describe(f) : 'Missing';
    const codeText = c ? c.name + ' · ' + describe(c) : 'Missing';
    const refs = [knownFigma?.meta?.variable?.id ?? knownFigma?.meta?.styleId ?? (knownFigma && 'Figma ' + tokenId(knownFigma)), knownCode?.meta?.ref ?? (knownCode && 'code ' + tokenId(knownCode))].filter(Boolean);
    const proposal = edit?.kind === 'value' ? 'Update this local Figma variable in ' + (mode || f?.meta?.variable?.mode || 'its default mode') + ' to match the product.' :
      edit?.kind === 'rename' ? 'Rename this local Figma variable to ' + edit.after + ', preserving its ID and bindings.' : undefined;
    rows.set(key, {
      id: key, target, area: 'Tokens', kind: 'css', title, figma: figmaText, code: codeText,
      ref: refs.join(' / '), status: kind === 'unchecked' ? 'unchecked' : kind === 'match' ? 'match' : 'difference',
      token: { reason: kind, ...(knownFigma ? { figma: tokenId(knownFigma) } : {}), ...(knownCode ? { code: tokenId(knownCode) } : {}),
        ...(mode !== undefined ? { mode } : {}), ...(edit ? { edit } : {}) },
      ...(proposal ? { edit: 'update', proposal } : {}),
    });
  }
  function comparePair(f, c) {
    const sameDefault = equalValue(at(figmaViews, '', f), at(codeViews, '', c), rootPx);
    const checked = new Set();
    for (const mode of modes) {
      const a = at(figmaViews, mode, f), b = at(codeViews, mode, c);
      const kind = a?.error || b?.error ? 'unchecked' : equalValue(a, b, rootPx) ? '' : 'value';
      if (!kind) continue;
      const modeKey = a?.meta?.variable?.modeId ?? mode;
      const signature = JSON.stringify([kind, modeKey, a?.value, b?.value, a?.error, b?.error]);
      if (checked.has(signature) && mode) continue;
      checked.add(signature);
      // A code-only mode must not update the Figma default shared by other modes.
      const defaultFigma = at(figmaViews, '', f);
      const sameFigmaDefault = mode && (a?.meta?.variable?.modeId === defaultFigma?.meta?.variable?.modeId);
      const patch = kind === 'value' && (!sameFigmaDefault || !sameDefault &&
        equalValue(b, at(codeViews, '', c), rootPx)) ? changeValue(a, b, rootPx) : undefined;
      add(kind, a, b, mode, patch, 'value', figma.get(f), code.get(c));
    }
  }

  for (const [f, c] of pairs) comparePair(f, c);
  const differentNames = new Map(), reverse = new Map();
  for (const [f, a] of figma) {
    if (pairs.has(f) || a.error) continue;
    for (const [c, b] of remaining) {
      if (b.error || a.type !== b.type || !modes.every((mode) => equalValue(at(figmaViews, mode, f), at(codeViews, mode, c), rootPx))) continue;
      if (!differentNames.has(f)) differentNames.set(f, []);
      differentNames.get(f).push(c);
      reverse.set(c, (reverse.get(c) ?? 0) + 1);
    }
  }
  for (const [f, a] of figma) {
    if (pairs.has(f)) continue;
    const matches = differentNames.get(f) ?? [];
    const c = matches.length === 1 && reverse.get(matches[0]) === 1 ? matches[0] : undefined;
    if (c) {
      const b = code.get(c);
      const v = a.meta?.variable;
      const after = b.meta?.css?.slice(2) ?? b.name;
      const rename = v && after && after !== a.name && ![...figma.values()].some((e) =>
        e.meta?.variable?.collectionId === v.collectionId && e.name === after)
        ? { kind: 'rename', id: v.id, collectionId: v.collectionId, before: a.name, after } : undefined;
      add('name', a, b, undefined, rename);
      remaining.delete(c);
    } else add(a.error ? 'unchecked' : 'missing-code', a);
  }
  for (const b of remaining.values()) add(b.error ? 'unchecked' : 'missing-figma', undefined, b);
  for (const row of previous) {
    if (row.target !== target || !row.token || rows.has(row.id)) continue;
    const { figma: f, code: c, mode = '' } = row.token;
    const oldVariable = row.token.edit?.id;
    const a = at(figmaViews, mode, f) ?? (oldVariable && [...(figmaViews.get(mode) ?? figmaViews.get('')).values()]
      .find((e) => e.meta?.variable?.id === oldVariable));
    const b = at(codeViews, mode, c);
    const pairedCode = a && pairs.get(tokenId(a));
    const pairedFigma = b && [...pairs].find(([, key]) => key === tokenId(b))?.[0];
    const actualFigma = a || (pairedFigma && at(figmaViews, mode, pairedFigma));
    const actualCode = b || (pairedCode && at(codeViews, mode, pairedCode));
    if (actualFigma && actualCode && pairs.get(tokenId(actualFigma)) === tokenId(actualCode) &&
      equalValue(actualFigma, actualCode, rootPx)) add('match', actualFigma, actualCode, row.token.mode, undefined, row.id);
  }
  return [...rows.values()].sort((a, b) => a.id.localeCompare(b.id));
}

function utilities(e) {
  const parts = e.path.filter((s) => s !== '$root');
  const css = e.meta?.css?.slice(2) ?? slug(parts.join('-'));
  const nativeName = e.meta?.utility ?? (parts.at(-1) === 'DEFAULT' ? '' : slug(parts.slice(1).join('-')));
  const prefix = (names) => names.map((name) => name + (nativeName ? '-' + nativeName : ''));
  if (e.type === 'color' && (/^colors?$/.test(parts[0]) || css.startsWith('color-'))) {
    const suffix = e.meta?.utility ?? css.replace(/^colors?-/, '');
    return ['bg', 'text', 'border', 'fill', 'stroke', 'ring'].map((p) => p + '-' + suffix);
  }
  if (e.type === 'color') return ['bg', 'text', 'border', 'fill', 'stroke', 'ring'].map((p) => p + '-' + css);
  if (e.type === 'dimension' && !css.includes('--')) {
    if (/^radius(?:-|$)/.test(css)) return [css.replace(/^radius/, 'rounded')];
    if (/^spacing-/.test(css)) return ['p', 'px', 'py', 'pt', 'pr', 'pb', 'pl', 'm', 'mx', 'my', 'mt', 'mr', 'mb', 'ml',
      'gap', 'gap-x', 'gap-y', 'space-x', 'space-y', 'size', 'w', 'h', 'min-w', 'min-h', 'max-h', 'max-w',
      'top', 'left', 'right', 'bottom', 'inset'].map((p) => p + '-' + (e.meta?.utility ?? css.slice(8)));
    const byGroup = { padding: ['p'], margin: ['m'], width: ['w'], height: ['h'], 'max-width': ['max-w'],
      gap: ['gap'], 'border-width': ['border'], tracking: ['tracking'] };
    if (byGroup[parts[0]]) return prefix(byGroup[parts[0]]);
  }
  if (e.type === 'shadow' && /^shadow(?:-|$)/.test(css)) return [css];
  if (e.type === 'fontFamily' && /^font-/.test(css)) return [css];
  if (e.type === 'fontWeight' && /^font-weight-/.test(css)) return [css.replace('font-weight-', 'font-')];
  if (e.type === 'number' && /^leading-/.test(css)) return [css];
  return [];
}

export function classMap(figmaViews, codeViews, rootPx = 16) {
  const figma = figmaViews.get(''), code = codeViews.get('');
  const modes = compareModes(figmaViews, codeViews);
  const named = pairByName(figma, code).pairs;
  const reverse = new Map([...named].map(([f, c]) => [c, f]));
  const classes = new Map();
  const namesByKind = new Map();
  for (const e of figma.values()) {
    const kind = e.meta?.variable ? 'variable' : e.meta?.styleType;
    const key = kind + '/' + e.name;
    namesByKind.set(key, (namesByKind.get(key) ?? 0) + 1);
  }
  const put = (key, e) => {
    const kind = e.meta?.variable ? 'variable' : e.meta?.styleType;
    if (namesByKind.get(kind + '/' + e.name) > 1) return;
    if (!classes.has(key)) classes.set(key, e.name);
    else if (classes.get(key) !== e.name) classes.set(key, null);
  };
  for (const [key, c] of code) {
    if (c.error) continue;
    const classNames = utilities(c);
    const matches = (f) => modes.every((mode) => equalValue(at(figmaViews, mode, tokenId(f)), at(codeViews, mode, key), rootPx));
    const candidates = [...figma.values()].filter((f) => !f.error && c.type === f.type &&
      (c.type === 'shadow' ? f.meta?.styleType === 'EFFECT' : !!f.meta?.variable));
    const namedFigma = figma.get(reverse.get(key));
    const hit = candidates.includes(namedFigma) ? (matches(namedFigma) ? [namedFigma] : []) :
      classNames.length && c.type !== 'dimension' ? candidates.filter(matches) : [];
    if (hit.length === 1) for (const cls of classNames) put(cls, hit[0]);

    const css = c.meta?.css?.slice(2) ?? slug(c.path.join('-'));
    if (c.type !== 'dimension' || !/^text-[\w-]+$/.test(css)) continue;
    const line = [...code.values()].find((e) => e.meta?.css === '--' + css + '--line-height');
    const letter = [...code.values()].find((e) => e.meta?.css === '--' + css + '--letter-spacing');
    const weightToken = [...code.values()].find((e) => e.meta?.css === '--' + css + '--font-weight');
    for (const style of figma.values()) {
      if (style.type !== 'typography' || style.error || /italic|oblique/i.test(style.meta?.figma?.fontName?.style ?? '')) continue;
      const weight = value({ type: 'fontWeight', value: style.value.fontWeight }, rootPx);
      const matchesStyle = modes.every((mode) => {
        const f = at(figmaViews, mode, tokenId(style)), size = at(codeViews, mode, key);
        if (!f || f.error || !size || size.error) return false;
        const px = normalize(size.value, rootPx);
        return equal(normalize(f.value.fontSize, rootPx), px) && equal(f.value.fontWeight, style.value.fontWeight) &&
          (!line || equal(f.value.lineHeight, line.type === 'dimension' ? normalize(at(codeViews, mode, tokenId(line))?.value, rootPx) / px :
            at(codeViews, mode, tokenId(line))?.value)) &&
          (!letter || equal(normalize(f.value.letterSpacing, rootPx), normalize(at(codeViews, mode, tokenId(letter))?.value, rootPx)));
      });
      const label = weights[weight / 100 - 1];
      if (!matchesStyle || !label) continue;
      put(css + ' font-' + label, style);
      if (weight === (weightToken ? value(weightToken, rootPx) : 400)) put(css, style);
    }
  }
  return Object.fromEntries([...classes].filter(([, name]) => name).sort(([a], [b]) => a.localeCompare(b)));
}
