---
name: fix
description: >
  Use when a bug, test failure, or regression needs both diagnosis and a fix. Use when root cause
  is unknown, or when a report, handoff, or review names a cause that nobody has checked.
argument-hint: "[bug description, error message, or failing test]"
model: opus
effort: high
---

# Fix

**Bug report:** $ARGUMENTS

End-to-end bug fix pipeline: an agent investigates the root cause, then the fix goes in with TDD.

**Violating the letter of the rules is violating the spirit of the rules.**

## Process

**Your first tool call is the Phase 1 Agent dispatch.** The bug report is a claim, whoever wrote it
and however specific it is. A `file:line`, a stated cause, and a ready-made fix are what the agent
tests. Checking the claim yourself (reading the reported lines, reading a diff, running the test) is
the investigation, and the investigation belongs to the agent.

### Phase 1: Investigation

Dispatch an opus agent (`model: opus, effort: high`) to investigate the root cause. The agent loads
the investigate skill via `Skill(investigate)` and runs all three phases.

**Agent prompt must include:**

- The bug report, verbatim
- Any cause or fix the report states, labeled as a claim to test
- Instruction to load the investigate skill via `Skill(investigate)`
- Instruction to investigate read-only and edit nothing
- Instruction to return a structured root cause statement:
  - **Root cause:** what's wrong and where (`file:line`)
  - **Evidence:** what confirmed it
  - **Expected behavior:** what should happen instead

Phase 1 runs on every `/fix`. When the report's cause is right, the agent confirms it in a few
reads.

### Checkpoint: Verify root cause before proceeding

Read the agent's result. If it returned a confirmed root cause with evidence, proceed to Phase 2.

If the agent hit its circuit breaker or could not confirm a root cause, **stop and surface to the
user** — do not proceed to TDD without a diagnosis.

### Phase 2: Fix

**Your first tool call after the checkpoint is `Skill(tdd)`**, loaded in the main context before any
edit. Pass the confirmed root cause from Phase 1 as the behavior to test and fix. The tdd skill
decides whether the fix needs a failing test first: a fix with no logic, such as a restored line or
a reworded comment, still goes through it.

**Skip TDD if** the project has no test suite. In that case, implement the fix directly based on the
root cause and verify manually.

## Red flags — stop and dispatch the agent

- A Bash, Read, Grep, Glob, or Edit call before the Phase 1 Agent dispatch
- "The report already names the file, the line, and the fix"
- "A quick look to confirm the report, then I'll decide"
- An edit before `Skill(tdd)` loaded

## Rationalizations

| Excuse                                                    | Reality                                                                      |
| --------------------------------------------------------- | ---------------------------------------------------------------------------- |
| "The report gives `file:line` and a cause, so it's known" | A report is a claim. The cause is confirmed when the agent returns evidence. |
| "I'll read the reported lines first to check"             | That read is the investigation. Dispatch the agent; it does the reading.     |
| "It's a one-line fix, the pipeline is overkill"           | The report sized the fix, and the report is unchecked. Dispatch.             |
| "The fix is obvious now, I'll edit directly"              | Load `Skill(tdd)` first. It decides whether the fix needs a test, not you.   |

## Common Mistakes

| Mistake                                        | Fix                                                                  |
| ---------------------------------------------- | -------------------------------------------------------------------- |
| Summarizing the report in the agent prompt     | Pass it verbatim; a summary carries your reading of it as fact       |
| Proceeding to Phase 2 on an unconfirmed cause  | Stop at the checkpoint and surface to the user                       |
| Calling `/fix` in a project with no test suite | Phase 2 falls to direct implementation; document why TDD was skipped |
