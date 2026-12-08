// What the "DS Loop — test" Figma file holds (read with use_figma on 2026-11-20):
// the designer's Tooltip set 1:26 and the agent's draft 3:35 with its table.
import type { ProjectProfile } from '../src/shared/contract.ts';
import type { DraftCandidate } from '../src/shared/draft.ts';
import type { SourceComponent } from '../src/shared/prompt.ts';

export const FILE_KEY = 'DsLoopTestFileKey00001';

export const PROFILE: ProjectProfile = {
  v: 1,
  base: 'shadcn-baseui',
  baseLabel: 'shadcn + Base UI',
  packages: [{ name: '@base-ui/react', version: '^1.4.1' }],
  componentsPath: 'packages/ui',
  decidedBy: {
    how: 'package.json',
    source: 'packages/ui/package.json',
    note: 'Also uses Radix packages — mixed; Base UI chosen.',
  },
  updatedAt: '2026-11-20T13:00:44.234Z',
};

export const SOURCE: SourceComponent = {
  nodeId: '1:26',
  name: 'Tooltip',
  pageName: 'Tooltip',
  shape: 'set',
  variantCount: 4,
  properties: [
    { name: 'Text', kind: 'text', values: [] },
    { name: 'Show shortcut', kind: 'boolean', values: [] },
    { name: 'Side', kind: 'variant', values: ['Top', 'Bottom', 'Left', 'Right'] },
  ],
};

export const DRAFT: DraftCandidate = {
  nodeId: '3:35',
  name: 'Tooltip · v2 draft',
  draft:
    '{"v":1,"sourceNodeId":"1:26","sourceName":"Tooltip","type":"Tooltip","base":"shadcn-baseui","baseVersion":"^1.4.1","builtFrom":["https://ui.shadcn.com/r/styles/base-nova/tooltip.json","https://cdn.jsdelivr.net/npm/@base-ui/react@1.4.1/tooltip/index.parts.d.ts","https://cdn.jsdelivr.net/npm/@base-ui/react@1.4.1/tooltip/positioner/TooltipPositioner.d.ts","https://cdn.jsdelivr.net/npm/@base-ui/react@1.4.1/tooltip/popup/TooltipPopup.d.ts"],"createdAt":"2026-11-20T13:04:18.311Z"}',
  mapping:
    '{"v":1,"rows":[{"id":"r1","figma":{"kind":"layer","path":"Content"},"code":{"kind":"part","name":"Tooltip.Popup"},"source":"base"},{"id":"r2","figma":{"kind":"layer","path":"Content/Text"},"code":{"kind":"prop","name":"children","on":"Tooltip.Popup"},"source":"base"},{"id":"r3","figma":{"kind":"layer","path":"Content/Arrow"},"code":{"kind":"part","name":"Tooltip.Arrow"},"source":"base"},{"id":"r4","figma":{"kind":"property","name":"Side","values":["Top","Bottom","Left","Right"]},"code":{"kind":"prop","name":"side","on":"Tooltip.Positioner"},"source":"base"},{"id":"r5","figma":{"kind":"property","name":"Text"},"code":{"kind":"prop","name":"children","on":"Tooltip.Popup"},"source":"base"}]}',
};
