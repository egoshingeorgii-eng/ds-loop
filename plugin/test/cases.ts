// The real-world cases the parser is tested on (and the recorder fetches).
import type { ProjectProfile } from '../src/shared/contract.ts';

const profile = (
  base: ProjectProfile['base'],
  baseLabel: string,
  packages: ProjectProfile['packages'],
  extras?: ProjectProfile['extras']
): ProjectProfile => ({
  v: 1,
  base,
  baseLabel,
  packages,
  ...(extras !== undefined ? { extras } : {}),
  componentsPath: '',
  decidedBy: { how: 'picked', source: '', note: '' },
  updatedAt: '2026-11-20T12:00:00.000Z',
});

export const PROFILES = {
  shadcnBaseUi: profile('shadcn-baseui', 'shadcn + Base UI', [{ name: '@base-ui/react', version: '^1.4.1' }]),
  shadcnRadixUmbrella: profile('shadcn-radix', 'shadcn + Radix', [{ name: 'radix-ui', version: '1.4.3' }]),
  // Synthetic packages/ui: Base UI plus sonner 2.0.7 (read from package.json).
  shadcnBaseUiSonner: profile('shadcn-baseui', 'shadcn + Base UI', [{ name: '@base-ui/react', version: '^1.4.1' }], [
    { name: 'sonner', version: '2.0.7' },
  ]),
  // package.json read, no sonner in it → Base UI's own Toast.
  shadcnBaseUiNoSonner: profile('shadcn-baseui', 'shadcn + Base UI', [{ name: '@base-ui/react', version: '^1.4.1' }], []),
  radix: profile('radix', 'Radix', [{ name: '@radix-ui/react-tooltip', version: '1.2.8' }]),
  reactAria: profile('react-aria', 'React Aria', [{ name: 'react-aria-components', version: '1.22.1' }]),
  mui: profile('mui', 'MUI', [{ name: '@mui/material', version: '7.3.5' }]),
};

export const CASES: ReadonlyArray<readonly [keyof typeof PROFILES, string]> = [
  ['shadcnBaseUi', 'Tooltip'],
  ['shadcnBaseUi', 'Popover'],
  ['shadcnBaseUi', 'Select'],
  ['shadcnBaseUi', 'Dialog'],
  ['shadcnBaseUi', 'Button'],
  ['shadcnBaseUi', 'Date picker'],
  ['radix', 'Tooltip'],
  ['shadcnRadixUmbrella', 'Tooltip'],
  ['shadcnRadixUmbrella', 'Button'],
  ['reactAria', 'Tooltip'],
  ['reactAria', 'Select'],
  ['mui', 'Tooltip'],
  ['shadcnBaseUiSonner', 'Toast'],
  ['shadcnBaseUiNoSonner', 'Toast'],
  ['shadcnBaseUi', 'Alert'],
  ['shadcnBaseUi', 'Avatar'],
];
