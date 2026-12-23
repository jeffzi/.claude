# Fix-Claim Verification

Step 5's closing contract. Every mender report asserts issues were resolved; the gates only proved
nothing broke, and the scans only hunted new bugs. Nothing else re-reads the fix sites — this does.

## Dispatch

After the post-fix scan (and the corrective round, when one ran), dispatch one **Agent** call,
`subagent_type: claim-reviewer` (do NOT set model — the agent defines its own), with one claim per
applied fix — both rounds — whose finding came from `bug-scanner`, cites a project CLAUDE.md
convention, was promoted via adjudication, or came from `distill-scanner`:

```text
Claim N: [issue from the finding] is now resolved at [file:line], and the surrounding code is intact
Location: [file:line]
Stated evidence: [what code-mender reported changing]
```

For a `distill-scanner` fix the claim is the preservation contract instead:

```text
Claim N: the edit at [file:line] preserves observable behavior — the same return values, escaping exceptions, exit codes, user-facing strings, side effects, and signatures as before — and [issue from the finding] is resolved
Location: [file:line]
Stated evidence: [what code-mender reported changing]
```

Skill-rule style fixes from `vet-code`, `vet-test`, and `vet-comments` are excluded for the same
reason style 50s are not adjudicated: re-checking a style edit costs an agent and settles little;
the runtime and convention claims are where a phantom fix ships a real problem. A distill fix is not
a style fix: its entire contract is that nothing observable moved, and a reworded message or a
widened `except` under a green gate is precisely that phantom. The reviewer re-reads each location
in its own context — do not pass diffs or prior state beyond the claim text.

## Verdict routing — never a re-fix here

- `Verified` → the fix held. It produces NO row anywhere; its only trace is the claim-reviewer
  tally.
- `Refuted` (score ≥ 75) → the fix did not hold. The finding leaves Issues Fixed for the settle
  queue, with the reviewer's evidence. Step 6 decides what the code needs now.
- `Unsubstantiated`, or any verdict under 75 → the fix could not be confirmed. Same move.
- Independent of the reviewer: a fix the mender itself reported as skipped or failed is never
  printed as Fixed — it moves to the settle queue with the mender's stated reason, and needs no
  claim.
- When a row moves, adjust the per-agent tally to match: a fix that did not hold, or was skipped, is
  no longer counted as fixed for its lens unless step 6 fixes it. The tally is a report of outcomes,
  not of dispatch-time intentions.

## Mistakes

- ❌ Printing "Fixed" on the mender's word → qualifying fixes get the re-read; a `Refuted` claim and
  a mender-reported skip both move to the settle queue
- ❌ Dispatching a mender for a refuted claim → step 6 investigates it first; the second mender
  would work from the same wrong idea as the first
