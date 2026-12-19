# DS Loop — Figma plugin

For **Rebuild**, select your component, say in words what you want, point at references on the
canvas, and copy a **plan prompt** for your agent. The agent rebuilds the
component next to yours as `<name> · v2` and puts a **plan board** beside it;
the plugin notices both and takes you to them. Then **Copy code prompt** hands
the agent the v2, its table, your words and the v2's layout rules to write the
component in code. Also: the welcome screen (what
the product is built on) and the **Base** panel (the base library's parts and
props). Data formats: [`../CONTRACT.md`](../CONTRACT.md).

## Open it in Figma

1. Open **Figma desktop** (the browser version can't load development plugins).
2. Open any design file.
3. Menu **Plugins → Development → Import plugin from manifest…**
4. Pick `plugin/manifest.json` in this folder
   (`~/Documents/GitHub/ds-loop/plugin/manifest.json`).
5. Run it: **Plugins → Development → DS Loop**.

The built files are already in `dist/`, so nothing needs to run first. After a
code change, rebuild (below) and run the plugin again.

## Component passport

1. Select one local main component or set in the DS. A variant resolves to
   its parent set. Choose **Passport**. No base profile or v2 is required.
   If Figma cannot supply the file key, paste the file link.
2. In **Audit context**, paste task and reference links (including other
   Figma files), code paths and notes. Anyone with file access can read this
   data. Use **Copy audit prompt** in your agent in the product repo.
   The agent needs access to that repo and the official Figma MCP. Task
   links require a corresponding integration or a pasted task description.
3. Results appear automatically when you reopen the plugin or reselect the anchor. Use **Import results** if prompted, or **Paste agent result** for manual JSON. Return to
   this same anchor for the group of related components. Each has an overview
   and a table of states, content and keyboard evidence. Missing Storybook
   checks show a dash. Filter the review with **Changes**, **To check**
   or **Matched**. Expand a finding to compare the two values. **View
   evidence** reveals the source. You can add notes on matched and unchecked items.
4. Click **Review changes** with the remaining count to open a difference.
   Select **Include in sync**, **Keep** (explain why), **Skip** or leave a
   difference for later. Click a selected action again to clear it. Choose an architecture where requested.
   Review the selected changes together. **Save decisions** records these choices without changing the design.
5. **Copy sync prompt** includes only selected edits. The agent checks the
   revision, git commit, target fingerprints and dependencies before editing.
   It checks local instances, updates the selected nodes and checks the
   resulting design. The agent cannot guarantee remote consumer coverage.
   Choose **View results** to see what was fixed.
   Library publication remains manual.
6. **Copy follow-up prompt** targets missing checks. **Copy audit prompt** copies a
   fresh audit prompt. **Prepare sync** requests safe proposals for differences
   with no edits. The **Rebuild** tab attaches the review and saved
   decisions to the draft plan alongside **What I want**. Re-auditing resets
   apply selections. **Copy Linear report** puts Markdown on your clipboard.
   No issue is posted. History retains the ten latest checks.
7. If results are stale, reselect the original and refresh. Never import from
   a copied component. Use **Copy new audit prompt** for stale results and
   **Copy JSON request** for a plain-text reply.
   Passport edits are regular Figma edits, subject to permissions and size
   limits. Keep refs short and use links for images.

The shared format and example are in [CONTRACT §6](../CONTRACT.md#6-component-passport).
See [agent workflow](../skill/passport.md) and [guard](../skill/passport-figma.js).

## Run the whole loop (component → plan prompt → v2 + plan)

1. Figma desktop → **Plugins → Development → Import plugin from manifest…** →
   `~/Documents/GitHub/ds-loop/plugin/manifest.json`. If it was
   imported before, nothing to do — Figma re-reads the manifest and `dist/`
   each time you run the plugin.
2. Open your design-system file (any file with a component set works).
3. Run **Plugins → Development → DS Loop**. In a new file it first asks what
   the product is built on (the base library and the components folder).
4. Select a component set and choose Rebuild. Confirm its type if asked. If the agent already
   built a v2, the **&lt;Name&gt; · v2 is ready** card shows at once.
5. Under **What I want**, write in plain words what should change and what
   should stay.
6. **Add references** → select one or more frames on the canvas (shift-click,
   any page) → **Add**. The plugin goes back to your component. Under each
   reference you can type what to take from it (**Take only…**); **×** removes
   one.
7. If the plugin asks for **Link to this file**: **Share → Copy link**, paste,
   **Save** (once per file).
8. Click **Copy plan prompt**. Send the single line to an agent with the
   [DS Loop skill](../skill/SKILL.md). Expand the preview for the full prompt.
   If copying failed, click the text and press ⌘C. Text and
   references are saved on your component (`request`) as you write — no
   need to copy first — so they are there next time you open the plugin.
9. In Claude Code, in the product repo, paste the prompt and send it. The
   agent builds (or updates) `<Name> · v2` in your section and the plan board
   next to it.
10. Back in the plugin: **&lt;Name&gt; · v2 is ready** — rows, whose look, the
    version read. **Show v2** / **Show plan** select and zoom; from there
    **Back to &lt;Name&gt;** returns. **Figma → code** unfolds the table: **ours**
    = a new part on top of the base, **look** = only classes change; the grey
    line under a row is the agent's note.
11. Want changes? Edit **What I want** and **Copy plan prompt** again — the
    agent updates the same v2.
12. Click **Compare changes** to inspect the result. When ready, click
    **Copy code prompt** in the footer. The prompt carries the links to your
    component, the v2 and the board, the table, your latest **What I want**
    and references, and **layout rules** read from the v2's auto layout
    (direction, hug / fill / fixed, wrap, gap, padding, text resizing — one
    line per layer). Paste it to Claude Code in the product repo. Before
    there is a v2 the button is off: "Run the plan prompt first".

## What you should see

- First run in a file: **"What is the product built on?"** — pick one, or drop
  `package.json` / paste a public GitHub link to it. Save. It's stored in the
  file and asked once; **Change** at the top reopens it.
- Nothing selected: **"Select a component set on the canvas"** and the
  **New component** tiles (12, **More types** for the rest). Pick a tile →
  **What I want** → **Copy plan prompt** builds a new `<Type>` from the base on
  this page. Select a section or an empty frame first to put it there
  (CONTRACT §5, "Prompt: plan, new from the base").
- A component set (or a variant / instance of it) selected: its name and
  the type the plugin guessed from it (**"Looks like a &lt;Type&gt; — right?"**) —
  confirm, or type another type.
- Once the type is confirmed: the v2 card (when there is a v2), **What I want**
  with **References**, then the **Base** panel (package and version, parts and
  their props, what the shadcn file wraps, **Sources read**).
- The v2 selected: "v2 of “&lt;Name&gt;”", **Back to &lt;Name&gt;**, **Show plan**, the table.
- The plan board selected: "Plan board of “&lt;Name&gt;”", **Back to &lt;Name&gt;**, **Show v2**.

## For developers

```bash
npm install
npm run build   # type check + dist/code.js + dist/ui.html
npm test        # type guessing, base detection, .d.ts parser, plan and code prompts, layout rules, v2/board lookup — on saved public-library sources and synthetic examples
NODE_USE_ENV_PROXY=1 node scripts/record-fixtures.ts  # re-fetch test/fixtures (needs network)
npm run watch   # rebuild on save
```

`dist/ui.html` also opens in a plain browser with fake data (no Figma) — serve
`dist/` with any static server and add `?profile=1` (read from package.json, with sonner; or `picked`, `radix`,
`aria`, `mui`, `other`) to skip setup, `?sel=set` (a synthetic Sample DS component set),
`?sel=toast` (a second set), `?sel=section` (a section to put a new one in), `?sel=frame` (a component whose name says nothing), `?sel=draft` (its v2), `?sel=board` (its
plan board) or `?sel=other` for a selection, `&type=<Type>` for a confirmed
type, `&draft=1` for the v2 on the page, `&board=0` for a v2 without a board,
`&file=0` for no file key. **Add references** "selects" two frames after a
second. The Base panel fetches the real sources. A focus on the window re-reads
the v2, so changing `draft=` with `history.replaceState` and focusing simulates
the agent finishing.

### Plan prompt, request, v2 and board (`src/shared/prompt.ts`, `contract.ts`, `draft.ts`)

- `buildPlanPrompt` follows CONTRACT §5 (`[ds-loop v1 · plan]`). Snapshot from
  the synthetic Sample DS component (`test/sampleDs.ts`):
  `test/snapshots/plan-prompt-ds-popover.txt` (`UPDATE_SNAPSHOTS=1 npm test`
  rewrites it).
- Sources in the prompt: shadcn file, the component's entry file, the
  package's file list (`data.jsdelivr.com/…@<v>?structure=flat`), all at the
  version read. Deeper files are left out — their paths move between versions.
  `NET=1 NODE_USE_ENV_PROXY=1 node --test test/urls.net.test.ts` reads the
  sources over the network and HEAD-checks every link (skipped in `npm test`).
- Base picked by hand (or a profile saved with `packages: []`): the prompt
  names the base's main package and asks for the lockfile version, never `(—)`.
- `request` (text + references) is written on the designer's component on
  **Copy plan prompt** and read back when it is selected again.
- References: **Add references** sends `pick-start`; while picking, the main
  thread posts `pick-selection` instead of `selection`; `pick-end` selects the
  component again.
- v2 lookup: `findAllWithCriteria` on the current page for `ds_loop` / `draft`,
  newest `updatedAt` (else `createdAt`). Plan board: `draft.boardNodeId` if
  that node exists, else a page node whose `board.draftNodeId` is the v2.
  Rows: `source` `base` / `extension` (**ours**) / `styling` (**look**), with
  `note`. Re-read on selection change, page change, plugin focus, and 0.7 s
  after any change on the page.
- File link: `figma.fileKey` (manifest `enablePrivatePluginApi`); when Figma
  doesn't give it, the plugin asks for the link once and keeps the key as the
  plugin's own (private) data on the file.

### Code prompt and layout rules (`src/shared/prompt.ts`, `layout.ts`)

- `buildCodePrompt` follows CONTRACT §5 (`[ds-loop v1 · code]`). Snapshot:
  `test/snapshots/code-prompt-ds-popover.txt` — the Sample DS v2, table and
  board (`test/sampleDs.ts`) with synthetic layout rules
  (`test/layoutFixtures.ts`).
- Besides the table, request and layout rules, the code prompt carries the
  v2's shape + properties line (read from the node, so a stale prompt is easy
  to spot), `profile.base` with the packages and their range, and asks the
  agent to ask for the branch / worktree before writing (never main).
- **Copy code prompt** appears after comparison or on the selected result; off with a reason when there is no
  v2 ("Run the plan prompt first"), no table yet, or no file link. It also
  saves `request`.
- Layout rules: on every v2 lookup the main thread (`layoutOf` in `code.ts`)
  takes a plain snapshot of the v2's variants (the auto-layout fields, no
  instances entered) and `layoutRules` turns it into sentences; they ride on
  the `draft` message as `layout`. Set: the default variant in full, then
  "Only in …" lines for what other variants add (at most 8).

