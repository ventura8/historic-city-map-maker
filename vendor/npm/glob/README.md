# Glob stream compatibility for HTMLHint

HTMLHint 1.9.2 calls `globStream(pattern, { cwd, dot: false, ignore, nodir: true })` and listens for `data`, `error` and `end`. Glob 15 removed the stream API; downgrading to glob 14 would restore an advisory. This CommonJS package re-exports every glob 15 export and adds only `globStream`, using `Readable.from(globIterate(pattern, options), { objectMode: true })`. Glob still handles matching, traversal and options. Node forwards iterator failures as stream errors, ends after exhaustion, and supplies backpressure. This is the subset of glob 14's stream contract that HTMLHint uses, not a replacement for Minipass-specific methods.

The root installs this folder as `glob-compat`; only HTMLHint's `glob` is overridden with `$glob-compat`. The implementation imports `glob-upstream`, an npm alias for the already locked glob 15.0.21 archive. Using a different dependency name prevents HTMLHint's descendant override from recursively replacing the implementation with itself. Its minimatch override keeps the same 11.0.33 floor as the other glob 15 consumers. No upstream source is copied or changed. Remove this package when HTMLHint supports glob 15's iterator API directly.

## Consumer audit (2026-12-31)

The installed dependency sources and root lockfile were inspected, including CommonJS and ESM entry points:

| Consumer | Calls | Glob 15 compatibility |
| --- | --- | --- |
| HTMLHint CLI and formatter | `globStream`, `globSync` | Stream adapted here; sync re-exported unchanged |
| Firebase Tools | `glob`, `sync` | Retained |
| rimraf | `glob`, `globSync` | Retained |
| exegesis, archiver-utils | `sync` | Retained |
| ajv's development template compiler | `sync` | Retained; not a runtime dependency edge |
| nan's development migration script | callable callback form | Already obsolete before 15; glob is only a development dependency, absent from nan's installed dependency graph |

No other installed runtime consumer uses `globStream`, `globStreamSync`, stream aliases or `Glob.stream`. `glob`, `globSync`, `globIterate` and `globIterateSync` remain exported in 15. The compatibility tests sit beside the vendored install-bundle tests in `scripts/site/test/glob-compat.test.ts`; they exercise the installed HTMLHint resolution, preserved exports, stream options, empty results, error events, and successful/failing CLI invocations.

## Updating

Bump the alias in `package.json` here and the root's `glob` and `glob-upstream` overrides together. In a lockfile resolved from scratch npm writes HTMLHint's link as `node_modules/htmlhint/vendor/npm/glob` (a path that does not exist, so HTMLHint then finds the hoisted glob 15 and fails on `globStream`): set `"resolved": "vendor/npm/glob"` for `node_modules/htmlhint/node_modules/glob`, drop the wrong entry and run `npm ci`. The `htmlhint` gate and `scripts/site/test/glob-compat.test.ts` prove the link.
