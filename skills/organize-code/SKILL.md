---
name: organize-code
description: >
  Use when deciding where code lives: adding a source file, module or local package (not a
  dependency), moving code between files, splitting a file that hit its size cap, folding or merging
  small modules, or creating, removing or renaming a directory. Also use for "should we organize X
  in subfolders?", "where should this helper go?" and "is this folder structure right?". Covers
  TypeScript, Python and Go. Not for cleanup inside a file — use distill-code. Not for fixing review
  findings in place — use revise-code. Not for a cross-file codebase review — dispatch vet-codebase.
argument-hint: "[file-or-directory...]"
---

# Organize Code

These rules decide where code lives. Apply them as written. A reason not written here neither moves
code nor keeps it apart: report it in one line and apply the rules. A project's `AGENTS.md` supplies
the facts these rules leave to the project: its entry files, what each top-level directory holds,
its caps, its generic-helpers module. What a directory may import is the boundary tool's config, not
`AGENTS.md`. Those facts bind. A placement rule it states (when a module folds, when a directory
stands) is an older copy of these: where the two differ, these rules win; report the difference in
one line. The layout script's counts settle every count.

**Violating the letter of these rules is violating their spirit.**

## Before Anything Else

1. Load the reference for the files involved: `.ts`/`.tsx` → `references/typescript.md`, `.py` →
   `references/python.md`, `.go` → `references/go.md`. It says what counts as an import, which files
   are not importers, the re-export file, the generic-helpers module, the boundary tool and where
   tests go.
2. Before any rule 7 verdict (should this directory exist, should these modules get one, is this
   structure right), run the layout script and report its counts with each verdict:

   ```bash
   node ${CLAUDE_SKILL_DIR}/scripts/layout.ts <project root> --src <dir> [--src <dir>...]
   ```

   Pass every source root that holds modules (`bin`, `src`, `scripts`, `packages/*/src`; a Go
   module: `--src .`). To judge a proposed layout, add `--layout <file.json>` holding `{"<directory
   name>": ["<module path>", ...]}`. Never count imports by hand.

