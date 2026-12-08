// Synthetic example — "Sample DS", a made-up design system. Not read from any
// real Figma file: the ids, names, variants, values, request and mapping are
// invented to exercise the plugin. A designer's Popover set 204:118, the
// agent's "Popover · v2" 1310:42 and its plan board 1316:7, as they would sit
// in the file after a first `· plan` run. The profile was picked by hand, so
// `packages` is empty.
import type { ProjectProfile, RequestRecord } from '../src/shared/contract.ts';
import type { BoardCandidate, DraftCandidate } from '../src/shared/draft.ts';
import type { SourceComponent } from '../src/shared/prompt.ts';

export const DS_FILE_KEY = 'DsLoopExampleFileKey01';

export const DS_PROFILE: ProjectProfile = {
  v: 1,
  base: 'shadcn-baseui',
  baseLabel: 'shadcn + Base UI',
  packages: [],
  componentsPath: '',
  decidedBy: { how: 'picked', source: '', note: '' },
  updatedAt: '2026-03-03T08:20:00.000Z',
};

export const DS_SOURCE: SourceComponent = {
  nodeId: '204:118',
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
};

/** What the designer typed in the plugin (hand-over), as the plugin stores it. */
export const DS_REQUEST: RequestRecord = {
  v: 1,
  text: 'Keep my spacing. Close button in the header, top right. Density=Compact — decide if it should stay a popover.',
  references: [
    { nodeId: '204:131', name: 'Header=Title, Placement=Below, Density=Comfortable', takeOnly: 'the header spacing' },
    { nodeId: '388:9', name: 'Moodboard — filter panel', takeOnly: '' },
  ],
  updatedAt: '2026-03-03T09:00:00.000Z',
};

const DRAFT = {
  v: 1,
  sourceNodeId: '204:118',
  sourceName: 'Popover',
  type: 'Popover',
  base: 'shadcn-baseui',
  baseVersion: '^1.4.1',
  resolvedVersion: '1.4.1',
  builtFrom: [
    'https://ui.shadcn.com/r/styles/base-nova/popover.json',
    'https://data.jsdelivr.com/v1/packages/npm/@base-ui/react@1.4.1?structure=flat',
    'https://cdn.jsdelivr.net/npm/@base-ui/react@1.4.1/popover/index.parts.d.ts',
    'https://cdn.jsdelivr.net/npm/@base-ui/react@1.4.1/popover/positioner/PopoverPositioner.d.ts',
    'https://cdn.jsdelivr.net/npm/@base-ui/react@1.4.1/popover/popup/PopoverPopup.d.ts',
    'repo:pnpm-lock.yaml',
    'repo:packages/ui/src/components/popover.tsx',
    'repo:packages/ui/src/components/icon-button.tsx',
    'repo:apps/web/src/styles.css',
  ],
  look: 'designer',
  createdAt: '2026-03-02T14:05:00.000Z',
  updatedAt: '2026-03-03T08:45:00.000Z',
  boardNodeId: '1316:7',
};

const MAPPING = {
  v: 1,
  rows: [
    { id: 'r1', figma: { kind: 'layer', path: 'Panel' }, code: { kind: 'part', name: 'Popover.Popup' }, source: 'base' },
    { id: 'r2', figma: { kind: 'layer', path: 'Panel/Header/Title' }, code: { kind: 'part', name: 'Popover.Title' }, source: 'base' },
    {
      id: 'r3',
      figma: { kind: 'layer', path: 'Panel/Header/Close' },
      code: { kind: 'part', name: 'IconButton' },
      source: 'extension',
      note: 'top right of the header, 24×24, ghost; wraps Popover.Close',
    },
    { id: 'r4', figma: { kind: 'layer', path: 'Panel/Arrow' }, code: { kind: 'part', name: 'Popover.Arrow' }, source: 'base', note: 'the current popover draws no arrow' },
    {
      id: 'r5',
      figma: { kind: 'layer', path: 'Panel' },
      code: { kind: 'css' },
      source: 'styling',
      note: 'padding 16 (code: 12); radius 12 (code: 8); border 1 neutral-200 (code: none); shadow-md (code: shadow-lg); w-80 320 (code: w-72 288)',
    },
    { id: 'r6', figma: { kind: 'property', name: 'Side', values: ['Top', 'Bottom', 'Left', 'Right'] }, code: { kind: 'prop', name: 'side', on: 'Popover.Positioner' }, source: 'base' },
    {
      id: 'r7',
      figma: { kind: 'property', name: 'Align', values: ['Start', 'Center', 'End'] },
      code: { kind: 'prop', name: 'align', on: 'Popover.Positioner' },
      source: 'base',
      note: "designer's Placement=Beside → Side=Right, Align=Start",
    },
    { id: 'r8', figma: { kind: 'property', name: 'Show arrow' }, code: { kind: 'part', name: 'Popover.Arrow' }, source: 'base', note: 'off = no Arrow rendered' },
    { id: 'r9', figma: { kind: 'property', name: 'Show close button' }, code: { kind: 'part', name: 'IconButton' }, source: 'extension' },
    { id: 'r10', figma: { kind: 'property', name: 'Title' }, code: { kind: 'prop', name: 'children', on: 'Popover.Title' }, source: 'base' },
  ],
};

export const DS_V2: DraftCandidate = {
  nodeId: '1310:42',
  name: 'Popover · v2',
  draft: JSON.stringify(DRAFT),
  mapping: JSON.stringify(MAPPING),
};

export const DS_BOARD: BoardCandidate = {
  nodeId: '1316:7',
  name: 'Popover · v2 plan',
  board: '{"v":1,"draftNodeId":"1310:42","sourceNodeId":"204:118","updatedAt":"2026-03-03T08:45:00.000Z"}',
};
