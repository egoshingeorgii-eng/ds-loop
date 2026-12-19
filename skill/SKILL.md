---
name: ds-loop
description: DS Loop prompts from the Figma plugin. Use when a message starts with `[ds-loop v1 · audit]`, `[ds-loop v1 · sync]`, `[ds-loop v1 · verify]` (component passports) or `[ds-loop v1 · plan]` (rebuild the designer's component as a separate draft or rebuild in Figma — structure from the base library, look from our repo — write the mapping table, and put a plan board next to it; `[ds-loop v1 · draft]` is the old name of the same prompt) or `[ds-loop v1 · code]` (write the v2 as code on the project's base in the components folder, a Storybook page with an "In context" section of five real places, Figma and Storybook screenshots side by side, a Code Connect `.figma.ts` for the v2 (never published), one report).
---

# DS Loop — agent side

The DS Loop Figma plugin hands you work as a pasted prompt. Read **only** the
file for its header:

| Header | Read |
| --- | --- |
| `[ds-loop v1 · audit]`, `[ds-loop v1 · sync]`, `[ds-loop v1 · verify]` | [`passport.md`](passport.md). These have their own scope and rules. |
| `[ds-loop v1 · plan]` | [`plan.md`](plan.md) |
| `[ds-loop v1 · draft]` | [`plan.md`](plan.md) — the plugin's old prompt: "What I want" `—`, no references; its "Only what the base has" line no longer applies |
| `[ds-loop v1 · code]` | [`code.md`](code.md) |
| `[ds-loop v2 …]` or higher | reply "This prompt is newer than the ds-loop skill — update the skill" and stop |

The following rules are for plan and code only.

Both halves:

- Shared data is fixed in [`../CONTRACT.md`](../CONTRACT.md): §1 `profile`,
  §1a `helpers`, §3 `draft` / `mapping` / `board`, §3a `states`, §4a `request`. Read the
  section you write before writing it.
- You run in the product repo (usually a monorepo) — that is where
  "ours" lives: the current component, its usages, hand-made copies.
- **Project notes**: if [`local.md`](local.example.md) exists next to this
  file, read it first. It holds this project's folders, file keys and
  commands (git-ignored, written by the designer from `local.example.md`)
  and wins over the examples in these files. Without it, find them per
  `code.md` step 0 and name what you found.
- Figma goes through the official Figma MCP. Before the first `use_figma`
  load `figma-use` and the person's own Figma rules skill if they have one
  (it wins on placement, naming and board style).
- Every `use_figma` script starts with the helpers prelude and uses the
  helpers (`plan.md` → "Helpers"); the budget rules there apply to both
  halves.
- **Never create Figma files** (no `create_new_file`, no test or scratch
  files): work only in the file from the prompt. Need a sandbox — ask.
- **The designer's component is the source: read it, never write to it** —
  no edits, moves or plugin data. Same for every node you did not create,
  references included.
- Text written into Figma is English; replies are in the designer's language.

Outside Figma, a plan run makes one Bash call: `../tools/gather.mjs` (versions, base,
ours, census as one digest — `plan.md` step 1). A code run reads the
product's Code Connect to find ours and ends by writing a `.figma.ts` from
the mapping, through `../tools/code-connect.mjs` (`code.md` steps 3 and 8).
With `Result: update the existing one`, both halves also use
`../tools/api-surface.mjs`: the plan lists ours' API (`plan.md` step 9a), the
code run diffs it against where its branch started (`code.md` "Update the
existing one").

**Optional Storybook MCP.** Passport and Code check the product's existing
Storybook setup and follow [the shared workflow](storybook-mcp.md) for
component docs, story lookup and tests. Both report `Storybook MCP` status.

**Optional: Figma Console MCP.** When the `figma-console` MCP server is
connected, both halves call its ready-made audits instead of rebuilding them:
a plan run runs `figma_audit_adherence` on the v2 (read-only, findings go on
the board — `plan.md` step 9b), a code run switches on its `parity` toolset
and runs `figma_audit_code_adherence` on the files it wrote (`code.md` step
8a). Neither writes to Figma or publishes Code Connect.

**The `Integrations:` line** (CONTRACT §1 `profile.integrations`) is the
designer's own mark in the plugin — the plugin can't detect either one:
`Integrations: Code Connect on|off · Console on|off`. Code Connect is a fact
("set up in the repo"); Console is a preference ("use Figma Console audits"),
not whether the bridge is open right now. Go by it, don't guess:

| Mark | Code Connect (`code.md` steps 3 and 8) | Console (`plan.md` 9b, `code.md` 8a) |
| --- | --- | --- |
| **off** | skip, no call; report "Code Connect: off in the plugin" | skip, no call; reply/report "Console: off in the plugin" |
| **on**, not reachable | say so in the reply with the fix, go on without it | before the audit, `figma_get_status({ probe: true })`; no bridge connected → never silent: say so with the fix, "Plugins → Development → Figma Desktop Bridge; if several Claude sessions run, close and reopen it"; go on without the audit |
| **not marked** (no line: an older plugin) | today's behaviour | today's behaviour: not connected → plan skips silently, code reports "Console adherence: skipped (not connected)" |

The line is a copy from when the button was pressed; `profile.integrations`
in the file wins (no field there = the prompt's line). When you rewrite
`profile` (CONTRACT §1), keep `integrations` as it is.

Files next to this one, read when a step points at them:
`reading-sources.md` (base sources, Tailwind → numbers), `code-census.md`,
`plan-board.md`, `apg-checks.md`, `in-context.md`, `story-shots.mjs`.
`figma-helpers.js` is the helpers' source — do not read it; the table in
`plan.md` is its reference, and `helpers-install.js` is pasted by a subagent.
