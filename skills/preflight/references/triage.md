# Triage — Queues, Ranking, and Adjudication

Step 4's triage contract. One orchestrator pass over every lens's output; filtering happens here and
only here — reviewers report everything. A finding that leaves the fix queue goes to the **settle
queue**, which step 6 investigates; nothing goes from here straight to the user.

## Queues

- Collect all `### Finding N` blocks from every lens. They share one format and one verdict enum —
  Verdict is confidence (`false-positive` / `suspected` / `unconfirmed` / `confirmed`), Impact is
  the consequence tag — so they share one queue.
- Every batch of a lens numbers its findings from 1, so `Finding 3` is ambiguous across batches. Key
  each finding by lens, batch, and number from collection onward — adjudication, fix dispatch, and
  the report all refer to it by that key.
- Keep a per-agent tally (found / fixed / left open) as you go; the report's Review Agents table is
  built from it.
- Discard `false-positive` findings (list below).
- **Confirmed deletions are adjudicated.** Before the partition, a `confirmed` finding whose fix
  deletes a test, a parametrized row or an assertion becomes `unconfirmed`. A reviewer's "nothing
  the project owns" is a claim, and a wrong one deletes the only test of a branch. Fixes that
  rename, restructure or strengthen a test keep their verdict.
- **One finding per violation.** Before the partition: `vet-test` and `vet-test-merit` both see a
  row that repeats a sibling's path. Two findings with the same location and the same fix become
  one, keeping the higher verdict and Impact.
- Partition: `confirmed` → fix queue; `suspected` → settle queue; `unconfirmed` → adjudication.
- **Behavior changes are not step 4's to fix, at any verdict.** A finding whose fix text alters a
  string a user sees, a public signature, a return value, an exit code, or the set of exceptions
  that escape — or whose edit targets include both a code file and a test file — leaves the fix
  queue for the settle queue, marked `behavior change`. A `code-mender` cannot check what relies on
  the behavior; step 6 does, and fixes it when nothing does. `bug-scanner` findings are exempt: a
  bug fix changes behavior by definition, and the mender receives them as `Behavior: may-change`.

**False positives (`false-positive`, discard):**

- Pre-existing issues outside the diff (when scope is `changed`)
- Linter/typechecker would catch (unused imports, missing type hints, style violations) — the gates
  already enforce these
- General quality without CLAUDE.md backing
- Silenced by ignore comments
- Stylistic prose preferences without `write-doc` rule backing

## Impact ranking

Rank each finding's Impact tag by its position in the emitting lens's enum — rank 1 is worst. The
enums are reproduced here so no agent definition needs consulting:

| Lens                                       | Rank 1         | Rank 2       | Rank 3     | Rank 4      |
| ------------------------------------------ | -------------- | ------------ | ---------- | ----------- |
| vet-code / vet-codebase / distill-scanner  | silent-failure | type-safety  | structure  | clarity     |
| vet-test / vet-test-merit / vet-test-suite | coverage       | fragility    | cost       | clarity     |
| vet-doc                                    | misinformation | access       | navigation | polish      |
| vet-comments                               | misdirection   | coverage     | noise      | structure   |
| bug-scanner                                | corruption     | wrong-result | crash      | degradation |

An `unconfirmed` or `confirmed` finding with no Impact line is treated as rank 1 — never demoted for
missing metadata. Ranks drive the mender Severity line (rank 1–2 → high, rank 3–4 → medium) and the
report order.

## Adjudicating unconfirmed findings

`unconfirmed` means "named the rule, could not confirm the violation", and it is often a one-read
question. When `unconfirmed` findings exist from any lens, dispatch one **Agent** call,
`subagent_type: claim-reviewer` (do NOT set model — the agent defines its own), carrying one claim
per `unconfirmed` finding:

```text
Claim N: [issue from the finding] exists at [file:line]
Location: [file:line]
```

Every `unconfirmed` finding is adjudicated — no carve-out by lens or rule type. The reviewer
re-derives evidence from the files, unrestricted by the step 1 target list. Route each verdict:

- `Verified` with claim-reviewer score ≥ 75 → promote to the fix queue as `confirmed`, keeping the
  finding's original Impact tag. Promotion rides the existing fix round — adjudication never adds
  one.
- `Refuted` → discard, tallied as an adjudicated false positive.
- Otherwise → settle queue, marked `adjudicated: unsubstantiated`.

`suspected` findings are never adjudicated — nothing nameable to verify. They go to the settle
queue.

## Mistakes

- ❌ Skipping adjudication for style `unconfirmed` findings → every `unconfirmed` finding is
  adjudicated, no exceptions
- ❌ Promoting on `Unsubstantiated` → only a `Verified` verdict with claim-reviewer score ≥ 75
  promotes
- ❌ Checking the empty-fix-queue before adjudication → the check runs after; a promoted finding can
  populate an empty queue
- ❌ Fixing a `confirmed` finding whose fix rewords a message or widens an `except` → the verdict is
  confidence, not license; from every lens but `bug-scanner` a behavior change waits for step 6
