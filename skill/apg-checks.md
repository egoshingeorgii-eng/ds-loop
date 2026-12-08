# Behaviour checks — WAI-ARIA APG per component type

The gold standard for behaviour is the WAI-ARIA Authoring Practices Guide
(APG). Open the pattern page for the type (`https://www.w3.org/WAI/ARIA/apg/patterns/<slug>/`)
and check each line below against **what the built story does**, not against
what the base promises. A line is one of:

- **base** — the base part does it; say which part/prop (`Tooltip.Popup` gets
  `role="tooltip"`), seen in the rendered DOM or the base's `.d.ts` / docs;
- **ours** — our code does it (a default we set, an extension we wrote);
- **gap** — nobody does it → fix it in our code, or a report line if fixing it
  changes the design.

Check the rendered DOM in the static build (Code step 6): roles, `aria-*`
links between trigger and popup, `tabindex`. Keyboard: tab to the trigger and
press the keys in a short Playwright script, or read the base's keyboard docs
when a script is not worth it — say which you did.

| Type | APG pattern (slug) | Check |
| --- | --- | --- |
| Tooltip | `tooltip` | Popup `role="tooltip"`; trigger points at it (`aria-describedby`, or the tooltip is its accessible name when the trigger has no text); opens on hover **and** keyboard focus; `Esc` closes without moving focus; nothing focusable inside; stays open while the pointer moves onto it (WCAG 1.4.13 hoverable, dismissible, persistent); open delay and a short close delay (state the numbers); touch: does not depend on hover alone for essential info |
| Toggletip / popover | `disclosure` (button + panel) or `dialog-modal` (non-modal) | opens on click/`Enter`/`Space`, not hover; `aria-expanded` on the trigger; focus goes into the panel when it holds controls; `Esc` closes and returns focus to the trigger; click outside closes |
| Hover card | (no APG pattern) | treat as a tooltip for opening and as a popover when it holds links: reachable by keyboard focus, `Esc` closes |
| Dialog | `dialog-modal` | `role="dialog"` + `aria-modal`, labelled by its title; focus moves in on open and is trapped; `Esc` closes; focus returns to the opener |
| Menu / dropdown menu | `menu-button`, `menubar` | trigger `aria-haspopup="menu"` + `aria-expanded`; arrows move, `Home`/`End`, type-ahead; `Enter`/`Space` activates; `Esc` closes and returns focus; submenus open on `→` |
| Select (single, no search) | `listbox` (collapsible, via `combobox` "select-only") | trigger `role="combobox"` or button with `aria-haspopup="listbox"`; arrows move the active option; type-ahead; `Enter` selects and closes; `Esc` closes without change; selected option `aria-selected` |
| Combobox | `combobox` | input `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant` while moving; arrows open/move; `Esc` clears or closes; typed text filters |
| Tabs | `tabs` | `tablist` / `tab` / `tabpanel`, `aria-selected`, `aria-controls`; arrows move between tabs, roving `tabindex`; `Home`/`End`; automatic vs manual activation (state which) |
| Checkbox | `checkbox` | native input or `role="checkbox"`, `aria-checked` incl. `mixed`; `Space` toggles; label clickable |
| Switch | `switch` | `role="switch"`, `aria-checked`; `Space` (and `Enter`) toggles; label says what is on |
| Radio group | `radio` | `radiogroup` labelled; arrows move **and** select; one tab stop |
| Accordion | `accordion` | header buttons with `aria-expanded` + `aria-controls`; `Enter`/`Space` toggles; optional arrows between headers |
| Button | `button` | native `<button>` (or `role="button"` + `Enter`/`Space`); toggle buttons `aria-pressed`; icon-only buttons have a name |

Every type: visible focus ring (the repo's shared focus style, e.g.
`focus-visible:ring-[3px] focus-visible:ring-ring/50`), disabled state not
focusable or `aria-disabled` with a reason, contrast of text ≥ 4.5:1 on its
fill (check the v2's colours).

A type not in the table: find its APG page on
`https://www.w3.org/WAI/ARIA/apg/patterns/`; none → say "no APG pattern" and
check against the strongest library that has one (React Aria, Radix, Base UI,
Ark UI), naming it.

## Report format

One line per check, grouped by result:

```
APG tooltip — base: role=tooltip on Popup; opens on focus (Trigger); Esc closes (Root).
              ours: open delay <n> ms, close <n> ms (TooltipV2 defaults; the old Tooltip's were <n>).
              gap: none.
```
