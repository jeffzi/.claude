# Python

## Importers

A module's importers are the project modules that import it, absolutely or relatively, at module
level, inside a function, or under `if TYPE_CHECKING:`, including a parenthesized multi-line `from …
import (…)`. `from pkg import name` imports the submodule `pkg/name.py` when one exists, else
`pkg/__init__.py`. Imports inside comments and docstrings do not count.

Not importers of code outside the test tree (a test helper's importers are its tests): tests
(`test_*.py`, `*_test.py`, `conftest.py`, files under `tests/`), `__main__.py` and `__init__.py`. A
module nothing else imports (a console-script target, a `python -m` target) stands.

## Packages and re-exports

A directory is a package. Its `__init__.py` holds no code beyond a docstring, except the top-level
package's, which may re-export its public API; no project module imports from it. Every other
module's `__all__` lists only names it defines. When folding leaves a package with one module, the
package becomes that module.

## Generic-helpers module

`utils.py`. Its admission test allows the standard library only.

## Boundary rule

An import-linter `protected` contract carries a second-kind package's rule, run by the project's
import-linter hook:

```toml
[tool.importlinter]
root_package = "atc"

[[tool.importlinter.contracts]]
name = "Only the CLI imports the commands"
type = "protected"
protected_modules = ["atc.commands"]
allowed_importers = ["atc.cli"]
```

`as_packages` defaults to true: the protected package's own modules may import one another, and the
allowed importer's submodules count as allowed. When the consumer sits inside the package, list the
consumer's importers in `allowed_importers`.

## Tests

A module's tests live in its test file. When the module folds or moves, its tests move to the test
file of its new home in the same change.
