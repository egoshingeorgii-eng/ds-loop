// Which states a component's classes style — the Code column of the states record
// (CONTRACT §3a) for "ours" in a plan run. Reads Tailwind variant prefixes
// (`hover:`, `focus-visible:`, `aria-invalid:`, `data-[disabled]:`, `group-data-[open]:`) and
// the long-text classes (`truncate`, `line-clamp-2`). Layout and theme prefixes (`sm:`, `dark:`,
// `data-[side=top]:`, `[&_svg]:`) are not states and are left out.
//
//   statesStyled(['hover:bg-accent focus-visible:ring-2', 'truncate'])
//   → { states: [['hover', 1], ['focus-visible', 1]], longText: ['truncate'] }

const NOT_STATE = /^(sm|md|lg|xl|2xl|dark|light|rtl|ltr|print|portrait|landscape|motion-safe|motion-reduce|contrast-more|forced-colors|first|last|only|odd|even|before|after|marker|selection|file|backdrop|\*|\*\*|\[.*|has-.*|in-.*|not-.*|supports-.*|max-.*|min-.*|@.*)$/;
// data attributes that place or size a part rather than say what state it is in
const PLACEMENT = /^data-\[?(side|align|slot|orientation|size|variant|position|inset|starting-style|ending-style|instant|swipe|swiping|swipe-direction|activation-direction|nested|expanded-by)\b/;
const STATE = /^(hover|focus|focus-visible|focus-within|active|visited|target|disabled|enabled|checked|indeterminate|default|invalid|valid|required|optional|read-only|read-write|placeholder|placeholder-shown|autofill|empty|open|aria-.+|data-.+)$/;
const LONG_TEXT = /^(truncate|text-ellipsis|text-clip|line-clamp-\d+|line-clamp-\[.+\]|whitespace-nowrap|break-words|break-all|wrap-break-word|text-wrap|text-balance|text-pretty)$/;

/** Split one class on its variant colons (not the ones inside `[…]`). */
const segments = (cl) => cl.replace(/^!|!$/g, '').split(/:(?![^[]*\])/);

/** A variant prefix as a state name, or null. `group-data-[disabled=true]/item` → `data-[disabled=true]`. */
export function stateOf(prefix) {
  let p = prefix.replace(/^(group|peer)-/, '').replace(/\/[\w-]+$/, '');
  if (NOT_STATE.test(p) || PLACEMENT.test(p)) return null;
  return STATE.test(p) ? p : null;
}

/** States styled by a list of class strings, most used first, and the long-text classes. */
export function statesStyled(classStrings) {
  const count = new Map();
  const long = new Set();
  for (const s of classStrings) for (const cl of String(s).split(/\s+/).filter(Boolean)) {
    const seg = segments(cl);
    for (const pre of seg.slice(0, -1)) {
      const st = stateOf(pre);
      if (st) count.set(st, (count.get(st) || 0) + 1);
    }
    if (LONG_TEXT.test(seg.at(-1))) long.add(seg.at(-1));
  }
  const states = [...count].sort((a, b) => b[1] - a[1]);
  return { states, longText: [...long] };
}

/** One digest line: `hover 3 · focus-visible 2 · aria-invalid 1 · long text: truncate`; "" when none. */
export function fmtStates({ states, longText }) {
  const parts = states.map(([k, n]) => `${k} ${n}`);
  if (longText.length) parts.push(`long text: ${longText.join(' ')}`);
  return parts.join(' · ');
}
