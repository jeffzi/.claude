---
name: write-plan
description: >
  Use when you have a spec or requirements for a multi-step task, before touching code.
  Also use when asked to create an implementation plan, invoked via /write-plan, or about
  to enter plan mode — this skill replaces plan mode.
  Not for single-task changes or quick bug fixes that need no plan.
argument-hint: "[task or spec]"
---

# Writing Plans

**Violating the letter of these rules is violating their spirit.**

## No Plan Mode

This skill replaces plan mode. **Never call `EnterPlanMode`, and never steer the user into entering
plan mode for you** — the ban is unconditional and covers the whole session. Plan mode writes to a
harness-assigned file outside the project and erases context on approval, stranding the Checkpoint.
Write the plan to `.planning/plan-<slug>.md` instead (see Checkpoint) — creating it is prescribed,
not an unrequested edit.

| Excuse                                             | Reality                                                              |
| -------------------------------------------------- | -------------------------------------------------------------------- |
| "The harness reminder suggests plan mode"          | Generic advice; this skill overrides it.                             |
| "We always used plan mode for planning here"       | Precedent is not permission — every such plan was stranded.          |
| "Plan mode gives me a plan file for free"          | That file lives outside the project; it's the cost, not the benefit. |
| "I'll enter plan mode first, then load the skill"  | Pre-load entry is the same violation, not a recovery trigger.        |
| "I can still write to `.planning/` from plan mode" | Satisfying the ban's rationale does not lift the ban.                |

Plan mode already active? See `references/plan-mode-recovery.md`. Entered it yourself? Same routing
after disclosing the violation.

## Scope and Files

Multiple independent subsystems → suggest one plan per subsystem. Before defining tasks, map
created/modified files and each file's single responsibility — files that change together live
together. Done when every touched file sits in exactly one task's **Files** list.

## Tasks and Behaviors

Each task is a **behavior group** — behaviors sharing one implementation area; tasks say **what** to
build, never how to test it:

```text
Good task: "Implement email validation: reject empty, malformed, and duplicate emails."
Bad task:  "Step 1: Write failing test for empty email. Step 2: Run test. Step 3: Implement…"
```

Load `Skill(test-core)` before deciding any behavior's test. A behavior with no logic (`test-core` ›
Test What the Project Computes) carries `Test: none — <case>`, even when it is the change's goal. A
behavior a shared helper owns is not listed; a Notes line names the helper and its test file. Word
behaviors per `references/behavior-wording.md`: observable outcomes, never mechanisms; flag-gated →
both branches with coverage each; drop mechanism, never outcome. Done when every spec requirement
sits in exactly one task's **Behaviors** list.

## Plan Header

```markdown
---
type: plan
---

# [Feature Name] Implementation Plan

**Goal:** [One sentence describing what this builds]

**Architecture:** [2-3 sentences about approach]

**Tech Stack:** [Key technologies/libraries]

**Skills:** [Only when some tasks are implemented directly — skills to load before those tasks.
Tasks routed through `/tdd` need none; the agents resolve language skills themselves.]

---

## Decisions

- [A choice the spec, roadmap or user left open] — Resolved: [option] — [evidence, `file:line`]
```

## Task Structure

```markdown
### Task N: [Component Name]

**Files:**

- Create: `exact/path/to/file.py`
- Modify: `exact/path/to/existing.py`
- Test: `tests/exact/path/to/test.py`

**Behaviors:**

- [Behavior 1: what it does, expected inputs/outputs]
- [Behavior 2: edge case or validation rule]
- [Behavior 3: error handling]

**Notes:** [Non-obvious constraints, dependencies on prior tasks, gotchas]

**Implementation:** [one of the three forms below]

**Verify:** After implementation is complete and before committing, dispatch a `claim-reviewer`
agent with this task's behavioral claims, each worded as the outcome plus the test that pins it:
`<outcome>; a test in <test file> fails if it regresses` — or, for a behavior marked `Test: none`,
`<outcome>; verified by reading <file:line>`. Close every gap the reviewer names per `execute-plan`
step 2 before committing.
```

The **Implementation** line follows from the task's behaviors, never from habit:

- `Use /tdd for implementation.` — at least one behavior is logic (`test-core` › Test What the
  Project Computes).
- `Direct edit — no test: <case>.` — every behavior is `Test: none`.
- `Direct edit — behavior-preserving; gate: the existing suite.` — a rename, move, extraction or
  duplicate merge with no behavior change.

A task whose behaviors are all `Test: none` that still says `/tdd` sends a dispatch to find out
there is nothing to test.

The **Verify** block goes on every task except the one directly before the Final Task — the Final
Task re-verifies it immediately. Token pressure never removes **Verify** from an earlier task; a
single-task plan has only the Final Task.

## Final Verification Task

Every plan ends with this task, verbatim except the claims:

