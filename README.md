<p align="center">
  <img src="assets/icon-512.png" alt="DS Loop" width="96" height="96">
</p>

<h1 align="center">DS Loop</h1>

<p align="center">
  A Figma plugin and agent skill to audit components against product code, review differences, sync Figma and keep a component passport.
</p>

---

## The problem

A design system lives twice: as components in Figma and as components in code.
The two drift. Figma gains parts the code never shipped; the code moves to a
new base library while the Figma layers still describe the old one.

AI agents can now write both sides, but they guess the mapping. Asked to
build a component, an agent invents props, misses the library the product
actually uses, and draws Figma layers that match nothing in code.

## Start with a component passport

Select a local component in the design system. **Passport** works before
library setup. Copy the audit prompt to the agent in the product repository.
It reads the implementation, any linked designs and the selected component,
then writes its observations as metadata. Import the results to see evidence,
including the existing States, Content and Keyboard matrix.

Review the proposed edits and save your decisions. A second prompt lets the
agent sync the selected changes to Figma and check its work. This mode can
update a component in place, create a related component and update examples.
Product code stays read-only. Reopen the same component for verification,
recent history or a Markdown report. [Passport walkthrough](plugin/README.md#component-passport)
and [agent instructions](skill/passport.md).

## Rebuild and Create

DS Loop gives the agent the facts instead of a screenshot. The plugin reads
what the product is built on, the agent reads the real sources at the real
version, and both sides write to the same small data contract in the Figma file.

```mermaid
flowchart LR
    A[Component in Figma] --> B[DS Loop plugin]
    B -->|plan prompt| C[Agent + skill]
    C --> D[v2 in Figma<br/>+ plan board]
    D --> B
    B -->|code prompt| E[Agent + skill]
    E --> F[Component in code<br/>+ Storybook page]
```

1. **Select a component set** in Figma and choose Rebuild. On the first run the plugin asks what
   the product is built on: drop the component library's `package.json` (or a
   GitHub link to it) and it detects shadcn, Base UI, Radix, React Aria or MUI,
   with versions.
2. **Say what you want** in plain words and point at reference frames on the
   canvas. The plugin shows the base library's parts and props for that
   component type, read from the published type definitions.
3. **Copy the plan prompt** and paste it to the agent. The agent rebuilds the
   component next to yours as `<Name> · v2`: structure from the base library,
   look from the product's current code. Next to it goes a **plan board** with
   the Figma-to-code mapping table and the open questions.
4. **Review and iterate** in Figma. The plugin finds the v2 and the board on
   its own and shows the table. Change your words, copy the prompt again; the
   agent updates the same v2.
5. **Copy the code prompt.** The agent writes the component on the product's
   base library, adds a Storybook page with the variants and five real places
   from the product, and puts Figma and Storybook screenshots side by side in
   its report. If the product uses Figma Code Connect, the agent finds the
   current component through it and leaves a `.figma.ts` for the v2, built
   from the mapping table and checked locally; publishing it is yours, the
   report gives the command.

   Under **Result** you choose what the code becomes: a **New v2** next to the
   current component (its callers untouched), or **Update existing** — the
   current component changes in place on its own branch and keeps its API.
   With Update existing, the plan board lists every place that uses it and
   every API change as kept or breaking; a breaking change waits for your OK,
   and the code run checks the whole repo's types and the API diff
   (`tools/api-surface.mjs`) before it reports.

In Rebuild, the agent places the v2 next to the original. Passport sync can edit the original when explicitly selected.

## What's in the repo

| Folder | What it is |
| --- | --- |
| [`plugin/`](plugin/) | The Figma plugin (TypeScript, no framework). Detects the base library, reads its parts and props, builds the plan and code prompts, finds the v2 and its board. Detailed doc: [`plugin/README.md`](plugin/README.md). |
| [`skill/`](skill/) | The agent skill (`SKILL.md` plus one file per half). Tells the agent how to read sources, draw in Figma through the Figma MCP, write the code and the Storybook page. |
| [`tools/`](tools/) | `gather.mjs` collects versions, base sources, the product's current component and a usage census into one digest, so a plan run makes a single shell call. `build-helpers.mjs` bundles the Figma drawing helpers. `code-connect.mjs` finds the product's Code Connect files and drafts and checks a `.figma.ts` from the mapping table. `api-surface.mjs` lists a component file's public API (exports, props, refs) and diffs it against a git ref, for **Update existing**. Tests: `node --test tools/*.test.mjs`. |
| [`CONTRACT.md`](CONTRACT.md) | The data both sides read and write in the Figma file (shared plugin data): the product profile, the request, the v2, the mapping table, the board. Versioned, additive changes only. |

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

Keep that path: every prompt tells the agent to read
`~/Documents/GitHub/ds-loop/skill/SKILL.md`, and the skill runs its tools from
there. Nothing needs to be installed; the built plugin is committed in
`plugin/dist/`.

### 2. Load the plugin in Figma

1. Figma desktop: **Plugins → Development → Import plugin from manifest…**
   and pick `~/Documents/GitHub/ds-loop/plugin/manifest.json`.
2. Open your design-system file and run **Plugins → Development → DS Loop**.
3. For Rebuild or Create, tell it what the product is built on. Drop the
   component library's `package.json` or paste a GitHub link to it; the
   plugin detects the base and the components folder.

### 3. Tell the agent about your project (optional)

The skill finds your components folder, Storybook, theme CSS and lint
commands on its own and names what it found. To skip the guessing, copy the
template and fill it in:

```bash
cp ~/Documents/GitHub/ds-loop/skill/local.example.md ~/Documents/GitHub/ds-loop/skill/local.md
```

`skill/local.md` is git-ignored, so internal paths and Figma file keys stay
on your machine.

### 4. Run Rebuild

1. Select a component set, choose Rebuild, write what you want under **What I want**, add
   reference frames if you have them.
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

## Optional: Figma Console MCP

For additional checks in Plan and Code, if
[Figma Console MCP](https://github.com/southleft/figma-console-mcp) (MIT) is
connected as the `figma-console` server, the agent calls its ready-made checks;
without it nothing changes.

| Run | Check | What the designer sees |
| --- | --- | --- |
| Plan | `figma_audit_adherence` on the v2, read-only | A **Console findings** card on the plan board: values not bound to variables, hand-built look-alikes of library components. Nothing is fixed for you; each line is yours to decide. |
| Code | `figma_audit_code_adherence` on the files the run wrote | Errors (hardcoded colors and spacing, unknown tokens, hand-built copies of existing components) are fixed before the report, at most two rounds. The report lists the warnings with the score and pass/fail. |

No Console: the plan skips it silently, the code report says "Console
adherence: skipped (not connected)". Neither check writes to Figma or
publishes Code Connect.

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
| Prompts | Your clipboard | Only when **you** paste them into an agent |
| `tools/gather.mjs` output: your component's source, usage census, fetched sources | `.cache/` in this repo (git-ignored) | No |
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
