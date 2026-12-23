# Settle — Investigate Every Leftover, Fix What Is Clear

Step 6's contract. A leftover is a claim nobody has checked to the end. Handing it to the user as it
stands gives them the investigation to do. This step does it, fixes what it clears, and leaves the
user only the items that need them.

`<scripts>` and `<scratchpad>` mean the paths already resolved in the rendered SKILL.md commands in
context.

## What goes in

Every item in the settle queue, whatever its source, verdict or score:

- `suspected` findings, and adjudicated findings that came back `Unsubstantiated` or under 75
- behavior changes, and fixes that span code and tests
- mender skips, and findings reverted at a red gate by a rule
- `Refuted` and `Unsubstantiated` fix claims, post-corrective bugs, and anything you noticed
  yourself

Three things stay out: findings a lens marked `false-positive`, findings adjudication refuted, and
fixes the user chose to revert at a red gate. Empty queue → skip to step 7.

## Investigate

Group the items with step 4's file-group rule. Dispatch one **Agent** per group, all in one message:
`subagent_type: general-purpose`, `model: opus`, `effort: medium`. Step 6's `general-purpose`
dispatches set both because that agent type defines neither. Prompt:

```text
Settle these review findings. Load Skill(investigate) and test each one as a claim: the finding, its
stated cause and its suggested fix can each be wrong.

[per item: key, finding, location, suggested fix, why it was left]

Edit nothing in the repository. Try breakages and fixes in a copy under <scratchpad>/settle-[group].
If a hook, guard, permission or signing step refuses a command, stop that line of work and return the
item as `unsettled` with the refusal. Never look for another route.

Return one block per item:

Key: [key]
Outcome: false | clear | depends | unsettled
Evidence: [file:line, or the command and what it printed]
Fix: [the fix the evidence supports, with sibling sites that have the same defect]
Edits: [every file the fix touches, with the test file that will hold its new or changed test]
Relies on today's behavior: [what you searched, and each caller, test, doc or schema found, with file:line; or "nothing"]

- false: the defect is not there, or the code is right as it is.
- clear: the defect is real, one fix stands, and nothing relies on the behavior it changes.
- depends: the defect is real, and something relies on today's behavior (a caller, a test that
  asserts it, a documented or published interface, a deployed document), or the fix needs its own plan
  or a fact only the user has.
- unsettled: you could not prove it either way. Name what is missing.

A test that only uses a name or a path the fix moves does not rely on behavior. A test that asserts the
output the fix changes does. A finding that deletes a test, a row or an assertion is clear only when you
broke the code in the copy and another test caught the same break; otherwise it is false.
```

## Route

Check each block before routing it. `clear` with a dependent listed is `depends`. `clear` with no
search named → send it back to the same agent once, before the fix round starts, asking for the
search; still none → `unsettled`. An empty or unusable return → stop and surface it.

The refusal rule in the prompt binds you too: never run, in any repository, a command that gets
around what refused an agent.

| Outcome     | Goes to                                                                         |
| ----------- | ------------------------------------------------------------------------------- |
| `false`     | dropped; one line under Dropped in the report, with the evidence                |
| `clear`     | the settle fix round below                                                      |
| `depends`   | Open Items, with the investigated fix and what relies on today's behavior       |
| `unsettled` | Open Items, phrased as "could not verify X; Y is missing", outside the question |

No gate commands (a review-only run) → nothing is fixed: `clear` items join Open Items.

## Fix the clear items — one round

1. **Snapshot** every file the `Edits:` lines name that exists: `node <scripts>/snapshot.ts save
   <scratchpad>/preflight-snap-3 <files>`.
2. **Fix.** Regroup the clear items by their `Edits:` files. Dispatch one `general-purpose` agent
   (`model: opus`, `effort: medium`) per group, **one after another**: each runs the tests, and a
   sibling's half-done edit would turn them red. Never a `code-mender`: it cannot run a test.
   Prompt: the item blocks verbatim, "Load Skill(tdd) before the first edit and follow the path it
   picks", "Edit only the files named under Edits; if the fix needs another file, leave that item
   unfixed and say so", the refusal rule above with `not fixed` for `unsettled`, and "Return the
   files you edited and each item fixed or not fixed, with the reason."
3. **Gate:** `node <scripts>/gate.ts <scratchpad> settle "<checker command>" "<test command>"`. Red
   → `red-gate.md`, with `preflight-snap-3` as the snapshot.
4. **Scan** every file the round edited: `bug-scanner` with a fresh diff, batched by step 3's rule.
   A `confirmed` finding in a settle fix takes that fix out: restore its group's files (`node
   <scripts>/snapshot.ts restore <scratchpad>/preflight-snap-3 --only <group files> --edited <edited
   files>`), re-run the settle gate, and send the group's items to Open Items, each naming the bug
   its fix caused. Nothing else is edited.

The round never repeats. An item its agent left unfixed, and any other scan finding, go to Open
Items as they are.

## Mistakes

- ❌ Sending a leftover to the user because its reason says "behavior change" or "suspected" → the
  reason says why step 4 could not fix it, not that the user must decide
- ❌ Routing on the finding's original verdict or score → only the investigation's outcome routes
- ❌ Skipping the step because the user is waiting or the items look small → an unsettled list costs
  them a second session
- ❌ Fixing a `depends` item because the user is in a hurry or usually says yes → that pick is
  theirs
- ❌ Patching a settle fix the scan found a bug in, however small the patch → no reviewer would read
  it; restore the group and report the item
