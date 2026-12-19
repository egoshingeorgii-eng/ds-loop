# Plan — `[ds-loop v1 · plan]` (and the old `· draft`)

For a short run, resolve it via SKILL.md before step 1. Repeat readRun
before mutations, including the board write. On a mismatch stop and ask
for a fresh prompt. A Create run links to the placement node and has no
source. Leave the plugin's run record intact.

Rebuild the designer's component under the exact output name in the prompt, write
`draft` + `mapping` + `states` on it, and put a plan board beside it. Data shapes:
CONTRACT §3 (`draft`, `mapping`, `board`), §3a (`states`) and §4a (`request`).

**Prompt says `The designer's component: none — a new <type> from the base`**
→ the same steps with the changes in [New from the base](#new-from-the-base-no-source).

## Rebuild modes and identity

For an existing source, read the product component line before gathering.
Check the exact module, public export and real consumers at the selected
ref. Use the product symbol as `--type`, `draft.type`, and the target in
the mapping and board. A catalog guess on the source can be stale. Treat
base primitives and local lookalikes as references only. If the passport,
code and requested symbol disagree, or there are multiple plausible
implementations, stop before writing and explain the choices. A verified
target that no longer exists needs a fresh audit.

- **Create a draft** preserves the source layout and unaffected layers.
  Work on a separate result named `<sourceName> · Draft`. Retain existing
  property bindings and overrides where possible.
- **Rebuild from scratch** constructs the internals from the verified API
  and primitives in a separate `<sourceName> · Rebuild`. Never clone the
  source for this mode. Leave the other mode's result and board alone.
- **Update existing** in Figma uses the passport sync workflow. The plan
  prompt's Result line only describes a later code run. Plan never changes
  the source or product code.

Use the word “v2” below as shorthand for the separate output. The exact
prompt name wins. A legacy `· v2` output stays untouched by new modes.
On the board add a **Before / After** card with original and result
instances in pairs for each changed visual pattern. Keep content and state
identical for comparisons. Explain the visible differences in plain English,
separate behavior changes, list added or removed variants and explicitly
say when there is no visual change. Link to both nodes. Check the rendered
pairs before claiming parity.

## Budget — read first

A run starts at ~100k tokens of context and every call re-reads all of it, so
the cost is **calls × context**. Aim for **≤ 15 calls** and a context that
grows by little:

- **Figma work goes through the helpers** (below): a script is a short list of
  helper calls, not hundreds of lines of Plugin API.
- **Build one variant, clone the rest in the same script** (`H.cloneVariant`);
  set, properties, wiring, data and placement in that same call when it fits
  the 50 000-char limit.
- **Batch reads**: one read-only call returns the source, the existing v2 and
  board, the profile and request, the placement context — together.
- **Scripts return counts, ids and short checks**, never dumps. A result over
  ~3k chars is a mistake unless it is the one compact read of step 2.
- **No `get_metadata` / `get_design_context`** on the source or the v2 —
  `H.readCompact` replaces them.
- **Screenshots: one at the end**, `maxDimension` 800 (the section region, or
  the v2 and the board), plus one per problem area only when a check fails.
  Never read a stitched picture back to look at it.
- **Everything outside Figma comes from one script**: `tools/gather.mjs`
  (step 1) prints versions, the base, ours and the census as one digest. No
  `curl`, `git grep`, `git show` or lockfile greps of your own.
- **Skill files: one message.** Right after gather, read `plan-board.md` and
  `~/Documents/GitHub/ds-loop/.cache/contract-3.md` together (CONTRACT §2–§3, cut fresh
  by gather — no grep for line numbers; parallel Read calls in one message
  are one request). `reading-sources.md` / `code-census.md` only when the
  digest lacks something. Helper shapes are in the table below — do not grep
  `figma-helpers.js`.
- **Caches** (below) skip the base read, the token lookup and the census when
  nothing changed.
- Replies and board lines are short; no recap of what a tool already printed.
- **Hard budget: ≤ 6 `use_figma` calls** (helpers check/install · one read ·
  one build incl. data · one board · one readback/check · one fix if needed),
  **≤ 1 `get_screenshot`** plus one per reference image, **≤ 3 Bash calls**
  (gather · one re-run or one raw cache file if the digest is not enough ·
  the side-by-side stitch). Read each skill file once (Read, not `cat` as
  well); load `figma-rules` only by its rule headings you need. Over budget →
  stop and say why in the reply and note. (Reference runs 2026-11-22: 65
  calls, 16 `use_figma`; Toast: 32 requests, 5 `use_figma` but 20 Bash.)

## Helpers

`figma-helpers.js` lives once per Figma file in `figma.root` shared plugin
data `ds_loop`/`helpers` (CONTRACT §1a). Every `use_figma` script starts with
this prelude (one line; `tools/build-helpers.mjs` keeps the version and the
hash of the helpers' code current, and the prelude runs the stored code only
when its hash matches):

<!-- prelude -->
```js
const d=JSON.parse(figma.root.getSharedPluginData('ds_loop','helpers')||'{}');if(d.version!=='h95a927')return{needInstall:d.version||null};const s=d.src||'';let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);if(h>>>0!==4168413566)return{needInstall:d.version,tampered:true};const H=new Function(s+';return __dsl')()(figma);
```

The first call of a run is a read that starts with the prelude. It returns
`{ needInstall }` when the file has no helpers or an older version → install
them **through a subagent** (Agent tool, `model: "haiku"`): "Read
`~/Documents/GitHub/ds-loop/skill/helpers-install.js` and paste its
whole content as the `code` of one `use_figma` call on file `<fileKey>`;
reply with the tool result only." That keeps the 24 KB installer out of your
context. Then repeat the read. Never install into a file you were not asked
to work in.

`{ needInstall, tampered: true }` means the file has helpers under the right
version but their code is not the code this skill built (someone or
something changed it in the file). The prelude did not run it. Reinstall the
same way (subagent pastes `helpers-install.js`), repeat the read, and tell the
designer in your reply: "The DS Loop helpers stored in this Figma file had
been changed, not by DS Loop; I replaced them with the original." If the
repeat read says `tampered` again, stop and say so — do not run the stored
code any other way.

Reference (all async unless marked; names are tokens, see Caches):

| Helper | Does |
| --- | --- |
| `H.frame({ name, dir:'H'\|'V', pad, gap, align, cross, wrap, fill, stroke, strokeOpts, radius, effect, w, h, sizeH, sizeV, maxW, parent, x, y, abs, component:true })` | frame or component; no fill, `clipsContent=false`, HUG by default; `pad` = n \| [y,x] \| [t,r,b,l]; numbers or variable names |
| `H.text(chars, { name, style, fill, resize, sizeH, parent, md, bold, font, size, lh, align })` | text in the safe order (font → characters → `autoRename=false` → name → props → **style last**); `md` parses `**bold**` (range style `bold`) and `[label](#node-id)` links |
| `H.fill(node, ...tokens)`, `H.stroke(node, token, { w, align, inLayout })`, `H.radius(node, v)`, `H.pad(node, p)`, `H.num(node, field, v)`, `H.effect(node, style)` | bind by name; stroke defaults to `INSIDE` + `strokesIncludedInLayout` (CSS border-box) |
| `H.size(node, { w, h, sizeH, sizeV, maxW })` (sync) | sizing after the node is in its parent |
| `H.arrow(box, { side, align, fill, stroke, w:16, h:6, inset:12 })` | arrow on the edge facing the trigger, absolute, pinned; with `stroke` a frame of filled triangle + open border path, overlapping the box border by 1 px |
| `H.variantSet(comps, { name, parent, x, y, backdrop, cols, gap, rowsBy, description })` | combine, backdrop (radius 16), grid |
| `H.cloneVariant(set, base, { Prop: 'Value' }, async v => {…})` | clone, rename, **append to the set**, then edit |
| `H.addProps(set, [{ name, type, default }])` (sync) | adds BOOLEAN / TEXT / INSTANCE_SWAP, reuses keys by name; returns `{ "<name>": "<name>#12:3" }` (name → property key) |
| `H.wire(set, [{ path, prop, field, optional }], { variants })` (sync) | `path` from the variant root (`'Content/Title'`, `''` = the variant), `prop` = the name as given to `addProps`, `field` = `'visible'` (default) \| `'characters'` \| `'mainComponent'`; sets `componentPropertyReferences` on every variant (or only `variants`) that has the layer; throws on an unknown `prop`; returns `{ wired: <count>, missing: ["<variant>: <path>", …≤10] }` (`optional: true` rows never count as missing) |
| `H.grid(set, { cols, gap, pad, rowsBy })` (sync) | re-lay the variants after sizes change |
| `H.retire(oldVariants, props => newVariant)` | loads all pages, swaps every instance of each old variant to the picked one (else the default), removes the old; `{ swapped, removed }` |
| `H.place(source, { w, h, ignore })` (sync) | free rectangle in the source's section per step 6, grows the section when needed; `{ x, y, how, grew }` or `{ ok:false, hits }` |
| `H.placeIn(container, { w, h, ignore })` (sync) | new from the base: a free rectangle on a page (right of its content, top-aligned; empty page → 0,0) or in a section / frame (empty → at the 80 margin; else below its lowest child), growing the section down when needed; container coordinates; `{ x, y, how, grew }` or `{ ok:false, hits }` |
| `H.board({ name, node, parent, x, y, width, cards, keep })` | builds or refills the plan board (`plan-board.md` layout; `node` = the existing board to refill, its id kept; `keep: true` with `node` refills only the cards passed, matched by title, the others untouched). `cards: [{ title: 'Toast · v2 plan', lines: [...] }, …]` — the first card's title is the board heading. A line is one of: a string (`**bold**`, `[label](#7697:45)` link, `~` prefix = muted); `{ row: ['Label', 'text with **bold**'] }` (label column 200 px); `{ cols: ['a', '~b', 'c'], widths: [160, 240], head }` (a table row: fixed cells, the last FILL; `~` mutes a cell); `{ instances: [InstanceNode, …], caption: 'Show arrow on' }` (a row of instances you created with `variant.createInstance()`, moved into the card, caption muted below). Returns `{ id, w, h, cards, lines }` |
| `H.statesCard(states)` (sync) | the board's **States** card (`{ title: 'States', lines }`) from the `states` record (CONTRACT §3a): State · Figma · Code · Storybook, grouped state / content / keyboard, gaps bold with their question number, the questions below. Pass it in `H.board`'s `cards` |
| `H.readCompact(node, { depth, text, instances })` | compact tree (keys below); for a set: props, variant names, one variant per VARIANT value **plus every variant whose name does not parse** (listed in `odd`: `Legacy` next to `State=Success`), repeated subtrees as `{ n, same }` |
| `H.tint(node, token, { fills, strokes })` | recolour a cloned icon: every visible SOLID stroke/fill of its vector-like layers bound to the token; weights, align and their bindings stay; frame backgrounds untouched; returns the count |
| `H.loadFonts(text)`, `H.setText(text, chars)` | load every font a text uses (mixed runs included), then set its characters — use instead of `loadFontAsync(t.fontName)`, which throws on `figma.mixed` |
| `H.ctx(node)` (sync) | the node's section, its siblings and the page's top-level nodes as `[name, type, x, y, w, h, id]` |
| `H.tokens(filter)` | compact legacy name lookup for variables, text styles and effect styles |
| `H.dtcgInventory(kind, offset, limit)`, `H.exportDtcg(kind, ids)` | inventory names and IDs, then return DTCG 2025.10 in bounded batches for the local cache |
| `H.get/set/patch(node, key, obj)` (sync) | `ds_loop` shared plugin data as JSON |
| `H.readback(id)` | the CONTRACT §3 / §3a check (`readback.js`); `{ ok, errors, rows, board, states }` — `states` = the states record's row count, `null` when the v2 has none |
| `H.cyrillic(nodes)` (sync) | texts with Cyrillic (Figma text is English) |
| `H.find(root, 'Content/Text')`, `H.vname({…})`, `H.vprops(name)` (sync) | paths and variant names |

`readCompact` keys: `n` name · `t` type (F frame, C component, I instance,
T text, V vector, SET) · `sz` "W×H" · `L` "H/V p<pad> g<gap> w:<sizing>
h:<sizing> max<maxW>" · `fill` / `st` (stroke: paint, weight, align, `+L` =
in layout) as variable **names** or hex · `r` radius · `fx` effect style ·
`ts` text style · `font` (only without a style) · `tx` text · `rz`
textAutoResize · `abs` "x,y H/V constraints" · `hid` · `ref` property
references · `main` an instance's component · `bv` other bound variables ·
`k` children · `same` = identical to that variant's subtree.

