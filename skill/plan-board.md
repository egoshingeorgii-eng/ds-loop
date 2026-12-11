# The plan board

A frame next to the v2, named `<sourceName> · v2 plan`, for the designer to
read and answer. English, short lines, no node ids, no "test" wording. When a
line points at a node (the source, the v2, a reference), make the phrase a
hyperlink to it (`setRangeHyperlink(start, end, { type: 'NODE', value: id })`)
instead of naming it by id.

## Content — six cards, in this order (seven with `Result: update the existing one`, one more with Console findings)

1. **Header** — title `<sourceName> · v2 — plan`; one line: "Structure:
   <base label> <version> · Look: <repo component path | your component> ·
   Built <date>"; one line quoting "What I want" (or "No request text").
   When an optional part is off by default and other properties show only
   through it (arrow), a row of instances with it on (SKILL step 7).
2. **Decisions made — change if you disagree** — the choices you settled
   yourself, one line each: "**decision** — why (APG / repo / reference)".
   E.g. "**Density = Compact kept as a popover** — it holds a button, so it
   must take focus (APG)"; "**Header = None drawn as its own variant** — the
   title is optional in the base (`Popover.Title`)". This card
   comes first because it is what the designer reacts to.
3. **What changed and why** — one line per change from the source to the v2,
   grouped: *Structure* (layers / properties renamed or re-expressed,
   `Placement = Beside` → `Side = Right, Align = Start`, 18 variants merged
   into `Header` × `Side` / `Align`), *Look* (each value that differs from the
   source, with where it came from), *Kept and marked* (extensions, content
   types and styling rows). Nothing is left out, so there is no "left out"
   group. Each line: "**what** — why".
4. **States** — `H.statesCard(states)` draws it from the `states` record
   (CONTRACT §3a, `plan.md` step 5a); never retyped by hand. One muted line
   says what the Code column describes (the current component's path, or
   "checked on commit X" after a code run), then a table **State · Figma ·
   Code · Storybook** grouped *States* / *Content* / *Keyboard*: each state
   with its source (`hover · repo`), the Figma cell as the property value or
   layer that draws it (`State = Hover`), `n/a` for keys, **gap** with its
   question number; then the card's own questions (`Q3 …`) — gaps the
   product's conventions could not settle. Their ids continue the numbering of
   card 5's questions (two there → the first here is `q3`), and the card
   labels each by the number in its id, so no two questions share a number.
   The code run refreshes only this
   card (`H.board({ node, keep: true, cards: [H.statesCard(states)] })`).
5. **Questions** — only genuine forks: product meaning, or the designer's
   inputs contradicting each other. Numbered, each answerable in one word or
   a choice, your recommended answer after the arrow ("1. 'Keep my spacing'
   says 12 px, the moodboard reference looks like 16: 12 or 16? → 16"). None →
   "No open questions."
6. **What's in the code** — from `code-census.md`: one line with usage counts
   per app; the base the component is on today; overrides and hand-made ones
   that matter, each with what it means for the v2. Practices checked:
   the repo's own UI guidelines (if it has any), WAI-ARIA APG (name the APG rule you relied on, e.g.
   "tooltip: no focusable content; opens on hover and focus; Esc closes").
7. **Callers and API** — only when the prompt says `Result: update the
   existing one` (`plan.md` step 9a). One line: "Changes
   `<ours path>` in place · <N> call sites in <apps>". Then one line per API
   item: "**`<id>`** — kept · <how> · <n> sites" (`**TooltipContent.delayDuration**
   — kept · adapter to the base's \`delay\` · 41 sites`) or "**B<n> ·
   `<id>`** — breaking, needs your OK · <what callers must change> · <n>
   sites (<one file>) → <recommended answer>". Nothing changes for callers →
   "The API stays as it is: callers need no change."
8. **Console findings** — only when Figma Console MCP is connected and its
   read-only audit of the v2 found something (`plan.md` step 9b); otherwise no
   card. One line: "Console audit of the v2: score <n>/100 · <pass|fail> ·
   <N> findings". Then one line per group: "**C<n> · <kind>** — <count>, e.g.
   [<layer>](#node-id) · <what is off> → <recommended answer>" (kinds: *value
   not bound to a variable*, *hand-built look-alike of <library component>*,
   *hand-drawn vector*, *instance override*). The designer answers per line:
   fix in Figma, or keep. Nothing here is changed by the agent.

## Layout — `H.board` draws it

`H.board({ name, node, parent, x, y, cards })` (plan.md "Helpers") builds
this layout; pass content only:

- board: vertical, width 960, padding 32, gap 24, white, radius 16, no clip;
- card: vertical, FILL, padding 24, gap 12, radius 12, 1 px border
  (e.g. `slate-200`), white; title in the file's semibold style
  (first card `lg`, others `base`), lines in the regular 14 style, FILL,
  wrapping;
- line strings: `**bold**` → a range in the bold text style (both ranges
  keep a style, so readback passes), `[label](#node-id)` → node hyperlink,
  a leading `~` → secondary colour; `{ row: [label, text] }` → label left,
  text right; `{ cols: [...], widths, head }` → a table row, fixed cells and
  the last one FILL (the States card); `{ instances, caption }` → a row of
  instances (the header's "Show arrow on" examples);
- colours `slate-700` body, `slate-900` titles, `slate-500` secondary;
  styles default to `Text/…` — another file passes `styles` / `colors`
  from its token cache.

## Update in place

The board is found by `draft.boardNodeId` (or by `board.draftNodeId`). On a
rebuild, keep the frame and its id, replace its children, update `board`.
To refresh one card (the code run's States card), `keep: true`: the card with
that title is refilled in place, the others stay.
