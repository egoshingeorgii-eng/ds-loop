# Storybook MCP for Passport and Code

## Detect the integration

1. Select the product's Storybook workspace and config directory from the
   project notes or repo discovery. Read its `.storybook/main.*` (or the
   project's configured directory). Check the effective `addons` list for
   `@storybook/addon-mcp` and `@storybook/addon-vitest`, following shared
   config and string or `{ name, options }` entries. A dependency in
   `package.json` alone does not enable an addon.
2. If `@storybook/addon-mcp` is enabled, connect to the matching Storybook
   through the agent's configured MCP server or an available HTTP MCP client.
   Confirm it serves the product workspace and checkout under review. Use
   the project's host, port and `options.endpoint` when set. The default
   endpoint is `http://localhost:6006/mcp`. Confirm the MCP connection with
   `tools/list` (or the client's equivalent). An HTTP page at that URL alone
   does not confirm that the agent can call tools. Code can start a server
   under [the MCP exception in step 6](code.md#6-screenshots--figma-and-storybook-side-by-side).
   Passport uses an existing server that can be tied to its audited SHA and
   scope. [Storybook MCP server](https://storybook.js.org/docs/ai/reference/mcp-server/)
3. Check for a generated components manifest using the offered `docs-list`
   and `docs-show` tools or the manifest debugger linked from the MCP page.
   A 404 at `/manifests/components.json` is inconclusive with on-demand docgen.
   Verify `test-run` is offered in addition to checking the Vitest addon in
   config. Check for both story graph tools, which depend on builder support.
   Use each available tool. If a capability is missing or a tool call fails,
   report why and use the fallback for that step.
   [Components manifests](https://storybook.js.org/docs/ai/reference/manifests)

Include one status line in the run's report, in the report language. For
Russian use `Storybook MCP: есть` for a working connection and
`Storybook MCP: нет (<причина>)` when the addon or connection is unavailable
for this run. On a working connection, add any limits on the same line,
such as `Storybook MCP: есть (нет Vitest, test-run недоступен)`. If the addon
is absent, include `npx storybook add @storybook/addon-mcp` as a command the
designer can run in the Storybook workspace. Use the existing setup. Leave
addon installation, config changes and MCP registration to the designer.

## Find and check stories

- Call `docs-list` for component IDs, `docs-show` for the matching ID's API
  and examples, and `stories-find-by-component` with the verified component
  source path(s) for stories that render it. Check imports and exports
  against the product source, especially for aliases, wrappers and composed
  Storybooks. Use `git grep` for story discovery when the applicable lookup
  tools are unavailable or leave coverage unresolved.
- In Code, call `stories-changed` after editing and before committing. Use
  its affected stories together with explicitly found, edited and new target
  stories. If the tool is unavailable, scope the check from the changed files
  and known stories. After a Figma sync, Passport verifies the target stories
  at the audited SHA.
- Run `test-run` for the relevant stories using the server's tool schema.
  If this tool is unavailable and `@storybook/addon-vitest` is configured,
  run the same stories from the terminal in the Storybook workspace. Prefer
  the project's Storybook test command with its filters. Otherwise use the
  installed `vitest run --project=storybook <story-file> ...` through the
  project's package manager, with the configured project name if it differs.
  Limit the run to the relevant story files and use `--testNamePattern` when
  only specific stories in a file are in scope. Use run mode and verify that
  the selected stories actually ran and passed. [Storybook Vitest addon](https://storybook.js.org/docs/writing-tests/integrations/vitest-addon)
- Include configured accessibility checks with either runner. Check
  `@storybook/addon-a11y` and the effective `parameters.a11y.test` for the
  story when reporting what ran. Record per-story results, accessibility
  findings or the reason checks were skipped, and any tool errors.
  [Storybook accessibility tests](https://storybook.js.org/docs/writing-tests/accessibility-testing/)
- For `ok` in a §3a Storybook cell, require a passing result for the story that
  exercises that row. A keyboard row needs a story that exercises that
  interaction. Record the story ID, block and method in `ref`, using
  `mcp test-run` or `vitest cli`. List source-only evidence separately, with
  the story and row, and omit the unchecked runtime cell. A static build or
  a screenshot is separate evidence.
- If neither MCP `test-run` nor `@storybook/addon-vitest` is available, omit
  the Storybook cells. Missing tooling leaves them unchecked. Say in the
  report that `states.verified` is unavailable in this project because no
  story test runner is configured or reachable. Give the setup commands for
  the Storybook workspace. Use `npx storybook add @storybook/addon-vitest`
  for CLI testing and, if MCP is absent, `npx storybook add @storybook/addon-mcp`
  for MCP access once Vitest is configured. If MCP is already installed, name
  the connection problem and how to reconnect. The designer runs the setup.
- The static `storybook build --test` in
  [Code step 6](code.md#6-screenshots--figma-and-storybook-side-by-side) is the
  fallback build check and the input for screenshots with or without MCP.
