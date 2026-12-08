# Project notes — example

Copy this file to `skill/local.md` and fill it in for your product repo.
`local.md` is git-ignored, so internal paths and file keys stay on your
machine. The agent reads it first, and its values win over the skill's
examples. Anything left out, the agent finds on its own (`code.md`, step 0)
and names in its report.

## Folders

- Components package: `packages/ui` (`@acme/ui`), components in
  `packages/ui/src/components`. Exports in `packages/ui/src/index.ts`.
- Apps that use it: `apps/web`, `apps/admin`.
- App CSS (theme variables, `--radius`): `apps/web/src/index.css`.
- Storybook: `apps/storybook`, pages in `src/stories/Components/<Name>/`.
- Figma DS file key: `<fileKey>` (for "Design" links in Storybook).

## Style reference

- A recent component on the same base to copy the style from:
  `packages/ui/src/components/select.tsx`.
- Story groups: `Actions`, `Inputs`, `Overlays`.

## Build and checks

- Build before Storybook: `pnpm -r build` (or `nx run web:typecheck`, …).
- Format, lint, types on touched files:

```bash
pnpm --dir packages/ui exec prettier --write <files>
pnpm --dir packages/ui exec eslint --fix <files>
pnpm --dir packages/ui exec tsc --noEmit
pnpm --dir apps/storybook exec tsc --noEmit
```

- Storybook static build: `pnpm --dir apps/storybook exec storybook build --test --quiet -o "$TMPDIR/ds-loop-sb"`.
