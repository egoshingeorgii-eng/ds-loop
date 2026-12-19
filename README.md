<p align="center">
  <img src="assets/icon-512.png" alt="DS Loop" width="96" height="96">
</p>

<h1 align="center">DS Loop</h1>

<p align="center">
  Compare Figma components with product code, sync the fixes you approve, and hand reviewed designs back to engineering.
</p>

---

## Passport · Find and fix drift

The same switch can mean opposite things in Figma and in the product. In this
example, turning on the copy switch disables copying in Figma and enables it
in code. **Passport** surfaces the difference, links to the relevant layer and
code, and lets you choose which changes to sync.

| Review a difference | See what changed after sync |
| --- | --- |
| <img src="assets/readme/passport-review.png" width="340" alt="Passport compares the Tag copy switch in Figma and in the product and offers Include in sync, Keep and Skip."> | <img src="assets/readme/passport-verified.png" width="340" alt="Passport shows three fixed findings and one remaining difference, keyboard focus, with its Keep decision."> |

*Screenshots show the DS Loop plugin running with a synthetic Tag component and example audit data.*

1. Select a local component and **Copy audit prompt**. Run it with your agent
   in the product repo, then return to Passport to see the findings. You can start before library setup.
2. Review the evidence and save your decisions. In this example, the designer
   syncs the copy behavior, paired tags and usage examples, and keeps the
   existing Figma focus ring.
3. **Copy sync prompt** sends the approved changes to your agent for an update
   in Figma. Open Passport to see what was fixed and what still needs
   a decision or a follow-up check. Passport also keeps recent history and can
   copy a Markdown report.

[Passport walkthrough](plugin/README.md#component-passport) · [Agent instructions](skill/passport.md)

## Rebuild · Compare variants before writing code

Use **Rebuild** to explore a change in a separate Figma component. Preview the
same variant before and after, then pass the approved result and its mapping
to the agent implementing it in the product.

| Choose a rebuild mode | Compare before and after |
| --- | --- |
| <img src="assets/readme/rebuild-brief.png" width="340" alt="Rebuild offers Create a draft and Rebuild from scratch, with a brief to keep the Tag layout and use product status colors."> | <img src="assets/readme/rebuild-compare.png" width="340" alt="Rebuild compares the small Tag variant with its draft, which adds a green status dot, and offers Copy code prompt."> |

1. **Select a component set** in Figma and choose Rebuild. On the first run the plugin asks what
   the product is built on: drop the component library's `package.json` (or a
   GitHub link to it) and it detects shadcn, Base UI, Radix, React Aria or MUI,
   with versions.
2. **Choose the Figma result.** Create a draft keeps
   the layout in a separate `<Name> · Draft`. Rebuild from scratch builds
   `<Name> · Rebuild` from the product API and base primitives.
3. **Write the brief.** Check the product name, describe your changes and
   copy the plan prompt. The agent verifies the export and real uses,
   builds the result and adds a plan board with visual comparisons.
4. **Compare changes** in Rebuild. Pick a variant and click either
   preview to locate it in Figma. Refine the brief and copy the prompt again
   to refresh the matching result.
5. **Copy the code prompt.** The agent writes the component on the product's
   base library, adds a Storybook page with the variants and five real places
   from the product, and puts Figma and Storybook screenshots side by side in
   its report. If the product uses Figma Code Connect, the agent finds the
   current component through it and leaves a `.figma.ts` for the v2, built
   from the mapping table and checked locally; publishing it is yours, the
   report gives the command.

   A verified passport target takes precedence over the catalog guess.
   The later code step updates that export on its own branch. The plugin
   blocks a draft built for another export. Without a verified target,
   confirm the product component and choose the later code result. Review
   breaking changes on the plan board before approving them.

Use **Create** to start a new component from the configured base library.

## What's in the repo