A helper that throws names the miss ("variable "slate-750" not found; near:
…"); a failed script rolls back whole, so fix and re-run that one script.
Raw Plugin API is still fine for what no helper covers — keep it short.

## Caches

In `~/Documents/GitHub/ds-loop/.cache/` (git-ignored). Read the cache file;
rebuild only when its key changed.

| File | Holds | Key — rebuild when |
| --- | --- | --- |
| `figma-tokens-<fileKey>.json`, `code-tokens-<fileKey>.json` | DTCG exports for the local Figma file and the product theme | Figma variables/styles or the product theme at the requested ref changed |
| `tokens-<fileKey>.json` | `{ classes, board? }`, generated by `node tools/tokens.mjs map --file <fileKey>`. Gather reads this or an older class map via `--file` and prints `[token]` next to matches. | No map yet or a DTCG export changed. An unmapped class can mean ambiguity, drift, or incomplete theme evidence. |
| `raw/net/*` | every URL body gather fetched (registry items, file lists, `.d.ts`, CSS, JS entry) | never — versioned URLs; `--refresh base` refetches |
| `gather-ours-<type>.json` | our component's files, imports, exports, parts, slots, defaults, class groups | the git tree of `componentsPath` at the ref differs (or gather's version bumps) |
| `gather-census-<type>.json` | usage per app, props, values, className overrides, inside, wrappers, hand-made | ours changed, or the commit gather reads (`--ref`) is not the cached one — any new commit recounts (2–5 s) |
| `gather-digest-<type>.md` | the last digest printed | each run |
| `base-…md`, `ours-…md`, `census-…md` | hand-written notes of earlier runs | not used any more; gather replaces them |

