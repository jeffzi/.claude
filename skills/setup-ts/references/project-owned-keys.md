# Project-Owned Keys

Keys the template ships with a default value but the project may freely override. Exclude from every
reconcile bucket — read them (so they aren't miscounted as removals) but keep their value as-is.
Never surface as drift.

| File                             | Owned keys                                                                                                                                                       |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.oxlintrc.json`                 | `overrides` (entries and extra rules), `ignorePatterns`                                                                                                          |
| `.markdownlint-cli2.jsonc`       | `ignores` (project may add entries)                                                                                                                              |
| `fallow.json` → `.fallowrc.json` | `entry`, `boundaries`, project-added entries of `ignoreDependencies`, `duplicates.ignore` and the `health.thresholdOverrides` `files` globs                      |
| `cspell.json`                    | `words` (project-added entries; the template's own words are adds), `ignoreRegExpList`                                                                           |
| `tsconfig.build.json`            | `outDir`, `rootDir`, `include`                                                                                                                                   |
| `tsconfig.json`                  | `paths`, `customConditions`, project-added `include` entries                                                                                                     |
| `vitest.config.ts`               | `coverage.thresholds` values, project-added `coverage.include` globs, `ssr`                                                                                      |
| `lefthook.yml`                   | none (project-added commands surface as removal candidates)                                                                                                      |
| `mise.toml`                      | `[tools]` version ranges, and project-added tools                                                                                                                |
| `Taskfile.yml`                   | project-added tasks and vars                                                                                                                                     |
| `AGENTS.md`                      | Every section except `## Commands`, `## Tools (mise)`, `## Linter and type-checker configuration`, `## Module layout`, `## Doc comments`, `## Spelling (cspell)` |
| `package.json`                   | Every top-level key except `scripts` and `devDependencies`                                                                                                       |
| `.github/workflows/*.yml`        | project-added jobs                                                                                                                                               |

`.oxlintrc.json` `overrides` is owned at the entry level, not the rule level: a project may add
entries, add globs, and add rules, but every rule the template sets inside an override entry is a
house rule and must be present in the project entry that matches the same glob (e.g. the tests
entry's relaxed `"max-lines"` cap and `"max-lines-per-function": "off"` — the top-level size rules
depend on them). Reconcile those rule keys with the same add/conflict logic as `rules`; treat only
project-added rules as owned.

Within `devDependencies`, version ranges are project-owned — only the key set is reconciled
(presence/absence); version bumps are `/upgrade-ts`'s job.

A project-added entry of a list (a glob, a dependency name, an `include` path) is owned; every entry
the template ships in that list is a house rule and an _add_ when missing. A workspace project adds
its `packages/*` paths this way without each `update` surfacing them as conflicts.

Everything else is a house rule — in particular the template's `tsconfig.json` `include` entries and
`noEmit`, which carry the tests-are-type-checked rule: `tsconfig.json` is the check/editor config
covering `src`, `tests`, `scripts` and `vitest.config.ts`, `tsconfig.build.json` is the emit config
covering `src` only.
