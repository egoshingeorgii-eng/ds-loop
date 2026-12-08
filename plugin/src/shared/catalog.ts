// Where each base library keeps a component type: package, files, parts.
// Static knowledge about library layouts only — the parts and props
// themselves are always read from the published sources.
import type { BaseId, PackageRef } from './contract.ts';
import { COMPONENT_TYPES, type KnownType } from './guessType.ts';

export type Library = 'baseui' | 'radix' | 'react-aria' | 'mui';

export function libraryOf(base: BaseId): Library | undefined {
  switch (base) {
    case 'shadcn-baseui':
    case 'baseui':
      return 'baseui';
    case 'shadcn-radix':
    case 'radix':
      return 'radix';
    case 'react-aria':
      return 'react-aria';
    case 'mui':
      return 'mui';
    case 'other':
      return undefined;
  }
}

/** shadcn registry style that serves each primitive flavour. */
export function shadcnStyle(base: BaseId): string | undefined {
  if (base === 'shadcn-baseui') return 'base-nova';
  if (base === 'shadcn-radix') return 'new-york-v4';
  return undefined;
}

const isKnown = (t: string): t is KnownType => (COMPONENT_TYPES as readonly string[]).includes(t);

/** "Date picker" → "date-picker" */
export const kebab = (s: string) =>
  s
    .trim()
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** "date picker" → "DatePicker" */
export const pascal = (s: string) =>
  kebab(s)
    .split('-')
    .map((w) => (w ? (w[0] as string).toUpperCase() + w.slice(1) : ''))
    .join('');

// ---------- Base UI ----------

const BASEUI_DIRS: Record<KnownType, readonly string[]> = {
  Tooltip: ['tooltip'],
  Popover: ['popover'],
  Select: ['select'],
  'Dropdown menu': ['menu'],
  Dialog: ['dialog'],
  Button: ['button'],
  Input: ['input'],
  Checkbox: ['checkbox'],
  'Radio group': ['radio-group', 'radio'],
  Switch: ['switch'],
  Tabs: ['tabs'],
  Accordion: ['accordion'],
  Toast: ['toast'],
  Alert: [],
  Badge: [],
  Avatar: ['avatar'],
  Card: [],
  Drawer: ['drawer', 'dialog'],
  Slider: ['slider'],
  Progress: ['progress'],
};

export const baseUiDirs = (type: string): readonly string[] =>
  isKnown(type) ? BASEUI_DIRS[type] : [kebab(type)];

export const BASEUI_PACKAGES = ['@base-ui/react', '@base-ui-components/react'] as const;

// ---------- Radix ----------

const RADIX_SLUGS: Record<KnownType, string | undefined> = {
  Tooltip: 'tooltip',
  Popover: 'popover',
  Select: 'select',
  'Dropdown menu': 'dropdown-menu',
  Dialog: 'dialog',
  Button: undefined,
  Input: undefined,
  Checkbox: 'checkbox',
  'Radio group': 'radio-group',
  Switch: 'switch',
  Tabs: 'tabs',
  Accordion: 'accordion',
  Toast: 'toast',
  Alert: undefined,
  Badge: undefined,
  Avatar: 'avatar',
  Card: undefined,
  Drawer: 'dialog',
  Slider: 'slider',
  Progress: 'progress',
};

/** `@radix-ui/react-tooltip`, or undefined when Radix has no such primitive. */
export function radixPackage(type: string): string | undefined {
  const slug = isKnown(type) ? RADIX_SLUGS[type] : kebab(type);
  return slug ? `@radix-ui/react-${slug}` : undefined;
}

// ---------- React Aria Components ----------
// RAC has no namespaces: a type is assembled from separate components. The
// anatomy lists follow the "Anatomy" sections of react-spectrum.adobe.com.

const RAC_ANATOMY: Record<KnownType, readonly string[]> = {
  Tooltip: ['TooltipTrigger', 'Tooltip', 'OverlayArrow'],
  Popover: ['DialogTrigger', 'Popover', 'OverlayArrow', 'Dialog'],
  Select: ['Select', 'Label', 'Button', 'SelectValue', 'Popover', 'ListBox', 'ListBoxItem', 'FieldError'],
  'Dropdown menu': ['MenuTrigger', 'Button', 'Popover', 'Menu', 'MenuItem', 'MenuSection', 'Separator'],
  Dialog: ['DialogTrigger', 'ModalOverlay', 'Modal', 'Dialog', 'Heading'],
  Button: ['Button'],
  Input: ['TextField', 'Label', 'Input', 'Text', 'FieldError'],
  Checkbox: ['Checkbox'],
  'Radio group': ['RadioGroup', 'Radio', 'Label'],
  Switch: ['Switch'],
  Tabs: ['Tabs', 'TabList', 'Tab', 'TabPanel'],
  Accordion: ['DisclosureGroup', 'Disclosure', 'Heading', 'Button', 'DisclosurePanel'],
  // Toast left UNSTABLE_ in later releases; both spellings are tried.
  Toast: ['ToastRegion', 'Toast', 'ToastContent', 'UNSTABLE_ToastRegion', 'UNSTABLE_Toast', 'UNSTABLE_ToastContent'],
  Alert: [],
  Badge: [],
  Avatar: [],
  Card: [],
  Drawer: ['DialogTrigger', 'ModalOverlay', 'Modal', 'Dialog', 'Heading'],
  Slider: ['Slider', 'Label', 'SliderOutput', 'SliderTrack', 'SliderThumb'],
  Progress: ['ProgressBar', 'Label'],
};