For a missing or stale DTCG cache follow [Theme tokens](../README.md#theme-tokens).
Use the theme at the same ref as gather. Generate the class map and rerun
gather so the digest reflects it. Reuse the cached files when the source
and ref are current.

Gather prints `cache: base hit ·
ours hit · census hit · tokens …` on its second line — quote that line in the
reply.

## Steps

### 1. Parse the prompt, resolve the version

Take: file key (`File:`), `sourceNodeId` (also in `Link:`), source name, page,
`type`, base label and packages, `componentsPath`, version range, source URLs,
**Look** (`the code's` | `the designer's`; no line = an older plugin →
`the code's`), **Result** (`a new v2` | `update the existing one`; no line =
an older plugin → `a new v2`), **Integrations** (`Console on` | `off`; no
line = an older plugin → not marked; step 9b), **What I want** (verbatim), **References** (links, each with an
optional "take only X"). `—` = the plugin had no value.

Then **one Bash call** from the repo root — this replaces the lockfile grep,
the base reads (step 3), the read of ours (step 4) and the census (step 9):

```bash
node ~/Documents/GitHub/ds-loop/tools/gather.mjs --type <type> --base <base id> --pkg <package> --components <componentsPath> --file <fileKey>
```

`--components`: the prompt's folder; when it reads "not set …" leave the flag
out — gather takes the library with `components.json` (under `libs/` or
`packages/`) and names it in the first line; quote that on the board.
`--pkg` once per base package from the prompt (none → the base's main
package). Network goes through `curl` to `ui.shadcn.com`, `data.jsdelivr.com`
and `cdn.jsdelivr.net`; in auto mode pass those three as the call's
`allowed_domains` (a cached run makes no requests). Cold run ~7 s, cached
~0.1 s. It prints one digest (~6–9k chars):

- **Versions** from the lockfile (importer `componentsPath` first) for the
  base packages and every library ours imports (`sonner 2.0.7`).
  `draft.baseVersion` stays the range; `draft.resolvedVersion` is the exact one.
- **Base**: each shadcn registry item for the type (and for a library ours is
  built on: `sonner` next to `toast`) — parts, slots, defaults, classes →
  numbers; each package at the exact version — parts with what they render,
  design props with types and `@default`, shared unions (`Side`, `Align`); a
  plain package (sonner) — its literal unions, props interfaces, JS constants
  (`TOAST_WIDTH=356`) and the stylesheet's look rules. 404s are listed.
- **Ours**: path, sha, what it is built on (⚠ when that is not the profile's
  base), exports, parts, slots, defaults, unions, and every class group with
  `class→number [token]` (app `--radius` and CSS variables resolved), a
  `states styled:` line (hover, focus-visible, `aria-invalid`, `data-[disabled]`…
  with counts, and long-text classes such as `truncate` — the states record's
  Code column), then the classes missing from the token cache. The shadcn
  item gets the same `states styled:` line under Base.
- **Census**: importers of the components package per app; the main part's
  sites per app, props, values, className overrides, what sits inside
  (shortcut, list, icon, link/button), top files; other exports' counts;
  wrappers with call sites; hand-made ones (native `title=`, own hover boxes,
  ARIA roles, direct imports of the library, other copies).
- **builtFrom** as a JSON array, ready for `draft` (same-folder `.d.ts`
  files folded into one `…/{a,b}.d.ts` entry — keep it as printed).

Digest not enough → read the one raw file it points at (`~/Documents/GitHub/ds-loop/.cache/`),
not a new round of greps. Gather fails → say so, then fall back to
`reading-sources.md` and `code-census.md` by hand.

Done when you hold: file key, source id, type, package + exact version,
componentsPath, request text, references, and the digest.

### 2. One read: source, references, existing v2, context

One read-only call (prelude first) returns:

- `H.readCompact(source)` — every distinct variant shape comes with it;
- `H.ctx(source)` — section, siblings, neighbours (for placement);
- `figma.root` `profile` and the source's `request` (`H.get`);
- find a separate result by exact source ID, output name and product
  symbol together. Return its ID, size, property keys and linked board ID.
  Only reuse a board that points back to this result. On duplicates ask
  which result to refresh. Ignore stray records on the source.
- each reference: `H.readCompact(ref, { depth: 4 })`;


`readCompact`'s `odd` lists variants whose names do not parse; each has its
tree in `shapes` — treat it as a designer variant like the rest.

Then one `get_screenshot` per reference at `maxDimension` 600 — only for
references (a picture is the point of a reference); never for the source,
whose tree you have.

Profile: its base id wins (`shadcn-baseui`); if it disagrees with the prompt,
ask before building. No packages in it → the base's main package
(`@base-ui/react` for `shadcn-baseui` / `baseui`, `radix-ui` for
`shadcn-radix` / `radix`, `react-aria-components`, `@mui/material`).

A reference counts for its richness and structure (title, description,
shortcut, media, actions, layout, states), not only for the styling in "take
only X". "Take only X" narrows the **look** taken from it; what it shows the
component can hold is still evidence for the v2's content.

Done when every source layer, property and value has a role (container,
label, icon, arrow, decoration, content variant…) and every reference has a
one-line "what to take".

### 3. The base (digest "Base")

Gather read it at the exact version (file list first, so moved paths are
found; a prompt URL that 404s is listed in the digest's header — say which
listed path replaced it). If the base has nothing for `type` (no registry
item, no `/<type>/` folder), see [Base lacks the component](#base-lacks-the-component).
The rules behind the reading are in [`reading-sources.md`](reading-sources.md).

**A third-party base** (sonner for Toast): when ours is built on a library
that the shadcn file for this type also uses or replaces (digest: ours ⚠
built on `sonner`, registry item `sonner` next to `toast`), weigh the two by
the census — ~800 `toast()` calls through one wrapper vs. a different API
(Base UI `useToastManager`) means the v2 follows the library the product
ships. Record it as a decision ("sonner, not Base UI Toast: …"); mapping rows
name that library's parts (`[data-icon] (classNames.icon)`); `draft.base`
stays the profile's id, `draft.baseVersion` / `resolvedVersion` take the
library's version, and the board says so. The profile's own part list stays
in `builtFrom` as the compared alternative.

Done when every visible part and design-relevant prop has its JSX name.

### 4. Ours (digest "Ours")

The repo's component under `componentsPath` from `origin/main` (gather finds
it by file name, shadcn item name or exports: `Sonner.tsx` exports `Toaster`
and `toast`; for Tooltip, e.g. `packages/ui/src/components/tooltip.tsx`).
Need a line the digest dropped → `raw/ours-<path>` in the cache. Note:

- what it is built on (it may lag the profile — an old Tooltip may import
  `@radix-ui/react-tooltip` while the profile says Base UI): say so on the
  board; the v2's structure follows the profile's base;
- which parts it renders (e.g. no `Arrow`) and its fixed defaults
  (`sideOffset`, `delayDuration`);
- its look: every class per visible part → numbers with the app's own CSS
  variables (`rounded-md` = `calc(var(--radius) - 2px)` = 6 here, not
  shadcn's scale). Table in `reading-sources.md`.

No component of this type in the repo → the look is the base's (shadcn
file); say so on the board.

Done when each visible part has padding, gap, radius, border, background,
text colour, font size / line height / weight, shadow, max width — each with
the class it came from.

### 5. Decide the v2

**Structure from the base.** One layer per *visible* part, nested as the JSX
nests; structural parts (Provider, Root, Portal, Positioner) get no layer.
Keep the source's layer name when it plays the same role at the same nesting
(`Content` ≈ `Tooltip.Popup`), else the part's name.

**Properties = the base's props, in the designer's words.** One per prop that
changes the picture: enum → VARIANT (Title Case values), string → TEXT,
optional part → BOOLEAN, icon slot → INSTANCE_SWAP. Split a designer property
that bundles two props (`Arrow = Bottom left` → `Side = Top` + `Align =
Start`, plus `Show arrow` for `Arrow = None`). Merge values that draw the
same; props that change no picture (`delay`, `sideOffset`, `onOpenChange`)
are code-only.

**Texts are placeholders.** The component's own texts say what goes there —
"Title", "Supporting text", "Label", "Value", "⌘K" — never content copied from
the references or the designer's mockups (no "ABC-123", no real names).
Example instances on the board get neutral filler that only shows the shape.

**Never drop the designer's variants or types.** Each gets a v2 variant that
draws it; the designer's axes become properties. The set may be sparse: cross
`Type` with `Side` / `Align` only as far as the designer drew it. With
`Type` × `Side` × `Align`: `Side` on every type, `Align` only on the simplest
type, the others at `Align = Center`; aim for ≤ ~30 variants.

**Look — ours, as the file's tokens.** Every number from step 4 bound to the
file's variable or style for it, matched by value **and** the file's
convention (the source's own bindings show it — raw `slate-700` rather than a
semantic `popover`). Text → the text style for that size/weight, shadow →
the effect style, radius → a radius variable. No token with that value →
plain value, listed on the board.
- **The code's colour family is not the file's.** `text-gray-700` in code,
  only slate in the file → bind `slate-700`, never a hex to mimic gray, and
  keep the class in the row's `note` ("slate-700 (code: text-gray-700)").
- **Whose look: the prompt's `Look:` line decides** — the designer picked it
  in the plugin; don't infer it from "What I want".
  - `Look: the code's` → everything above; `draft.look: "repo"` (`"base"` when
    the repo has no such component). "What I want" may still keep single
    designer values ("keep my spacing") → those as `styling` rows.
  - `Look: the designer's` → take every visible value from the source
    (padding, gap, radius, border, fill, text, shadow, max width), bound to the
    file's tokens by the same rules; one `styling` row per layer where design
    ≠ code, `note` "design value (code: code value)"; `draft.look:
    "designer"`. Structure still from the base. A part the source lacks →
    the repo's look for it, said on the board. "What I want" may still ask for
    single code values ("but the code's shadow").
  - Rows: `styling` = design ≠ code, under either look.

**The designer's extras — kept and marked.** Every source layer, property or
value with no base counterpart, and every reference's "take only X":
- own element in code (shortcut chip, badge, image) → a layer, `source:
  extension`, `code` = the repo's component if one exists (`IconButton`), `note`
  where it sits;
- pure look choice → `styling`;
- content variants (`Content = List`: a list; `Content = Rich`: title +
  supporting text) → a `Type` value whose layers are `children` content (rows
  `code.kind: part`, `name: "children"`, `note` on the markup), drawn in full;
- media → an `extension` layer, `note` where it sits;
- layers only some types have (`Title`, `Image`, list rows) → their own rows
  with `figma.variants` (`{ "Content": ["Rich"] }`, CONTRACT §3);
- a different component by behaviour (focusable content, links, actions →
  toggletip / popover / hover card, per APG) → still drawn as its `Type`
  value; rows point at that component's parts, `note` "different component in
  code: Popover — focusable content (APG tooltip)".

**Decide, don't ask.** Settle each choice with the best-practice answer —
WAI-ARIA APG for behaviour, our repo (component, census, its own UI guidelines) for
what the product does, references for richness — and record it with a
one-line why. Ask only for genuine forks: product meaning, or the designer's
inputs contradicting each other. Zero questions is fine.
**"What I want" outranks references**: build what it says; a reference that
pulls the other way is one of the few questions, naming both.

Done when every designer variant has a v2 variant, every v2 layer and
property traces to a base part/prop, a repo value, a marked extra or content,
and every choice is a decision (or one of the few questions).

### 5a. States — the list (CONTRACT §3a)

One list of every state the component should have, decided with the v2, so
gaps become rows and short questions instead of prose. **No invented
states**: a row exists only when one of these says so, and it names it in
`source` + `ref`:

- **base** — the digest's parts and props: `disabled`, `open`, `readOnly`,
  `required`, an `invalid` on the base's field part, `value` /
  `placeholder`, the list part (→ `empty list`), and the shadcn item's
  `states styled:` line;
- **apg** — the type's row in [`apg-checks.md`](apg-checks.md): its keys
  (`Esc closes`, `arrows move`, `typeahead`, `Enter selects`, focus moves
  in / returns) as `kind: keyboard`, plus the lines every type has:
  `focus-visible` and `disabled`;
- **figma** — the source's and the v2's VARIANT values and BOOLEANs that are
  states (`State = Hover`, `Disabled`, `Content = Empty`), from `readCompact`;
- **repo** — ours' `states styled:` line (a state its classes style) and the
  census's values (`disabled` passed at 40 sites), and its long-text classes
  (`truncate` → `long text`).

The same state from two sources is one row (the source that defines it:
base > apg > repo > figma). Typical rows: `default`, `hover`,
`focus-visible`, `active`, `open`, `disabled`, `invalid`, `with value`,
`placeholder`, `empty list`, `long text`, then the keys.

Cells:
- **Figma** (the v2 after step 7): `ok` + the `property` / `value` or the
  `layer` that draws it; `n/a` for keys and behaviour (`ref` "behaviour")
  and for a part the v2 does not draw (a tooltip's trigger: `ref` "trigger
  not drawn").
  A state the repo already styles and that changes the picture is **drawn**:
  a `State` VARIANT (base words, Title Case: Default / Hover / Focus /
  Disabled / Invalid) on the default type only, sparse as in step 5 (≤ ~30
  variants in all) — record it under Decisions. `long text` is covered by the
  layer whose layout wraps or truncates (`layer`, `ref` "wraps at max 320"),
  checked by step 11's long-text instance.
- **Code** — from ours (the digest's `states styled:` and props), `codeFrom`
  = `repo:<ours path>`; no ours → `codeFrom: ""` and no `code` cells. Keys:
  `ok` with `ref` "<part> (base)" when the base part implements the pattern.
- **Storybook** — left out (the code run fills it).

A gap the product's conventions settle (the repo's focus ring, its disabled
opacity) is drawn that way, not asked. Only a gap whose look or meaning
nothing in the repo or base decides becomes a question in `states.questions`
(one line, recommended answer after the arrow), and its cell points at it
(`q`). The ids **continue the board's numbering**: the board's own Questions
card (step 10) already uses 1, 2…, so with two board questions the first
states question is `q3` and the card shows `Q3` — the card labels a question
by the number in its id. Keep the list short: ~8–16 rows.

### 6. Place (inside the build script)

`H.place(source, { w: v2W + 80 + boardW, h, ignore: [v2Id, boardId] })` —
the v2 and the board side by side, 80 apart, inside the source's section,
checked by numbers: right of the source → right of the lowest row's last
child → below the lowest child → grow the section down (refused when it would
hit a neighbouring top-level node: then ask). The person's Figma rules win if
stricter. Never a screenshot for placement.

**The v2 is always its own node** beside the source, built fresh (like a
"2.1" copy next to the original): never rename, rebuild or write `draft` /
`mapping` onto the designer's component. Before writing plugin data, check
`v2.id !== source.id`; equal → stop and say so.

**Refresh a matching result** only. Keep its ID and name, append new variants first (a set left without children
is deleted), then `H.retire(oldVariants, pick)` (swaps every instance of an
old variant anywhere in the file to the matching new one; report the count);
reuse TEXT/BOOLEAN keys by name (`H.addProps` does); keep `createdAt`, set
`updatedAt`. A v2 outside the source's section moves in. After the rebuild: board to `v2.right + 80`, top-aligned, and
`H.place` again for the board alone if it no longer fits.

### 7. Build the v2 — one script

Structure of the script: prelude → build the default variant with
`H.frame` / `H.text` / `H.arrow` → `H.variantSet([base], …)` → `H.addProps` →
`H.cloneVariant` for every other variant (swaps + small edits) → `H.wire` →
`H.grid` → place → `H.set(v2, 'draft'|'mapping', …)` → return ids, counts,
`wire().missing`.

Order matters and the helpers keep it: a variant joins the set **before** its
layers are wired ("Could not find a component property" otherwise —
`H.cloneVariant` appends first, `H.wire` runs last). Editing a text in a
clone: `await H.setText(t, '…')` (every font segment loaded; the clone keeps
`autoRename = false`, so mapping paths hold); never set a text property after
its style — it detaches the style.

Real auto layout (the code step reads layout from it):

| Code | Figma |
| --- | --- |
| `flex` / `inline-flex` | `dir: 'H'` (`flex-col` → `'V'`) |
| `w-fit`, content-sized | HUG |
| `w-full`, `flex-1` | FILL |
| `max-w-*`, text a **direct child** | `maxW` on the hugging frame; the text `resize: 'HEIGHT', sizeH: 'FILL'` — short text hugs, long text wraps at the max |
| `max-w-*` with nested content (title + text, a photo) | the nested frame FIXED at the max (`w: 320`), its texts FILL + HEIGHT — a FILL child in a HUG frame keeps its current width and collapses |
| `items-center` | `cross: 'CENTER'` |
| `gap-*`, `p-*` | `gap`, `pad` — the code's numbers exactly |
| `border` + `p-*` | `H.stroke` defaults (INSIDE, in layout) + the code's padding: border-box, so `border p-3` = 13 from edge to content |
| `absolute` (arrow, badge) | `abs: true`, constraints pinned to its edge (`H.arrow` does it) |
| `whitespace-nowrap`, `shrink-0` | text `WIDTH_AND_HEIGHT`; the chip HUG |
| `ml-auto` | the text FILL, the pushed item after it |

- **Arrow** points at the trigger: `Side = Top` (box above) → bottom edge,
  pointing down. `H.arrow` draws it; with a bordered box pass `stroke` (the
  box's border token) so the arrow carries the border.
- A white box on a white set hides its arrows → `backdrop` = the file's
  lightest neutral (`slate-100`).
- **Optional part off by default** (`Show arrow = false`) while other
  properties show only through it → the variants look identical. Keep the
  code's default, and put 3–4 instances with it on (`Side = Top / Bottom /
  Left / Right`) in the board's header card (`{ instances, caption: "Show
  arrow on" }`).
- Extras keep their content from the source: clone the source's instance (an
  icon, a shortcut) rather than redraw it; keep its BOOLEAN as a new BOOLEAN.
- **Icons for new states** the source lacks (Warning, Loading): one
  `search_design_system` call for all of them (names from ours' icon imports:
  `TriangleAlert` → "alert triangle", `Loader2` → "loading"), then
  `figma.importComponentByKeyAsync(key)` in the build script. Name the pick on
  the board when the match is not exact ("Loader2 → loading-02, check").
- **Recolour a cloned or imported icon** with `H.tint(icon, 'green-500')` —
  not by painting a temporary rectangle to get a bound paint.
- **Change a cloned text** with `H.setText(t, chars)` (loads every font of a
  mixed label first; `loadFontAsync(t.fontName)` throws on `figma.mixed` and
  rolls back the whole script).
- Content types are drawn with real content (the designer's text, list rows,
  the photo cloned from the source), never placeholders.
- `description` on the set: "v2 of <type>: structure from <base label>
  <version>, look from <repo path | the designer>. Built by the ds-loop agent
  from <sourceName>."

Done when every variant exists, every property is defined and wired
(`missing` empty, or only layers a `figma.variants` row scopes), wrappers
don't clip, and the shadow is not clipped.

### 8. `draft` and `mapping` (same script), then read back

Per CONTRACT §3:
- `draft`: `base` = profile id; `baseVersion` = range; `resolvedVersion`;
  `builtFrom` = every URL (exact version) and `repo:<path>` read; `look` =
  `repo` | `designer` | `base` per the `Look:` line (step 5); `boardNodeId`
  once the board exists.
- `mapping.rows`: one per v2 layer (not the root) and per property, plus a
  `styling` row per layer whose look departs from the code; ids `r1…` in
  tree order then property order, kept on an update when the `figma` side is
  unchanged. Layer `path` from the variant root; a layer must exist in every
  variant (hide it with a BOOLEAN) unless the row has `figma.variants`.
  Property `name` without `#…`; `code.part` in the base's JSX spelling
  (`Tooltip.Popup`), `prop` with `on`.
- `states` (step 5a, CONTRACT §3a): `H.set(v2, 'states', { v: 1, codeFrom,
  rows, questions })` in the same script; ids `s1…` in list order, kept on
  an update when `state` is unchanged. No `verified` — the code run adds it.

Read back in the **next** call (read-only), together with step 11's checks:
`H.readback(v2Id)` must return `ok: true` and `states` a number (not `null`).

### 9. What's in the code (digest "Census")

The digest's census is the evidence; turn it into board lines per
[`code-census.md`](code-census.md) §4 (what, with count and one path → what it
means for the v2). Judge what the greps cannot: a `role="status"` count
includes non-toast live regions, `title=` hits are mostly truncated cells,
hover boxes are "check by eye". Practices: the repo's own UI guidelines (if any), the
WAI-ARIA APG pattern. One file needs a look (a wrapper, a hand-made copy) →
the raw census file lists every site; read at most one file, no new greps.

Done when every app that depends on `componentsPath` has a count and each
finding is "covered" or a board line.

### 9a. Update the existing one — only with `Result: update the existing one`

The designer chose **Result: Update existing** in the plugin
(`request.target: "existing"`, CONTRACT §4a): the code run will change ours
in place instead of writing `<Type>V2` next to it. The v2 in Figma is built
exactly as above and stays the spec; this step adds what callers need to know.

1. **The file** — ours from the digest ("Ours" path). No component of this
   type in the repo → stop before edits and request a fresh audit.
2. **Its API today** — one call, same ref as gather:

   ```bash
   node ~/Documents/GitHub/ds-loop/tools/api-surface.mjs surface --repo . --file <ours path> --ref origin/main
   ```

   Every export, its props (with destructured defaults and the types it
   extends), its ref.
3. **What the v2 changes in it** — walk the mapping against that list. Each
   export, prop, callback, ref or default the v2 renames, removes, retypes or
   adds is one item, named by the id the code run's check uses: `Export` or
   `Export.prop` (`TooltipContent.sideOffset`, `TooltipContent.ref`). Each is
   - **kept** — unchanged, added as optional, or kept by an adapter: our
     wrapper still takes `delayDuration` and passes it to the base as
     `delay`; the old export stays as an alias. Prefer this whenever the
     adapter is a line or two;
   - **breaking — needs your OK** — callers must change: a prop or export
     removed or renamed with no adapter, a callback with another signature, a
     ref to another element, a new required prop, a default the census shows
     callers rely on (`sideOffset` passed at 0 sites, so 4 → 8 moves all of
     them).
   A base swap (ours on Radix, the profile on Base UI) renames many props:
   each is its own item, most kept by an adapter.
4. **Call sites** per item, from the census: `raw/census-<type>-files.json`
   in the gather cache lists the files per export with counts — the count and
   up to three files per item; the digest's per-app totals for the whole
   component. Wrappers (digest `wrappers:`) count as call sites.
5. **Board** — the **Callers and API** card ([`plan-board.md`](plan-board.md)
   card 7): the file, the call sites, then one line per item. Breaking items
   are numbered `B1…`, each with your recommended answer (usually "keep it
   with an adapter"); the designer answers on the board or in chat. Never
   mark `kept` what no adapter keeps.

Done when every API difference has a line with its id, kept or breaking, and
its call-site count — or the board says there is nothing to update.

### 9b. Console adherence on the v2 — optional

An extra, read-only check by [Figma Console MCP](https://github.com/southleft/figma-console-mcp)
(the `figma-console` server), run once the v2 is built and read back (step 8).
**It never writes to Figma and never fixes the designer's draft**; its
findings go on the board for the designer to decide.

0. **The prompt's mark first** (`Integrations:`, [SKILL.md](SKILL.md)):
   - `Console off` → skip, **no Console call at all** (no `ToolSearch`
     either); the reply gets one line, "Console: off in the plugin". No card.
   - `Console on` (the designer wants the audits) → before the audit,
     `figma_get_status({ probe: true })` once. No bridge connected → **not
     silent**: the reply says so with the exact fix, "Plugins → Development →
     Figma Desktop Bridge; if several Claude sessions run, close and reopen
     it"; no card, go on to step 10 without the audit. Connected → 2.
   - no `Integrations:` line (an older plugin) → 1.
1. Console not there — no `figma_audit_adherence` in the tool list (or
   `ToolSearch "figma-console"` finds nothing), or the file from the prompt is
   not one it has open → **skip silently**: no board card, no reply line.
2. Otherwise one call, core tool (no toolset to switch on), with the v2's id,
   never "the selection":

   ```
   figma_audit_adherence({ nodeId: "<v2 id>", fileKey: "<fileKey from the prompt>", maxFindings: 40 })
   ```

   It returns `componentCoverage`, `tokenCoverage`, a 0–100 score, pass/fail
   and findings: values not bound to variables or styles, hand-drawn vectors,
   hand-built look-alikes of components the library has, instance style
   overrides.
3. Group the findings by kind and turn each group into one **Console findings**
   card line (see [`plan-board.md`](plan-board.md), card 8): what, how many,
   one layer hyperlinked, and your recommendation (bind it to `<variable>`,
   swap for the library component, or keep: the look comes from the code). A
   value the plan already decided (a `styling` row, a "Look" decision) is not
   repeated: it is marked "kept, see Decisions". Nothing found → no card.

Done when the card is in the board's content for step 10, or Console was
off, unreachable (said so) or absent. Not a `use_figma` call, not part of that budget.

### 10. The plan board — `H.board`

Content per [`plan-board.md`](plan-board.md): Header, **Decisions made —
change if you disagree** (each with a one-line why), What changed and why,
**States** (`H.statesCard(states)` — the record from step 8, not retyped),
Questions (few), What's in the code, **Callers and API** with `Result:
update the existing one` (step 9a), and **Console findings** when step 9b
found something. One `H.board(…)` call — in the build
script when the census is ready, else its own script. Then
`H.set(board, 'board', …)` and `H.patch(v2, 'draft', { boardNodeId })`.

### 11. Check — one read, one picture

One read-only call: `H.readback(v2Id)` (`ok`, and `states` not `null`), `H.cyrillic([v2, board])`, and — when
the code has a `max-w-*` — a temporary instance with a long text: return its
width (≤ max) and height (wrapped), then remove it. Then **one**
`get_screenshot` of the section region holding the v2 and the board,
`maxDimension` 800. Look for clipped text or shadow, an arrow on the wrong
side, a collapsed text, a variant not matching its name, board text out of
its card. Fix in one script and take one more picture of only that area.

Side-by-side for the person (source + v2): download both PNGs with
`curl -sf -L -o`, stitch with ffmpeg
(`ffmpeg -y -i a.png -i b.png -filter_complex "[0][1]scale2ref=oh*mdar:ih[a][b];[a][b]hstack" out.png`),
and give the path — do not open it yourself. `skill/test-run/` for test
runs, else `.scratch/ds-loop/<type-kebab>/`.

### 12. Reply

Short, in the designer's language: links to the v2 and the board
(`https://www.figma.com/design/<fileKey>/?node-id=<id with ->`); the table,
one line per row (`Content → Tooltip.Popup`); the decisions, one line each
with the why, "change if you disagree"; the states in one line (`12 states:
9 in Figma, 2 gaps → Q3–Q4, 3 keys n/a`); with `Result: update the
existing one`, one line for the file and its API (`tooltip.tsx · 214 call
sites · 9 kept, 2 breaking → B1–B2`); the Console line from step 9b when
there is one ("Console: off in the plugin", or the bridge fix); questions, numbered (the States card's
continue the board's numbers — `q3` shows as Q3 — then `B1…`); which caches were reused.

## New from the base (no source)

The prompt's `The designer's component: none — a new <type> from the base`
plus `Place it: page "…" (node …)[, inside section|frame "…" (node …)]`
(CONTRACT §5 "Prompt: plan, new from the base"). Same budget, same steps,
with these changes:

- **1.** Gather as usual — it needs only the type (no source node). No ours
  in the repo → the digest says so, the look is the shadcn file's.
- **2.** The one read: `H.get(figma.root, 'profile')`, the container
  (`Place it` node, else the page) with `H.ctx`-style rows of its children,
  an existing node there whose `draft.sourceNodeId` is `""` and `draft.type`
  is this type (→ update it in place), tokens per the digest. No
  `readCompact` of a source, no `request`, no references (the form has none).
- **5.** Structure and properties from the base only; the look from ours (else
  the base's); **no designer extras, no "keep my look"**, no `Look:` line — "What I want"
  still comes first. Variants: the base's design props (`Side`, `Type`, …),
  sparse as in step 5's rule, ≤ ~30. A component set when the base has
  variants, else one component. Texts are placeholders (step 5).
- **6.** `H.placeIn(container, { w: compW + 80 + boardW, h })` instead of
  `H.place`; `ok:false` → ask.
- **7.** Name it `<Type>` (the type, capital first letter — `Toast`, not
  `Toast · v2`); the board is `<Type> plan`. `description`: "<type>: structure
  from <base label> <version>, look from <repo path | the base>. Built new by
  the ds-loop agent."
- **8.** On the component: `type` = `{ v: 1, type: "<Type>", how: "picked" }`
  (§2); `draft` with `sourceNodeId: ""`, `sourceName: ""`, `look: "repo"` or
  `"base"`; mapping rows have no `source: extension` (nothing of the
  designer's); `states` as usual (no `figma` source rows from a designer's
  component — the v2's own `State` values still count). Board data:
  `board.sourceNodeId: ""`. `H.readback` knows this
  form (empty source, `<Type>` name, `type` record required).
- **10.** Board heading "What was built and why" instead of "What changed";
  no "designer's variants" lines.
- **11.** One screenshot of the component and the board; no side-by-side
  stitch (there is no source).
- **12.** Reply: links to `<Type>` and its board.

## Base lacks the component

The sources (shadcn registry index, the package's file list) have nothing
for `type`. Build nothing, write no plugin data. Reply with what you checked
(URLs), the nearest thing the base has (Popover for a hover card), and ask:
build from that, or from a named reference library (React Aria, Radix, Base
UI, Ark UI) whose source you then read the same way.

## Base is `other`

`baseLabel` holds what the person typed. Use the prompt's source URLs if any;
else find the package (`https://data.jsdelivr.com/v1/packages/npm/<name>`)
and read its `.d.ts`. Nothing found → ask for the package name or a link.
Build only from sources you have read, never from memory of a library.
