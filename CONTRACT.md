# Contract v1 — Figma plugin ⇄ agent skill

The data both sides rely on. The plugin and the agent (via the Figma MCP
`use_figma`) read and write the same keys. Every JSON value carries `"v": 1`;
a reader that sees a higher `v` it does not know shows "Update the plugin /
skill" instead of guessing.

Everything is stored as **shared plugin data** (readable by any plugin and by
`use_figma`), never as private plugin data.

```
namespace: "ds_loop"
```

| Key        | Lives on                                    | Written by                    | Read by        |
| ---------- | ------------------------------------------- | ----------------------------- | -------------- |
| `run` | source component or placement node (§5) | plugin | agent |
| `passport` | local component or set (§6) | plugin | both |
| `inspection` | same component or set (§6) | agent, cleared on import | both |
| `profile`  | `figma.root` (the file)                      | plugin (first run); agent may correct | both |
| `type`     | the designer's component set (or component) | plugin                        | both           |
| `request`  | the designer's component set (or component) | plugin                        | agent (via prompt; may read) |
| `draft`    | the v2 node                                  | agent                         | plugin         |
| `mapping`  | the v2 node                                  | agent                         | plugin         |
| `board`    | the plan board frame                         | agent                         | plugin         |
| `states`   | the v2 node                                  | agent (plan; the code run fills Code / Storybook) | plugin (may read) |
| `answers`  | the designer's component set (or component) | plugin                        | agent (via prompt) — **dropped from the flow** (§4) |

### Changes on 2026-11-21 (still `v: 1`, nothing breaks)

The flow moved from "draft + difference cards" to "plan". Every change is additive, so old readers keep working:

- New prompt `[ds-loop v1 · plan]` (§5). `[ds-loop v1 · draft]` stays accepted
  as an alias: the agent runs it as a plan with an empty "What I want" and no
  references.
- New key `request` (§4a): the designer's free text and references.
- New key `board` (§3) and optional `draft.boardNodeId`: how the plugin finds
  the plan board.
- `mapping.rows[].source` gains `styling`; rows gain an optional `note`.
  A reader that knows only `base` / `extension` may show `styling` as `base`.
- The v2 node is named `<sourceName> · v2` (was `· v2 draft`). Readers find it
  by `draft.sourceNodeId`, never by name; the old name still passes the
  read-back.
- Layer rows gain optional `figma.variants` (§3): a layer that only some
  variants have (content types). Readers that do not know it may ignore it.
- `answers` and the differences screen are no longer part of the flow (the designer's
  call: no cards). The key stays defined so old data reads cleanly.
- New key `helpers` on `figma.root` (§1a): the agent's drawing helpers, stored
  once per file. The plugin may ignore it.

Read/write in plugin code and in `use_figma` alike:

```js
figma.root.setSharedPluginData('ds_loop', 'profile', JSON.stringify(profile));
JSON.parse(node.getSharedPluginData('ds_loop', 'mapping') || 'null');
```

Empty string means "not set". Values are JSON strings, UTF-8, keep them under
~100 KB per key.

---

## 1. Project profile — `figma.root` · `profile`

What the product is built on. Asked once per file, changeable later.

```jsonc
{
  "v": 1,
  "base": "shadcn-baseui",          // see Base ids below
  "baseLabel": "shadcn + Base UI",  // shown to people
  "packages": [                     // the base's own packages, versions as declared in package.json;
    { "name": "@base-ui/react", "version": "^1.4.1" } // version "" = not declared (base picked by hand):
  ],                                // the agent takes it from the lockfile
  "extras": [                       // optional (added 2026-11-22): third-party UI libraries shadcn
    { "name": "sonner", "version": "2.0.7" } // wraps (sonner, vaul, cmdk, …) found in the package.json read;
  ],                                // absent when picked by hand or saved before the field existed
  "componentsPath": "packages/ui",      // where components live in the repo; "" if unknown
  "integrations": {                 // optional (added 2026-12-12): the designer's own marks — the plugin
    "codeConnect": true,            // can't detect either. Code Connect is set up in the repo
    "console": false                // the designer wants the Figma Console MCP audits (a preference,
                                    // not whether the Desktop Bridge is open right now)
  },                                // absent = not marked; readers treat it as off
  "decidedBy": {
    "how": "package.json",          // "picked" | "package.json" | "github"
    "source": "packages/ui/package.json", // file name, or the GitHub URL; "" for picked
    "note": "Also uses 20 Radix packages — mixed; Base UI chosen." // "" if none
  },
  "updatedAt": "2026-11-20T12:00:00.000Z"
}
```

Base ids (fixed list; anything else is `other`):

| `base`          | Label            | Recognised by (dependencies)                                   |
| --------------- | ---------------- | -------------------------------------------------------------- |
| `shadcn-baseui` | shadcn + Base UI | `@base-ui/react` or `@base-ui-components/react` + shadcn signs |
| `shadcn-radix`  | shadcn + Radix   | `radix-ui` or `@radix-ui/react-*` + shadcn signs               |
| `baseui`        | Base UI          | Base UI without shadcn signs                                   |
| `radix`         | Radix            | Radix without shadcn signs                                     |
| `react-aria`    | React Aria       | `react-aria-components`, `react-aria`, `@react-aria/*`         |
| `mui`           | MUI              | `@mui/material`, `@mui/base`                                   |
| `other`         | Other            | `baseLabel` holds what the person typed                        |

