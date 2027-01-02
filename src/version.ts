/**
 * Package version. package.json is the single source of truth.
 *
 * This module sits one level below the package root in both layouts that run
 * it: src/version.ts (source and ts-jest) and dist/version.js (the compiled
 * package). The relative path '../package.json' therefore resolves to the
 * package's own manifest in both, and in an installed npm tarball, because npm
 * always ships package.json. The path does not depend on the process working
 * directory.
 *
 * `require` is used instead of a JSON import because tsconfig sets
 * rootDir to ./src, which rejects importing ../package.json.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const manifest: { version: string } = require('../package.json');

export const version: string = manifest.version;
