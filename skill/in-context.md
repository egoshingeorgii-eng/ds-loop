# "In context" — five real places for the Storybook page

The page shows the new component where the product really uses it, so the
designer sees it among real neighbours, not only as a variant grid. You pick
the five places; the designer may ask to swap any of them afterwards.

Search the **branch you write on** (the places must exist where the code
lands), whole repo, every app and lib that depends on the components package
(e.g. `@acme/ui` → `apps/web`, `apps/admin`,
`apps/storybook`, `packages/ui`). Start from gather's census **on this branch**,
one Bash call from the pipeline folder:

```bash
node ~/Documents/GitHub/ds-loop/tools/gather.mjs --repo <product repo> --ref HEAD --type <type> --components <folder>
```

It reuses a cached census only for the very same commit, else counts again
(2–5 s); the plan board's numbers are from the plan's commit and may be
stale. `code-census.md` has the grep recipes for anything the digest lacks.

## 1. Candidates — four kinds

| Kind | How to find (tooltip as the example) |
| --- | --- |
| our current component | `git grep -n "<TooltipContent" -- apps libs` |
| a wrapper of it | a `…Tooltip` component in an app or lib (`InfoTooltip`, `<Area>Tooltip`): the wrapper command in `code-census.md` §2 (no tests or stories) |
| hand-made | native `title=` on an element; own hover box (`group-hover:` + `absolute`, `role="tooltip"`); another library for the same job (`@radix-ui/react-tooltip` outside `packages/ui`, `recharts` `<Tooltip`, `react-tooltip`) |
| an old copy | a second component file of the same type |

For each candidate keep: app, file, line, kind, what the trigger is (icon
button, truncated text, disabled button, chart point, nav rail item…), what
the content is (one line, two lines, a shortcut, a list, a value), which
design props it uses (`side`, `align`, overrides).

## 2. Pick five that differ

Count first, then pick — the report names the counts:

```
Tooltip in the product: <n> TooltipContent in web (<f> files), <n> admin, <n> packages/ui, <n> storybook;
wrappers: <Name>Tooltip (<k> sites); title= on <m> elements (mostly truncated cells).
```

Pick five **different** places, in this order of preference:

1. at least two apps if more than one uses the type (a different product
   surface — prefer one place there when it has any);
2. each kind that exists (current component, wrapper, hand-made);
3. different triggers (icon-only button, truncated text, disabled control,
   nav item, inline text);
4. different content (short label, long text that wraps at the max width, a
   shortcut, a value);
5. different design props (`side` / `align` values, arrow on / off) — the
   variants the v2 has should show up at least once in context;
6. among equals, the place with the most sibling sites (a shared table cell
   beats a one-off).

Fewer than five places in the whole repo → show all of them and say so; never
invent a place. Skip places whose content the v2 does not cover (a list
inside a tooltip when the plan left a list variant out) — name them in the
report as "not shown: …".

## 3. Render each one

One `Block` per place on the Examples page, numbered after the variant blocks,
title `N · In context: <what>` (`7 · In context: truncated client name`), hint
`As in the product (<app>: <file path>:<line>, <kind>; <count> like it).`, the
form the repo's own pages use ("As in the product (ManageHolidays): …").

Build it **from the real markup**: copy the JSX around the call site — the
trigger, its parent row or cell, the classes — into the story, and swap only
the old component for the new one. Replace data with a fixture of the same
shape and length (a long name stays long); replace app-only
hooks, translations, routing and queries with plain props or constants. Keep
the place small: the trigger and its immediate neighbours (the table row, the
toolbar, the nav rail), not the whole screen. Import UI the way
other stories do (usually the components package name); an app component
may be imported only when it renders without app providers — otherwise copy
its markup.

Render the new component **open** in each place (controlled `open`, or the
base's `defaultOpen`) so the static screenshot shows it, and leave enough room
around the trigger for the popup on its `side`.

A hand-made place (a `title=`) is shown as it would look **after** moving to
the new component, with one line in the hint: "Today: native title=".