| Line                                                  | Meaning                                                                                                                                                    |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dir <path> <first\|second\|third\|…\|fold>`          | An existing directory's verdict, with the counts behind it                                                                                                 |
| `missing <kind> <members> [consumer=<c>]`             | A group that qualifies for a directory and has none                                                                                                        |
| `proposed <kind> <members> [consumer=<c>]`            | The `missing` groups resolved by rule 7 into a layout where no module repeats                                                                              |
| `layout <name> <verdict>`                             | A group from `--layout`, judged as if moved; `swallows` means it holds a whole `proposed` group and more than that group's consumer, so it is no directory |
| `pkg <path> users=<n> stands\|one-user <u>\|home <u>` | A Go package alone in its directory, judged by rule 3                                                                                                      |
| `unresolved <importer> <specifier>`                   | An import the script could not place: the counts miss it until you resolve it                                                                              |

## Definitions

A module's **importers** are the project modules that import it in any form the language reference
lists. Tests and the files the reference names are not importers. Rule 7 also counts a registrar's
imports, and an entry file's unless the reference excludes it; the script counts the same way. To
**fold** a module is to move all of it into another module and delete the file.

A **test helper** is a module in the test tree that is not itself a test (a fake, a fixture
builder). Rules 1-6 place it like any module, with the tests and helpers that import it as its
importers and the test cap as its cap, and it never leaves the test tree. Tests still never count as
importers of the code outside the test tree.

**Registration is not use.** A module that only registers another (a command, a handler, a plugin)
and never calls it is neither its user nor its home, and does not count among its importers for
rules 1-3. A module that nothing but its registrar imports is a module of its own at any size; one
that other modules also import is placed by those importers alone.

The **generic-helpers module** (the reference names it) holds code that passes this admission test:
it names no project type, imports the standard library only, and would make sense pasted unchanged
into an unrelated repository.

## Rules

1. **New code goes in the module that uses it.** One user: that module. No new file until rule 2 or
   rule 6 calls for one.
2. **Shared code goes to its home.** When two or more modules use it, the first of these that
   applies:
   - It passes the admission test: the generic-helpers module.
   - One of its importers is already imported by every other importer: that importer is the home,
     because nobody loads the code without loading it. The home must use the code at runtime, and
     the fold must not turn another module's type-only import of the home into a runtime import.
   - It is a rule about one project type (a predicate, a constructor, a conversion) and every user
     already imports the module that defines the type: beside the type.
   - Otherwise: an existing module you have read that already owns that concern, or a module of its
     own, named for what it does, whatever its size.
3. **A module that has a home folds into it.** A module with one importer folds into that importer.
   A shared module that passes the admission test folds into the generic-helpers module. Any other
   shared module whose importers satisfy the second test in rule 2 folds into that home when the
   home uses every name the others import from it. Otherwise the names the home does not use are
   placed first, by rules 1 and 2 and the modules that use them. Names whose move rule 4 blocks
   stay, and the module stands with everything they call; what is left when they move is placed
   again by this rule. A module nothing in the project imports (an entry file, a script) stands.
4. **Only these block a fold**, and each can be checked:
   - **Size.** The target would exceed the cap, summing the code lines of every file that goes in.
   - **Generated.** The module is generated.
   - **Peer.** The importer imports two or more modules from one directory the same way: every name
     it imports from each follows one naming pattern, the same words around a subject that changes
     (`addRouting`, `addAlarms`; `SSO_STATEMENTS`, `NETWORK_STATEMENTS`), or it loads each through
     its own dynamic import (one `await import()` per command). Each such module is a peer, and no
     peer folds into that importer: the set stays whole, whichever peer would fit under the cap. A
     module that matches no other module in either way is no peer.
   - The language reference may add blocks; none other exists.

   None of these block a fold: "it is a distinct concern", "it is pure logic", "it is easier to test
   alone", "a reviewer asked to keep it apart", "reusable later", "keeps the importer small",
   "matches the existing small modules". Small modules already in the tree are debt, not precedent:
   report one that has a home and no block, and fold it when asked.
5. **Never pool.** Merging two modules when neither imports the other is pooling, whatever the file
   count gained. A module's name says what everything in it does. A name that fits only because it
   is wide (`helpers`, `util`, `common`, `shared`, `core`, `misc`, `support`) marks a pool, and so
   does a name for the kind of declaration inside (`types`, `errors`, `constants`, `interfaces`,
   `models`): a declaration lives with the code it belongs to, under rules 1 and 2. The
   generic-helpers module is the one exemption: the admission test, not its name, decides what
   belongs in it, and it obeys the cap like any file. A pool already in the tree is debt: add
   nothing to it, and report it.
6. **At the cap, move one whole concern**: the code least tied to the rest that changes together for
   one reason. The code just added is never the concern that moves. It goes to a new module named
   for what it does, or to an existing module you have read that already owns that concern. The file
   must land under the cap; if it does not, pick a larger concern, and when no single concern is
   large enough, move a second whole concern as well, to a module of its own. Never move just enough
   to pass, never top up the move with unrelated code, and never compress code to fit. A module
   carved out stands for as long as folding it back would exceed the cap.
7. **A directory is a group of modules that each stand under these rules.** It holds no re-export
   file unless that file is a package entry. When folding leaves a directory with one module, the
   directory becomes that module (`src/cli/run.ts` becomes `src/cli.ts`). A directory that holds
   none of the groups below dissolves: each module moves to the parent directory under a name that
   says what it does there (`report/build/run.py` becomes `report/build.py`; `report/build/cache.py`
   becomes `report/cache.py`). A directory holds one of three groups, judged from the imports before
   any file moves:
   - **First kind:** modules that import one another more often than they import the rest of the
     project, and at least one of which only the others import. Leave out of the count every import
     of a module that two or more directories other than this one import; an importer that sits
     directly in a directory containing this one counts on its own, as a directory would. Such a
     module is a member only when no module that stays in its current directory imports it.
   - **Second kind:** modules that one consumer imports and nothing outside the group imports. The
     consumer is a module, an entry file or a registrar included, or a directory with everything
     under it, and it may sit inside the group. A module a second consumer also imports stays out.
   - **Third kind:** modules that import one another more often than they import the rest of the
     project, counted as for the first kind, and each of which imports, or is imported by, another
     member. None need be private: any number of modules outside the group may import every member.
     The script reports `third`.

   A directory of the second kind comes with a boundary rule (the reference names the tool) that
   lets only the consumer import it, or, when the consumer sits inside, only the consumer's
   importers. A boundary rule, a name prefix, a kind of code (checks, commands, helpers), or a
   property most modules share is never the reason for a directory. Moving modules into a directory
   merges none of them, so rule 5 does not apply to it.

   **A directory's name says what every member does**, the test rule 5 sets for a module's name. A
   name that says only who imports the members (`app-inputs`, `cli-support`), a layer or a kind of
   code (`commands`) fails it. When the consumer sits inside the group, the members together are the
   consumer's program, and that program's name passes (`cli/` for a dispatcher and the commands it
   runs). A qualifying group no such name fits is several concerns that share a consumer: split it
   by concern, check each part with `--layout`, and give a directory to each part that qualifies; a
   module no qualifying part holds stays where it is. The generic-helpers module is never a member:
   it stays where the reference names it.

   A group that qualifies gets its directory. None of these block it: the export paths it changes,
   the tests it moves, the boundary rule it needs, the size of the diff, or the layout around it,
   flat or not. The existing layout is debt, not precedent. A module in a first-kind group and a
   second-kind group goes to the first-kind group; the second-kind group keeps the rest and still
   gets its directory when `--layout` says it qualifies. Go places a group differently; its
   reference says how.
8. **One import path per name.** Import a name from the module that defines it. Only a package entry
   re-exports, and only its public API; no project module imports from an entry.
9. **Tests follow the code.** When code moves, its tests move to the test file of its new home in
   the same change.

## Answering a Structure Question

Report every `dir` verdict that folds, with its counts, and propose the `proposed` groups, one
directory each, with their counts. They are the `missing` groups with overlaps resolved by rule 7:
never regroup them, nest one inside another, split one or add modules to one, except the split by
concern that rule 7's name test calls for. A group the script lists qualifies: dispute it only by
showing an import the script missed or misread (`unresolved` lines first). A group you build
yourself is checked with `--layout` and never swallows a proposed group or a shared module the
script left out of one. Reorganizing is a change: propose it and move files only when asked.

## Rationalizations

| Excuse                                                                           | Reality                                                                                                       |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| "Rule 5 calls grouping these pooling"                                            | Rule 5 is about merging files. A directory merges none.                                                       |
| "They import `utils` and `parse` more than each other"                           | Imports of a module two or more other directories import are left out of the count.                           |
| "The move changes export paths, moves tests, needs a boundary rule"              | Costs of a qualifying directory, never reasons against it.                                                    |
| "The rest of the tree is flat; match the nearest convention"                     | The existing layout is debt, not precedent.                                                                   |
| "They are all checks / commands / helpers"                                       | A kind is never the reason. Only the three groups of rule 7 are.                                              |
| "A boundary rule keeps them together, so they get a directory"                   | Anyone can write a boundary rule for any grouping. It comes with a qualifying directory; it never founds one. |
| "The groups overlap, so pick one"                                                | The `proposed` lines already resolve overlaps by rule 7. Use them.                                            |
| "The boundary rule would protect little: they are public exports"                | Boundary rules check imports inside the repository. Exports change nothing.                                   |
| "I listed the groups that stood out"                                             | Report every `missing` line, or the import that disqualifies it.                                              |
| "I counted the imports myself"                                                   | Hand counts miss groups and importers. Run the script.                                                        |
| "Under the project's wording my count differs, and its wording takes precedence" | The script applies the same wording, hub imports left out. Show the import it missed, or use its count.       |
| "The project's AGENTS.md is the team's agreed wording, so its rule 7 binds"      | Its facts bind; a placement rule it restates is an older copy. These rules win; report the difference.        |
| "My bigger group holds every proposed group, so they need no directory"          | A group that swallows proposed groups or shared modules is not one. Propose the `proposed` groups.            |
| "My bigger group, with the proposed ones nested inside, also passes `--layout`"  | Passing proves the bigger group qualifies, not that it replaces them. The `proposed` groups are the layout.   |
| "No boundary rule can keep the SDK out, so no directory"                         | A boundary rule restricts imports between project directories; what a group imports from npm is no reason.    |
| "This peer fits under the cap, the others don't, so it folds"                    | A peer never folds into the importer that composes the set, whatever it weighs.                               |
| "The script lists the group, so it qualifies as one directory"                   | The script counts imports; it cannot name. A group no name fits splits by concern, per rule 7.                |
| "The lazy-load note is a reason the rules don't list"                            | One dynamic import per module is the Peer block: the set stays whole.                                         |
| "Tests are not importers, so every test helper stands"                           | Tests are not importers of the code they test. A test helper's importers are the tests that use it.           |
| "Keep the diff small, we ship today"                                             | The verdict does not change with the schedule. Report it; when to move is the user's call.                    |
