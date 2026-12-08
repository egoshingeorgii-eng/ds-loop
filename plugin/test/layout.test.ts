// The layout-rule reader (src/shared/layout.ts) on hand-written node snapshots.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeLayout, layoutRules, paddingText, type LayoutNode } from '../src/shared/layout.ts';
import { LABEL_ROW, POPOVER_V2 } from './layoutFixtures.ts';

test('label row: horizontal, hug, no wrap — label and asterisk on one line', () => {
  assert.deepEqual(describeLayout(LABEL_ROW), [
    'Root: vertical, fixed width 320, hug height, gap 6',
    'Label row: horizontal, hug width, hug height, no wrap, gap 2, vertically centered — Label and Asterisk stay on one line',
    'Label row/Label: text, one line, grows in width (no wrap)',
    'Label row/Asterisk: text, one line, grows in width (no wrap)',
    'Input: instance, fill width',
    'Hint: text, wraps at the frame’s width, height grows (hidden by default)',
  ]);
});

test('single component: one bullet per rule, no variant header', () => {
  const lines = layoutRules({ shape: 'single', variants: [LABEL_ROW], defaultIndex: 0 });
  assert.equal(lines[0], '- Root: vertical, fixed width 320, hug height, gap 6');
  assert.ok(lines.every((l) => l.startsWith('- ')));
});

test('set: default variant in full, only the rules other variants add', () => {
  assert.deepEqual(layoutRules(POPOVER_V2), [
    'Default variant "Side=Bottom, Align=Center" (2 of 4 other variants differ — below):',
    '- Root: vertical, hug width, hug height, horizontally centered',
    '- Panel: vertical, hug width up to max 320, hug height, gap 12, padding 16',
    '- Panel/Header: horizontal, fill width, hug height, no wrap, gap 8, vertically centered — Title and Close stay on one line',
    '- Panel/Header/Title: text, wraps at the frame’s width, height grows',
    '- Panel/Body: text, wraps at the frame’s width, height grows',
    '- Arrow: absolute — outside the auto layout, placed by hand',
    '- Only in "Side=Left, Align=Center", "Side=Right, Align=Center": Root: horizontal, hug width, hug height, vertically centered',
  ]);
});

test('set where every variant is the same says so', () => {
  const same = { ...POPOVER_V2, variants: POPOVER_V2.variants.slice(0, 3), defaultIndex: 0 };
  const lines = layoutRules(same);
  assert.equal(lines[0], 'Default variant "Side=Bottom, Align=Start" (all 3 variants lay out the same):');
  assert.ok(!lines.some((l) => l.includes('Only in')));
});

test('many differences are capped', () => {
  const variants: LayoutNode[] = Array.from({ length: 12 }, (_, i) => ({
    type: 'COMPONENT',
    name: `Size=${i}`,
    layoutMode: 'HORIZONTAL',
    layoutSizingHorizontal: 'HUG',
    layoutSizingVertical: 'HUG',
    paddingTop: i,
    paddingBottom: i,
    paddingLeft: i,
    paddingRight: i,
  }));
  const lines = layoutRules({ shape: 'set', variants, defaultIndex: 0 });
  assert.equal(lines.filter((l) => l.includes('Only in')).length, 8);
  assert.match(lines[lines.length - 1] ?? '', /…and 3 more differences/);
});

test('nothing notable: plain frames, no auto layout, instances not entered', () => {
  const plain: LayoutNode = {
    type: 'COMPONENT',
    name: 'Icon',
    layoutMode: 'NONE',
    children: [
      { type: 'FRAME', name: 'Wrap', layoutMode: 'VERTICAL', layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG', children: [{ type: 'VECTOR', name: 'Path' }] },
      { type: 'INSTANCE', name: 'Badge', layoutMode: 'HORIZONTAL', itemSpacing: 4, children: [{ type: 'TEXT', name: 'Inner' }] },
    ],
  };
  assert.deepEqual(describeLayout(plain), []);
  assert.deepEqual(layoutRules({ shape: 'single', variants: [plain], defaultIndex: 0 }), []);
  assert.deepEqual(layoutRules({ shape: 'set', variants: [], defaultIndex: 0 }), []);
});

test('wrap, space between, fixed text and truncation', () => {
  const chips: LayoutNode = {
    type: 'COMPONENT',
    name: 'Chips',
    layoutMode: 'HORIZONTAL',
    layoutWrap: 'WRAP',
    counterAxisSpacing: 4,
    itemSpacing: 6,
    layoutSizingHorizontal: 'FILL',
    layoutSizingVertical: 'HUG',
    children: [
      { type: 'TEXT', name: 'A', textAutoResize: 'TRUNCATE', textTruncation: 'ENDING', maxLines: 1, width: 80, height: 20 },
      { type: 'TEXT', name: 'B', textAutoResize: 'NONE', layoutSizingHorizontal: 'FILL', width: 80, height: 20 },
    ],
  };
  assert.deepEqual(describeLayout(chips), [
    'Root: horizontal, fill width, hug height, wraps, row gap 4, gap 6',
    'A: text, fixed box 80×20, truncates with … after 1 line',
    'B: text, fixed box 80×20, fill width',
  ]);
  const bar: LayoutNode = { ...chips, layoutWrap: 'NO_WRAP', primaryAxisAlignItems: 'SPACE_BETWEEN', children: chips.children };
  assert.equal(describeLayout(bar)[0], 'Root: horizontal, fill width, hug height, no wrap, space between — A and B stay on one line');
});

test('padding shorthand', () => {
  assert.equal(paddingText({ type: 'FRAME', name: 'x' }), '');
  assert.equal(paddingText({ type: 'FRAME', name: 'x', paddingTop: 12, paddingRight: 12, paddingBottom: 12, paddingLeft: 12 }), '12');
  assert.equal(paddingText({ type: 'FRAME', name: 'x', paddingTop: 8, paddingRight: 12, paddingBottom: 8, paddingLeft: 12 }), '8 12');
  assert.equal(paddingText({ type: 'FRAME', name: 'x', paddingTop: 4, paddingRight: 8, paddingBottom: 6, paddingLeft: 12 }), '4 8 6 12');
});