### How the Base panel reads a library (`src/shared/readBase.ts`)

- Version: the profile's range → exact version via `data.jsdelivr.com` (a
  range gives the newest match, not necessarily what the lockfile has).
- Base UI: `<dir>/index.d.ts` → `index.parts.d.ts` → one file per part.
  Radix: `@radix-ui/react-<x>/dist/index.d.ts` (through the `radix-ui`
  umbrella's pinned versions when that's what the project uses). React Aria and
  MUI: a fixed anatomy list per type (`src/shared/catalog.ts`).
- Props: from the part's `Props` type, following `extends`, `Omit`/`Pick`,
  imports and other packages; kept when a designer can set them (values,
  booleans, numbers), handlers/refs/children/DOM props dropped.
- shadcn: `ui.shadcn.com/r/styles/base-nova/<item>.json` for Base UI,
  `new-york-v4` for Radix.
- Toast on shadcn: the shadcn file wraps `sonner`, so the panel shows sonner's
  `Toaster` props and `sonner.json` (Base UI's Toast when the package.json read
  had no `sonner`). Types with no primitive (Alert, Card, Badge; Button on
  Radix) on a shadcn base show only the shadcn file.
- Result: a `BaseSpec` (`src/shared/baseSpec.ts`) — the plan prompt takes its
  starting-point sources from it (`promptSources`).