export const racParts = (type: string): readonly string[] =>
  isKnown(type) ? RAC_ANATOMY[type] : [pascal(type)];

// ---------- MUI ----------

const MUI_ANATOMY: Record<KnownType, readonly string[]> = {
  Tooltip: ['Tooltip'],
  Popover: ['Popover'],
  Select: ['Select', 'MenuItem'],
  'Dropdown menu': ['Menu', 'MenuItem'],
  Dialog: ['Dialog', 'DialogTitle', 'DialogContent', 'DialogActions'],
  Button: ['Button'],
  Input: ['TextField'],
  Checkbox: ['Checkbox'],
  'Radio group': ['RadioGroup', 'Radio', 'FormControlLabel'],
  Switch: ['Switch'],
  Tabs: ['Tabs', 'Tab'],
  Accordion: ['Accordion', 'AccordionSummary', 'AccordionDetails'],
  Toast: ['Snackbar', 'SnackbarContent', 'Alert'],
  Alert: ['Alert', 'AlertTitle'],
  Badge: ['Chip', 'Badge'],
  Avatar: ['Avatar'],
  Card: ['Card', 'CardHeader', 'CardContent', 'CardActions'],
  Drawer: ['Drawer'],
  Slider: ['Slider'],
  Progress: ['LinearProgress', 'CircularProgress'],
};

export const muiParts = (type: string): readonly string[] =>
  isKnown(type) ? MUI_ANATOMY[type] : [pascal(type)];

/**
 * False when the library has no primitive for a known type (Alert, Card, Badge
 * are plain HTML in shadcn). Unknown types are tried, so undefined → true.
 */
export function hasPrimitive(library: Library, type: string): boolean {
  if (!isKnown(type)) return true;
  switch (library) {
    case 'baseui':
      return BASEUI_DIRS[type].length > 0;
    case 'radix':
      return RADIX_SLUGS[type] !== undefined;
    case 'react-aria':
      return RAC_ANATOMY[type].length > 0;
    case 'mui':
      return MUI_ANATOMY[type].length > 0;
  }
}

// ---------- shadcn ----------

/** Registry item name: `dropdown-menu`, `radio-group`, … */
export const shadcnItem = (type: string) => kebab(type);

/**
 * Third-party libraries some shadcn components wrap instead of the base
 * library. Recorded from package.json as `profile.extras`.
 */
export const SHADCN_EXTRAS = [
  'sonner',
  'vaul',
  'cmdk',
  'input-otp',
  'react-day-picker',
  'embla-carousel-react',
  'recharts',
  'react-resizable-panels',
] as const;

export interface ThirdParty {
  /** npm package whose types are read, e.g. `sonner`. */
  readonly package: string;
  /** Exported components to read, e.g. `Toaster`. */
  readonly parts: readonly string[];
  /** shadcn registry item, e.g. `sonner`. */
  readonly item: string;
  readonly note: string;
}

/**
 * When the shadcn file for this type wraps a third-party package rather than
 * the base library. Toast: shadcn's Sonner wraps `sonner`. new-york-v4 (Radix)
 * has only Sonner; base-nova also has a Base UI Toast, used when the
 * package.json read had no `sonner`. A profile without `extras` (picked by
 * hand, or saved before extras existed) gets Sonner — shadcn's documented toast.
 */
export function shadcnThirdParty(
  base: BaseId,
  type: string,
  packages: readonly PackageRef[],
  extras: readonly PackageRef[] | undefined
): ThirdParty | undefined {
  if (shadcnStyle(base) === undefined) return undefined;
  if (type !== 'Toast') return undefined;
  const hasSonner = [...packages, ...(extras ?? [])].some((p) => p.name === 'sonner');
  if (base === 'shadcn-baseui' && extras !== undefined && !hasSonner) return undefined;
  return {
    package: 'sonner',
    parts: ['Toaster'],
    item: 'sonner',
    note:
      base === 'shadcn-baseui'
        ? 'shadcn’s toast is Sonner: it wraps the third-party sonner package, not Base UI. Base UI’s own Toast (@base-ui/react/toast) is the other option.'
        : 'shadcn’s toast is Sonner: it wraps the third-party sonner package, not Radix.',
  };
}

// ---------- packages from the profile ----------

export const findPackage = (
  packages: readonly PackageRef[],
  name: string
): PackageRef | undefined => packages.find((p) => p.name === name);
