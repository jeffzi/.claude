---
name: upgrade-ts
description: Upgrades all TypeScript dependencies with npm and the mise tools, normalizes package.json ranges, then runs tsc, oxlint/oxfmt, and vitest.
allowed-tools: >
  Read, Grep, Edit, Bash(npm update:*),
  Bash(npm outdated:*), Bash(npm install:*),
  Bash(npm list:*), Bash(npx tsc:*),
  Bash(npx oxlint:*), Bash(npx oxfmt:*), Bash(npx vitest:*),
  Bash(mise lock:*), Bash(mise install:*), Bash(mise exec -- task check:*),
  Bash(mise exec -- task lock-tools:*)
model: sonnet
effort: medium
---

# Upgrade All TypeScript Dependencies

Upgrade all project dependencies while keeping package.json version ranges current.

**Prerequisites:** an npm project (not pnpm/yarn/bun) with oxlint, oxfmt, and vitest as
devDependencies. On a different package manager or toolchain, say so and stop.

## Context

- Outdated packages: !`npm outdated --long 2>/dev/null; true`

## Task Tracking

**Create task list at start** using TaskCreate for progress tracking:

| Task subject                    | activeForm (spinner text)    |
| ------------------------------- | ---------------------------- |
| Upgrade lock file               | Upgrading dependencies       |
| Update package.json constraints | Updating version constraints |
| Run type checks                 | Running type checks          |
| Run lint and format checks      | Running lint checks          |
| Run tests                       | Running tests                |
| Upgrade mise tools              | Upgrading mise tools         |

If a conditional step is skipped (e.g., no changes needed), mark its task completed immediately.

## Pinning Strategy

- **Caret** (`^MAJOR.MINOR.0`) — default for all dependencies. Lower bound is the installed
  major.minor with patch set to 0 (e.g., installed 2.4.4 → `^2.4.0`). This avoids noise from patch
  bumps while documenting the minimum minor version required. For 0.x, same rule applies: installed
  0.5.3 → `^0.5.0`.
- **Exact** (no prefix, `X.Y.Z`) — only for tools that must match exact versions across config files
  (e.g., a tool whose exact version another config file must reference).
- **Floor** (`>=X.Y.Z`) — for peerDependencies only. No upper bound, since peer deps should be
  permissive and let the consumer choose the version.

## Steps

1. Run `npm update` to upgrade all packages within existing `^` ranges (updates lock file only, does
   not modify package.json)

2. Run `npm outdated` to check for packages where the latest version falls outside the current range
   (typically major version bumps, or minor bumps for 0.x packages)

3. For packages shown as outdated: update the version range in package.json using caret with patch
   dropped — `^MAJOR.MINOR.0` (e.g., latest is 3.2.1 → `^3.2.0`). Skip exact pins — those are for
   tools shared across config files. If no packages are outdated, skip to step 5.

4. Run `npm install` to regenerate the lock file with the updated constraints

5. Find all dependencies explicitly mentioned in package.json. Use `npm list --depth=0` to show the
   packages that are now installed. Update caret ranges to `^MAJOR.MINOR.0` based on the installed
   version. This covers two cases: raising the minor floor (e.g., `^2.0.0` with 2.4.4 installed →
   `^2.4.0`) and normalizing stale patch pins (e.g., `^2.4.4` → `^2.4.0`). Leave ranges alone when
   they already match the `^MAJOR.MINOR.0` pattern and the minor hasn't changed. Skip exact pins and
   `overrides`: an override's patch is the fixed version of an advisory. If no changes needed, skip
   to step 7.

6. Run `npm install` again to ensure the updated constraints work (skip if no changes were made)

7. Run `npx tsc --noEmit` to verify type checking passes. Fix any type errors introduced by upgraded
   packages.

8. Run `npx oxlint --fix` and `npx oxfmt`, then fix any remaining issues (run again if files were
   modified by auto-fixes)

9. Run `npx vitest run` to verify all tests still pass (if test files exist)

10. If `mise.toml` exists, run `mise exec -- task lock-tools -- --bump`, then `mise install
    --locked`, then `mise exec -- task check ONLY=mise-lock`. When `Taskfile.yml` has no
    `lock-tools` task, replace only the first command with `mise lock --bump --minimum-release-age
    3d --platform macos-arm64,linux-x64,windows-x64`. A gap means a tool release lacks an asset for
    a platform: report it. Without `mise.toml`, skip this step.

## Important Notes

- DO NOT upgrade to pre-release or alpha versions. Upgrade only to stable versions.
- For major version bumps, check the library's migration guide before accepting the upgrade
- If type errors arise from upgraded `@types` packages, ensure the `@types` version aligns with the
  corresponding library version
- Preserve `"//"` keys and existing key ordering in package.json

## Files Included in Context

@package.json