### Offline passport smoke test

After building, run `node plugin/scripts/passport-flow.mjs` from the repo
root with Node 24, Playwright and Chromium. It connects the two real bundles
through the Figma test harness and supplies synthetic agent results. Optional
environment variables are `DS_LOOP_PLAYWRIGHT` (module entry path),
`DS_LOOP_BROWSER` (Chromium executable) and `DS_LOOP_SHOTS` (output folder).
This covers import, decisions, sync prompt, verification, report and
navigation. It does not exercise a live agent or mutate a Figma file.

### Import a chat response

After copying a prompt, use **Passport → Paste agent result** for an agent reply. Paste one complete
inspection JSON object or a reply with one fenced JSON block. Click **Import
results**. For plain text, **Copy JSON request** asks the same agent to convert
its findings. Replace the reply with the resulting JSON and import again.
Only the current component and revision are accepted. A pending result from
Figma takes precedence.

### Inspect a finding on the canvas

Open **View evidence** to select and zoom to the first linked layer in
the current file. Select a different layer by name, or use **Back to**
to return to the reviewed component. The review stays open. Links to
other files open separately. Code-only findings show source references.
Older reports can use local IDs at the start of a citation if the layer
belongs to a reviewed component. Run another audit for named links and
designer-facing descriptions. The exact source values remain in evidence
and agent prompts.
