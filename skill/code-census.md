# What's in the code — the census for the plan board

> A plan run gets these counts from `../tools/gather.mjs` (plan step 1). Read this file for §4
> (findings → board lines), or when the digest lacks something or gather fails.

Evidence of real needs, not a source of truth: the design decides, the census
shows what screens already do. Read from the shipped branch (`origin/main`),
read-only. In zsh quote `"$R:path"` (`$R:a…` is a zsh modifier).

```bash
R=origin/main
```

## 1. Who can use our component

Apps and libs that depend on the components package (e.g. `@acme/ui`
→ `apps/web`, `apps/admin`, `apps/storybook`, `packages/ui` itself; the
workspace `package.json` files say which).
Every one of them gets a count below, zero included.

## 2. Our component in use

Count JSX sites of the visible part, per app, and the files:

```bash
git grep -c "<TooltipContent" $R -- apps libs | sed "s#^$R:##" \
  | awk -F: '{split($1,p,"/"); s[p[1]"/"p[2]]+=$2; f[p[1]"/"p[2]]++} END{for(k in s) print s[k], "sites in", f[k], "files", k}'
```

Then what callers set — this is what the design must cover:

- props: `git grep -h -o -E "<TooltipContent[^>]{0,200}" $R -- apps libs | grep -o -E "\b(side|align|sideOffset|className)=" | sort | uniq -c`;
- values of each design prop (`side="right"` ×N, `top` ×M…);
- `className` overrides, grouped (`max-w-[…]` ×N, `text-sm` ×M,
  `bg-white border-0 …` ×K…) — repeated overrides are a look the
  product already wants and the component lacks. Per class:

  ```bash
  git grep -h -o -E "<TooltipContent[^>]{0,250}" $R -- apps libs \
    | grep -o -E 'className="[^"]*"' | sed -E 's/^className="//; s/"$//' \
    | tr ' ' '\n' | grep -v '^$' | sort | uniq -c | sort -rn | head -20
  ```

  `git grep` caps `{n,m}` at 255. `className={cn(…)}` sites are not in this
  count: list them (`grep -c 'className={'` on the same output) and read a few;

- what sits inside: grep the content of a sample of sites for lists, icons,
  keyboard hints, buttons, images. Count files that put such an element
  inside (e.g. `grep -l -i -E "kbd|shortcut|button"` on the files that use
  the part).

Wrappers around it (a `…Tooltip` component in an app, `InfoTooltip` in the
lib): name, file, what they add, how many call sites. Find them without tests
and stories (`\b` does not work in `git grep -E` here — end the name with a
character class):

```bash
git grep -n -E "(function|const) [A-Z][A-Za-z]*Tooltip[ (=<:]" $R -- apps libs \
  ':(exclude)*.spec.tsx' ':(exclude)*.test.tsx' ':(exclude)*.stories.tsx'
```

Keep only those that render our component (a `recharts` re-export such as
`ChartTooltip` is another library — list it under hand-made).

## 3. Hand-made ones

- native `title=` on elements — the browser tooltip:
  `git grep -l -E "<(button|span|div|td|th|a|p|img|li)[[:space:]][^>]*[[:space:]]title=" $R -- ':(glob)apps/**/*.tsx' ':(glob)libs/**/*.tsx'`
  (most are truncated text — "show the full value on hover");
- own hover boxes: `group-hover:` / `peer-hover:` with `absolute`,
  `role="tooltip"`;
- other libraries for the same job: `@radix-ui/react-<type>` imported
  outside the component file, chart tooltips (`recharts`), `react-tooltip`;
- old copies: a second component file of the same type.

Hover-revealed *buttons* (`opacity-0 group-hover:opacity-100`) are not
tooltips — skip them.

## 4. Turn findings into board lines

For each finding, one line: **what** (with count and one example path) →
**what it means for the v2** (covered / needs a part / needs a prop / a
different component). Examples (synthetic):

- "N overrides set `text-sm` — the design's 14 px matches what screens
  already do."
- "Close button inside the popover: N files compose their own `IconButton`
  — the v2's `Close` maps to it."
- "N `title=` on truncated cells — a 'full value' use for a tooltip; no
  change needed, but worth a rule: use Tooltip for truncation."

Cap the section at ~8 lines; put the rest in the reply if asked.