| Folder | What it is |
| --- | --- |
| [`plugin/`](plugin/) | The Figma plugin (TypeScript, no framework). Detects the base library, reads its parts and props, builds the plan and code prompts, finds the v2 and its board. Detailed doc: [`plugin/README.md`](plugin/README.md). |
| [`skill/`](skill/) | The agent skill (`SKILL.md` plus one file per half). Tells the agent how to read sources, draw in Figma through the Figma MCP, write the code and the Storybook page. |
| [`tools/`](tools/) | `gather.mjs` collects versions, base sources, the product's current component and a usage census into one digest, so a plan run makes a single shell call. `build-helpers.mjs` bundles the Figma drawing helpers. `code-connect.mjs` finds the product's Code Connect files and drafts and checks a `.figma.ts` from the mapping table. `api-surface.mjs` lists a component file's public API (exports, props, refs) and diffs it against a git ref, for **Update existing**. `tokens.mjs` handles DTCG theme export, import, diff and class mapping. Tests: `node --test tools/*.test.mjs`. |
| [`CONTRACT.md`](CONTRACT.md) | The data both sides read and write in the Figma file (shared plugin data): the product profile, the request, the v2, the mapping table, the board. Versioned, additive changes only. |

## Theme tokens

DS Loop uses the stable [DTCG 2025.10 Format and Resolver modules](https://www.designtokens.org/TR/2025.10/)
to compare the product theme with local Figma variables and styles.
Each Figma collection retains its modes. Comparison checks the default
resolution and each named mode with the same name on the other side,
using the default where that mode is absent. Local aliases resolve inside
each mode. Figma-only properties such as grids and booleans are preserved
in a DTCG extension and appear as unchecked when a comparison needs a
standard value.

1. Set `DS_LOOP` to the path of this repo and `FIGMA_FILE_KEY` to the DS
   file key. From the product repo, import the theme you want to compare.

   ```sh
   node "$DS_LOOP/tools/tokens.mjs" import src/theme.css --ref HEAD --file "$FIGMA_FILE_KEY"
   ```

   Pass CSS files in theme order. The importer reads global custom
   properties, Tailwind v4 `@theme`, light/dark selectors, named
   `data-theme` or `data-mode` selectors, and color-scheme media blocks.
   It also accepts a static Tailwind JS/TS configuration (with TypeScript from
   `npm ci` in `plugin/`), a JSON theme, Style Dictionary JSON or DTCG
   Format/Resolver JSON. Pass `--format tailwind` for a standalone Tailwind
   theme object. For dynamic Tailwind themes, supply the resolved theme
   as JSON. Pass `--root-px` to import, diff and map if the product's rem
   basis differs from 16px. Use `--ref SHA` for the version audited in Passport.
2. In the DS file, run `H.dtcgInventory(kind, offset, limit)` for each of
   `variable`, `paint`, `text`, `effect`, `grid` and `motion`, following
   `next` until the inventory is complete. Run `H.exportDtcg(kind, ids)`
   with batches of those IDs through `use_figma`. To generate a standalone
   script, use `tokens.mjs figma-script inventory variable` or
   `tokens.mjs figma-script batch variable ID...`. When a response contains
   `split: true`, request a smaller page or batch. Save pages and batch JSON
   in `.cache/`. Merge the batches with
   `tokens.mjs figma-cache --file KEY --inventory INVENTORY_JSON BATCH_JSON...`,
   repeating `--inventory` for each page to check completeness. The full
   export is saved locally, including exports larger than 100 KB.
3. Compare and generate the class map.

   ```sh
   node "$DS_LOOP/tools/tokens.mjs" diff --file "$FIGMA_FILE_KEY" --target card
   node "$DS_LOOP/tools/tokens.mjs" map --file "$FIGMA_FILE_KEY"
   ```

   The diff lists tokens missing on either side, values that differ by mode,
   and unique same-value pairs with different names. Passport imports
   component-relevant rows with stable IDs for review. **Include in sync**
   applies supported, approved local variable edits in Figma. **Keep** and
   **Skip** record the designer's decisions. The generated
   `tokens-<fileKey>.json` maps utilities to Figma names for
   `gather.mjs --file`. Existing maps are still readable.

## Try it

### What you need

- **Figma desktop** (development plugins don't load in the browser).
- **[Claude Code](https://claude.com/claude-code)** with the official
  Figma MCP server connected, for the agent half.
- **Node.js 20+** and `git`.
- For the code half: a React product repo whose components are built on a
  supported base library, with Storybook. `playwright` (in the repo) and
  `ffmpeg` are used for the side-by-side screenshots.

### 1. Get the repo

```bash
git clone https://github.com/egoshingeorgii-eng/ds-loop.git ~/Documents/GitHub/ds-loop
```

Keep this path for the skill's tools. The built plugin is committed in
`plugin/dist/`. For short prompts, make the [DS Loop skill](skill/SKILL.md)
available to your agent. In Claude Code you can link it once:

```bash
mkdir -p ~/.claude/skills
ln -s ~/Documents/GitHub/ds-loop/skill ~/.claude/skills/ds-loop
```

The plugin copies one line with a Figma link. Copying again on the same
anchor replaces the previous request. If the agent cannot resolve the
link, expand the prompt preview and copy the full text.

File editors can change a stored prompt, so list only trusted file keys
under `Short prompts:` in private `skill/local.md` (see [example](skill/local.example.md)).
For unlisted files the agent asks for the full text. The agent previews
the kind, component and request
or approved edits and waits for confirmation before sync or code.

### 2. Load the plugin in Figma

1. Figma desktop: **Plugins → Development → Import plugin from manifest…**
   and pick `~/Documents/GitHub/ds-loop/plugin/manifest.json`.
2. Open your design-system file and run **Plugins → Development → DS Loop**.
3. For Rebuild or Create, tell it what the product is built on. Drop the
   component library's `package.json` or paste a GitHub link to it; the
   plugin detects the base and the components folder.

### 3. Configure local access and optional project settings

The skill finds your components folder, Storybook, theme CSS and lint
commands on its own and names what it found. To enable short prompts or
provide project settings, create the file once and edit it:

```bash
cp -n ~/Documents/GitHub/ds-loop/skill/local.example.md ~/Documents/GitHub/ds-loop/skill/local.md
```

`skill/local.md` is git-ignored, so internal paths and Figma file keys stay
on your machine.

### 4. Run a workflow

For an existing component, start with the [Passport walkthrough](plugin/README.md#component-passport).
To make a separate design proposal, use Rebuild.

1. Select a component set, choose **Rebuild** and describe your change under
   **What I want**. Add reference frames if you have them.
2. **Copy plan prompt**. Open Claude Code in your product repo, paste, send.
   The v2 and its plan board appear next to your component.
3. Review in Figma; edit your words and copy the prompt again until the v2
   is right.
4. **Copy code prompt** on the v2 card, paste it to the agent. It asks for a
   branch, writes the component and the Storybook page, and reports with
   screenshots.

The plugin's own walkthrough and developer notes:
[`plugin/README.md`](plugin/README.md).

### Working on the plugin

```bash
cd plugin
npm install
npm test        # unit tests on saved public-library sources and synthetic examples (no network)
npm run check:leaks   # scan tracked files for secrets, emails and real Figma links
npm run build   # type check, then dist/code.js and dist/ui.html
```

## The agent half

- **Plan run.** One call to `tools/gather.mjs` for the facts (versions from
  the lockfile, the base's sources, the product's current component, a usage
  census), then a handful of `use_figma` scripts built on shared drawing
  helpers: read the source component, build the v2 as its own component set,
  write the mapping table, draw the plan board, read everything back.
- **Code run.** Works on a branch in the product checkout, writes the
  component in the components folder on the base library, builds a Storybook
  page with an "In context" section of real usages, screenshots Figma and
  Storybook side by side, leaves a Code Connect template for the v2 (read
  first to find the current component, never published) and reports what
  differs.

Plan and Code read sources at the version in the
lockfile, never write to the designer's component, never create Figma
files, and ask instead of inventing a convention it could not find.

## Optional integrations

| Integration | Runs | What it adds |
| --- | --- | --- |
| [Figma Console MCP](https://github.com/southleft/figma-console-mcp) (MIT) | Plan and Code | Plan uses `figma_audit_adherence` to audit the v2 and adds a **Console findings** card. Code uses `figma_audit_code_adherence` on changed files, fixes errors in up to two rounds, and reports the score, pass/fail and warnings. Both checks are read-only in Figma and do not publish Code Connect. When no Console preference is set and the server is disconnected, Plan skips the audit and Code reports the skip. |
| [Storybook MCP](skill/storybook-mcp.md) (`@storybook/addon-mcp`) | Passport and Code | Finds component docs and stories, identifies stories affected by Code edits, and runs story tests with any configured accessibility checks. Without MCP, discovery uses `git grep` and a configured Vitest addon runs the relevant stories from the terminal. Either runner can verify a Storybook cell. Code keeps `storybook build --test` for screenshots. |

To enable Storybook MCP, run `npx storybook add @storybook/addon-mcp` in the
product's Storybook workspace, then connect your agent to the running
Storybook. [Storybook setup guide](https://storybook.js.org/docs/ai/reference/mcp-server/)

## Status and limitations

This is a working prototype, not a published Figma Community plugin. Every
example in this repo (the "Sample DS" components, the preview data, the prompts
in the docs) is synthetic; public-library sources (shadcn registry, npm type
definitions) are kept as test fixtures under their own licenses.

- Base libraries: shadcn (Base UI or Radix), Base UI, Radix, React Aria, MUI.
  Anything else is "other" and gets no parts panel.
- The agent half is written for Claude Code with the Figma MCP. The prompts
  are plain text, so another agent can follow them.
- The code half expects a components package and a Storybook app. Paths and
  commands are discovered or read from `skill/local.md`; the page layout and
  screenshot steps are opinionated.
- Drawing in Figma through an agent is slow and token-hungry. The helpers and
  the single-call digest exist to keep it bounded.

## Data and privacy

DS Loop has no server, no analytics and no telemetry. What goes where:

| Data | Where it lives | Leaves your machine? |
| --- | --- | --- |
| Passport context, evidence, decisions and recent history | Shared data on the selected Figma component | Visible to people with file access. Omit secrets and personal data. |
| Product profile, component type, your request text and references, the v2's `draft` / `mapping`, the board record | Shared plugin data inside **your Figma file** (CONTRACT.md) | Only as part of the file, to whoever can open it |
| The file key (when Figma doesn't give it) | The plugin's private data on the file | No |
| Base-library sources (shadcn registry, `.d.ts` files, version lookups) | `figma.clientStorage` cache on your machine | The plugin **fetches** them from the public hosts in `plugin/manifest.json`; only public package names and versions are sent |
| A `package.json` you drop | Read in the plugin, never uploaded | A pasted GitHub link is fetched from `raw.githubusercontent.com` without credentials, so only public files work |
| Latest full prompt | Shared Figma data on the source or Create destination | Visible to file editors and other plugins. The clipboard normally contains only a run ID and link. |
| `tools/gather.mjs` output: your component's source, usage census, fetched sources | `.cache/` in this repo (git-ignored) | No |
| DTCG exports, intermediate batches and generated class maps | `.cache/` in this repo (git-ignored) | Local files. Passport stores the component findings. |
| Screenshots, Storybook builds | `$TMPDIR` and `.scratch/` in the product repo, `skill/test-run/` here (git-ignored) | No |
| `skill/local.md`: your paths, commands, file keys | This repo, git-ignored | No |

The agent half is different: when you paste a prompt into an AI agent (Claude
Code with the Figma MCP), the agent reads your Figma file, your product repo
and the census, and that content is sent to the AI provider as part of the
conversation. Treat a prompt, the plan board and the census as being as
confidential as your product code, and use DS Loop only where your
organisation allows an AI agent to read that code and those designs.

Before publishing a fork, run `npm run check:leaks` in `plugin/` (see
`tools/check-leaks.mjs`). Put words that must never be committed — product
names, internal package scopes, file keys — one per line in
`.leak-denylist` at the repo root; that file is git-ignored, so the list
itself never leaks.

## License

[MIT](LICENSE)
