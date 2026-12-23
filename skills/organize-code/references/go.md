# Go

Code is placed at two levels: a file inside its package, and a package inside the module. The rules
apply at both. A file's **users** are the other files of its package that refer to a name it
declares. A package's **users** are the project packages that import it. `_test.go` files and
package `main` are never users. Folding a package moves its files into another package and deletes
its directory.

## Packages and rule 7

A directory is a package, so rule 7 judges packages:

- A package that qualifies under rule 7's first kind stands whatever its user count.
- Any other package is placed by rule 3: one user → it folds into that user unless a block applies;
  two or more users, one of which every other user imports → that user is its home, and it folds in
  by rule 3 (the names the home does not use are placed first) unless a block applies; no users
  (`main`, the entry point) or any other two or more → it stands. The script prints these as `pkg`
  lines (`one-user`, `home`, `stands`).
- Never add a directory that holds only other package directories, except `cmd/` and `internal/`. So
  a qualifying group gets no directory of its own: its first-kind packages stand where they are, and
  a second-kind package that rule 3 leaves standing moves under `internal/` (below). `proposed`
  lines name the group; they are not directories to create in Go.

## Blocks

Rule 4's blocks, plus two:

- **Build.** The file carries a build constraint its target does not: a `//go:build` line, or an
  operating-system or architecture suffix in its name.
- **Package.** A package whose files hold more code lines in total than the file cap stands.

## Re-exports

None. Rule 8 applies as a ban on forwarding: a package never re-declares another package's name
(`type X = other.X`, a variable holding another package's function) to re-export it.

## Generic-helpers module

None. `util` is a pool name; shared code goes to its home by rule 2.

## Boundary rule

`internal/` carries a second-kind package's rule: the compiler lets only code rooted at the parent
of `internal/` import it. Place the package at `<consumer>/internal/<name>`; when the consumer sits
inside the group, under its importers' `internal/`.

## Tests

The tests of `x.go` live in `x_test.go`. When code moves, its tests move to the test file of its new
home in the same change. A `_test.go` file has its own cap, and rules 5 and 6 apply to it unchanged.
