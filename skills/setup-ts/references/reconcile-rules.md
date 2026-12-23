# Per-file reconcile rules (`update` mode)

How each config file is compared and merged during `update`. Apply after the leaf-path staging rules
in SKILL.md, using the same _add_ / _conflict_ / _removal candidate_ / project-owned classification.
Apply the chosen edits with `Edit`/`Write`, preserving comments and key order.

- `package.json` scope rules live in project-owned-keys.md; within `scripts`, reconcile both keys
  and values (same leaf-path rules as config files). Within `devDependencies`, reconcile only the
  key set — version ranges belong to `/upgrade-ts`. The template ships no `scripts`, so every
  project script is a _removal candidate_ (`Taskfile.yml` holds the commands).
- `.oxlintrc.json` `overrides` reconciles at the entry level: template rules inside an entry are
  house rules and must be present in the project entry matching the same glob; project-added
  entries, globs, and rules are owned (see project-owned-keys.md).
- `lefthook.yml` reconciles at the command level: a template command absent in the project is an
  _add_; one whose `run` (or other key) differs is a _conflict_; a project command or hook absent
  from the template is a _removal candidate_, so a retired one surfaces (the user keeps their own by
  declining).
- `Taskfile.yml` reconciles at the task level: a template task absent in the project is an _add_;
  one that differs is a _conflict_; project-added tasks and vars are owned.
- `mise.toml`: `min_version` reconciles as a leaf; a template tool absent in the project is an
  _add_; tool ranges and project-added tools are owned. `mise.lock` is never reconciled.
- `AGENTS.md` reconciles at the section level, not by leaf path: reconcile only the house sections
  `## Commands`, `## Tools (mise)`, `## Linter and type-checker configuration`, `## Module layout`,
  `## Doc comments`, and `## Spelling (cspell)` against the template; leave every other section
  untouched and never surface it as drift (see project-owned-keys.md).
  - Before a house section takes the template's text, move every line of the project's version that
    names something of the project's own (a path, a command, a package, a check, an entry file) into
    the project-owned section that owns its topic, creating it if absent.
  - `## Project layout` owns the layout facts; create it right after `## Module layout`.
  - Rules the template's version now hands to a skill are dropped, not moved.
  - "Apply all" accepts the template's rules; it never deletes the project's facts, so the move
    needs no question of its own.
- The `.github/workflows/*.yml` files reconcile at the job level: a template job absent in the
  project is an _add_; a template job that differs is one _conflict_ whose resolution is replace or
  keep the whole job (list its steps missing from the template, so the user can re-add their own);
  project-added jobs are kept without surfacing as drift. `.github/dependabot.yml` uses the leaf
  rules.
- `lefthook.yml`, `Taskfile.yml`, `package.json` `scripts`, `mise.toml` and `.npmrc` work together:
  offer them as one decision, since accepting some and not others leaves hooks calling commands that
  no longer exist.
- `.editorconfig` and the `scripts/` and `tests/` templates have no keys to merge — if one differs,
  offer replace-or-keep.
- Retired templates: when the project still holds one of these files, stage its deletion as a
  _removal candidate_ in the same decision as `Taskfile.yml`, since the old tasks call it.

  | Retired file                      | Replaced by                     |
  | --------------------------------- | ------------------------------- |
  | `scripts/check-coverage-fresh.ts` | `scripts/vitest-coverage.ts`    |
  | `tests/coverage-fresh.test.ts`    | `tests/vitest-coverage.test.ts` |

- `.gitignore`, `.gitattributes` and `.npmrc` are line-based and additive: ensure the template's
  lines exist, and keep project-added lines without surfacing them as drift.
- `LICENSE` and the per-developer bootstrap files (`AGENTS.local.md`, `.mcp.json`) are project-owned
  once present — never reconciled.
