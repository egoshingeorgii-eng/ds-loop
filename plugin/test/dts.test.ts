import assert from 'node:assert/strict';
import { test } from 'node:test';
import { literalUnion, parseDts, parseMembers, splitTop } from '../src/shared/dts.ts';

test('members keep JSDoc summary and @default, skip methods', () => {
  const members = parseMembers(`
    /**
     * Which side of the anchor element to align the popup against.
     * May automatically change to avoid collisions.
     * @default 'top'
     */
    side?: Side | undefined;
    onOpenChange?: ((open: boolean, details: { reason: string }) => void) | undefined;
    focus(): void;
    'aria-label'?: string;
  `);
  assert.deepEqual(
    members.map((m) => m.name),
    ['side', 'onOpenChange', 'aria-label']
  );
  assert.equal(members[0]?.defaultValue, 'top');
  assert.equal(members[0]?.doc, 'Which side of the anchor element to align the popup against. May automatically change to avoid collisions.');
  assert.equal(members[1]?.type, '((open: boolean, details: { reason: string }) => void) | undefined');
});

test('interfaces: generics, heritage with nested generics, namespace aliases', () => {
  const mod = parseDts(`
    import * as React from 'react';
    import { type Side, type Align } from "../utils/anchor.js";
    export interface RootProps<Payload = unknown> extends Base<'div', State>, Omit<Shared, 'side' | 'align'> {
      open?: boolean;
    }
    export declare const TooltipRoot: <P>(props: TooltipRoot.Props<P>) => JSX.Element;
    export declare namespace TooltipRoot {
      type Props<P = unknown> = RootProps<P>;
    }
    type Placement = \`\${Side}-\${Align}\`;
  `);
  const root = mod.interfaces.get('RootProps');
  assert.deepEqual(root?.heritage, ["Base<'div', State>", "Omit<Shared, 'side' | 'align'>"]);
  assert.equal(mod.namespaceAliases.get('TooltipRoot.Props'), 'RootProps<P>');
  assert.deepEqual(mod.imports.get('Side'), { from: '../utils/anchor.js', imported: 'Side' });
  assert.ok(mod.declarations.has('TooltipRoot'));
  assert.equal(mod.aliases.get('Placement'), '`${Side}-${Align}`');
});

test('re-exports: namespace, named, star', () => {
  const mod = parseDts(`
    export * as Tooltip from "./index.parts.js";
    export { TooltipRoot as Root } from "./root/TooltipRoot.js";
    export type * from "./root/TooltipRoot.js";
    export * from './utils';
  `);
  assert.equal(mod.reExports[0]?.namespaceAs, 'Tooltip');
  assert.equal(mod.reExports[1]?.names.get('Root'), 'TooltipRoot');
  assert.equal(mod.reExports.filter((r) => r.star).length, 2);
});

test('literal unions and top-level splitting', () => {
  assert.deepEqual(literalUnion(`'top' | "bottom" | undefined`), ['top', 'bottom']);
  assert.equal(literalUnion(`'top' | Side`), undefined);
  assert.deepEqual(splitTop('A<B, C> & { d: (x: E) => F } & G', '&'), ['A<B, C>', '{ d: (x: E) => F }', 'G']);
});
