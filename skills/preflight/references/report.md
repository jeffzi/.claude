# Summary Report — Status Vocabulary and Template

## The end of the report is what the user reads

The user reads this in a terminal, from the bottom up. What they still have to act on is the last
thing printed, complete, with nothing after it but the question.

- **Section order is fixed**, whatever the session's output style says about leading with questions,
  ranking by consequence, or length. This template is the format the user asked for by running
  preflight. Brevity is spent on the sections above Open Items, never on Open Items.
- **One row per open item, all of them.** Twenty items are twenty rows. Never "and 6 more", never a
  sentence, a list of paths, or a link to a file standing in for rows, and never two items in one
  row.
- **Open items appear once, in Open Items.** No preview at the top, no second table elsewhere, no
  item mentioned only in prose.
- **Count before sending:** N in the status line = rows in Open Items = open items in your ledger. A
  mismatch means a row is missing: add it.

## Report status

- ✅ "All systems go! Cleared for commit." — exit gate ran and passed, nothing fixed, no open items.
  Never claim this unless step 7 actually ran and passed.
- 🔧 "Fixed [N] issues. Ready for takeoff!" — exit gate passed, fixes applied, no open items
- ⚠️ "[N] issues need attention before departure." — exit gate passed, open items remain
- 🚫 **BLOCKED** — entry gate red; no review performed
- 🔄 **REVERTED** — fixes failed a gate; the user chose full restore, tree is back to its entry-gate
  state
- 🚫 **HANDED OFF** — a gate is red and the user chose to keep the fixes in the tree; the report
  carries the snapshot path and the one-paste restore command
- 🚫 **GROUNDED** — exit gate red; preflight's fixes remain in the tree

A 🚫 or 🔄 status puts its failing output, changed files and restore command directly above its
status line.

## Template

**Omit empty sections.** Keep this order.

```markdown
# ✈️ Preflight Summary

## Files Checked

- [counts per bucket, with data/asset files listed as `skipped (data/asset)`]

## Review Agents

| Agent | Found | Fixed | Left open |
| ----- | ----- | ----- | --------- |

(one row per lens dispatched in step 3 — vet-code, vet-test, vet-test-merit, vet-doc, vet-comments,
bug-scanner, distill-scanner, vet-codebase, vet-test-suite — including lenses that returned "No
findings."; a lens dispatched in several batches gets one row summing all its batches; plus a
`claim-reviewer` row when adjudication or fix verification ran, mapped as Found = claims sent,
Fixed = `Verified`, Left open = claims whose item is still open)

## Issues Fixed

Rows ordered by impact rank, worst first.

| Issue | Location | Impact | Agent |
| ----- | -------- | ------ | ----- |

(step 6's fixes included, marked `settled` in the Agent cell when the change alters behavior)

## Dropped

- `[file:line]` — [the finding], false because [the evidence]

(one line per leftover step 6 found false)

## Gates

| Gate       | Checkers | Tests | Result |
| ---------- | -------- | ----- | ------ |
| Entry      | [cmd]    | [cmd] | ✅/🔴  |
| Fix        | …        | …     | …      |
| Corrective | …        | …     | …      |
| Settle     | …        | …     | …      |
| Exit       | [cmd]    | [cmd] | ✅/🔴  |

(one row per gate actually run, named after its capture files — `gate-entry-*`, `gate-fix-*`,
`gate-corrective-*`, `gate-settle-*`, `gate-exit-*`; a gate that went red and self-recovered records
`🔴→✅ (formatter re-run)`, `🔴→✅ (lint repair)` or `🔴→✅ (gate repair)`, never a plain ✅; note
here if a half was absent — "no test suite: gates ran checkers only")

## Status

[emoji and status text]

## Open Items

| # | Issue | Location | Impact | Fix | Why it needs you |
| - | ----- | -------- | ------ | --- | ---------------- |

(every item step 6 left open, worst impact first. "Why it needs you" names what relies on today's
behavior with its `file:line`, the plan or fact the fix needs, or "could not verify: [what is
missing]")

Apply all [N]?
```

The question is the last line of the report. When some rows have no fix to apply — unverified, or
waiting on a fact from the user — it names the rows it covers: `Apply 1–4 and 6?`. No open items →
no Open Items section and no question; the status line is last.

## Mistakes

- ❌ Opening with the open items "so the user sees them first" → they read the end; a list at the
  top is a scroll away
- ❌ "Six possibly redundant checks were left in place" → six rows
- ❌ Ending on the status line, a snapshot path or the file list while items are open → Open Items
  and its question are last
