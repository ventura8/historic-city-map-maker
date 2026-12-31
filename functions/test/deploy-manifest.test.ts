/** The deploy artifact's package.json: the root's overrides without what only the root has (`deploy-manifest.mjs`). */
import { createRequire } from 'node:module';

import { describe, expect, it } from 'vitest';

interface Manifest {
    readonly dependencies: Readonly<Record<string, string>>;
    readonly overrides: Readonly<Record<string, unknown>>;
}

const { deployManifest } = createRequire(import.meta.url)('../deploy-manifest.mjs') as {
    readonly deployManifest: (functionsManifest: object, rootManifest: object) => Manifest;
};

const FUNCTIONS = { version: '1.0.0', engines: { node: '24' }, dependencies: { '@hcm/shared': '1.0.0', sharp: '1.2.3' } };

describe('deployManifest', () => {
    it('happyPath_exactOverridesAreKept_scopedOnesToo', () => {
        const overrides = { ws: '8.23.4', glob: { '.': '15.0.14', minimatch: '11.0.26' } };
        const manifest = deployManifest(FUNCTIONS, { overrides });
        expect(manifest.overrides).toEqual(overrides);
        expect(manifest.dependencies).toEqual({ sharp: '1.2.3' });
    });

    it('badPath_aReferenceToARootDependencyIsLeftOut_atAnyDepth', () => {
        const overrides = { braces: '$braces', htmlhint: { glob: '$glob-compat' }, mixed: { a: '$a', b: '1.0.0' } };
        expect(deployManifest(FUNCTIONS, { overrides }).overrides).toEqual({ mixed: { b: '1.0.0' } });
        expect(deployManifest(FUNCTIONS, {}).overrides).toEqual({});
    });
});
