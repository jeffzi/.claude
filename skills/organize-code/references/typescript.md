# TypeScript

## Importers

A module's importers are the project modules that name it in a static `import`, an `import type`, an
`export … from`, or a dynamic `import()`: relative (`./x.js` stands for `x.ts`, a directory for its
`index.ts`), through a tsconfig `paths` alias, or through a workspace package's `exports`. Imports
inside comments and strings do not count.

Not importers for rules 1-3 of code outside the test tree (a test helper's importers are its tests):
tests (`*.test.ts`, `*.spec.ts`, files under `tests/`), files under `scripts/`, and the package
entries (the modules `package.json` `exports` and `bin` point to). A module nothing else imports
stands.

## Re-exports

Only a package entry re-exports, and only its public API; a directory holds no `index.ts` unless it
is one. Every other module exports only names it defines, never `export … from`.

## Generic-helpers module

`src/utils.ts`. Its admission test allows `node:` built-ins only.

## Boundary rule

fallow's `boundaries` section carries a second-kind directory's rule. A file belongs to the first
zone whose `patterns` match it, so list the directory's zone before the broader zone that covers it.
A zone may import its own files and the zones its rule's `allow` names; a zone with no rule is
unrestricted. So the directory gets a zone, and every other zone's rule leaves it out of `allow`
except the consumer's zone (a module consumer gets a zone of its own):

```json
{
  "zones": [
    { "name": "commands", "patterns": ["src/commands/**"] },
    { "name": "cli", "patterns": ["src/cli.ts"] },
    { "name": "lib", "patterns": ["src/**"] }
  ],
  "rules": [
    { "from": "cli", "allow": ["commands", "lib"] },
    { "from": "lib", "allow": [] },
    { "from": "commands", "allow": ["lib"] }
  ]
}
```

## Tests

A module's tests live in its test file. When the module folds or moves, its tests move to the test
file of its new home in the same change; a `tests/` tree that mirrors `src/` follows the move.
