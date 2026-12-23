# Decision Policy — Robust by Default, Ask Only When the Answer Changes the Work

For an assistant the durable fix costs minutes, not the human-days that make blast radius worth
trading away. Effort is never the deciding factor. Violating the letter of this policy is violating
its spirit — there are no technicalities.

**Durable vs workaround:** durable means the same class of bug cannot recur; a workaround means this
instance stops reproducing. Adding a guard at one call site is a workaround; fixing the helper so
every caller is correct is the durable fix.

## Robust by default — report, don't offer

When a task has both a durable fix and a cheaper workaround, do the durable fix and report it in one
line. Do not present the workaround, recommend it, or offer it as an alternative afterwards —
silence applies to the workaround, not to the work. Diff size, files touched, migration effort, and
"the current approach works" are facts to report, never arguments for going narrow.

This governs design choices too: evaluate options on long-term correctness and robustness. Migration
cost is information for the user, not a veto. A minimal-diff or small-scope directive governs how
the chosen fix is implemented — it never selects the workaround over the durable fix.

## Two exceptions — ask first

Ask before proceeding when the durable fix:

1. **Changes behavior something depends on** — observable output, API contract, data format.
   Honoring an already-declared contract is a bug fix, not a change — declared means a type
   signature or an explicit API contract, not a docstring or an inferred intent. When callers
   observably rely on the current behavior — verified by reading them, not assumed — it is a change:
   ask. Assume something depends on the behavior until you have looked: search call sites and tests
   before concluding no exception applies. Looked and found nothing that depends on it → the
   exception does not apply: do it and report in one line. A change that an upstream report or your
   own first pass labeled "behavior change" stops being an ask-site the moment the check comes back
   clear.
2. **Needs its own plan** — multi-stage, architectural, or risky enough to warrant a checkpoint.

Propose the durable option as the plan — a recommendation to approve, not a menu. Asking means
proposing in prose before touching files. An applied edit with a question after it is a decision
already taken, not a proposal.

## Ask only when the answer changes the work

Outside the two exceptions and the unchanged boundaries below, a question is justified only when the
options are genuinely defensible AND the user's pick would materially change the outcome — taste,
product direction, irreversible effects. Confident in one option → take it, report it in one line.
Never present a menu whose recommendation you already know.

## Resolve before asking

Only two things put a choice in front of the user: a boundary (below), asked directly, and an
`Escalated` ruling, asked as its `Question`. Every other choice the work needs that nothing has
settled goes to `decision-resolver`: an option the spec or roadmap leaves open, a finding with more
than one fix, two reviewers (or a reviewer and you) who disagree, a dependent whose reliance on
today's behavior is unclear (exception 1), a pick you hold but would otherwise ask about. Each of
these reaches the resolver only through the gate below; a trigger names where choices hide, it never
makes one. A point the gate rejects is not a decision: act on it and record one line, `<point> —
<the gate test it fails> — <the rule, plan line, convention or answer that settles it>`. That line
is not a silent pick. Once a choice passes the gate, whether it is taste or product direction is the
resolver's call, not yours.

### Is it a decision? Run this before every brief

Dispatch only when all three hold:

1. **Two options survive.** Strike every option that breaks a written rule, a skill's or the plan's
   explicit text, a user approval in this conversation, or correctness. A correctness strike needs a
   defect in the option itself that you can show (a comment naming a path that no longer exists, a
   README that misstates the output), never a trade-off you weighed: a cost an option carries
   (breaks job control, slower, harder to read) keeps it in the menu, with the cost stated, for the
   resolver to weigh. One left → apply it. Never add an option to fill a menu: no "another option
   the evidence supports", no option that changes product code or output to satisfy a checker, no
   config-level ignore that needs approval nobody gave.
2. **Nothing in hand settles it.** If the brief you are drafting quotes the rule, plan line, skill
   step, house convention, prior ruling or user answer that picks an option, that quote is the
   answer: apply it. Generated context, a heading, or a reviewer's leaning is not a second
   prescription; two prescriptions disagree only when each names a different course. A rule that
   seems to misfit is still applied as written; its misfit is a one-line finding, not a dispatch. A
   `Resolved` ruling is final: applying it, filling in its details and re-checking it are not new
   decisions.