"shadcn signs": `shadcn`, or `class-variance-authority` together with
`tailwind-merge`. When Base UI and Radix are both present, Base UI wins (shadcn
moved to Base UI; Radix is the legacy half) and the plugin says so in
`decidedBy.note`.

Base picked by hand (no package.json read): `packages` is the base's main
package with version `""` — `@base-ui/react` for the Base UI bases,
`radix-ui` for the Radix ones, `react-aria-components`, `@mui/material`; `[]`
for `other`. A profile saved before that rule may have `packages: []`; readers
fall back to the main package the same way. The prompt never says `(—)` for a
known base.

Note: the plugin writes the profile on the
first run (welcome screen) and the agent may overwrite it with better facts
(e.g. `componentsPath`). Last writer wins.

**`integrations`** (2026-12-12, still `v: 1`). Two checkboxes under "Built on
…" in the plugin: Code Connect is set up in the repo (a fact), and
Use Figma Console audits (a preference; the agent checks the bridge itself). Both
booleans, both present when the field is. A profile without it, or with a
malformed one, still reads — the marks read as off, the rest of the profile as
usual. The plugin writes only this field when a box changes (merged into the
profile as stored at that moment), and keeps it when the base is changed. An
agent that rewrites `profile` keeps `integrations` as it found it. The plan and
code prompts carry the marks as one line (§5, `Integrations:`); a prompt
without the line comes from an older plugin and means "not marked".

---

## 1a. Agent helpers — `figma.root` · `helpers`

Written by the agent (via `skill/helpers-install.js`), read by every agent
`use_figma` script. Not for the plugin; the plugin must not change it.

```jsonc
{
  "v": 1,
  "version": "h1a2b3c",  // content hash from tools/build-helpers.mjs; the skill's
                         // prelude reinstalls when it differs
  "src": "var __dsl=function(h){…}"  // minified skill/figma-helpers.js + readback.js;
                         // loaded with new Function(src + ';return __dsl')()(figma)
}
```

~24 KB. Removing the key is harmless: the next agent run reinstalls it.

**Integrity.** Anyone who can edit the Figma file can rewrite `src`, and the
agent runs it. So the prelude (in `skill/plan.md`, on the agent's machine, not
in the file) hashes `src` and runs it only if the hash equals a constant
`tools/build-helpers.mjs` baked in; otherwise it returns
`{ needInstall, tampered: true }` and the agent reinstalls and tells the
designer. Figma's plugin sandbox "does not expose browser APIs" (Plugin API
docs, "How plugins run"; `crypto.subtle` is not among the built-ins it
lists), so the hash is FNV-1a 32-bit, inline. What that protects against: accidental damage, a stale
or hand-edited copy, and someone pasting other code under the current version
string. What it does **not** protect against: a determined attacker — FNV is
not cryptographic, and a `src` with the same hash can be computed quickly from
this public repo. Treat a file whose editors you do not trust as untrusted
for agent runs.
Later option: the plugin writes it on open, so the agent never pastes it.

---

## 2. Component type — designer's component · `type`

```jsonc
{ "v": 1, "type": "Popover", "how": "guessed" }   // "guessed" | "picked" | "typed"
```

`type` is a catalog name (`Tooltip`, `Popover`, `Select`, `Dialog`, `Button`,
`Input`, `Checkbox`, `Switch`, `Tabs`, `Radio group`, `Dropdown menu`,
`Accordion`, `Toast`, `Alert`, `Badge`, `Avatar`, `Card`, `Drawer`, `Slider`,
`Progress`) or free text the person typed.

Toast on a shadcn base: shadcn's toast is Sonner, which wraps the third-party
`sonner` package, so the plugin reads `sonner` (its `Toaster`) and the registry
item `sonner.json`. Exception: `shadcn-baseui` whose package.json was read
without `sonner` (`extras` present, no `sonner`) → Base UI's own Toast
(`@base-ui/react/toast`, registry `toast.json`).

---

## 3. v2 — the v2 node · `draft` and `mapping`; plan board · `board`

The agent builds **the designer's component, rebuilt properly**: structure from
the base, look from the repo's current component or the designer's — the
designer picks which in the plugin (`request.look`, §4a; the prompt's `Look:`
line) — the designer's extras kept and marked. It sits in free
space **inside** the source's section (or parent frame), next to the source,
and is named `<sourceName> · Draft` or `<sourceName> · Rebuild`. It must be a component set or a component.
Next to it the agent places the **plan board** (a frame named
`<outputName> plan`). Reuse a result only on matching source ID, exact
output name and product symbol. Older `· v2` records remain readable.
Update existing in Figma uses §6 sync with the approved edits. A plan
always builds separately. Its board includes paired Before / After examples.
For a verified product anchor the later code target is the existing export,
even if a legacy catalog guess or default request points elsewhere.

### `draft` — what the v2 is and whose it is

```jsonc
{
  "v": 1,
  "sourceNodeId": "123:456",   // the designer's component set (or component)
  "sourceName": "Popover",     // for humans; the id is the link
  "type": "Popover",
  "base": "shadcn-baseui",
  "baseVersion": "^1.4.1",     // the range the project declares (profile / prompt)
  "resolvedVersion": "1.4.1",  // optional: the version the agent read (lockfile)
  "builtFrom": [               // every URL / repo file the agent read to build it
    "https://cdn.jsdelivr.net/npm/@base-ui/react@1.4.1/popover/index.parts.d.ts",
    "repo:packages/ui/src/components/popover.tsx"
  ],
  "look": "repo",              // optional: "repo" | "designer" | "base" — where the look came from:
                               // the prompt's "Look:" line (request.look); "repo" with no component
                               // in the repo → "base"; "new from the base" → "repo" or "base"
  "boardNodeId": "789:40",     // optional: the plan board frame
  "createdAt": "2026-11-20T12:00:00.000Z",
  "updatedAt": "2026-11-21T12:00:00.000Z" // optional: last rebuild
}
```

