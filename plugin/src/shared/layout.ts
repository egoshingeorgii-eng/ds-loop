// Layout rules for "Prompt: code" (CONTRACT §5): plain sentences read from
// the v2's auto layout, one per frame, so the agent writes the right
// flex / wrap / hug classes instead of guessing from a screenshot.
// Pure: it reads a plain snapshot of the nodes (`LayoutNode`), which the main
// thread takes from the real v2 and the tests write by hand.

/** The few node fields the rules need — the same names Figma's plugin API uses. */
export interface LayoutNode {
  readonly type: string;
  readonly name: string;
  readonly visible?: boolean;
  readonly children?: readonly LayoutNode[];
  readonly width?: number;
  readonly height?: number;
  /** 'NONE' | 'HORIZONTAL' | 'VERTICAL' | 'GRID' */
  readonly layoutMode?: string;
  /** 'NO_WRAP' | 'WRAP' */
  readonly layoutWrap?: string;
  /** 'FIXED' | 'HUG' | 'FILL' */
  readonly layoutSizingHorizontal?: string;
  readonly layoutSizingVertical?: string;
  /** 'AUTO' | 'ABSOLUTE' */
  readonly layoutPositioning?: string;
  readonly itemSpacing?: number;
  readonly counterAxisSpacing?: number | null;
  readonly paddingTop?: number;
  readonly paddingRight?: number;
  readonly paddingBottom?: number;
  readonly paddingLeft?: number;
  /** 'MIN' | 'CENTER' | 'MAX' | 'SPACE_BETWEEN' */
  readonly primaryAxisAlignItems?: string;
  /** 'MIN' | 'CENTER' | 'MAX' | 'BASELINE' */
  readonly counterAxisAlignItems?: string;
  readonly minWidth?: number | null;
  readonly maxWidth?: number | null;
  readonly minHeight?: number | null;
  readonly maxHeight?: number | null;
  /** Text only: 'NONE' | 'WIDTH_AND_HEIGHT' | 'HEIGHT' | 'TRUNCATE' */
  readonly textAutoResize?: string;
  /** Text only: 'DISABLED' | 'ENDING' */
  readonly textTruncation?: string;
  readonly maxLines?: number | null;
}

/** The v2 as the rules see it: its variants (one for a single component) and which is the default. */
export interface LayoutSource {
  readonly shape: 'set' | 'single';
  readonly variants: readonly LayoutNode[];
  /** Index into `variants`; 0 when the set doesn't say. */
  readonly defaultIndex: number;
}

/** At most this many "only in …" lines for variants that differ from the default. */
const MAX_DIFF_LINES = 8;
/** Variant names listed per "only in …" line before "+N more". */
const MAX_VARIANT_NAMES = 3;

const px = (n: number) => String(Math.round(n * 100) / 100);
const set = (n: number | null | undefined): n is number => typeof n === 'number' && n > 0;

/** CSS shorthand: `12`, `8 12`, `4 8 4 12`; "" when there is none. */
export function paddingText(n: LayoutNode): string {
  const t = n.paddingTop ?? 0;
  const r = n.paddingRight ?? 0;
  const b = n.paddingBottom ?? 0;
  const l = n.paddingLeft ?? 0;
  if (t === 0 && r === 0 && b === 0 && l === 0) return '';
  if (t === r && r === b && b === l) return px(t);
  if (t === b && r === l) return `${px(t)} ${px(r)}`;
  return `${px(t)} ${px(r)} ${px(b)} ${px(l)}`;
}

/** "hug width up to max 320", "fill height", "fixed width 240". */
function sizing(n: LayoutNode, axis: 'width' | 'height'): string {
  const mode = axis === 'width' ? n.layoutSizingHorizontal : n.layoutSizingVertical;
  const size = axis === 'width' ? n.width : n.height;
  const min = axis === 'width' ? n.minWidth : n.minHeight;
  const max = axis === 'width' ? n.maxWidth : n.maxHeight;
  let text =
    mode === 'HUG'
      ? `hug ${axis}`
      : mode === 'FILL'
        ? `fill ${axis}`
        : mode === 'FIXED'
          ? `fixed ${axis}${size === undefined ? '' : ` ${px(size)}`}`
          : '';
  if (text === '') return '';
  if (set(min)) text += ` from min ${px(min)}`;
  if (set(max)) text += ` up to max ${px(max)}`;
  return text;
}