```markdown
### Final Task: Verify Implementation

After all tasks are complete, run a final whole-plan review. Dispatch a single **Agent** call with
`subagent_type: claim-reviewer` (do NOT set model — the agent defines its own). Extract one claim
per behavior across **all** tasks, stated as implemented fact:

Claim N: [behavior from Task M, e.g. "email validation rejects empty, malformed, and duplicate
emails; a test in tests/test_validate.py fails if it regresses"] Location: [file the task
created/modified]

Word every claim as the observable outcome the behavior promises, plus the test that pins it: a
claim the reviewer can confirm by finding a call site, without tracing what it produces, is worded
wrong, and so is one it can confirm without finding a test that asserts the outcome. A flag-gated
behavior yields a claim covering both branches; a behavior that reads external state yields a claim
covering the failure branch.

This catches cross-task integration issues that per-task verification misses (e.g. Task 3 broke Task
1's behavior). Close every gap the reviewer names per `execute-plan` step 2 — a gap named on a
`Verified` claim is open. Mechanical claims (tests pass, build green) are not for the reviewer —
verify those by running the commands directly. The run ends with `execute-plan`'s Ship section: the
plan branch, its CI result, and the merge command. `/preflight` on the branch before merging is
optional — plan execution defers the deep review lenses to it.
```

## Test-Only Plans

Every task's deliverable is test code with no production-code change → read
`references/test-only-plans.md`: `/tdd` is the only step the plan may omit.

## Plan Contents

| In the plan                                     | NOT in the plan                                                      |
| ----------------------------------------------- | -------------------------------------------------------------------- |
| Behaviors to implement                          | Test assertions or test code                                         |
| Files to create/modify                          | Implementation code                                                  |
| Dependencies between tasks                      | RED/GREEN/REFACTOR steps                                             |
| Non-obvious constraints                         | Commit messages                                                      |
| Architecture decisions                          | TDD mechanics                                                        |
| `## Decisions`, each with its ruling            | A choice left for approval (an `Escalated` entry is asked, not left) |
| Execution directives (`/tdd`, `claim-reviewer`) |                                                                      |

## Open Decisions

While drafting, list under `## Decisions` in the plan file every choice the plan makes that the
spec, roadmap or user did not settle and that passes `rules/decision-policy.md` › Is it a decision?;
a choice the gate rejects is written into its task directly. Before the review passes, resolve each
per `rules/decision-policy.md` › Resolve before asking: one `decision-resolver` per group of entries
that share their evidence, all in one parallel message (do NOT set model). Apply each `Resolved`
ruling to the tasks. Each entry ends as one line in the template's form: `<choice> — <Resolved:
option | Escalated> — <deciding evidence>`. Done when no entry is without a ruling. An `Escalated`
entry's tasks name the open point in their Notes; once the user answers, apply the answer and
rewrite the entry as `<choice> — User: <option> — "<their words>"`.

Your reading of a spec sentence is a choice when the sentence allows another one whose result a user
or caller could observe, and so is a scope you derive ("X waits for step N"). Both go under `##
Decisions` and to the resolver. A Notes paragraph or a behavior line never settles them. Before the
review passes, check each behavior that allows, blocks, includes or defers a case ("a retry after
the timeout is allowed", "the cached path skips validation"): when a general rule and its exception,
two sections, or the spec's silence would let a reader write it the other way, it is a choice, and
it goes under `## Decisions`.

## Review Before Presenting

Run both passes per `references/plan-review.md` in one parallel message: the advisory plan review
(2+ tasks) and **Verify Plan Claims, mandatory on every plan**.

## Checkpoint

Create the plan at `.planning/plan-<slug>.md` **as the working file from the first draft**; draft,
review, and revise there (`<slug>` kebab-cased from the feature). A request to plan ("plan", "ok
plan") is the request for this whole skill: never ask whether to write the plan.

When ready, present it in conversation: `Approve this plan?`, the path and the tasks. `Escalated`
rulings lead it as plain questions with no pick. `Resolved` rulings are one line: "N decisions
resolved, listed under Decisions." Nothing in it invites the user to override, check or rethink a
resolved choice. Approval happens in conversation, never via `ExitPlanMode`; wait for it. Silence, a
tangent, a question, or a yes that leaves an `Escalated` question unanswered is not approval.
Approval covers every task: execute them to the Final Task without further check-ins.
`/execute-plan` is user-invoked only — never load it or ask the user to run it.

## Red Flags

| Red flag — you are rationalizing if                                                                     |
| ------------------------------------------------------------------------------------------------------- |
| Drafting a sentence explaining why this plan doesn't need `claim-reviewer`                              |
| About to call `EnterPlanMode` or suggest the user toggle plan mode                                      |
| Drafting plan content in conversation instead of in `.planning/plan-<slug>.md`                          |
| Removing a **Verify** block to shorten the plan                                                         |
| Treating a question, tangent, or silence as approval                                                    |
| Presenting a choice with your pick, or "you may want to override" / "check those before approving"      |
| Writing "Reading of …" or "the plan follows the spec as written" outside `## Decisions`                 |
| A behavior line saying a case "is allowed" or "does not block" where a general spec rule says otherwise |
| Asking "Should I plan that?" after the user asked for a plan                                            |
| Putting test assertions, implementation code, or RED/GREEN steps into a task                            |

## Common Mistakes

| Mistake                                              | Reality                                                                    |
| ---------------------------------------------------- | -------------------------------------------------------------------------- |
| One task per file instead of per behavior group      | Group by coherent behavior, not by file boundary                           |
| All changes in one task because they're related      | Independent subsystems → separate tasks (or separate plans)                |
| Skipping the file structure section                  | Without file mapping, decomposition decisions are deferred and conflicting |
| Plan documents the obvious (CRUD, standard patterns) | Only document non-obvious constraints, gotchas, and dependencies           |
