# Reading a base library's sources

> A plan run gets all of this from `../tools/gather.mjs` (plan step 1) in one call. Read this
> file only when the digest lacks something or gather fails.

Read with `curl -s` (or WebFetch). Record every URL you actually read — they go
into `draft.builtFrom`. Pin the exact version in npm URLs (`@1.4.1`, never a
range or `latest`).

## shadcn bases (`shadcn-baseui`, `shadcn-radix`)

The shadcn file is what products copy, so it decides **which parts are
rendered, their defaults and their look**. The primitive's `.d.ts` adds the full
prop types and value lists.

1. Registry item: `https://ui.shadcn.com/r/styles/<style>/<name>.json`, `<name>`
   in kebab case (`tooltip`, `dropdown-menu`). The code is in `files[].content`.
   - `<style>`: the repo's `components.json` `style` when it starts with
     `base-` (Base UI) or is `new-york-v4` (Radix); otherwise `base-nova` for
     `shadcn-baseui` and `new-york-v4` for `shadcn-radix`. A
     `components.json` with `"style": "default"` (the pre-v4 name, which the
     registry no longer serves per base) **always** falls back to
     `base-nova` / `new-york-v4` — say so on the board.
   - The registry file gives structure and the shadcn default look. Our look
     comes from the repo's component (SKILL step 4); the shadcn look is used
     only when the repo has none.
   - Is the component there at all: `https://ui.shadcn.com/r/index.json` lists
     every item name.
   - `registryDependencies` and slot selectors in the classes
     (`**:data-[slot=kbd]`) show what the base composes inside — evidence for
     where an extension would go.
2. Primitive types, from the import in that file:
   - Base UI (`@base-ui/react/<name>`): `https://cdn.jsdelivr.net/npm/@base-ui/react@<v>/<name>/index.parts.d.ts`
     lists the parts (`Root`, `Trigger`, `Positioner`, `Popup`, `Arrow`…);
     each part's props are in `<name>/<part>/<Name><Part>.d.ts`
     (`tooltip/positioner/TooltipPositioner.d.ts`). `index.d.ts` only
     re-exports. Shared unions such as `Side` / `Align` are in
     `utils/useAnchorPositioning.d.ts` in 1.4.1 (other versions had
     `internals/`). Paths move between versions: take them from the file
     list at the exact version,
     `https://data.jsdelivr.com/v1/packages/npm/@base-ui/react@<v>?structure=flat`,
     never from a remembered path.
   - Radix (`radix-ui` or `@radix-ui/react-<name>`):
     `https://cdn.jsdelivr.net/npm/@radix-ui/react-<name>@<v>/dist/index.d.ts`
     — one file with every part and prop.

## Plain npm bases (`baseui`, `radix`, `react-aria`, `mui`)

No shadcn file, so the look comes from the library's default theme or docs
example; say in the reply that the look is the library default.

- Base UI / Radix: as above.
- React Aria: `https://cdn.jsdelivr.net/npm/react-aria-components@<v>/dist/types.d.ts`
  (search for `<Name>Props`).
- MUI: `https://cdn.jsdelivr.net/npm/@mui/material@<v>/<Name>/<Name>.d.ts`.
- Anything else on npm: list files via
  `https://data.jsdelivr.com/v1/packages/npm/<pkg>@<v>`, then read the
  component's `.d.ts`.
- Open GitHub repos: `https://raw.githubusercontent.com/<owner>/<repo>/<ref>/<path>`.

## Tailwind / shadcn classes → numbers

- Spacing (`p-*`, `px-*`, `gap-*`, `size-*`, `w-*`): `n × 4 px` (`1.5` → 6).
  `max-w-xs` 320, `max-w-sm` 384.
- Text: `text-xs` 12/16, `text-sm` 14/20, `text-base` 16/24. `font-medium`
  500.
- Radius depends on the app's `--radius` (read it from the app CSS). With
  `--radius: 0.5rem` → `rounded-sm` 4, `rounded-md` 6, `rounded-lg` 8.
  shadcn's default `--radius: 0.625rem` → 6 / 8 / 10, `rounded-xl` 14.
  `rounded-[2px]` 2.
- Read colour variables from the same file. Example (a slate theme, light):
  `--popover` white, `--border` `214.3 31.8% 91.4%` = slate-200 `#E2E8F0`; a bare `border` class is 1 px
  of it. `shadow-md` (Tailwind v4): `0 4 6 -1 / 10%` + `0 2 4 -2 / 10%`;
  `shadow-lg`: `0 10 15 -3 / 10%` + `0 4 6 -4 / 10%`.
- Default theme colours (shadcn neutral, light), for when the file has no
  matching variable: `background` / `popover` / `card` #FFFFFF;
  `foreground` / `popover-foreground` #0A0A0A; `primary` #171717;
  `primary-foreground` #FAFAFA; `muted` / `secondary` / `accent` #F5F5F5;
  `muted-foreground` #737373; `border` / `input` #E5E5E5;
  `destructive` #EF4444.
- Animation classes (`animate-in`, `fade-in-0`, `zoom-in-95`, `slide-in-*`)
  draw nothing in a static frame: skip them.
