// Hand-written node snapshots (the shape code.ts's `snapshot` sends) for the
// layout-rule reader. Synthetic examples: a popover v2 and a form field label
// row, not read from any Figma file.
import type { LayoutNode, LayoutSource } from '../src/shared/layout.ts';

const frame = (name: string, props: Partial<LayoutNode>, children: LayoutNode[] = []): LayoutNode => ({
  type: 'FRAME',
  name,
  layoutMode: 'NONE',
  ...props,
  children,
});

const text = (name: string, props: Partial<LayoutNode> = {}): LayoutNode => ({
  type: 'TEXT',
  name,
  textAutoResize: 'WIDTH_AND_HEIGHT',
  textTruncation: 'DISABLED',
  layoutSizingHorizontal: 'HUG',
  layoutSizingVertical: 'HUG',
  ...props,
});

/** "Label row: horizontal, hug, no wrap — label and asterisk stay on one line". */
export const LABEL_ROW: LayoutNode = frame(
  'Field',
  { type: 'COMPONENT', layoutMode: 'VERTICAL', layoutSizingHorizontal: 'FIXED', width: 320, layoutSizingVertical: 'HUG', itemSpacing: 6 },
  [
    frame('Label row', { layoutMode: 'HORIZONTAL', layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG', itemSpacing: 2, counterAxisAlignItems: 'CENTER' }, [
      text('Label'),
      text('Asterisk'),
    ]),
    { type: 'INSTANCE', name: 'Input', layoutSizingHorizontal: 'FILL', layoutSizingVertical: 'HUG', layoutMode: 'HORIZONTAL' },
    text('Hint', { textAutoResize: 'HEIGHT', layoutSizingHorizontal: 'FILL', visible: false }),
  ]
);

/** One popover variant (synthetic): a panel with a header row (title + close) and body text, arrow placed by hand. */
function popoverVariant(name: string, root: 'VERTICAL' | 'HORIZONTAL'): LayoutNode {
  return frame(
    name,
    { type: 'COMPONENT', layoutMode: root, layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG', counterAxisAlignItems: 'CENTER' },
    [
      frame(
        'Panel',
        {
          layoutMode: 'VERTICAL',
          layoutSizingHorizontal: 'HUG',
          maxWidth: 320,
          layoutSizingVertical: 'HUG',
          itemSpacing: 12,
          paddingTop: 16,
          paddingBottom: 16,
          paddingLeft: 16,
          paddingRight: 16,
        },
        [
          frame('Header', { layoutMode: 'HORIZONTAL', layoutSizingHorizontal: 'FILL', layoutSizingVertical: 'HUG', itemSpacing: 8, counterAxisAlignItems: 'CENTER' }, [
            text('Title', { textAutoResize: 'HEIGHT', layoutSizingHorizontal: 'FILL' }),
            { type: 'INSTANCE', name: 'Close', layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG' },
          ]),
          text('Body', { textAutoResize: 'HEIGHT', layoutSizingHorizontal: 'FILL' }),
        ]
      ),
      { type: 'VECTOR', name: 'Arrow', layoutPositioning: 'ABSOLUTE' },
    ]
  );
}

export const POPOVER_V2: LayoutSource = {
  shape: 'set',
  defaultIndex: 1,
  variants: [
    popoverVariant('Side=Bottom, Align=Start', 'VERTICAL'),
    popoverVariant('Side=Bottom, Align=Center', 'VERTICAL'),
    popoverVariant('Side=Top, Align=Center', 'VERTICAL'),
    popoverVariant('Side=Left, Align=Center', 'HORIZONTAL'),
    popoverVariant('Side=Right, Align=Center', 'HORIZONTAL'),
  ],
};