The plugin finds the v2 for a component by scanning the current page for a
node whose `draft.sourceNodeId` equals the component's id (name is not used).

**New from the base** (2026-11-22, see §5 "Prompt: plan, new from the base"):
there is no designer component. The agent writes `"sourceNodeId": ""` and
`"sourceName": ""` on the new component (named `<Type>`, not `· v2`), and also
its `type` record (§2). The plugin then treats that component as the
designer's own: selecting it shows it as the component (not as "v2 of …"), and
its v2 lookup finds the node itself (a node whose `draft.sourceNodeId` is `""`
is its own v2). `board.sourceNodeId` is `""` too.

### `board` — on the plan board frame

```jsonc
{ "v": 1, "draftNodeId": "789:12", "sourceNodeId": "123:456", "updatedAt": "2026-11-21T12:00:00.000Z" }
```

The plugin finds the board from `draft.boardNodeId`; if that node is gone, by
scanning the page for `board.draftNodeId`. "Show plan" in the plugin selects and
zooms to it. The board's content is for people; the plugin does not parse it.

### `mapping` — the table (Figma thing → code thing)

```jsonc
{
  "v": 1,
  "rows": [
    {
      "id": "r1",                                   // stable within the table
      "figma": { "kind": "layer", "path": "Panel" },
      "code":  { "kind": "part", "name": "Popover.Popup" },
      "source": "base"
    },
    {
      "id": "r2",
      "figma": { "kind": "property", "name": "Side", "values": ["Top", "Bottom", "Left", "Right"] },
      "code":  { "kind": "prop", "name": "side", "on": "Popover.Positioner" },
      "source": "base"
    },
    {
      "id": "r3",
      "figma": { "kind": "layer", "path": "Panel/Header/Close" },
      "code":  { "kind": "part", "name": "IconButton" },
      "source": "extension",
      "note": "top right of the header; wraps Popover.Close"
    },
    {
      "id": "r4",
      "figma": { "kind": "layer", "path": "Panel" },
      "code":  { "kind": "css" },
      "source": "styling",
      "note": "padding 16 (code: 12); radius 12 (code: 8)"
    }
  ]
}
```

- `figma.kind`: `layer` (`path` = layer names joined by `/`, from the variant
  root, without the variant name) or `property` (component property `name`,
  optionally the `values` the row covers; omit `values` for all of them).
- `figma.variants` (optional, layer rows only): the variants the layer lives
  in, as `{ "<VARIANT property>": ["<value>", …] }` — e.g.
  `{ "Header": ["Title", "Title + description"] }` for a `Title` that only
  some variants have. A variant matches when its value of every listed property is in the
  list. Omitted = the layer is in every variant (hide it with a BOOLEAN
  rather than removing it).
- `code.kind`: `part` (`name` as written in JSX), `prop` (`name`, and `on` =
  which part takes it), or `css` (no code counterpart — "none — CSS").
