// Run: node --test tools/api-surface.test.mjs
// A tiny synthetic "Sample DS" component file, not a real one: the old
// version, an update that keeps the API, and one that breaks it.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { diffSurfaces, surfaceOf } from './api-surface.mjs';

const OLD = `'use client';
import * as React from 'react';
import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { cn } from '../lib/utils';

/** Sample DS popover. */
function Popover(props: PopoverPrimitive.Root.Props) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

interface PopoverContentProps {
  side?: 'top' | 'bottom';
  closeButton?: boolean;
  onClose?: () => void;
}

function PopoverContent({
  className,
  side = 'bottom',
  sideOffset = 4,
  ...props
}: PopoverPrimitive.Popup.Props & PopoverContentProps & { sideOffset?: number }) {
  return <PopoverPrimitive.Popup className={cn('rounded-md p-3', className)} {...props} />;
}

const PopoverTitle = React.forwardRef<HTMLHeadingElement, { children?: React.ReactNode }>((props, ref) => (
  <h2 ref={ref} className="text-sm font-medium" {...props} />
));

export type PopoverSide = 'top' | 'bottom';
export { Popover, PopoverContent, PopoverTitle };
`;

// The look changes (classes, a default), one optional prop is added: no break.
const KEPT = OLD.replace("'rounded-md p-3'", "'rounded-lg p-4 shadow-lg'")
  .replace("sideOffset = 4,", 'sideOffset = 8,')
  .replace('  onClose?: () => void;\n', '  onClose?: () => void;\n  arrow?: boolean;\n');

// Renames a prop, changes a callback, a ref and drops an export.
const BROKEN = OLD.replace('  closeButton?: boolean;\n', '  showClose?: boolean;\n')
  .replace('onClose?: () => void;', 'onClose?: (reason: string) => void;')
  .replace('forwardRef<HTMLHeadingElement,', 'forwardRef<HTMLDivElement,')
  .replace('export type PopoverSide = ', 'type PopoverSide = ');

const surface = (src) => surfaceOf(src, 'popover.tsx');

test('surface: exports via export { … }, props of a local interface and an inline literal, defaults, forwardRef', () => {
  const s = surface(OLD).exports;
  assert.deepEqual(Object.keys(s).sort(), ['Popover', 'PopoverContent', 'PopoverSide', 'PopoverTitle']);
  assert.equal(s.Popover.kind, 'function');
  assert.deepEqual(s.Popover.props.extends, ['PopoverPrimitive.Root.Props']);
  const c = s.PopoverContent.props;
  assert.deepEqual(Object.keys(c.members).sort(), ['closeButton', 'onClose', 'side', 'sideOffset']);
  assert.deepEqual(c.members.onClose, { optional: true, type: '()=>void' });
  assert.deepEqual(c.extends, ['PopoverPrimitive.Popup.Props']);
  assert.deepEqual(c.defaults, { side: "'bottom'", sideOffset: '4' });
  assert.equal(s.PopoverTitle.ref, 'HTMLHeadingElement');
  assert.deepEqual(Object.keys(s.PopoverTitle.props.members), ['children']);
  assert.equal(s.PopoverSide.type, "'top'|'bottom'");
});

test('diff: a look-only update keeps the API — notes, no breaks', () => {
  const d = diffSurfaces(surface(OLD), surface(KEPT));
  assert.deepEqual(d.unapproved, []);
  assert.deepEqual(
    d.changes.map((c) => [c.level, c.id]),
    [
      ['note', 'PopoverContent.arrow'],
      ['note', 'PopoverContent.sideOffset'],
    ]
  );
  assert.match(d.changes[1].what, /default 4 → 8/);
});

test('diff: renamed prop, changed callback, changed ref, dropped export — each a break until approved', () => {
  const d = diffSurfaces(surface(OLD), surface(BROKEN));
  assert.deepEqual(d.unapproved.sort(), ['PopoverContent.closeButton', 'PopoverContent.onClose', 'PopoverSide', 'PopoverTitle.ref']);
  const by = Object.fromEntries(d.changes.map((c) => [c.id, c.what]));
  assert.match(by['PopoverContent.closeButton'], /removed/);
  assert.match(by['PopoverContent.onClose'], /\(\)=>void` → `\(reason:string\)=>void/);
  assert.match(by['PopoverTitle.ref'], /HTMLHeadingElement` → `HTMLDivElement/);
  assert.match(by.PopoverSide, /export removed/);
  // The new name of a renamed prop is an optional prop added: a note; the old name's removal is the break.
  assert.equal(d.changes.find((c) => c.id === 'PopoverContent.showClose')?.level, 'note');

  const ok = diffSurfaces(surface(OLD), surface(BROKEN), ['PopoverContent.closeButton', 'PopoverContent.onClose', 'PopoverTitle', 'PopoverSide', 'PopoverX']);
  assert.deepEqual(ok.unapproved, []);
  assert.deepEqual(ok.unused, ['PopoverX']);
});

test('CLI: diff against a git ref, exit 1 on an unapproved break, 0 once approved', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-loop-api-'));
  const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=Sample', '-c', 'user.email=sample@example.com', ...a], { stdio: 'pipe' });
  const file = 'packages/ui/src/components/popover.tsx';
  fs.mkdirSync(path.join(repo, path.dirname(file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), OLD);
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'Sample DS popover');

  const run = (...extra) =>
    spawnSync(process.execPath, [path.join(import.meta.dirname, 'api-surface.mjs'), 'diff', '--repo', repo, '--file', file, '--ref', 'HEAD', ...extra], { encoding: 'utf8' });

  fs.writeFileSync(path.join(repo, file), KEPT);
  let r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /result: ok — 0 approved breaks, 2 notes/);

  fs.writeFileSync(path.join(repo, file), BROKEN);
  r = run();
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /break  PopoverContent\.closeButton  prop removed/);
  assert.match(r.stdout, /result: 4 breaks not approved/);

  r = run('--allow', 'PopoverContent', '--allow', 'PopoverTitle.ref', '--allow', 'PopoverSide', '--json');
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.deepEqual(j.unapproved, []);
  assert.equal(j.to, 'working tree');

  r = run('--ref', 'no-such-ref');
  assert.equal(r.status, 2);
  fs.rmSync(repo, { recursive: true, force: true });
});