function alignText(n: LayoutNode): string[] {
  const horizontal = n.layoutMode === 'HORIZONTAL';
  const out: string[] = [];
  const main = n.primaryAxisAlignItems;
  if (main === 'SPACE_BETWEEN') out.push('space between');
  else if (main === 'CENTER') out.push(horizontal ? 'centered horizontally' : 'centered vertically');
  else if (main === 'MAX') out.push(horizontal ? 'pushed to the right' : 'pushed to the bottom');
  const cross = n.counterAxisAlignItems;
  if (cross === 'CENTER') out.push(horizontal ? 'vertically centered' : 'horizontally centered');
  else if (cross === 'MAX') out.push(horizontal ? 'aligned to the bottom' : 'aligned to the right');
  else if (cross === 'BASELINE') out.push('aligned on the text baseline');
  return out;
}

const shown = (n: LayoutNode) => n.visible !== false;
const isAutoLayout = (n: LayoutNode) => n.layoutMode === 'HORIZONTAL' || n.layoutMode === 'VERTICAL';
const inFlow = (n: LayoutNode) => n.layoutPositioning !== 'ABSOLUTE';

/** "Text and Shortcut", "Icon, Label and Badge". */
function namesList(names: readonly string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** One sentence for an auto-layout frame; undefined when there is nothing notable. */
function frameRule(n: LayoutNode, label: string): string | undefined {
  const kids = (n.children ?? []).filter(inFlow);
  const horizontal = n.layoutMode === 'HORIZONTAL';
  const parts: string[] = [horizontal ? 'horizontal' : 'vertical'];
  for (const s of [sizing(n, 'width'), sizing(n, 'height')]) if (s !== '') parts.push(s);
  const wraps = n.layoutWrap === 'WRAP';
  if (wraps) parts.push(set(n.counterAxisSpacing) ? `wraps, row gap ${px(n.counterAxisSpacing)}` : 'wraps');
  else if (horizontal && kids.length > 1) parts.push('no wrap');
  if (n.primaryAxisAlignItems !== 'SPACE_BETWEEN' && set(n.itemSpacing) && kids.length > 1) parts.push(`gap ${px(n.itemSpacing)}`);
  const pad = paddingText(n);
  if (pad !== '') parts.push(`padding ${pad}`);
  parts.push(...alignText(n));
  const notable = parts.length > 3 || kids.length > 1 || pad !== '';
  if (!notable) return undefined;
  let tail = '';
  if (horizontal && !wraps && kids.length > 1) {
    const names = kids.filter(shown).map((k) => k.name);
    if (names.length > 1) tail = ` — ${namesList(names)} stay on one line`;
  }
  return `${label}: ${parts.join(', ')}${tail}${shown(n) ? '' : ' (hidden by default)'}`;
}

/** One sentence for a text layer. */
function textRule(n: LayoutNode, label: string): string {
  const parts: string[] = [];
  const truncates = n.textTruncation === 'ENDING';
  const lines = set(n.maxLines) ? n.maxLines : undefined;
  if (n.textAutoResize === 'WIDTH_AND_HEIGHT') {
    parts.push('one line, grows in width (no wrap)');
    if (set(n.maxWidth)) parts.push(`up to max ${px(n.maxWidth)}`);
  } else if (n.textAutoResize === 'HEIGHT') {
    const w = n.layoutSizingHorizontal === 'FILL' ? 'at the frame’s width' : sizing(n, 'width') !== '' ? `at ${sizing(n, 'width')}` : '';
    parts.push(`wraps${w === '' ? '' : ` ${w}`}, height grows`);
  } else {
    parts.push(`fixed box${n.width !== undefined && n.height !== undefined ? ` ${px(n.width)}×${px(n.height)}` : ''}`);
  }
  if (truncates) parts.push(lines === undefined ? 'truncates with …' : `truncates with … after ${lines} line${lines === 1 ? '' : 's'}`);
  else if (n.textAutoResize !== 'WIDTH_AND_HEIGHT' && n.layoutSizingHorizontal === 'FILL' && n.textAutoResize !== 'HEIGHT') parts.push('fill width');
  return `${label}: text, ${parts.join(', ')}${shown(n) ? '' : ' (hidden by default)'}`;
}

/**
 * Sentences for one variant (or a single component), in layer order. Labels
 * are layer paths from the variant root, joined by `/` — the same paths the
 * mapping table uses; the root itself is "Root". Instances are not entered:
 * their insides belong to another component.
 */
export function describeLayout(root: LayoutNode): string[] {
  const out: string[] = [];
  const walk = (n: LayoutNode, path: string, parentAuto: boolean) => {
    const label = path === '' ? 'Root' : path;
    if (n.type === 'TEXT') {
      if (parentAuto) out.push(textRule(n, label));
      return;
    }
    if (path !== '' && parentAuto && !inFlow(n)) {
      out.push(`${label}: absolute — outside the auto layout, placed by hand${shown(n) ? '' : ' (hidden by default)'}`);
    }
    if (n.type === 'INSTANCE' && path !== '') {
      // Still say how it sits in its parent when that matters.
      const w = n.layoutSizingHorizontal === 'FILL' ? 'fill width' : '';
      if (w !== '' && parentAuto && inFlow(n)) out.push(`${label}: instance, ${w}`);
      return;
    }
    const auto = isAutoLayout(n);
    if (auto) {
      const rule = frameRule(n, label);
      if (rule !== undefined) out.push(rule);
    }
    for (const c of n.children ?? []) walk(c, path === '' ? c.name : `${path}/${c.name}`, auto);
  };
  walk(root, '', false);
  return out;
}

/**
 * The lines for the prompt: the default variant's rules, then — only when
 * other variants differ — "Only in …" lines for the rules they don't share.
 * Empty when the v2 has no auto layout at all.
 */
export function layoutRules(source: LayoutSource): string[] {
  const variants = source.variants;
  if (variants.length === 0) return [];
  const di = source.defaultIndex >= 0 && source.defaultIndex < variants.length ? source.defaultIndex : 0;
  const def = variants[di];
  if (def === undefined) return [];
  const base = describeLayout(def);
  if (source.shape === 'single' || variants.length === 1) return base.map((s) => `- ${s}`);

  const own = new Set(base);
  // rule → names of the variants that have it and the default doesn't.
  const extra = new Map<string, string[]>();
  let differing = 0;
  variants.forEach((v, i) => {
    if (i === di) return;
    const rules = describeLayout(v);
    const fresh = rules.filter((r) => !own.has(r));
    const missing = base.some((r) => !rules.includes(r));
    if (fresh.length > 0 || missing) differing += 1;
    for (const r of fresh) extra.set(r, [...(extra.get(r) ?? []), v.name]);
  });

  const head =
    differing === 0
      ? `Default variant "${def.name}" (all ${variants.length} variants lay out the same):`
      : `Default variant "${def.name}" (${differing} of ${variants.length - 1} other variants differ — below):`;
  const out = [head, ...base.map((s) => `- ${s}`)];
  if (base.length === 0) out.push('- (no auto layout)');
  const diffs = [...extra.entries()];
  for (const [rule, names] of diffs.slice(0, MAX_DIFF_LINES)) {
    const shownNames = names.slice(0, MAX_VARIANT_NAMES).map((n) => `"${n}"`).join(', ');
    const more = names.length > MAX_VARIANT_NAMES ? ` +${names.length - MAX_VARIANT_NAMES} more` : '';
    out.push(`- Only in ${shownNames}${more}: ${rule}`);
  }
  if (diffs.length > MAX_DIFF_LINES) out.push(`- …and ${diffs.length - MAX_DIFF_LINES} more differences — read the variants in Figma.`);
  return base.length === 0 && diffs.length === 0 ? [] : out;
}