- `source`:
  - `base` — exists in the base library;
  - `extension` — a new part of ours, composed on top of the base (the
    designer's extra, e.g. a close button);
  - `styling` — a look the designer chose that differs from the repo's current
    component; no new part, the code changes classes. Usually `code.kind: css`.
- `note` (optional, short): where an extension goes, or for `styling` the
  design value and the code value side by side.

---

## 3a. States — the v2 node · `states`

Added 2026-12-08 (still `v: 1`; optional — a v2 built before has none, readers
treat that as "not listed yet"). One list of every state the component should
have and where each one exists, so a gap is a row, not a sentence. The plan
run writes it with `draft` and `mapping` and draws the board's **States**
card from it. The code run fills the Code and Storybook cells from the
implementation and test results and adds `verified` when every cell has
been checked on the committed code.

```jsonc
{
  "v": 1,
  "codeFrom": "repo:packages/ui/src/components/select.tsx", // what the Code column describes: plan run —
                                     // the product's current component ("" = none); code run — the file it wrote
  "rows": [
    {
      "id": "s1",                    // stable within the record (s1…), kept on an update
      "state": "hover",              // short, lower case: default, hover, focus-visible, open, disabled,
                                     // invalid, with value, empty list, long text, Esc closes, arrows move…
      "kind": "state",               // "state" | "content" | "keyboard"
      "source": "repo",              // where the row comes from — no invented states:
                                     // "base" | "apg" | "figma" | "repo"
      "ref": "hover:bg-accent on SelectTrigger", // the evidence: base part / prop, APG rule, Figma property, class
      "figma": { "status": "ok", "property": "State", "value": "Hover" },
      "code":  { "status": "ok", "ref": "hover:bg-accent" },
      "storybook": { "status": "ok", "ref": "components-select--hover · Hover · vitest cli" }
    },
    {
      "id": "s2", "state": "invalid", "kind": "state", "source": "base", "ref": "Field.Root invalid",
      "figma": { "status": "gap", "q": "q1" },
      "code":  { "status": "gap" },
      "storybook": { "status": "gap", "ref": "No story exercises invalid state" }
    },
    {
      "id": "s3", "state": "long text", "kind": "content", "source": "repo", "ref": "truncate on SelectValue",
      "figma": { "status": "ok", "layer": "Trigger/Value", "ref": "one line, truncates" },
      "code":  { "status": "ok", "ref": "truncate" },
      "storybook": { "status": "ok", "ref": "components-select--long-text · Long text · vitest cli" }
    },
    {
      "id": "s4", "state": "typeahead", "kind": "keyboard", "source": "apg", "ref": "APG listbox: type-ahead",
      "figma": { "status": "n/a", "ref": "behaviour" },
      "code":  { "status": "ok", "ref": "Select.Root (base)" },
      "storybook": { "status": "ok", "ref": "components-select--examples · 4 · Keyboard · vitest cli" }
    }
  ],
  "questions": [                     // gaps the product's own conventions cannot settle
    { "id": "q1", "rows": ["s2"], "text": "Invalid: red border only, or border and a message below? → border and message" }
  ],
  "verified": { "commit": "a1b2c3d", "at": "2026-12-08T12:00:00.000Z" } // written by the code run only
}
```

- `kind`: `state` — what the component is in (default, hover, focus-visible,
  active, open, disabled, invalid, read-only, selected…); `content` — what it
  holds (with value, placeholder, empty list, long text, loading); `keyboard`
  — keys and focus moves from the APG pattern.
- `source` + `ref` are required: `base` — a part, prop or data attribute of
  the base at the lockfile version (`Select.Root disabled`); `apg` — a line of
  the type's APG pattern (`skill/apg-checks.md`); `figma` — a variant value or
  property of the designer's component or the v2; `repo` — the product's
  current component (a state its classes style, a prop callers pass).
- Cells — `figma` (required), `code`, `storybook` (absent = not checked
  yet): `status` `ok` · `gap` (should exist, does not) · `n/a` (does not
  apply, e.g. keys in Figma); optional `ref` (short text) and `q` (a
  question id, on a gap).
- `figma` with `ok` names what draws it: `property` (+ `value` — required for
  a VARIANT property, `true` / `false` for a BOOLEAN) or `layer` (a path from
  the variant root, as in `mapping`, with optional `variants` scoping it the
  same way). The read-back checks that the property, value or layer exists on
  the v2.
- `code`: in a plan run, from the component in `codeFrom` (the states its
  classes style — gather's "states styled" line — and its props); in a code
  run, from the file written.
- `storybook`: `ok` requires a passing story that exercises the row from
  MCP `test-run` or, when that tool is unavailable, the configured Vitest
  addon run from the terminal. Include the story ID, block and method
  (`mcp test-run` or `vitest cli`) in `ref`. Use `gap` for confirmed missing
  or broken coverage and `n/a` for inapplicable rows. Omit the cell when the
  runtime result is unknown, including when neither runner is available.
  Record source-only evidence in the run report or Passport `checks`.
- `questions`: short, answerable in a word or a choice, the recommended
  answer after the arrow; `rows` = the rows it settles. A gap the product's
  conventions settle is not a question — it is drawn (or written) that way.
- `verified` (code run): the commit the Code and Storybook cells were checked
  on, and when. With `verified`, every row has `code` and `storybook`.
  Missing runtime checks leave cells empty and prevent `verified`. Report the
  reason and setup commands when neither story runner is available.

---

## 4. Difference answers — designer's component · `answers` (dropped)

No longer part of the flow (2026-11-21): the designer answers in words in
"What I want" and in chat, the agent writes `styling` / `extension` rows
itself. Kept so data already in files still reads:

```jsonc
{ "v": 1, "draftNodeId": "789:12",
  "items": { "layer:Panel/Header/Close": { "answer": "new-part", "note": "", "at": "…" } } }
```

`answer` ∈ `new-part` · `styling` · `mistake-remove` · `add-value` · `remove`.

## 4a. Request — designer's component · `request`

What the designer asked for, written by the plugin as they write it (and on
**Prompt: plan**), so it survives closing the plugin and the agent can read it.

```jsonc
{
  "v": 1,
  "text": "Keep my spacing. Close button in the header, top right. Density=Compact — decide if it should stay a popover.",
  "references": [
    {
      "nodeId": "388:9",                    // a frame / component / pasted image on the canvas
      "name": "Moodboard — filter panel",   // node name at the time it was added
      "takeOnly": "the close button"        // "" = take whatever fits
    }
  ],
  "look": "designer",                       // optional: "repo" (default) | "designer"
  "target": "existing",                     // optional: "v2" (default) | "existing"
  "updatedAt": "2026-11-21T12:00:00.000Z"
}
```

- `text` is free text, may be `""`. Keep it as typed (any language).
- `look` (added 2026-12-08, still `v: 1`): whose look the v2 keeps — the
  plugin's **Keep the look of** switch, **Code** / **My design**.
  `repo` = the product's current component (the default; a record without the
  field, or with a value the reader doesn't know, means `repo`);
  `designer` = the designer's component as drawn, the code changes to match.
  Two values only: `draft.look: "base"` (§3) is not a choice — the agent
  writes it when the repo has no such component. "What I want" still refines
  details either way ("keep my radius" under **Code**).
- `target` (added 2026-12-08 with the update mode, still `v: 1`): what the code
  run produces — the plugin's **Result** switch, **New v2** / **Update
  existing**. `v2` = a new `<Type>V2` next to the old component, its callers
  untouched (the default; a record without the field, or with a value the
  reader doesn't know, means `v2`); `existing` = the old component changes in
  place on branch `ds/<type-kebab>-update`, keeps its public API (exports,
  props, refs) except breaks the designer OK'd on the plan board, and its
  callers are checked. Either way the v2 in Figma is built the same and is
  the spec; only the code target changes.
- `references` may be empty. A reference is any node on any page of the same
  file; the agent reads it read-only (screenshot + layer tree). The designer's
  own other variants count too.
- The plugin saves it as the designer writes (a short pause after typing, at
  once on adding or removing a reference, and on **Prompt: plan**) and shows
  it again when the component is selected, so it survives closing the plugin.

---

## 5. Prompt skeletons

Plain text the person copies and pastes to the agent. `{{…}}` are filled by
the plugin; a missing value becomes `—`. All start with `[ds-loop v1 · …]` so
the skill recognises them.

### Optional short handoff — still v: 1

```text
[ds-loop v1 · run <id>] https://www.figma.com/design/<fileKey>?node-id=3-10
```

Store one JSON string under `ds_loop/run` on the local source component
or set, including for code copied from a separate draft. Create uses the
placement section, empty frame or page. Leave §4a `request` independent.

```jsonc
{
  "v": 1, "id": "audit-0123456789abcdef", "kind": "audit",
  "fileKey": "DsLoopExample", "nodeId": "3:10", "revision": "",
  "prompt": "[ds-loop v1 · audit]\n…" // complete legacy prompt, verbatim
}
```

Each copy replaces this slot with a fresh kind-prefixed random ID.
Kinds are audit (including prepare-sync), sync, verify, plan and code.
Revision is the exact source passport revision, empty when absent.
The skill resolves the pasted link with use_figma, checks identity,
version, header and current revision before dispatch and before writes,
and asks for a fresh prompt on mismatch. Shared data is public to plugins
and editable. IDs are freshness checks only. Never include secrets.

Read up to 2,048 UTF-16 units per response, checking offsets, total length
and the full SHA-256 on every chunk.
Verify the joined prompt against the same hash over UTF-8.

Other editors can replace the request before the first read, so the hash
cannot establish authorship. For files outside the exact `Short prompts:`
list in private `skill/local.md`, ask for the full text.
Show the kind, component and brief or approved edits before work and wait
for explicit confirmation for sync and code.

Reports and manual JSON conversion remain direct clipboard text.

[Figma limits each entry](https://developers.figma.com/docs/plugins/api/properties/nodes-setsharedplugindata/)
to 100 kB including namespace, key and serialized value. Count UTF-8
bytes. Only copy the link after exact readback. On overflow or storage
failure offer the full prompt without truncation. All previous long
headers and formats remain valid.

On open, selection and refresh, show §3 results and merge a valid §6
inspection on the selected local anchor using the same checks as manual
import. Preserve pending data on error or unsaved decisions. Clear it
only after confirming the passport write. Manual import and pasted JSON
remain available as recovery paths.

### Prompt: plan

Replaces "Prompt: draft". Lines in `[…]` appear only when there is something
to put in them.

```text
[ds-loop v1 · plan]
Rebuild the designer's {{type}} as "{{outputName}}" in Figma and put a plan board next to it.
Read and follow `~/Documents/GitHub/ds-loop/skill/SKILL.md`.

File: {{fileUrl}}
The designer's component: "{{sourceName}}" (node {{sourceNodeId}}) on page "{{pageName}}"
  Link: {{fileUrl}}?node-id={{sourceNodeId with - for :}}
  {{Component set, N variants | Single component}}; properties: {{name (variant: A / B) | name (text|boolean|instance swap)}}, …
Base: {{baseLabel}} ({{packages, e.g. @base-ui/react ^1.4.1 — the base's main package by default when picked by hand}}); components live in {{componentsPath}}
Version: the project declares {{package}} {{range}}. Resolve the exact version from the repo's lockfile and read every source at that version.
Base sources (starting points; list the version's real files before reading):
- {{url}}            // shadcn registry file; Base UI's <name>/index.parts.d.ts; jsdelivr file list of the package@version

Figma mode: {{Create a draft | Rebuild from scratch}}
Product component: {{product symbol and verified reference when available}}
{{identity checks and Before / After instructions}}
Look: {{one of, from request.look (§4a):}}
  the code's — keep our repo's current look (the base's if the repo has none); the designer's values only where "What I want" asks.
  the designer's — keep "{{sourceName}}" as drawn (spacing, radius, colours, type); the code changes to match.
Result: {{one of, from request.target (§4a), right under the Look line:}}
  a new v2 next to it — {{Type}}V2 beside our current {{type}}; its callers stay as they are.
  update the existing one — our current {{type}} changes in place and keeps its public API. On the board: the file it changes, its call sites (census), every API change as "kept" or "breaking — needs the designer's OK".
Integrations: Code Connect {{on|off}} · Console {{on|off}}   // profile.integrations (§1); off when not marked

What I want:
{{request.text, verbatim; "—" when empty}}

References:
- {{fileUrl}}?node-id={{nodeId with -}} "{{name}}"[ — take only {{takeOnly}}]
{{or "—"}}

Do:
1. Read the base (parts, props) at the lockfile version, and our repo's current {{type}} in {{componentsPath}} (its look).
2. Build "{{outputName}}" in free space inside the designer's section: structure from the base,
   {{Look: the code's →}} look from the repo's component as this file's variables (the designer's look only where "What I want" asks for it),
   {{Look: the designer's →}} look from the designer's component as drawn, bound to this file's variables (a "styling" row wherever it differs from the repo's),
   the designer's extras kept and marked. The v2 is a new node beside the designer's component, never that component
   itself (its id differs from the source's); only refresh a separate result matching the source ID, product, mode and output name.
3. Write shared plugin data (namespace "ds_loop"): "draft" and "mapping" on the v2, "board" on the plan board.
4. Plan board next to it: what changed and why, open questions, what's in the code (where our component is used,
   hand-made ones and what they do that the design lacks).
5. Do not touch the designer's component or any other node.
Reply with links to the v2 and the board, a short list of changes, and the questions.
```

Base sources are the version-stable starting points, all at the version the
plugin read: the shadcn registry file, the component's entry file in the main
package (Base UI `<dir>/index.parts.d.ts`, Radix `dist/index.d.ts`, …) and the
package's file list (`data.jsdelivr.com/v1/packages/npm/<pkg>@<version>?structure=flat`).
Deeper files are not listed: their paths move between versions (e.g.
`useAnchorPositioning.d.ts` is under `utils/` in 1.4.1, `internals/` in 1.9.0).

### Prompt: plan, new from the base

2026-11-22. With nothing of the designer's selected, a **New component** tile
(or a typed type) picked and either nothing selected (→ the current page) or a
section / an empty frame selected (→ "put it here"), **Copy plan prompt**
gives the same `[ds-loop v1 · plan]` header in this form. The skill tells the
two apart by the line `The designer's component: none — …`.

```text
[ds-loop v1 · plan]
Build a new {{type}} as "{{Type}}" in Figma from the base, with our repo's look, and put a plan board next to it.
Read and follow `~/Documents/GitHub/ds-loop/skill/SKILL.md`.

File: {{fileUrl}}
The designer's component: none — a new {{type}} from the base
Place it: page "{{pageName}}" (node {{pageId}})[, inside {{section|frame}} "{{name}}" (node {{nodeId}})]
  Link: {{fileUrl}}?node-id={{container id, else page id, with -}}
Base: … / Version: … / Base sources: … / Note: …     // exactly as in "Prompt: plan"
                                                      // (packages list includes profile.extras)

Integrations: Code Connect {{on|off}} · Console {{on|off}}   // as in "Prompt: plan"

What I want:
{{text; "—" when empty}}

References:
—                                                     // none in this form yet
                                                      // no "Look:" line: there is no designer's look to keep
                                                      // no "Result:" line: nothing in the repo to update

Do:
1. Read the base (parts, props) at the lockfile version, and our repo's current {{type}} in {{componentsPath}} if there is one (its look).
2. Build "{{Type}}" in free space {{inside "<name>" | on page "<pageName>"}}: structure from the base, look from the repo's component as this file's
   variables (the base's look where the repo has none; "What I want" first). A component set when the base has variants.
3. Write shared plugin data (namespace "ds_loop"): "type" and "draft" (sourceNodeId "" — no designer component) and
   "mapping" on "{{Type}}", "board" on the plan board.
4. Plan board next to it: what was built and why, open questions, what's in the code (where our component is used,
   hand-made ones and what they do that the design lacks).
5. Do not change any other node.
Reply with links to "{{Type}}" and the board, a short list of what's in it, and the questions.
```

What the skill does with it: no source to read or keep (no designer extras,
no "designer's look"); place the new component in free space on the given
page, inside the section/frame when one is named; name it `{{Type}}` (the type
with a capital first letter); write `type`, `draft` with `sourceNodeId: ""`
and `sourceName: ""`, `mapping`, and `board` (`sourceNodeId: ""`). Snapshot:
`plugin/test/snapshots/plan-prompt-new-toast.txt`.

`[ds-loop v1 · draft]` (the old skeleton; the plugin stopped producing it on
2026-11-21) is accepted: the agent treats it as `· plan` with "What I want"
`—` and no references.

### Prompt: code

Step 6 (2026-11-21). The plugin offers it once the selected component has a
v2 with its table (`draft` + `mapping`); before that **Copy code prompt** is
off with the reason ("Run the plan prompt first"). Copying also saves the
latest `request` (§4a). Lines in `[…]` appear only when there is something to
put in them; any other missing value is `—`.

```text
[ds-loop v1 · code]
Write the designer's {{type}} in code from "{{v2Name}}", on {{baseLabel}}, in {{componentsPath | "the repo's components folder (find it)"}}.
Read and follow `~/Documents/GitHub/ds-loop/skill/SKILL.md`.

File: {{fileUrl}}
The designer's component: "{{sourceName}}" (node {{sourceNodeId}})
  Link: {{fileUrl}}?node-id={{sourceNodeId with - for :}}
v2: "{{v2Name}}" (node {{draftNodeId}})
  Link: {{fileUrl}}?node-id={{draftNodeId with -}}
  {{Component set, N variants | Single component}}; properties: {{name (variant: A / B) | name (text|boolean|instance swap)}}, …
                                                         // read from the v2 node when copying; "—" if it couldn't be — a stale prompt shows here
Plan board: "{{boardName}}" (node {{boardNodeId}})      // "Plan board: —" when it isn't on the page
  Link: {{fileUrl}}?node-id={{boardNodeId with -}}
Base: {{baseLabel}} (profile.base "{{base}}"); packages: {{name range, … — "name (no range declared)" when picked by hand}}; components live in {{componentsPath}}
Version: the v2 was built from {{package}} {{draft.resolvedVersion}} (the lockfile version). Write the code against the version in the lockfile.
                                                         // no resolvedVersion → "take the base's exact version from the repo's lockfile."

Mapping table on the v2 (Figma → code · source — note):
- {{figma}} → {{code}} · {{source}}[ — {{note}}]        // one per `mapping` row, in table order; e.g.
                                                         // "- Panel/Header/Close → IconButton · extension — top right of the header"
                                                         // "- Side = Top / Bottom → side on Popover.Positioner · base"

Look: {{one of, from the latest request.look (§4a):}}
  the code's — keep our component's current classes; change only what the "styling" rows ask.
  the designer's — the v2 carries the designer's look; the "styling" rows change our component's classes to match.
Result: {{one of, from the latest request.target (§4a):}}
  a new v2 next to it — {{Type}}V2 beside our current {{type}}; leave the old one and its callers alone.
  update the existing one — change our current {{type}} in place on branch ds/{{type-kebab}}-update; keep its exports and props except the breaks the designer OK'd on the plan board; check every caller.
Integrations: Code Connect {{on|off}} · Console {{on|off}}   // profile.integrations (§1); off when not marked

What I want (latest):
{{request.text, verbatim; "—" when empty}}

References:
- {{fileUrl}}?node-id={{nodeId with -}} "{{name}}"[ — take only {{takeOnly}}]
{{or "—"}}

Layout rules from the v2's auto layout (layer paths as in the table):
{{layoutRules}}

Do:
1. Folder and branch per the skill's step 2: the pipeline's one folder, a branch per component (never main).
2. Read the v2 and the plan board in Figma. Where the board's answered questions and the table disagree, ask.
3. Write the {{type}} in {{componentsPath}}: base parts as they are, "extension" rows composed on top of the base (no fork),
   "styling" rows as classes. Follow the layout rules — they decide wrapping, hugging, gaps and padding.
4. Behaviour and keyboard per WAI-ARIA APG.
5. A Storybook page with an "In context" section: 5 real places in the product where it is used.
6. Figma and Storybook screenshots side by side.
7. Do not change the designer's component.
Reply with one short report: files changed, the Storybook page, the screenshots, open questions.
```

Added 2026-11-21 at the skill session's request (`step-7`): the branch line
(Do 1), `profile.base` and the packages with their range on the Base line, and
the v2's shape + properties line.

**Layout rules** are read by the plugin from the v2's auto layout (no agent
involved), one plain sentence per layer, named by its path from the variant
root (`/`-joined, like `mapping` paths; the variant root is `Root`):

- auto-layout frames: direction; hug / fill / fixed (with the size) on width
  and height, with min / max; `wraps, row gap N` or `no wrap`; `gap N` (or
  `space between`); `padding` as CSS shorthand; alignment when not start; a
  horizontal no-wrap row adds "— A and B stay on one line";
- text layers in auto layout: `one line, grows in width (no wrap)`, `wraps at
  the frame's width, height grows`, or `fixed box W×H`; truncation;
- absolute children: `absolute — outside the auto layout, placed by hand`;
- hidden layers end with `(hidden by default)`;
- instances are not entered (their insides belong to another component);
  a frame with one child and nothing but direction + hug is skipped.

Component set: the default variant in full under
`Default variant "<name>" (all N variants lay out the same):` or
`(K of N other variants differ — below):`, then at most 8 lines
`- Only in "<variant>", "<variant>"[ +N more]: <rule>` for rules other
variants have and the default doesn't. A single component: the bullets only.
No auto layout at all → `—`. Example (synthetic Popover v2):

```text
Default variant "Side=Bottom, Align=Center" (2 of 4 other variants differ — below):
- Root: vertical, hug width, hug height, horizontally centered
- Panel: vertical, hug width up to max 320, hug height, gap 12, padding 16
- Panel/Header: horizontal, fill width, hug height, no wrap, gap 8, vertically centered — Title and Close stay on one line
- Panel/Header/Title: text, wraps at the frame's width, height grows
- Arrow: absolute — outside the auto layout, placed by hand
- Only in "Side=Left, Align=Center", "Side=Right, Align=Center": Root: horizontal, hug width, hug height, vertically centered
```

## 6. Component passport

Independent of §3. Select a local main component or set as the anchor. The
plugin reads its optional §3a `states` directly, including legacy boolean
values. A passport can include related components with their own state tables.
The existing v2 keys are never migrated or overwritten.

| Key on anchor, namespace ds_loop | Writer | Value |
| --- | --- | --- |
| `inspection` | agent | One complete result, cleared by plugin after successful import |
| `passport` | plugin | `{v:1, revision, inspection, decisions, history}` |

An **inspection** looks like this (synthetic, replace every example value).

```json
{
  "v":1, "fileKey":"DsLoopExample", "nodeId":"3:10", "basedOn":"",
  "mode":"audit", "at":"2026-12-18T12:00:00Z", "commit":"abcdef1",
  "context":"Also compare the product wrapper",
  "targets":[{
    "id":"tag", "name":"Tag", "nodeId":"3:10", "parentId":"3:1",
    "fingerprint":"c24d50a", "code":"ui/Tag.tsx#Tag",
    "connect":"unchecked", "storybook":"ui/Tag.stories.tsx",
    "states":{"v":1,"codeFrom":"repo:ui/Tag.tsx","rows":[
      {"id":"s1","state":"hover","kind":"state","source":"repo",
       "ref":"Tag.tsx hover:bg-muted","figma":{"status":"ok","property":"State","value":"Hover"},
       "code":{"status":"ok","ref":"hover:bg-muted"}}
    ],"questions":[]}
  }],
  "rows":[{
    "id":"tag.size","target":"tag","area":"Properties","kind":"prop",
    "title":"Size property","figma":"Size","code":"size","ref":"3:10 Size / Tag.tsx#TagProps",
    "status":"difference","edit":"update","proposal":"Rename Size to size"
  }],
  "checks":[]
}
```

- `basedOn` is the exact saved revision, empty only for a first audit. Modes
  are `audit`, `sync`, `verify`. `at` ISO UTC, `commit` git SHA, `context` copied
  verbatim from prompt. `checks` is a list of observations with evidence,
  required nonempty after sync or verify. Use ordinary text throughout.
- Anchor first. All targets in this file. Each has a unique stable ID, real
  parent, source path with export, Storybook and Code Connect evidence or
  explicit uncertainty. Use PassportGuard.fingerprint for existing targets.
  For proposed targets use empty nodeId and fingerprint and a create row.
  For each target embed §3a states, including questions and original refs.
- Every target needs rows. Use stable, unique semantic IDs (letters, digits,
  dots, underscores, hyphens). Area is one of Anatomy, Properties, Variants,
  States, Tokens, Accessibility, Usage, Documentation, Code Connect. Kind
  is prop, internal, css, data, composition, figma or other. Status is
  match, difference or unchecked. Title, Figma and code values and ref are
  mandatory. Include specific evidence from each side. Unknown values use
  unchecked. Missing checks are never inferred from other rows.
- Only actionable differences have `edit` and a precise `proposal`.
  `update` edits an existing component. `create` creates the proposed target
  under its parent. `docs` updates a documentation frame identified by
  `scope` (node ID) and `scopeFingerprint`, or creates new documentation
  under parentId if omitted. Optional `options` are two or more concrete
  alternatives. Optional `requires` lists prerequisite edit IDs.
- Decisions are `{id,choice,option,reason}`. Choice is apply, keep (reason
  required), skip or note (for matched or unchecked findings). An empty option means none. Each save advances the
  revision. The plugin retains keep/skip only while the subject and finding
  remain equivalent. Apply never carries forward. The last ten imports
  record time, commit, mode, added/changed/resolved/removed titles and
  previous decisions along with value and state coverage changes. Only difference → match is a confirmed resolution.
  The current inspection holds the latest evidence. Avoid secrets, raw
  source, personal data and image bytes. Keep shared data compact.

Each finding may include `impact`, a short, nonempty explanation in the
DS Loop interface language for the review screen. Existing records without it
fall back to a short proposal or the finding title.

Designer-facing text is separate from the technical evidence. New agent
runs supply these additional finding fields. Both remain optional for
existing records.

```json
{
  "display": {
    "title": "Copying a tag",
    "figma": "Turning the switch on prevents copying.",
    "product": "Turning the switch on allows copying.",
    "change": "Make the switch enable copying in Figma too."
  },
  "layers": [{"nodeId":"3:12","label":"Copy switch"}]
}
```

When present, display requires title, figma and product. Change is optional.
The UI uses impact for a short summary. The full figma, code, proposal, ref
and approved decisions remain authoritative. Each layer requires nodeId and
label. Omitted fileKey means the anchor file. External links use a separate
fileKey and never resolve against local node IDs. Layer links grant no edits.

## 6a. DTCG token evidence and cache

Added to v1. The cache uses the [DTCG Format and Resolver modules 2025.10](https://www.designtokens.org/TR/2025.10/).
The agent saves exports as `.cache/figma-tokens-<fileKey>.json` and
`.cache/code-tokens-<fileKey>.json` in the DS Loop checkout. These exports
are local artifacts independent of the shared plugin data keys above. Every
Figma collection mode has its own Resolver context where applicable. The
`dev.ds-loop` extension carries source names, IDs and values that the
standard cannot represent. It is optional for other DTCG readers.

`tools/tokens.mjs map` derives `tokens-<fileKey>.json` from the two DTCG
exports. It writes the existing `classes` object mapping utility class names
to Figma token or style names. An existing optional `board` object is
preserved. Gather still reads older class maps.

`tools/tokens.mjs diff` emits ordinary inspection rows in the Tokens area.
These rows may have an additional `token` object containing `reason`
(`missing-code`, `missing-figma`, `value`, `name`, `unchecked` or `match`),
the available `figma` and `code` token paths, and an optional `mode`. An
empty mode denotes the default resolution. Scope each row to a target with
verified component evidence. Reuse its ID on a subsequent check, including
when the difference becomes a match.

For an actionable local variable finding, `edit: "update"` may also update
the referenced variable in place. The optional `token.edit` object describes
that precise operation. It contains `kind: "value"` or `"rename"`, the
variable `id`, `collectionId`, and `before` and `after`. A value edit also
requires `modeId`. Names and string values use strings, FLOAT values use
numbers, and COLOR values use Figma RGB(A) objects. The sync allowlist carries
the same object as `tokenEdit`. Preflight checks the saved approval, local
collection, exact mode and current value or name. Token writes use
`PassportGuard.applyTokens` with the approved work. A row without an approved
Figma operation can still be kept or skipped. The two full token files stay
in the cache, while the component passport stores just its compact findings.
