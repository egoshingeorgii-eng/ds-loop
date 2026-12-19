# Code — `[ds-loop v1 · code]`

Resolve a short run via SKILL.md first. The anchor is the source, even
when the designer copied from the v2. Recheck readRun before repository
writes and before updating states. Stop and request a fresh prompt on
mismatch.

Write the v2 as code on the project's base, a Storybook page that points at
the v2 in Figma with an "In context" section of five real places, put
Figma and Storybook side by side, and leave a Code Connect template for the
v2 behind (never published). **The v2 in Figma is the spec**: layers,
properties, variables, auto layout, and the mapping on it. Figma is
read-only in this half, with one exception: the v2's `states` record and the
board's **States** card, which step 5a fills from what was written.

Load the repo's own frontend skill or agent docs, if it has any, before
writing code; they win on repo conventions, this file wins on how the v2
maps to code.

## Budget

Same rules as [`plan.md`](plan.md#budget--read-first): prelude + helpers for
every Figma read (`H.readCompact`, `H.readback`, `H.get`; on `needInstall`
or `tampered` reinstall and tell the designer exactly as `plan.md` →
"Helpers" says), no
`get_metadata` / `get_design_context`, one read call for everything in step
1, screenshots at `maxDimension` 800 and only in step 6, Bash output capped
(`| head`, `grep -n`), files read by range, the caches in `plan.md`
("Caches": `base-…`, `ours-…`) reused when their key holds. Each check
(format, lint, tsc, build) runs once.

## 0. Know the project

The paths and commands below are **examples** (a pnpm monorepo with
`packages/ui` and `apps/storybook`). Your project's own values come from, in
this order:

1. `skill/local.md` next to this file, if it exists — project notes the
   designer keeps out of git ([`local.example.md`](local.example.md) shows
   the shape). Its values win over everything here.
2. The repo's own agent docs (`AGENTS.md`, `CLAUDE.md`, `docs/agents/`) and
   the repo's own agent skills or UI guidelines — they win on code conventions.
3. Discovery, once, cheap reads only:
   - **components folder**: `profile.componentsPath`, else the folder with a
     `components.json` under `packages/` or `libs/`;
   - **apps that use it**: workspace packages that depend on the components
     package (`code-census.md` §1);
   - **Storybook**: the folder with a `.storybook/` directory; its stories
     folder and any shared story helpers (look at two existing pages);
   - **style reference**: the newest component on the same base library in
     the components folder;
   - **app CSS**: the file that defines `--radius` and the theme variables;
   - **commands**: the format, lint and typecheck scripts in the relevant
     `package.json` files, and the build tool (Nx, Turborepo, plain pnpm).

Name in the report what came from discovery; anything you could not find
→ ask, don't invent a convention.

## 1. Parse the prompt, read the v2 back — one read

When the prompt includes a verified product target, confirm its file and
export against the checked-out revision, the draft type and the plan board
before writing. If they disagree, stop and request a corrected plan. Preserve
the existing symbol including any version suffix. For a deliberately new
export, use the exact Result name and stop if it already exists.

The prompt (CONTRACT §5 "Prompt: code"):

| Line | Take |
| --- | --- |
| `Write the designer's <Type> in code from "<v2 name>", on <base label>, in <folder>` | type, base label; folder may read "the repo's components folder (find it)" |
| `File:` | file key |
| `The designer's component: "<name>" (node <id>)` + `Link:` | `sourceNodeId` |
| `v2: "<name>" (node <id>)` + `Link:` | `draftNodeId` |
| `Plan board: "<name>" (node <id>)` or `—` | `boardNodeId` |
| `Base: <label> (<packages>); components live in <path or —>` | packages, `componentsPath` |
| `Version: …` | the version the plan read — a hint only |
| `Mapping table on the v2 …:` `- <figma> → <code> · <source>[ — <note>]` | rows as the plugin saw them |
| `Result:` | `a new v2` (no line = an older plugin → the same) or `update the existing one` → also follow [Update the existing one](#update-the-existing-one) |
| `Integrations: Code Connect on\|off · Console on\|off` | the designer's marks ([SKILL.md](SKILL.md)); steps 3, 8 and 8a go by them. No line = an older plugin → not marked; `profile.integrations` from the read below wins |
| `What I want (latest):` | the request, verbatim |
| `References:` | links, "take only X" |
| `Layout rules from the v2's auto layout …` | a summary to check against; `Root` = variant root |

`componentsPath` "not set …" (or `—` from an older plugin) →
`profile.componentsPath`; still empty → the library under `libs/` or
`packages/` with a `components.json` (an app may have its own
`components.json`, but it is an app, not the library); say which.

One read-only `use_figma` (prelude first) returns: `profile`; the v2's
`draft`, `mapping` and `states` (CONTRACT §3a; `null` on a v2 planned before
it existed — then step 5a builds the list from the v2 and `apg-checks.md`);
the source's `request`; `H.readback(draftId)`;
`H.readCompact(v2)` (the spec: one variant per VARIANT value, auto layout,
bound variable **names**, text and effect styles, property references); the
board's texts (`board.findAll(n => n.type === 'TEXT').map(t => t.characters)`);
for step 8, the v2's `componentPropertyDefinitions` and
`await v2.getPublishStatusAsync()`.
Continue only on `readback.ok`. Variable **values** come from the token cache
and the app's CSS, not `get_variable_defs`; call it only for a name the cache
lacks.

**Plugin data wins over the prompt text** (the prompt is a copy from when the
button was pressed). Compare and report differences:
- rows: work from `mapping.rows` on the v2; prompt-only rows are dropped,
  v2-only rows used;
- request: `request.text` is the latest; `request.target` (CONTRACT §4a) wins
  over the prompt's `Result:` line;
- base and version: `profile` / `draft.base`; the exact version is
  re-resolved from the lockfile on the branch you write on (step 3), never
  copied;
- `draft.sourceNodeId` ≠ the prompt's source id → stop, ask which component.
- the v2 id = the source id (the v2 was built onto the designer's component)
  → stop: the plan must run again and build the v2 as its own node.

**The board**: a question the designer answered (on the board, in "What I
want" or in chat) that disagrees with a mapping row → ask before writing. No
board → go on, say so.

Done when you hold the rows, the request, the board's answers, the spec of
every variant shape and the prompt-vs-file differences.

## 2. Where the code goes — one folder, a branch per component

The code half works in the product repo checkout you were started in (its
`node_modules` and built libs are reused). Never create a new worktree or
copy of the repo per component: each can be gigabytes, the designer deletes them,
and uncommitted work goes with them.

1. `git status --short` and the current branch. Uncommitted
   changes → stop and ask (they belong to an earlier component); never
   stash or discard them yourself.
2. Branch `ds/<type-kebab>-v2` (`ds/<type-kebab>-update` with `Result:
   update the existing one`): exists → `git checkout` it; else
   `git checkout -b ds/<type-kebab>-v2 <start>`, where `<start>` is
   `ds/base` when it exists (see below), else `origin/main`. A branch checked
   out in another folder can't be switched to here — say so and ask.
3. After the switch, install once (`pnpm install --frozen-lockfile
   --prefer-offline`, or the repo's package manager; background). The
   Storybook build (step 6) needs the workspace libs and codegen built for
   this branch: run the project's build or typecheck for the app that
   imports the components (from `local.md` or step 0, e.g. `nx run
   web:typecheck`; its own tsc may fail, the deps are what counts). With
   Nx, quote its last line ("… tasks from cache") in the report.

**Optional: `ds/base` for big Nx monorepos** — the nx cache. nx keys each task by the hash of its
files and the lockfile and keeps the results in the main checkout's
`<repo>/.nx/cache` (shared by every worktree; a reboot doesn't clear it —
only the daemon restarts, seconds). `ds/base` is a local branch on a commit
whose build tasks are already in that cache, so a new component builds
only `packages/ui` and what depends on it (minutes). A branch from a fresh
`origin/main` misses almost everything: in a large monorepo that is a long
build.
- `ds/base` moves only when the designer asks or the component needs
  something newer from main: say first that the next build is the long one,
  then `git branch -f ds/base origin/main` (after a fetch) and build once.
- No `ds/base` yet → create it on the commit of the last full build (the
  newest `<repo>/.nx/cache/run.json` names its tasks; the branch it ran on
  is in the report), say so.
- Never `nx reset`, never delete `<repo>/.nx/cache` or the product
  folder: the cache lives there.
- Small repo or no Nx: skip `ds/base`, branch from `origin/main`.

Say the branch in one line; ask only when step 1 stops or the designer named
another branch (a design-system branch collecting v2 work).

Never write on `main`. **This component is committed on its branch before
the folder switches to another component** — ask for that OK once, in the
report. Never push or open a PR without the designer's OK.

Done when the pipeline folder is on the component's branch.

## 3. Read before writing

On the agreed branch:
- **Base version**: `grep -n "^  '<package>@" pnpm-lock.yaml`; parts and
  props you use must exist in **that** version's `.d.ts` (cache
  `base-<pkg>@<v>-<type>.md`; a different version → read per
  `reading-sources.md`, file list first).
- **Code Connect first — where ours lives.** `Code Connect off` in the
  prompt → skip this bullet (no `find`, no `get_code_connect_map`): ours comes
  from the gather digest and the name search. Otherwise `node
  ~/Documents/GitHub/ds-loop/tools/code-connect.mjs find --repo . --node
  <sourceNodeId> --node <draftNodeId>` (the repo's `.figma.ts` / `.figma.tsx`
  files whose `url=` points at either node, the setup, where templates sit)
  and `get_code_connect_map` on the source (fileKey, `sourceNodeId`) — one
  call each. A match names the old component's file and export: that is
  "ours" below, not a guess by name; the report says "found via Code Connect
  (<file>)". It disagrees with the gather digest or the name search (another
  file or export), or the repo file and Figma's map disagree → name both in
  the report and ask before writing; never pick one silently. A `source=` path
  missing at this ref → stale, use discovery, say so. A match on the v2 node
  is an earlier run's template: step 8 updates it. Keep the output for step 8.
- **The base's shadcn file** (`base-nova` for Base UI, `new-york-v4` for Radix): how it composes the parts
  (`Portal` → `Positioner` → `Popup` → `Arrow`), `data-slot` names, defaults.
  Structure from here; its look is ignored.
- **Ours**: the current component, if there is one (e.g. a Radix
  `Tooltip.tsx` in the components folder) — exports, props, defaults
  (`delayDuration`, `sideOffset`), classes — and **one** neighbour
  on the same base as the style reference (step 0; e.g. `SelectV2.tsx`): its
  JSDoc header, `'use client'`, `cn`, `data-slot`, how structural parts are
  folded into one exported part (`SelectV2Content` = `Portal` +
  `Positioner` + `Popup`, positioner props picked onto it). No neighbour on
  this base → follow the base's shadcn file and say so.
- **Storybook**: detect the integration in the active checkout using
  [the Storybook MCP workflow](storybook-mcp.md). Use `docs-list`, `docs-show`
  and `stories-find-by-component` to find the current component and story
  files before editing. Keep the results for step 5.

References are evidence: when one disagrees with "What I want" or the
mapping, the request and the mapping win; the report names the conflict.

Done when every row has a target: a base part/prop that exists at the
lockfile version, an extension you will write, or classes.

## 4. Write the component

**File and names** (with `Result: update the existing one`, see
[that section](#update-the-existing-one) instead). The old component stays for its callers; the new one sits
next to it with a `V2` suffix (`SelectV2`, `PopoverV2`): `<Type>V2.tsx` in the
old one's folder (`base/TooltipV2.tsx`), parts `<Type>V2<Part>`
(`TooltipV2Content`), `data-slot` `<type>-v2-<part>`. Export from
the components package's entry file (e.g. `packages/ui/src/index.ts`)
next to the other v2 exports. JSDoc header: "<Type> v2
(Figma `<v2 name>`, <node id>): <what it is>. Built on <base package>
<version>." plus a short usage example like `SelectV2`'s.

**On the base, not a fork.** Import the base's parts
(`import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip'`) and
wrap each thinly: our defaults, classes, `data-slot`, then `{...props}`.
Never copy the base's source, re-implement positioning, focus or keyboard, or
pin another version. Props keep the base's names and types
(`TooltipPrimitive.Positioner.Props['side']`).

**Rows → code:**

| Row | Code |
| --- | --- |
| `base`, `part` | a wrapper of that part (structural parts folded into the nearest exported part, as the neighbour does) |
| `base`, `prop` | the base prop on the part in `on`, same name; Title Case → base values (`Top` → `'top'`); a Figma default ≠ the base's `@default` becomes our default |
| `extension`, `part` | our element **inside** the base part where `note` says (`Panel/Header/Close` → an `IconButton` after the title, `ml-auto`), reusing the repo component in `code` |
| `extension`, `prop` | our prop on our wrapper (`closeButton?: boolean`), passed to the extension element, never to the base part |
| `styling` | classes on the part the layer maps to; `note` holds design vs old code value — the design value wins |
| BOOLEAN for an optional part (`Show arrow`) | render it only when asked: a prop on our wrapper (`arrow?: boolean`) or the caller adds the part — follow the base's shadcn file; say which |
| code-only prop (delay, offset, `onOpenChange`) | the base's default, or the old component's when callers rely on it (e.g. an old open delay callers depend on); list each in the report |

**Look — the v2's tokens → our classes.** Use the token cache in reverse
(token name → class), then check the value against the app's CSS
(step 0's app CSS, e.g. `apps/web/src/index.css`) and
`reading-sources.md`:
- `slate-700` → `text-slate-700`; a white popover fill → `bg-popover` or
  `bg-white` as the style reference does;
- the old code's family differs (`note` "code: text-gray-700") → write the
  v2's (`text-slate-700`) and list the change for callers who override it;
- radius → the `rounded-*` whose value **in our `--radius`** matches
  (`rounded-lg` = 8, not shadcn's 10);
- `Text/sm/medium` → `text-sm font-medium` (check line height: `text-sm`
  = 14/20); `Shadow/lg` → `shadow-lg` (compare numbers);
- spacing → the Tailwind step (12 → `p-3`); an arbitrary value (`p-[13px]`)
  only when no step matches — list those;
- a raw value with no variable → write it, list "Figma has no variable for X".

**Layout — the v2's auto layout, literally** (reverse of plan.md step 7):

| Figma (`readCompact`) | Code |
| --- | --- |
| `L: H` / `V` | `flex` / `flex flex-col` (`inline-flex` when it hugs inline) |
| `w:HUG` | `w-fit` (or nothing on inline-flex) — never a fixed width |
| `w:FILL` | `flex-1 min-w-0` in a row, `w-full` in a column |
| `max<n>` + text `rz: HEIGHT` + `w:FILL` | `max-w-[<n>px]` (or the step: 320 → `max-w-xs`), the text wraps |
| text without `rz` (`WIDTH_AND_HEIGHT`) | `whitespace-nowrap` (+ `shrink-0` on its frame) — "label and asterisk on one line" |
| `cross:CENTER` | `items-center` |
| `g`, `p` | `gap-*`, `p-*` exact |
| `st: … INSIDE +L` | `border` + the same padding (border-box) |
| `st: … INSIDE` without `+L` | `border` + padding minus 1 |
| `abs` pinned to an edge | `absolute` + the edge, or the base's own part (`Tooltip.Arrow` positions itself — do not hand-place what the base places) |
| `Arrow` frame = `Fill` + `Border` vectors | inline SVG inside the base's arrow part: a fill path in the box colour, a stroke path on the two outer edges in the border colour, overlapping the popup's border by 1 px; turned by the base's `data-side` |
| pushed item after a FILL text | `ml-auto` |

Every layout rule from the prompt must show up in a class; when it and the
v2's auto layout disagree, the v2 wins and the report says so.

**Variants.** A VARIANT property that changes classes → `cva` with values in
the base's spelling; one that maps to a base prop → the prop, classes keyed
on the base's data attributes (`data-[side=top]:…`, `data-open:`), not a
parallel prop.

**Behaviour — APG.** [`apg-checks.md`](apg-checks.md) for the type. Fix gaps
that don't change the design; otherwise a report line.

**States — the checklist.** Every `states` row is a requirement: a state
with `figma: ok` gets its classes on the base's data attribute
(`data-[disabled]:`, `aria-invalid:`, `focus-visible:` as the repo's shared
focus style), a `content` row gets its markup (`truncate`, an empty-list
message), a `keyboard` row comes from the base part (never re-implemented).
A `gap` whose question was answered (board, "What I want", chat) follows the
answer; an unanswered one → ask (step 1), or write the recommended answer and
say so in the report.

**Callers of the old component — say, don't migrate** (`Result: update the
existing one` → the API stays, approved breaks are migrated: [that
section](#update-the-existing-one)). Write the difference
(`TooltipContent` → `TooltipV2Content`; `delayDuration` → `delay`; `asChild`
→ `render`; `sideOffset` 0 → <new>). Leave callers and the old file alone
unless asked.

Done when every row is in the code, the file imports only the base package
(plus repo components named by extension rows), and the export is in
`index.ts`.

## 5. The Storybook page

Put the page where the project keeps component stories (step 0) and mirror
the smallest existing page there: its file layout, shared helpers (a
`Page` / `Block` / `Matrix` kit if the project has one) and how it links to
Figma. No such kit → plain CSF stories, one story per block. The shape that
works (e.g. `apps/storybook/src/stories/Components/<Name>/`):
- `_<name>.tsx` — `FIGMA` consts (`set` = v2 node, `section`, `source`), a
  `<NAME>_GAPS: readonly string[]` (where code still differs from the v2 —
  shown on the page as a "Code differs from Figma" note), shared helpers.
  Figma links: `https://www.figma.com/design/<fileKey>?node-id=<id with ->`
  with the file key from the prompt; reuse the project's link helper when
  it has one bound to the same file.
- `Skeleton.stories.tsx` — `title: '<Group>/<Name> v2'` (groups as the
  neighbours use; a new one such as `Overlays` only when none fits — say
  so), the Figma link in `parameters`, `tags: ['!autodocs']`; one
  `Block` per VARIANT property with a `Matrix` (captions in Figma spelling);
  every variant appears once.
- `Examples.stories.tsx` — same meta, `controls: { disable: true }`; numbered
  `N · Title` blocks: extensions and BOOLEAN options first (`Show close button`,
  long text wrapping at the max), then **In context** — five blocks per
  [`in-context.md`](in-context.md).

Overlays (tooltip, popover, menu) render **open** in every story (controlled
`open`), each in its own `Wrapper` with room on its `side`.

After editing, use `stories-changed` or the changed files to collect affected
stories. Include the target's new and updated stories. Run the relevant
stories and configured accessibility checks through MCP `test-run` or, if
unavailable, the configured Vitest addon from the terminal. Use the project's
scoped test command or the Storybook Vitest project and story filters from the
[shared workflow](storybook-mcp.md#find-and-check-stories). Refresh the checks
if a later fix changes their inputs.

Done when every variant and extension is on a page, the page links to the
v2, and five places (or all there are) are in context with app, file and
count in their hints.

## 5a. States — fill the Code and Storybook columns

Use the final implementation and Storybook results for each `states` row
(CONTRACT §3a).

- Set `code` to `ok` with the class, data attribute or base part in `ref`,
  or `gap` with the reason.
- Set `storybook` to `ok` only when a story that exercises the row passed
  MCP `test-run` or the fallback Vitest CLI run. Include the story ID, block
  and method (`mcp test-run` or `vitest cli`) in `ref`. Use `gap` for a
  confirmed missing or broken case and `n/a` when the row is inapplicable.
  Omit `storybook` for unknown runtime results and list source-only evidence
  separately in the report.
- If neither MCP `test-run` nor the Vitest addon is available, omit the
  Storybook cells. Report why `verified` is unavailable for this project and
  give the [setup commands](storybook-mcp.md#find-and-check-stories).
- Keep stable rows and add newly discovered states with their `source` and
  `ref`. Set `codeFrom` to `repo:<the new file>`.

Write after the final checks, including any fixes in steps 6–8a. Add
`verified: { commit, at }` only when all rows have both cells and the approved
commit contains the checked files (step 2). Use `git rev-parse --short HEAD`
after that commit. One `use_figma` (prelude first) sets the record with
`H.set(v2, 'states', record)` and refreshes only the board's card with
`H.board({ node: board, keep: true, cards: [H.statesCard(record)] })` — then
`H.readback(v2Id)` must stay `ok` with `states` a number. Report how many
rows are covered in code, how many passed story tests, and which have gaps
or remain unchecked.

## 6. Screenshots — Figma and Storybook side by side

**Storybook dev server.** Never run `storybook dev` except to connect MCP in
Code when the addon is configured and an existing server cannot be reused.
Use only the project's existing Storybook command with dependencies already
installed. Record the actual port and PID in the report. Stop the server you
started and confirm it exited before reporting, including on errors. Use the
static build for screenshots and the fallback build check.

Build Storybook statically (in the background, ~1–2 min) for screenshots
with or without MCP. This is also the fallback build check. Shoot with
[`story-shots.mjs`](story-shots.mjs), which serves the files in-process and
stops:

```bash
pnpm --dir <storybook folder> exec storybook build --test --quiet -o "$TMPDIR/ds-loop-sb"
node ~/Documents/GitHub/ds-loop/skill/story-shots.mjs "$TMPDIR/ds-loop-sb" "$TMPDIR/ds-loop-shots" \
  '<story-id>@section >> nth=0' '<story-id>@section >> nth=1'
```

- Story ids: `"$TMPDIR/ds-loop-sb/index.json"` (`entries`), e.g.
  `overlays-popover-v2--skeleton`; `@<selector>` crops
  to one element (`section >> nth=N` = the N-th `Block`).
- Chromium can't start in the sandbox (`Permission denied (1100)`): run
  `story-shots.mjs` outside it; the build runs inside.

**Figma**: `get_screenshot` on the v2, one per variant group, `maxDimension`
800; download with `curl -sf -L -o <file> "<url>"`.

**Side by side**, per group, Figma left, same height:

```bash
ffmpeg -loglevel error -y -i figma.png -i story.png \
  -filter_complex "[0][1]scale2ref=oh*mdar:ih[a][b];[a][b]hstack" side-by-side.png
```

Save to `.scratch/ds-loop/<type-kebab>/` (`skill/test-run/` for skill
tests). Look at each pair once (spacing, radius, colours, text size and
wrapping, arrow side, the extension's place) — the pair, not the two inputs
separately. A difference is fixed now (rebuild and re-shoot that group once)
or a `<NAME>_GAPS` line and a report line.

Done when every group has a pair and you looked at each.

## 7. Format, lint, types — once each

The project's formatter, linter and type check (step 0), only on touched
files, one call each. For example, with Prettier, ESLint and tsc:

```bash
pnpm --dir packages/ui exec prettier --write src/components/tooltip-v2.tsx src/index.ts
pnpm --dir packages/ui exec eslint --fix src/components/tooltip-v2.tsx
pnpm --dir apps/storybook exec prettier --write "src/stories/Components/Tooltip/*.tsx"
pnpm --dir apps/storybook exec eslint --fix "src/stories/Components/Tooltip/*.tsx"
pnpm --dir packages/ui exec tsc --noEmit
pnpm --dir apps/storybook exec tsc --noEmit
```

Fix what they report in your files. An error in a file you didn't touch is
not yours — name it and stop.

## 8. Code Connect — leave the mapping behind

Code Connect tells Dev Mode (and agents, through the Figma MCP) where the v2
lives in code and how a caller writes it. Loop writes it from the table;
**publishing is the designer's own action**.

**The prompt's mark first** (`Integrations:`, [SKILL.md](SKILL.md)):
- `Code Connect off` → skip this step, no call and no file; the report's
  Code Connect line is "Code Connect: off in the plugin".
- `Code Connect on` but the repo has none on this branch (no
  `figma.config.json` in step 3's `find`) → the reply says so with the fix:
  "the plugin says Code Connect is set up, but this branch has no
  figma.config.json — check the branch, or untick it in the plugin"; skip
  the rest, never scaffold.
- no `Integrations:` line (an older plugin) → as below.

Load `figma:figma-code-connect` and follow its steps 5–6 (template format,
property methods, validation, pitfalls); its steps 2–4 are already done here:
the component is the v2, the code is step 4's file. Only `.figma.ts` templates
(`figma.code`), never `.figma.tsx` / `figma.connect()` (CLI 2.x reads those
only to migrate). Where this file and the skill disagree with Figma's
current docs (`developers.figma.com/docs/code-connect/template-files`), the
docs win — say so in the report.

1. **Setup** — step 3's `find` output. No `figma.config.json` → skip the
   rest; the report says what is missing (a `figma.config.json` whose
   `codeConnect.include` covers `*.figma.ts`, with `label` and `language`;
   `@figma/code-connect` as a dev dependency). Never scaffold it unasked.
2. **Place** — a template already on the v2 node → update that file.
   Otherwise the repo's convention: templates next to their sources
   (`convention.nextToSource`) → `<Type>V2.figma.ts` next to `<Type>V2.tsx`;
   in a folder (`convention.dirs`) → there. The path must match the config's
   `include` (the script warns); no match → report it, don't edit the config.
   The old component's Code Connect file stays as it is.
3. **Draft** — save step 1's `mapping` and `componentPropertyDefinitions` to
   `.scratch/ds-loop/<type-kebab>/mapping.json` and `props.json`, then

   ```bash
   node ~/Documents/GitHub/ds-loop/tools/code-connect.mjs template \
     --mapping .scratch/ds-loop/<type-kebab>/mapping.json --props .scratch/ds-loop/<type-kebab>/props.json \
     --url "<the v2's Link from the prompt>" --component <Type>V2 --source <repo path of <Type>V2.tsx> \
     --import '<the import a caller writes, as the Storybook page does>' \
     --out <path from 2> --config <figma.config.json>
   ```

   It writes the header (`url` = the v2, not the designer's component), every
   property with its method, every VARIANT value mapped (base spelling
   guessed, `Top` → `top`: check against the prop's type), props grouped by
   the base part in `on`, and leaves `example` as `TODO(ds-loop)`. Each `!`
   line is a fix or a report line. On an update, keep what still holds of the
   old file's example and say what changed.
4. **Example, by hand** — as a caller writes the v2: our exported parts, each
   group on the exported part that wraps its base part (Positioner props →
   `<Type>V2Content`), children in place, a part behind a BOOLEAN only when
   on, `extension` props on our wrapper. Every attribute exists on that
   part's props in step 4's file; a Figma property with no prop stays out and
   is listed. Remove the TODO.
5. **Check** — `node ~/Documents/GitHub/ds-loop/tools/code-connect.mjs check
   <file> --props <props.json>` (offline: format, header, names, every
   VARIANT value). When the repo declares `@figma/code-connect`, preview from
   the config's folder: `pnpm --dir <config folder> exec figma connect
   preview <file> --inspect` (properties as the CLI reads them), then
   without `--inspect` (the snippets Dev Mode would show). Preview asks for a
   token or the network and has none → "preview not run: <its message>";
   never ask for a token in chat, never read `.env`. No CLI in the repo → no
   `npx` download; report the command. Format the file (one call); the
   repo's tsc failing on `'figma'` → how existing templates are typed
   (`@figma/code-connect/figma-types`), a report line, no tsconfig change.
6. **Never publish** — no `figma connect publish` (`--dry-run` included) or
   `unpublish`, no `add_code_connect_map` / `send_code_connect_mappings`. The
   file is committed with the component (step 2's OK).

The report gets one **Code Connect** line: found by the import (step 3) or
not; the file written or updated; check and preview results; the v2's
publish status (`UNPUBLISHED` → Code Connect links only components published
to a team library: publish it first); and the designer's command — from the
config's folder, with `FIGMA_ACCESS_TOKEN` set (a personal access token with
Code Connect: Write and File content: Read): `pnpm exec figma connect
publish`. It publishes every template under that config, not only this one.

Done when the template passes `check` (and preview, where it runs), or the
report says why there is none.

## 8a. Console adherence audit — optional

An extra check by [Figma Console MCP](https://github.com/southleft/figma-console-mcp)
(the `figma-console` server). DS Loop does not rebuild it: it calls it when
it is there. It runs for both paths (a new `<Type>V2` and
[Update the existing one](#update-the-existing-one)), after steps 7–8 and the
update path's checks, before the report. **It only reads local files; it never
writes to Figma and never publishes Code Connect.**

0. **The prompt's mark first** (`Integrations:`, [SKILL.md](SKILL.md)):
   - `Console off` → skip, **no Console call at all** (no `ToolSearch`
     either); the report's line is "Console: off in the plugin", done.
   - `Console on` (the designer wants the audits) → before the audit,
     `figma_get_status({ probe: true })` once. No bridge connected → **not
     silent**: the report says so with the exact fix, "Console: no bridge —
     Plugins → Development → Figma Desktop Bridge; if several Claude sessions
     run, close and reopen it"; done, the rest of the run goes on without the
     audit. Connected → 2.
   - no `Integrations:` line (an older plugin) → 1.
1. **Is Console there?** The tool list (or `ToolSearch "figma-console"`) has
   `figma_enable_toolsets` and `figma_audit_code_adherence`. Neither → no
   call, the report gets one line, **"Console adherence: skipped (not
   connected)"**, done. The same line when a call fails because the server is
   not connected.
2. **Switch on its code audit** — `figma_enable_toolsets({ toolsets:
   ["parity"] })`. If the new tools do not show in the list, call them through
   `figma_call({ tool: "figma_audit_code_adherence", arguments: "<JSON>" })`.
3. **Audit the files this run wrote or changed** — component, Storybook page,
   call sites migrated; not `.figma.ts`, not files it did not touch:

   ```
   figma_audit_code_adherence({
     files: ["<absolute path>", …],
     designSystem: {
       packages: ["<import source of the components package, as the story writes it>"],
       componentsDir: "<absolute path of profile.componentsPath>",
       tokensPath: "<absolute path of the app CSS from step 0>"
     }
   })
   ```

   Static and deterministic: hardcoded colors and spacing, Tailwind arbitrary
   values (`bg-[#fff]`, `p-[13px]`), inline styles, unknown tokens (needs
   `tokensPath`), hand-built copies of components the system already has. It
   returns `componentCoverage`, `tokenCoverage`, a 0–100 score, pass/fail
   (`minScore` 90; any error fails) and `file:line` per finding.
4. **Errors in our files are fixed before the report** — at most **two
   rounds**: fix, re-run steps 3 and, if you edited, step 7's format and lint
   on the touched files. An error left after round two, or in a file you did
   not touch, goes into the report as it is. A value the v2 itself fixes
   (a token the Figma variable has no code twin for) is a *mismatch*, not a
   code fix: report it per step 9 item 7.
5. **Warnings are not fixed** — they go into the report as a short list (one
   line each: `file:line · what`), at most eight, the rest as a count.

The report gets one **Console adherence** line: score, pass/fail, `N errors
fixed / left`, then the warnings list — or the line from step 0 or 1.

## 9. Report

One short message, in the designer's language:
1. **Where**: folder, branch, files (links), committed or not.
2. **From the base and why**: parts used, version (lockfile), what the base
   does that we didn't write (positioning, focus, keyboard, `role`).
3. **Extensions and styling**: each `extension` row → what and where; each
   `styling` row → classes changed vs the old component.
4. **APG**: the lines from `apg-checks.md` (base / ours / gap).
5. **In context**: five places — app, file, kind, count; places not shown
   and why.
6. **Screenshots**: the side-by-side files.
7. **Mismatches and where to fix each**: *Figma* (the v2 is wrong or
   ambiguous), *the table* (a row points at the wrong part/prop — the next
   Prompt: plan fixes it), or *the skill* (name the rule). Plus prompt-vs-file
   differences.
8. **For callers of the old component**: the renames, "not migrated".
9. **Console adherence** (step 8a): score, pass/fail, the warnings — or
   "Console: off in the plugin", the bridge fix, or "Console adherence:
   skipped (not connected)".

The **Code Connect** line (step 8) is in the report too — "Code Connect: off
in the plugin" when the prompt says so.

Include the **Storybook MCP** status line, the story test method and results,
and any accessibility or source-only state evidence. If runtime checks
were unavailable, include the fallback build result and the reason §5a
left `verified` unset. Include the port and PID if you started a dev server
under §6.

Then ask for the next step: commit on this branch (with OK), change
something, or swap an in-context place.

## Update the existing one

Only when the prompt says `Result: update the existing one` (the plugin's
**Result: Update existing**, `request.target: "existing"`, CONTRACT §4a). The
v2 in Figma is still the spec and the plan board still holds the decisions;
only the code target changes: **our current component, changed in place, its
public API kept.** Steps 0–9 hold, with these changes.

**Branch (step 2).** `ds/<type-kebab>-update`, from the same `<start>`
(`ds/base` or `origin/main`). `REF` = the commit it started from (`git
merge-base HEAD <start>`); every check below compares against `REF`.

**What may break — the board decides.** The plan board's **Callers and API**
card (`plan.md` step 9a) lists every API item as `kept` or `B<n> · breaking`.
A breaking item is approved only when the designer said OK — on the board,
in "What I want" or in chat; the answer is the designer's own words, quoted in
the report. Unanswered → keep the old API with an adapter and say so; never
break unasked. No such card (the plan ran with `a new v2`) → list the items
yourself the same way (`api-surface.mjs surface` at `REF` against the
mapping), post them in chat and wait for the OK before writing.

**Write (step 4), instead of "File and names":**
- Edit ours in place: the same file, export names, prop names and types,
  `data-slot` values (tests and app CSS select them), ref element. No `V2`
  anywhere; the JSDoc header names the v2 it now follows ("<Type> (Figma
  `<v2 name>`, <node id>)").
- A base swap (ours on Radix, the v2 on Base UI) or a renamed base prop →
  an adapter on our wrapper: it still takes `delayDuration` and passes
  `delay`; `asChild` maps to `render` where the base allows it. A removed
  export the board kept → an alias.
- `extension` rows → **optional** props (a new required prop is a break).
- Approved breaks only: migrate every call site the census lists
  (`~/Documents/GitHub/ds-loop/.cache/raw/census-<type>-files.json`, files
  per export; wrappers from the digest). Mechanical edits only; a site that
  needs judgement → leave it, list it, ask.
- Storybook (step 5): update the component's existing page in place (title
  unchanged, the Figma link → the v2, add the **In context** blocks); no page
  yet → a new one per step 5 titled `<Group>/<Name>`, no "v2".

**Check, before the report** (after step 7's format and lint):
1. **tsc for the whole repo** — every package that imports the components
   package (census importers), with the repo's own command (`nx run-many -t
   typecheck`, `pnpm -r typecheck`, or `tsc --noEmit -p` per app; once, in the
   background). An error in a caller about our names → the API was not kept:
   fix the component (or migrate, when that break is approved). An error not
   about our component is not yours — name it.
2. **API diff** — empty, or exactly the approved breaks:

   ```bash
   node ~/Documents/GitHub/ds-loop/tools/api-surface.mjs diff --repo . --file <ours path> --ref <REF> \
     --allow <id of each approved break> …
   ```

   Exit 0 → quote its `result:` line. Exit 1 → a break nobody approved: fix
   the code; never add an `--allow` the designer did not OK. A `!` line
   (approved but not made) → say why it was not needed. `note` lines (an
   added optional prop, a changed default) go in the report as they are.
3. **The component's own tests**, if the repo has them — once.
4. **Console adherence** — optional, step 8a, on ours and every file this run
   changed (migrated call sites included). In ours, `componentsDir` is where
   the file lives: a finding that says ours re-implements a component with its
   own name is noise — name it, don't fix it.

**States (step 5a).** Recheck every row against the updated file and final
story test results. Set `codeFrom` to `repo:<ours path>` and apply step 5a's
conditions for `verified` after the commit on `ds/<type-kebab>-update`.

**Code Connect (step 8).** Skipped when the prompt says `Code Connect off`
(step 8's first rule). Otherwise update the existing template of ours (step 3's
`find`: the file whose `source=` is ours) instead of creating
`<Type>V2.figma.ts`: run `template` with `--component <Type> --source <ours
path> --out <that file>`, keep its `url=` (the library component designs use
today) and what still holds of its example, then step 8's `check` and preview.
No template yet → one next to ours, `url` = the v2, with a report line "point
it at the library component once the v2 replaces it". **Preview only, never
publish** — step 8.6 holds.

**Report (step 9)** adds: the branch and `REF`; the API diff's `result:` line
and each approved break with the designer's OK quoted; the tsc command and its
last line; the Console adherence line (step 8a); callers migrated (files) or "none — the API is kept"; the
Storybook page updated or created. Item 8 ("for callers of the old
component") becomes "callers: no change needed" or the list of migrated files.

## Plugin data missing

- No `draft` / `mapping`, or readback fails → don't write code from the
  prompt's table alone; reply with the errors, ask for **Prompt: plan** again.
- The v2 id is gone → scan the source's page for `draft.sourceNodeId` = the
  source; found → use it and say so; else ask for Prompt: plan.
- No `profile` → base from the prompt, `componentsPath` from the repo, say
  so; a profile that disagrees with the prompt → ask.
- No `request` → the prompt's "What I want".

## Base lacks the component

Should have been caught in Plan. If the base at the lockfile version has no
part for the type (a newer Base UI has it, ours not): no code, no package
bump. Reply with what you checked and the choices: bump the base (a separate
change, the team decides), compose from the nearest part (Popover for a
hover card), or a named reference library — and wait.

## Mistakes earlier runs hit

- Version from the lockfile, not the range; paths move (`utils/` in 1.4.1).
- Look from the v2, never shadcn's defaults (`bg-foreground` black is not
  ours).
- Radius scale from the app's `--radius`: with `0.5rem`, `rounded-lg` = 8.
- `components.json` says `default` → the registry style is `base-nova`; no
  `shadcn add` with `default`.
- The old component is not the base: an old Tooltip may be Radix while the
  v2 is Base UI. Don't "upgrade" the old file in place — unless the prompt
  says `Result: update the existing one`, and then with adapters for the
  renamed props ([Update the existing one](#update-the-existing-one)).
