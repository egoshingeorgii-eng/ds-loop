# Test fixtures

Saved responses of public URLs, replayed by `../fixtureFetch.ts` so `npm test`
needs no network. Re-record with `node scripts/record-fixtures.ts`.

| Files | Source | License |
| --- | --- | --- |
| `ui.shadcn.com_r_styles_*` | shadcn/ui registry | MIT |
| `*@base-ui_react*` | `@base-ui/react` type definitions (jsDelivr) | MIT |
| `*@radix-ui_*`, `*radix-ui*` | Radix Primitives type definitions | MIT |
| `*react-aria*`, `*react-stately*`, `*@react-types_*` | React Aria type definitions | Apache-2.0 |
| `*@mui_*` | MUI type definitions | MIT |
| `*sonner*` | `sonner` type definitions | MIT |
| `data.jsdelivr.com_*` | jsDelivr version lookups | — |
| `ui-package.json` | **Synthetic**: a made-up component library's `package.json` | — |

Everything product-like in the tests (`../sampleDs.ts`, `../layoutFixtures.ts`,
`ui-package.json`) is a synthetic example, not taken from any real product.
