/**
 * An old archive version's missing sheets read from its layout (`src/imagery/legacy-sheets.ts`; S-A-*-MISSING-SHEETS): once per
 * layout revision, empty until the file arrives, nothing for a version that names its own or is no stitched archive.
 */
import { RASTER_PATHS, type LayerVersionDoc } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import type { Stored } from '../../src/content/services.js';
import type { FilePort } from '../../src/imagery/files.js';
import { LegacySheets } from '../../src/imagery/legacy-sheets.js';
import { settle } from '../app/fakes.js';
import { CITY, golden, imageryWorld } from './world.js';

const LAYER = 'atlas-1911';
const ID = 'atlas-v1';

function stored(data: Record<string, unknown>): Stored<LayerVersionDoc> {
    return {
        id: ID,
        path: `versions/${ID}`,
        version: '1',
        pending: false,
        data: { layerId: LAYER, ...data },
    } as unknown as Stored<LayerVersionDoc>;
}

const ARCHIVE = { source: { kind: 'archive', archiveId: 'a1', seriesId: 's1' }, help: { stitched: { layout: { revision: 2 } } } };

function withLayout(names: readonly string[]) {
    const world = imageryWorld();
    const sample = golden('layout.sample.json') as { sheets: { name: string }[] };
    const sheets = names.map((name, index) => ({ ...sample.sheets[index % sample.sheets.length], name }));
    world.files.put(RASTER_PATHS.version(CITY, LAYER, ID, 'layout.json'), JSON.stringify({ ...sample, sheets }));
    let arrived = 0;
    const legacy = new LegacySheets(world.files, CITY, () => {
        arrived += 1;
    });
    return { legacy, arrived: () => arrived };
}

describe('the missing sheets of an archive version imported before they were recorded', () => {
    it('happyPath_readOnceFromTheLayoutThenKept', async () => {
        const { legacy, arrived } = withLayout(['atlas/r1c1.jpg', 'atlas/r3c1.jpg']);
        const doc = stored(ARCHIVE);

        expect(legacy.of(doc)).toEqual([]);
        await expect.poll(arrived).toBe(1);
        expect(legacy.of(doc)).toEqual(['r2']);
        expect(arrived()).toBe(1);
        expect(legacy.view(doc, { label: 'atlas' })).toEqual({ label: 'atlas', missingSheets: ['r2'] });
        expect(legacy.view(stored({ source: { kind: 'upload' } }), { label: 'scan' })).toEqual({ label: 'scan' });
    });

    it('badPath_aVersionNamingItsOwnOrNotAStitchedArchiveReadsNothing', async () => {
        const { legacy, arrived } = withLayout(['atlas/r1c1.jpg', 'atlas/r3c1.jpg']);

        expect(legacy.of(stored({ ...ARCHIVE, source: { ...ARCHIVE.source, missingSheets: ['Seria 10'] } }))).toBeUndefined();
        expect(legacy.of(stored({ source: { kind: 'upload' } }))).toBeUndefined();
        expect(legacy.of(stored({ source: ARCHIVE.source }))).toBeUndefined();
        await settle();
        expect(arrived()).toBe(0);
    });

    it('badPath_anUnreadableOrMissingLayoutLeavesTheListEmpty', async () => {
        let arrived = 0;
        const count = (): void => {
            arrived += 1;
        };
        const offline = { read: () => Promise.reject(new Error('offline')) } as unknown as FilePort;
        const failing = new LegacySheets(offline, CITY, count);
        const missing = new LegacySheets(imageryWorld().files, CITY, count);

        expect(failing.of(stored(ARCHIVE))).toEqual([]);
        expect(missing.of(stored(ARCHIVE))).toEqual([]);
        await settle();
        expect([failing.of(stored(ARCHIVE)), missing.of(stored(ARCHIVE)), arrived]).toEqual([[], [], 0]);
    });
});