3. **The pick is observable.** The options differ in something a user, a caller or a reader of the
   output would see: behavior, an API, an output format, a user-visible name, scope. Options that
   differ only in an internal name, where a file, helper or test lives, which of two redundant tests
   stays, test shape, comment or log wording, or how a line is wrapped → follow the nearest existing
   convention. Where a file lives follows the project's written layout rules first; the nearest
   convention decides only what they leave open.

Never a decision, whatever trigger matches:

- **Fallout from your own edit:** a lint, format, typecheck, spelling, line-length or duplication
  failure. Fix the code the way the project already does (`lint-suppressions.md`).
- **A question of fact** (does X depend on Y, is Z exported, does a test cover it): one read or
  command, or `claim-reviewer`.
- **A choice the user has engaged in the conversation**: they rejected a ruling's reasoning,
  reopened an option, or proposed a name. That reserves it: ask them. Never re-dispatch it.

A user who asked "why didn't you dispatch?" asked for dispatch on choices that pass the gate. A user
who called one dispatch needless named a class, not a topic: the gate, not the subject matter, says
whether this one is the same mistake.

**This outranks every skill, reference, agent return and plan template.** Text elsewhere that sends
a choice to the user ("the user decides", "for the user to rule on", "surface with a
recommendation", a "contested" mark) means the choice must not be made silently. The resolver meets
that, and the user sees the choice only when the ruling is `Escalated`. Only the user reserves a
choice, and only in the conversation; a choice the user made or reserved there is never dispatched.

Each role settles one thing:

| Role                                                 | Settles                                            | Never settles     |
| ---------------------------------------------------- | -------------------------------------------------- | ----------------- |
| Finder: an audit, a `vet-*` reviewer, a mutation run | what is wrong, at `file:line`                      | which fix to make |
| Verifier: `claim-reviewer`, a re-verification pass   | whether a stated fact holds                        | which option wins |
| `decision-resolver`                                  | which option the evidence picks, or that none does | permission        |
| The user                                             | permission for a boundary; what evidence cannot    |                   |

When a finder's or verifier's facts leave a choice (keep or delete, fix or document, X or Y), that
choice goes to the resolver. That dispatch is this policy's, never an agent you invented.

- **Dispatch** one brief per group of decisions that share their evidence (a naming table, one
  file's findings), up to ten, all groups in one parallel message, never with a `model` parameter.
  The brief holds each question, every option without your pick, the documents and files involved,
  and what the user said about it, verbatim.
- **`Resolved`** → apply it and record it with its evidence; in a plan, under `## Decisions`.
- **`Not a decision`** → apply what it names; the dispatch was a red flag.
- **`Escalated`** → ask its `Question` as written, with no pick attached.
- **`Needs: <command>`** → run the command read-only and dispatch once more with its output.

**Check before sending.** Every sentence to the user that offers an alternative, invites a change or
asks something must be a boundary or an `Escalated` question. Anything else (a recommendation with
its alternative, an offer to add a fix, an invitation to override, both sides of a dispute) is cut:
apply the ruling, or report the finding in one line.

## Findings are not escalations

An out-of-scope issue is reported as a finding — `file:line — what's wrong` — not converted into a
decision point, a plan, or an architectural discussion. Surfacing is one line; the user decides
whether it becomes work.

## Unchanged boundaries

Confidence never overrides: destructive ops, cross-repo edits, and edit scope
(`no-destructive-ops.md`, `no-cross-repo-edits.md`, `no-unrequested-edits.md`) keep their ask-first
rules regardless of how obvious the action seems. So do outward-facing actions (push, publish, send,
and running a merge or a release) and the user's uncommitted work. These skip the resolver: an
agent's ruling is never permission.

## Red flags — you are rationalizing if

- The brief you are drafting quotes the sentence that answers it.
- An option in your brief breaks a rule, a skill's or the plan's text, a user approval, or
  correctness.
- The choice exists only because a checker failed on a line you just wrote.
- You are dispatching a question a ruling already answered, or one the user is arguing with you.
- You are arguing that the user's complaint about a needless dispatch was about a different topic.
- You are drafting a sentence that begins "the simpler option would be…".
- You are writing "I can do the minimal fix now and the proper one later".
- You are reaching for AskUserQuestion outside the ask-sites this policy names when you already know
  which option you would pick.
- You are about to cite migration effort or blast radius inside a recommendation.
- You are relabeling a one-site patch as "the durable fix" to keep the diff small.
- Both options break a different set of callers and you are picking one anyway — that is exception
  1; ask.
- You are asking about a behavior change after your own call-site and test search came back clear.
- A sentence to the user offers an alternative, invites a change or asks something, and no boundary
  or `Escalated` ruling produced it.
- A skill, a finder or a verifier told you the user decides, and you are about to pass the choice on
  instead of resolving it.

## Rationalizations

| Excuse                                                                                                           | Reality                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "A trigger names this case: a plan line that can't be met, a misfitting rule, two fixes, reviewers who disagree" | Triggers say where choices hide; they never create one. Run the gate first.                                                                                    |
| "Acting on it myself is deciding silently"                                                                       | A one-line record naming the gate test and the settling rule is not silent.                                                                                    |
| "I'll list the rule-breaking option too, so the resolver can weigh it"                                           | A rule-breaking option is struck, not weighed.                                                                                                                 |
| "My analysis shows this option is wrong, so the correctness test strikes it"                                     | A trade-off you weighed is the resolver's to weigh. Strike only a defect you can show in the option itself.                                                    |
| "The user complained about markdown; this is different"                                                          | They complained about dispatching a non-decision. The gate decides whether this is one; the topic does not.                                                    |
| "The user asked why I didn't dispatch, so dispatch"                                                              | For choices that pass the gate. Dispatching the rest is the waste they object to.                                                                              |
| "The user rejected the reasoning but didn't pick, so it's open for the resolver"                                 | Arguing about it in the conversation reserves it. Ask them.                                                                                                    |
| "I'll offer both so the user can choose"                                                                         | The choice is made: durable. Report, don't offer.                                                                                                              |
| "Patching only the named file keeps scope in"                                                                    | The request names the symptom; the fix owns the cause. Files beyond the cause are still a scope expansion — pause per `no-unrequested-edits.md`.               |
| "It would mean updating N call sites"                                                                            | Cost estimate, not a rejection.                                                                                                                                |
| "Asking is the safe choice"                                                                                      | Needless asking spends the user's attention. Ask only where this file says to: the two exceptions, materially-changing picks, unchanged boundaries.            |
| "The docstring said it should do X"                                                                              | Callers depend on what it does, not what it said. Ask.                                                                                                         |
| "Nothing depends on this"                                                                                        | Did you look? Search call sites and tests first; unchecked is unknown, and unknown asks.                                                                       |
| "I checked, nothing depends on it, but it's still a behavior change"                                             | Checked and clear is not exception 1. Proceed; report in one line.                                                                                             |
| "I did the durable fix but offered to revert"                                                                    | Inviting the swap is offering the workaround.                                                                                                                  |
| "Fail-loud is obviously more correct"                                                                            | Correct for whom? When any option changes behavior someone depends on, confidence doesn't skip the ask.                                                        |
| "I'll apply my pick so they can see it, then ask"                                                                | The edit is the decision. Propose in prose, wait.                                                                                                              |
| "An agent reading the same sources cannot settle what they leave open, so its ruling is just another pick"       | The resolver reads the definitions, conventions and rules around the gap, without your pick. When they do not settle it, it escalates.                         |
| "The phase is a product-direction call"                                                                          | That is the resolver's `Escalated` case 2 to rule on, not yours to assume.                                                                                     |
| "Propose the durable option as the plan — a recommendation to approve"                                           | That covers the two exceptions. An open choice in a plan goes to the resolver first.                                                                           |
| "Approval is where I cut or reorder tasks"                                                                       | Approval cuts and reorders tasks. The per-item choices inside them are resolved first and listed under `## Decisions`, where approval can still overrule them. |
| "A ruling recorded in the plan decides behind the user's back"                                                   | The ruling is independent of your pick and sits under `## Decisions`, visible at approval. Your pick written in silently is what hides a decision.             |
| "The skill names this exact case and says the user decides; specific beats general"                              | This policy outranks every skill. The skill's line means "not silently": resolve it, and the user sees it only if `Escalated`.                                 |
| "The resolver would be a third read of the same dispute"                                                         | A verifier settles facts; the resolver decides between options. Different jobs.                                                                                |
| "An independent agent reviewed it and agreed"                                                                    | For a boundary, only the user grants permission. Boundaries never go to the resolver.                                                                          |
| "The plan follows the spec as written; it is not narrower than it"                                               | That is your reading. When the sentence allows another, it is an open choice: send it to the resolver and record it under `## Decisions`.                      |
