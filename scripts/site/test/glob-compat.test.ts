import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import process from 'node:process';
import type { Readable } from 'node:stream';

import { afterEach, describe, expect, it } from 'vitest';

import { ROOT, cleanup, temporaryDir } from './support.js';

interface GlobOptions {
    cwd?: string;
    dot?: boolean;
    ignore?: string[];
    nodir?: boolean;
    signal?: AbortSignal;
}

interface CompatGlob {
    globStream(pattern: string | string[], options?: GlobOptions): Readable;
    globSync(pattern: string, options?: GlobOptions): string[];
}

const require = createRequire(import.meta.url);
const htmlhintRequire = createRequire(require.resolve('htmlhint/package.json'));
const compat = htmlhintRequire('glob') as CompatGlob;
const upstreamRequire = createRequire(require.resolve('glob-compat'));
const upstream = upstreamRequire('glob-upstream') as Record<string, unknown>;

function fixture(): string {
    const cwd = temporaryDir();
    for (const name of ['page.html', 'nested/page.html', '.hidden.html', 'ignored/page.html', 'node_modules/page.html']) {
        const file = join(cwd, name);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, '<!DOCTYPE html><html lang="en"><head><title>Fixture</title></head><body></body></html>');
    }
    mkdirSync(join(cwd, 'directory.html'));
    return cwd;
}

function collect(stream: Readable): Promise<string[]> {
    return new Promise((resolve, reject) => {
        const files: string[] = [];
        stream.on('data', (file: string) => files.push(file));
        stream.on('error', reject);
        stream.on('end', () => {
            files.sort((left, right) => left.localeCompare(right));
            resolve(files);
        });
    });
}

function hint(cwd: string): ReturnType<typeof spawnSync> {
    return spawnSync(process.execPath, [join(ROOT, 'node_modules/htmlhint/bin/htmlhint'), '**/*.html'], {
        cwd,
        encoding: 'utf8',
    });
}

afterEach(cleanup);

describe('HTMLHint glob compatibility', () => {
    it('happyPath_reexportsEveryUpstreamExportWithoutChangingOtherConsumers', () => {
        expect(compat).toMatchObject(upstream);
        expect(require.resolve('glob-compat')).toBe(htmlhintRequire.resolve('glob'));
        const firebaseRequire = createRequire(require.resolve('firebase-tools/package.json'));
        expect(firebaseRequire.resolve('glob')).not.toBe(htmlhintRequire.resolve('glob'));
    });

    it('happyPath_streamsRelativeFilesWithHtmlhintsOptionsAndEnds', async () => {
        const options = { cwd: fixture(), dot: false, nodir: true, ignore: ['**/node_modules/**', 'ignored/**'] };
        expect(await collect(compat.globStream('**/*.html', options))).toEqual(['nested/page.html', 'page.html']);
        const files = compat.globSync('**/*.html', options).toSorted((left, right) => left.localeCompare(right));
        expect(files).toEqual(['nested/page.html', 'page.html']);
    });

    it('happyPath_handlesEmptyMatchesPatternArraysAndDefaultOptions', async () => {
        const cwd = fixture();
        expect(await collect(compat.globStream('missing-*.html', { cwd }))).toEqual([]);
        expect(await collect(compat.globStream(['page.html', '.hidden.html'], { cwd, dot: true }))).toEqual(['.hidden.html', 'page.html']);
        expect(await collect(compat.globStream(join(cwd, 'page.html')))).toEqual([join(cwd, 'page.html')]);
    });

    it('badPath_emitsTraversalErrorsToListenersInsteadOfEndingSuccessfully', async () => {
        const reason = new Error('fixture traversal cancelled');
        const stream = compat.globStream('**/*.html', { cwd: fixture(), signal: AbortSignal.abort(reason) });
        await expect(collect(stream)).rejects.toThrow('fixture traversal cancelled');
        expect(stream.readableEnded).toBe(false);
    });

    it('happyPath_theInstalledCliLintsMatchingFiles', () => {
        const result = hint(fixture());
        expect(result.status).toBe(0);
        expect(String(result.stdout)).toContain('no errors found');
    });

    it('badPath_theInstalledCliStillRejectsInvalidHtml', () => {
        const cwd = fixture();
        writeFileSync(join(cwd, 'invalid.html'), '<html><head></head><body><img src="image.png"></body></html>');
        const result = hint(cwd);
        expect(result.status).toBe(1);
        expect(String(result.stdout)).toContain('error');
    });
});
