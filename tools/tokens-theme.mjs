import { createRequire } from 'node:module';
import { EXT, SCHEMA, object, put, resolver, slug } from './tokens-format.mjs';

const number = /^[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?$/i;
const dimension = /^([-+]?(?:\d*\.\d+|\d+\.?\d*))(px|rem|ms|s)$/i;
const dim = (value, unit = 'px') => ({ value, unit });
const percent = (s, scale = 1) => s === 'none' ? 'none' : s.endsWith('%') ? parseFloat(s) * scale / 100 : Number(s);
const angle = (s) => s === 'none' ? 'none' : parseFloat(s) * (s.endsWith('turn') ? 360 :
  s.endsWith('grad') ? 0.9 : s.endsWith('rad') ? 180 / Math.PI : 1);
const colorSpaces = new Set(['srgb', 'srgb-linear', 'display-p3', 'a98-rgb', 'prophoto-rgb', 'rec2020',
  'xyz-d50', 'xyz-d65', 'hsl', 'hwb', 'lab', 'lch', 'oklab', 'oklch']);

export function cssColor(input, bareHsl = false) {
  let s = input.toLowerCase();
  s = ({ white: '#fff', black: '#000', transparent: '#0000', red: '#f00', blue: '#00f', green: '#008000' })[s] ?? s;
  let hex = s.match(/^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/)?.[1];
  if (hex) {
    if (hex.length < 5) hex = [...hex].map((c) => c + c).join('');
    const [r, g, b, a = 1] = hex.match(/../g).map((x) => parseInt(x, 16) / 255);
    return { colorSpace: 'srgb', components: [r, g, b], alpha: a };
  }
  if (bareHsl && /^[-.\d]+\s+[-.\d]+%\s+[-.\d]+%(?:\s*\/\s*[-.\d%]+)?$/.test(s)) s = 'hsl(' + s + ')';
  const fn = /^([\w-]+)\(([^()]*)\)$/.exec(s);
  if (!fn) return;
  const fields = fn[2].trim().split(/[\s,]+|\s*\/\s*/).filter((x) => x && x !== '/');
  let space = fn[1].replace(/^(rgb|hsl)a$/, '$1');
  if (space === 'color') space = fields.shift();
  if (space === 'xyz') space = 'xyz-d65';
  if (space !== 'rgb' && !colorSpaces.has(space) || fields.length < 3 || fields.length > 4) return;
  const [x, y, z, alpha = '1'] = fields;
  const scales = { lab: [100, 125, 125], lch: [100, 150, 1], oklab: [1, 0.4, 0.4], oklch: [1, 0.4, 1] };
  const components = [x, y, z].map((v, i) => {
    if ((space === 'hsl' || space === 'hwb') && i === 0 || /lch$/.test(space) && i === 2) {
      const h = angle(v);
      return h === 'none' ? h : (h % 360 + 360) % 360;
    }
    if ((space === 'hsl' || space === 'hwb') && v.endsWith('%')) return Math.min(100, Math.max(0, parseFloat(v)));
    if (space === 'rgb') return v.endsWith('%') || v === 'none' ? percent(v) : Number(v) / 255;
    return percent(v, scales[space]?.[i] ?? 1);
  });
  const a = percent(alpha);
  if ([...components, a].some((v) => v !== 'none' && !Number.isFinite(v))) return;
  return { colorSpace: space === 'rgb' ? 'srgb' : space, components, ...(a === 'none' ? {} : { alpha: Math.max(0, Math.min(1, a)) }) };
}

// CSS/theme input is converted here. Existing DTCG documents keep their declared types.
export function cssValue(value, hint = '') {
  const s = typeof value === 'string' ? value.trim() : '';
  const ref = /^\{[^{}]+\}$/.test(s) ? s : undefined;
  if (ref) return [undefined, ref];
  if (object(value) || Array.isArray(value)) {
    if (Array.isArray(value) && hint === 'fontFamily') return [hint, value];
    if (Array.isArray(value) && hint === 'cubicBezier' && value.length === 4 && value.every(Number.isFinite)) return [hint, value];
    if (object(value) && value.colorSpace) return ['color', value];
    if (object(value) && typeof value.value === 'number' && /^(px|rem|s|ms)$/.test(value.unit))
      return [/^(s|ms)$/.test(value.unit) ? 'duration' : 'dimension', value];
    const parts = { typography: { fontFamily: 'fontFamily', fontSize: 'dimension', fontWeight: 'fontWeight',
      letterSpacing: 'dimension', lineHeight: 'number' }, shadow: { color: 'color', offsetX: 'dimension',
      offsetY: 'dimension', blur: 'dimension', spread: 'dimension' } }[hint];
    if (parts && Array.isArray(value) && hint === 'shadow') {
      const shadows = value.map((v) => cssValue(v, hint));
      if (shadows.every(([type, v]) => type === hint || /^\{[^{}]+\}$/.test(v)))
        return [hint, shadows.map(([, v]) => v)];
    }
    if (parts && object(value)) {
      const fields = Object.entries(parts).map(([k, type]) => [k, type, cssValue(value[k], type)]);
      if (fields.every(([, type, [actual, v]]) => actual === type || typeof v === 'string' && /^\{[^{}]+\}$/.test(v)))
        return [hint, { ...Object.fromEntries(fields.map(([k, , [, v]]) => [k, v])),
          ...(hint === 'shadow' && value.inset === true ? { inset: true } : {}) }];
    }
    return [undefined, value];
  }
  const color = cssColor(s, true);
  if (color) return ['color', color];
  const d = s.match(dimension);
  if (d) return [/^(s|ms)$/i.test(d[2]) ? 'duration' : 'dimension', dim(+d[1], d[2].toLowerCase())];
  if (typeof value === 'number' || number.test(s)) {
    const n = Number(value);
    return hint === 'dimension' ? [hint, dim(n)] : [hint === 'fontWeight' ? hint : 'number', n];
  }
  if (hint === 'fontWeight' && s) {
    const weight = { thin: 100, extralight: 200, light: 300, normal: 400, regular: 400, medium: 500, semibold: 600,
      bold: 700, extrabold: 800, black: 900 }[slug(s).replaceAll('-', '')];
    if (weight) return [hint, weight];
  }
  if (hint === 'fontFamily' && s && !/[()]/.test(s)) return [hint, s.split(',').map((x) => x.trim().replace(/^['"]|['"]$/g, ''))];
  if (hint === 'shadow') {
    if (s === 'none') return [hint, [{ color: cssColor('transparent'), offsetX: dim(0), offsetY: dim(0), blur: dim(0), spread: dim(0) }]];
    const shadows = s.split(/,(?![^()]*\))/).map((layer) => {
      const words = layer.match(/[^\s(]+\([^()]*\)|\S+/g) ?? [];
      const color = words.map((word) => cssColor(word)).find(Boolean);
      const lengths = words.filter((word) => dimension.test(word) || word === '0').map((word) => {
        const [, n = '0', unit = 'px'] = word.match(dimension) ?? [];
        return dim(+n, unit);
      });
      if (!color || lengths.length < 2 || lengths.length > 4 ||
        words.length !== lengths.length + 1 + Number(words.includes('inset'))) return;
      const [offsetX, offsetY, blur = dim(0), spread = dim(0)] = lengths;
      return { color, offsetX, offsetY, blur, spread, ...(words.includes('inset') ? { inset: true } : {}) };
    });
    if (shadows.every(Boolean)) return [hint, shadows];
  }
  return [undefined, value];
}

const namespaces = {
  color: 'color', spacing: 'dimension', radius: 'dimension', shadow: 'shadow',
  'inset-shadow': 'shadow', text: 'dimension', 'font-weight': 'fontWeight', font: 'fontFamily',
  tracking: 'dimension', leading: 'number', blur: 'dimension', breakpoint: 'dimension', container: 'dimension',
};
function hintFor(name) {
  const prefix = Object.keys(namespaces).sort((a, b) => b.length - a.length)
    .find((key) => name === key || name.startsWith(key + '-'));
  if (name.endsWith('--line-height')) return 'number';
  if (name.endsWith('--letter-spacing')) return 'dimension';
  if (name.endsWith('--font-weight')) return 'fontWeight';
  return namespaces[prefix] ?? (/background|foreground|border|accent|primary|muted|ring|palette/.test(name) ? 'color' : '');
}
const cssRef = /^var\(\s*(--[\w-]+)(?:\s*,\s*([\s\S]+))?\s*\)$/;
function makeToken(value, hint, meta = {}) {
  const [type, parsed] = cssValue(value, hint);
  const entry = { $extensions: { [EXT]: meta } };
  if (type) return { ...entry, $type: type, $value: parsed };
  if (typeof parsed === 'string' && /^\{[^{}]+\}$/.test(parsed)) return { ...entry, $value: parsed };
  return { ...entry, $extensions: { [EXT]: { ...meta, native: { value, reason: 'No supported DTCG conversion' } } } };
}

// A lexical pass separates declarations from selectors and ignores syntax in strings and functions.
function cssRules(text, visit) {
  const stack = [];
  let start = 0, line = 1, segmentLine = 1, parens = 0, quote = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i], next = text[i + 1];
    if (ch === '\n') line++;
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) throw Error('Unclosed CSS comment');
      line += text.slice(i, end + 2).split('\n').length - 1;
      text = text.slice(0, i) + text.slice(i, end + 2).replace(/[^\n]/g, ' ') + text.slice(end + 2);
      i = end + 1;
    } else if (ch === "'" || ch === '"') quote = ch;
    else if (ch === '(') parens++;
    else if (ch === ')') parens--;
    else if (!parens && '{};'.includes(ch)) {
      const segment = text.slice(start, i).trim();
      if (ch === '{') stack.push(segment);
      else if (stack.length && segment) visit(stack, segment, segmentLine + text.slice(start, i).match(/^\s*/)[0].split('\n').length - 1);
      if (ch === '}') stack.pop();
      start = i + 1;
      segmentLine = line;
    }
  }
  if (stack.length || quote || parens) throw Error('Unclosed CSS block, string, or function');
}

function cssModes(stack) {
  let modes = [''];
  for (const selector of stack) {
    if (/^@(theme|layer)\b/i.test(selector)) continue;
    const scheme = selector.match(/^@media\s*\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)$/i)?.[1];
    if (scheme) {
      modes = [slug(scheme)];
      continue;
    }
    const names = selector.split(',').flatMap((part) => {
      const s = part.trim();
      const mode = s.match(/^(?:html|:root|:host)?\[data-(?:theme|mode)\s*=\s*["']?([\w -]+?)["']?\]$/i)?.[1] ??
        s.match(/^(?:html|:root|:host)?\.(dark|light)$/i)?.[1];
      return mode ? [slug(mode)] : /^(?:html|:root|:host)$/.test(s) ? [''] : [];
    });
    if (!names.length) return [];
    modes = [...new Set(modes.flatMap((parent) => names.map((name) => name || parent)))];
  }
  return modes;
}

export function importCss(inputs, rootPx = 16) {
  const base = new Map(), modes = new Map();
  for (const { source, text } of inputs) cssRules(text, (stack, segment, line) => {
    const match = segment.match(/^(--[\w-]+)\s*:\s*([\s\S]+)$/);
    if (!match) return;
    for (const mode of cssModes(stack)) {
      if (mode && !modes.has(mode)) modes.set(mode, new Map());
      (mode ? modes.get(mode) : base).set(match[1], { value: match[2].replace(/\s*!important$/, ''), ref: source + ':' + line });
    }
  });
  if (!base.size && !modes.size) throw Error('No theme CSS variables found');
  const name = (key) => key.slice(2);
  function convert(definitions, fallback) {
    const tree = {};
    const get = (key) => definitions.get(key) ?? fallback?.get(key);
    function atom(value, stack) {
      const ref = value.match(cssRef);
      if (ref && !stack.has(ref[1])) {
        const target = get(ref[1])?.value ?? ref[2];
        return target && atom(target, new Set([...stack, ref[1]]));
      }
      return simpleCalc(value, stack);
    }
    function simpleCalc(value, stack) {
      const ops = value.match(/^calc\(\s*(.+?)\s+([+-])\s+(.+?)\s*\)$/);
      if (!ops) return value;
      const a = atom(ops[1], stack)?.match(dimension);
      const b = atom(ops[3], stack)?.match(dimension);
      if (!a || !b || !['px', 'rem'].includes(a[2]) || !['px', 'rem'].includes(b[2])) return value;
      return (+a[1] * (a[2] === 'rem' ? rootPx : 1) + (ops[2] === '+' ? 1 : -1) *
        +b[1] * (b[2] === 'rem' ? rootPx : 1)) + 'px';
    }
    const expression = (input, stack) => {
      const wrapped = input.match(/^(hsla?|rgba?)\(\s*(var\(.*\))\s*\)$/);
      return wrapped ? wrapped[1] + '(' + (atom(wrapped[2], stack) ?? wrapped[2]) + ')' : simpleCalc(input, stack);
    };
    const effective = new Map([...(fallback ?? []), ...definitions]);
    for (const [key, { value, ref }] of effective) {
      // Re-evaluate expressions inherited from the base with the current mode's variables.
      if (!definitions.has(key) && !(/^(?:calc|hsla?|rgba?)\(/.test(value) && value.includes('var('))) continue;
      const alias = value.match(cssRef);
      const target = alias && get(alias[1]);
      const v = target ? '{' + name(alias[1]) + '}' :
        alias?.[2] ?? expression(value, new Set([key]));
      put(tree, [name(key)], makeToken(v, hintFor(name(key)), { css: key, ref, ...(target ? { alias: name(alias[1]) } : {}) }));
    }
    return tree;
  }
  const defaultMode = 'light';
  const contexts = modes.size ? Object.fromEntries([[defaultMode, []], ...[...modes].map(([mode, defs]) =>
    [mode, [convert(defs, base)]])]) : {};
  return resolver(convert(base), contexts, defaultMode);
}

const tailwindGroups = {
  colors: 'color', borderRadius: 'radius', spacing: 'spacing', boxShadow: 'shadow',
  fontSize: 'text', fontFamily: 'font', fontWeight: 'font-weight', lineHeight: 'leading',
  letterSpacing: 'tracking', blur: 'blur', screens: 'breakpoint', width: 'width',
  maxWidth: 'max-width', height: 'height', padding: 'padding', margin: 'margin', gap: 'gap',
  borderWidth: 'border-width', opacity: 'opacity',
};

const tokenPart = (s) => String(s).replaceAll('.', '·').replace(/[{}]/g, '-').replace(/^\$/, '_') || '_';

export function importTailwind(theme, source) {
  if (!object(theme)) throw Error('Expected a Tailwind theme object');
  const base = {};
  function add(group, parts, value) {
    const suffix = parts.join('-');
    const name = [group, ...parts].join('-');
    const hint = hintFor(name) || (['width', 'height', 'max-width', 'padding', 'margin', 'gap', 'border-width'].includes(group) ? 'dimension' : '');
    const convert = (v, type) => makeToken(v, type, { name: suffix || 'DEFAULT', ref: source, utility: suffix });
    const [first, options] = Array.isArray(value) && group === 'text' ? value : [value];
    const leaf = [...[group, ...parts].map(tokenPart)];
    if (!parts.length) leaf.push('$root');
    put(base, leaf, convert(first, hint));
    if (options !== undefined) {
      const fields = object(options) ? options : { lineHeight: options };
      for (const [k, v] of Object.entries(fields)) {
        const property = { lineHeight: 'number', fontWeight: 'fontWeight', letterSpacing: 'dimension' }[k];
        if (property) put(base, [group, ...parts.slice(0, -1).map(tokenPart), tokenPart((parts.at(-1) ?? 'DEFAULT') + '--' + slug(k))],
          makeToken(v, property, { ref: source, css: '--' + name + '--' + slug(k) }));
      }
    }
  }
  for (const [key, group] of Object.entries(tailwindGroups)) {
    const a = theme[key], b = theme.extend?.[key];
    if (!object(a) && !object(b)) continue;
    function merged(x, y) {
      const out = new Map(Object.entries(x ?? {}));
      for (const [k, v] of Object.entries(y ?? {})) out.set(k, object(out.get(k)) && object(v) ? merged(out.get(k), v) : v);
      return Object.fromEntries(out);
    }
    // Collect leaves first so groups with a DEFAULT can use DTCG $root.
    function write(value, parts = []) {
      if (object(value)) {
        for (const [k, v] of Object.entries(value)) {
          if (k === 'DEFAULT') {
            const actual = parts.length ? parts : ['DEFAULT'];
            const name = [group, ...parts].join('-');
            const hint = hintFor(name);
            if (Array.isArray(v) && group === 'text') add(group, actual, v);
            else {
              const leaf = [group, ...parts.map(tokenPart), '$root'];
              put(base, leaf, makeToken(v, hint, { name: parts.join('-') || 'DEFAULT', ref: source, utility: parts.join('-'), css: '--' + name }));
            }
          } else write(v, [...parts, k]);
        }
      } else add(group, parts, value);
    }
    write(merged(a, b));
  }
  if (!Object.keys(base).length) throw Error('No supported Tailwind theme entries found');
  return { $schema: SCHEMA + 'format.json', ...base };
}

export function importJson(data, source) {
  if (!object(data)) throw Error('Expected a JSON object');
  if (Array.isArray(data.resolutionOrder) || data.$schema?.includes('/format.json')) return data;
  if (object(data.theme)) return importTailwind(data.theme, source);
  function hasDtcg(group) {
    return Object.keys(group).some((k) => ['$value', '$type', '$extends', '$ref', '$root'].includes(k)) ||
      Object.values(group).some((v) => object(v) && hasDtcg(v));
  }
  if (hasDtcg(data)) return { $schema: SCHEMA + 'format.json', ...data };
  const tree = {};
  function walk(group, parts = []) {
    if (Object.hasOwn(group, 'value') && parts.length) {
      const synonyms = { spacing: 'dimension', sizing: 'dimension', borderRadius: 'dimension', boxShadow: 'shadow',
        fontSizes: 'dimension', fontWeights: 'fontWeight', fontFamilies: 'fontFamily', lineHeights: 'number' };
      const hint = synonyms[group.type] ?? group.type ?? hintFor(slug(parts.join('-')));
      const value = typeof group.value === 'string' ? group.value.replace(/^\{([^{}]+)\}$/, (_, ref) =>
        '{' + ref.split('.').map(tokenPart).join('.') + '}') : group.value;
      const t = makeToken(value, hint, { ref: source, ...(group.name ? { name: group.name } : {}) });
      if (typeof group.comment === 'string') t.$description = group.comment;
      put(tree, parts.map(tokenPart), t);
    } else for (const [k, v] of Object.entries(group)) if (object(v)) walk(v, [...parts, k]);
  }
  walk(data);
  if (!Object.keys(tree).length) throw Error('No DTCG or Style Dictionary tokens found');
  return { $schema: SCHEMA + 'format.json', ...tree };
}

export function readTailwindConfig(text, source) {
  const ts = createRequire(new URL('../plugin/package.json', import.meta.url))('typescript');
  const file = ts.createSourceFile(source, text, ts.ScriptTarget.Latest, true,
    /\.[cm]?tsx?$/.test(source) ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  const constants = new Map(file.statements.flatMap((s) => ts.isVariableStatement(s) ? s.declarationList.declarations
    .filter((d) => ts.isIdentifier(d.name) && d.initializer).map((d) => [d.name.text, d.initializer]) : []));
  const prop = (n) => n && (ts.isIdentifier(n) || ts.isStringLiteral(n) || ts.isNumericLiteral(n)) ? n.text : undefined;
  function unwrap(n, seen = new Set()) {
    if (seen.has(n)) throw Error('Circular Tailwind config constant');
    if (ts.isAsExpression(n) || ts.isSatisfiesExpression(n) || ts.isParenthesizedExpression(n)) return unwrap(n.expression, seen);
    if (ts.isIdentifier(n) && constants.has(n.text)) return unwrap(constants.get(n.text), new Set([...seen, n]));
    return n;
  }
  function literal(n) {
    n = unwrap(n);
    if (ts.isObjectLiteralExpression(n)) return Object.fromEntries(n.properties.flatMap((p) => {
      if (ts.isSpreadAssignment(p)) return Object.entries(literal(p.expression));
      if (ts.isShorthandPropertyAssignment(p)) return [[p.name.text, literal(p.name)]];
      const k = prop(p.name);
      if (!ts.isPropertyAssignment(p) || k === undefined) throw Error('Dynamic Tailwind theme field: ' + p.getText(file));
      return [[k, literal(p.initializer)]];
    }));
    if (ts.isArrayLiteralExpression(n)) return n.elements.map(literal);
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return n.text;
    if (ts.isNumericLiteral(n)) return Number(n.text);
    if (ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(n.operand)) return -Number(n.operand.text);
    if (n.kind === ts.SyntaxKind.TrueKeyword || n.kind === ts.SyntaxKind.FalseKeyword) return n.kind === ts.SyntaxKind.TrueKeyword;
    throw Error('Dynamic Tailwind theme value: ' + n.getText(file) + '. Provide the resolved theme as JSON.');
  }
  const config = file.statements.flatMap((s) => {
    if (ts.isExportAssignment(s)) return [s.expression];
    if (ts.isExpressionStatement(s) && ts.isBinaryExpression(s.expression) &&
      s.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      s.expression.left.getText(file) === 'module.exports') return [s.expression.right];
    return [];
  })[0];
  if (!config) throw Error('Expected a static Tailwind config export');
  const node = unwrap(config);
  const theme = ts.isObjectLiteralExpression(node) && node.properties.find((p) => prop(p.name) === 'theme');
  if (!theme) throw Error('Expected a static Tailwind theme object');
  return importTailwind(literal(ts.isShorthandPropertyAssignment(theme) ? theme.name : theme.initializer), source);
}
