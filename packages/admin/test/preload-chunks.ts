/**
 * Loads the georeferencer's lazy chunk before every admin test file. The store fetches it with a dynamic `import()` it does not
 * await on every path (a ghost, the linked views), so a file could end with the import still in flight; with the shared module
 * graph (`isolate: false`) the next file of the worker then failed to load with Vitest's EnvironmentTeardownError
 * ("Cannot load .../georef/ghost.ts ... after the environment was torn down"), depending on file order (docs/LESSONS.md).
 * Loaded here once per worker, every later `import()` of it resolves from the module cache.
 */
await import('../src/georef/georef-extras.js');
