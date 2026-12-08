// Component types the plugin knows, and a guess from a Figma name.

export const COMPONENT_TYPES = [
  'Tooltip',
  'Popover',
  'Select',
  'Dropdown menu',
  'Dialog',
  'Button',
  'Input',
  'Checkbox',
  'Radio group',
  'Switch',
  'Tabs',
  'Accordion',
  'Toast',
  'Alert',
  'Badge',
  'Avatar',
  'Card',
  'Drawer',
  'Slider',
  'Progress',
] as const;
export type KnownType = (typeof COMPONENT_TYPES)[number];

/** Words that point at a type. Checked as whole words after normalising. */
const SYNONYMS: ReadonlyArray<readonly [KnownType, readonly string[]]> = [
  // Order matters only for ties: more specific types first.
  ['Dropdown menu', ['dropdown menu', 'dropdown', 'context menu', 'menu', 'action menu', 'kebab menu']],
  ['Radio group', ['radio group', 'radio', 'radio button', 'radiobutton']],
  ['Tooltip', ['tooltip', 'hint', 'tip']],
  ['Popover', ['popover', 'popup', 'hover card', 'hovercard', 'flyout']],
  ['Select', ['select', 'combobox', 'combo box', 'picker', 'listbox']],
  ['Dialog', ['dialog', 'modal', 'alert dialog', 'sheet']],
  ['Drawer', ['drawer', 'bottom sheet', 'side sheet', 'side panel']],
  ['Toast', ['toast', 'toaster', 'snackbar', 'snack bar', 'sonner', 'notification', 'alert toast', 'toast notification']],
  ['Alert', ['alert', 'banner', 'callout', 'notice', 'inline message', 'message bar']],
  ['Badge', ['badge', 'tag', 'chip', 'pill']],
  ['Avatar', ['avatar', 'profile picture', 'userpic', 'user picture']],
  ['Card', ['card']],
  ['Slider', ['slider', 'range slider']],
  ['Progress', ['progress', 'progress bar', 'progressbar']],
  ['Checkbox', ['checkbox', 'check box']],
  ['Switch', ['switch', 'toggle']],
  ['Tabs', ['tabs', 'tab', 'tab bar', 'segmented control']],
  ['Accordion', ['accordion', 'collapsible', 'disclosure', 'expander']],
  ['Input', ['input', 'text field', 'textfield', 'text input', 'field', 'textarea', 'search']],
  ['Button', ['button', 'btn', 'cta', 'icon button']],
];

/** "Input/TextField_v2 🚧" → "input text field v 2" style words. */
export function normaliseName(name: string): string {
  return name
    .replace(/([a-z])([A-Z])/g, '$1 $2') // camelCase → camel Case
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Best guess of the type from a component or set name. The last path segment
 * counts most ("Forms/Select" → Select, "Button/Primary" → Button).
 */
export function guessType(name: string): KnownType | undefined {
  const segments = name
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
    .reverse();
  // Last segment first, then the full path.
  for (const candidate of [...segments, name]) {
    const words = ` ${normaliseName(candidate)} `;
    let best: { type: KnownType; length: number } | undefined;
    for (const [type, synonyms] of SYNONYMS) {
      for (const s of synonyms) {
        if (words.includes(` ${s} `) && (best === undefined || s.length > best.length)) {
          best = { type, length: s.length };
        }
      }
    }
    if (best !== undefined) return best.type;
  }
  return undefined;
}

/**
 * Typed text → a known type when it is one (case-insensitive) or one of its
 * synonyms as a whole ("Snackbar" → Toast), else the trimmed text.
 */
export function resolveTypedType(text: string): string {
  const trimmed = text.trim();
  const known = COMPONENT_TYPES.find(
    (t) => t.toLowerCase() === trimmed.toLowerCase()
  );
  if (known !== undefined) return known;
  const words = normaliseName(trimmed);
  const bySynonym = SYNONYMS.find(([, synonyms]) => synonyms.includes(words))?.[0];
  return bySynonym ?? trimmed;
}
