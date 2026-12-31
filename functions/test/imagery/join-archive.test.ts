/**
 * `imagery.join` with `versionIds` (`functions/src/imagery/join-archive.ts`; finding of 2026-11-14, the owner's harti.zip maps): archive
 * maps that are parts of one map become one layer, each part on its own fit. Every check comes before anything is written.
 */
import type { LayerVersionDoc } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { omit } from '../../src/api/objects.js';
import { commonTitle, labelOf, maxzoomOf, rightsOf } from '../../src/imagery/join-archive.js';
import { joinFunction } from '../../src/imagery/join.js';
import { failureOf } from '../admin/world.js';
import { adminCall } from '../publish/fakes.js';
import {
    CITY,
    MAPBOX_USER,
    goldenGeoref,
    goldenOutput,
    readJob,
    readLayer,
    readVersion,
    readyWorld,
    renderedVersion,
    runningJob,
    seedJob,
    seedLayer,
    seedVersion,
    type ImageryWorld,
} from './world.js';

const NORTH = 'ar-mw993zri-s-c7549c8348b5';
const SOUTH = 'rg-mwgrposm-s';
/** The earlier join's source: a join version names at least two parts, as `joinSourceSchema` requires. */
const OLD_JOIN: LayerVersionDoc['source'] = {
    kind: 'join',
    parts: [
        { versionId: NORTH, layerId: 'n', entityId: NORTH },
        { versionId: SOUTH, layerId: 's', entityId: SOUTH },
    ],
};

function archiveMap(layerId: string, label: string, overrides: Partial<LayerVersionDoc> = {}): LayerVersionDoc {
    return renderedVersion({
        layerId,
        jobId: layerId,
        origin: 'archive',
        state: 'published',
        year: 1978,
        label: { ro: label },
        source: { kind: 'archive', archiveId: 'ar-971b77774eee2871', seriesId: 's-c7549c8348b5', sheetCount: 1 },
        georef: { ...goldenGeoref(), method: 'gcps' },
        mapbox: { tilesetId: `${MAPBOX_USER}.hcm-bucharest-${layerId}`, origin: 'mts' },
        ...overrides,
    });
}

async function world(south: Partial<LayerVersionDoc> = {}): Promise<ImageryWorld> {
    const ready = await readyWorld();
    await seedVersion(ready, NORTH, archiveMap('n', 'N'));
    await seedVersion(ready, SOUTH, archiveMap('s', 'S', south));
    await seedLayer(ready, 'n', { currentVersion: NORTH });
    return ready;
}

function join(ready: ImageryWorld, versionIds: readonly string[]) {
    return joinFunction(() => ready.deps).run(adminCall({ cityId: CITY, versionIds }));
}

describe('imagery.join: archive maps', () => {
    it('happyPath_48SheetsJoinUnderTheirSeriesTitle @S-A65-HAPPY-ARCHIVE-48-SHEETS', async () => {
        const ready = await readyWorld();
        const ids = Array.from({ length: 48 }, (_, index) => `ar-sheet-${String(index)}`);
        for (const [index, id] of ids.entries()) {
            await seedVersion(ready, id, archiveMap(`sheet-${String(index)}`, `Plan cadastral 1:2000, 1990, foaia ${String(index + 1)}`));
        }
        await seedLayer(ready, 'sheet-0', { currentVersion: ids[0] });

        const answer = await join(ready, ids);

        const version = await readVersion(ready, answer.jobId);
        expect(version?.label).toEqual({
            ro: 'Plan cadastral 1:2000, 1990, foaia',
            en: 'Plan cadastral 1:2000, 1990, foaia',
        });
        expect((await readJob(ready, answer.jobId))?.params).toMatchObject({ maxzoom: 16 });
    });

    it('happyPath_twoHalvesBecomeANewVersionOfTheFirstPublishedLayerEachOnItsOwnFit @S-A65-HAPPY-ARCHIVE', async () => {
        const ready = await world();

        const answer = await join(ready, [NORTH, SOUTH]);

        expect(answer.layerId).toBe('n');
        const job = await readJob(ready, answer.jobId);
        expect(job).toMatchObject({ type: 'layer-join', waitReason: 'parts', layerId: 'n' });
        expect(job?.params).toEqual({
            parts: [
                { versionId: NORTH, layerId: 'n' },
                { versionId: SOUTH, layerId: 's' },
            ],
            maxzoom: 16,
        });
        const version = await readVersion(ready, answer.jobId);
        expect(version).toMatchObject({ origin: 'join', label: { ro: 'N + S' }, year: 1978 });
        expect(version?.source).toEqual({
            kind: 'join',
            parts: [
                { versionId: NORTH, layerId: 'n', entityId: NORTH },
                { versionId: SOUTH, layerId: 's', entityId: SOUTH },
            ],
        });
        expect((await readVersion(ready, SOUTH))?.partOf).toBe(answer.jobId);
        expect((await readLayer(ready, 'n'))?.pendingVersion).toBe(answer.jobId);
    });
});

describe('imagery.join: archive sheet validation', () => {
    it('badPath_aMapWithNoPointsOfItsOwnIsRefusedInPlainWordsAndNothingIsWritten @S-A65-BAD-ARCHIVE-NO-POINTS', async () => {
        const ready = await world();
        await seedVersion(ready, SOUTH, omit(archiveMap('s', 'S'), ['georef']));

        expect((await failureOf(join(ready, [NORTH, SOUTH]))).details).toMatchObject({
            code: 'apiError.imagery.joinNeedsPoints',
            params: { map: 'S' },
        });
        expect((await readVersion(ready, NORTH))?.partOf).toBeUndefined();
    });

    it('badPath_twoVersionsOfOneMapAreRefused', async () => {
        const ready = await world({ layerId: 'n' });

        expect((await failureOf(join(ready, [NORTH, SOUTH]))).details).toMatchObject({ code: 'apiError.imagery.joinSameLayer' });
    });

    it('badPath_aUsgsFrameOrAMapNoLongerUsableIsNoArchivePart', async () => {
        const ready = await world({ state: 'rejected' });

        expect((await failureOf(join(ready, [NORTH, SOUTH]))).details).toMatchObject({ code: 'apiError.imagery.joinPartGone' });
    });
});

describe('imagery.join: extending and rebuilding an archive join', () => {
    it('happyPath_aJoinRebuiltWithASheetMoreStaysOnItsLayer @S-A65-HAPPY-ARCHIVE-ADD-SHEETS', async () => {
        const ready = await world({ state: 'joined', partOf: 'old-join' });
        await seedVersion(ready, NORTH, archiveMap('n', 'N', { state: 'superseded', partOf: 'old-join' }));
        await seedVersion(ready, 'old-join', archiveMap('n', 'N + S', { origin: 'join', source: OLD_JOIN }));
        await seedVersion(ready, 'ar-west', archiveMap('w', 'W'));

        const answer = await join(ready, [SOUTH, NORTH, 'ar-west']);

        expect(answer.layerId).toBe('n');
        expect((await readVersion(ready, 'ar-west'))?.partOf).toBe(answer.jobId);
    });

    it('extends the current mosaic without reading its original sheets @S-A65-HAPPY-ARCHIVE-ADD-SHEETS', async () => {
        const ready = await readyWorld();
        await seedVersion(ready, 'old-join', archiveMap('n', 'N + S', { origin: 'join', source: OLD_JOIN }));
        await seedLayer(ready, 'n', { currentVersion: 'old-join' });
        await seedVersion(ready, 'ar-west', archiveMap('w', 'W'));

        const answer = await join(ready, ['old-join', 'ar-west']);

        expect(answer.layerId).toBe('n');
        expect((await readJob(ready, answer.jobId))?.params['parts']).toEqual([
            { versionId: 'old-join', layerId: 'n' },
            { versionId: 'ar-west', layerId: 'w' },
        ]);
        expect((await readVersion(ready, answer.jobId))?.source).toEqual({
            kind: 'join',
            parts: [...OLD_JOIN.parts, { versionId: 'ar-west', layerId: 'w', entityId: 'ar-west' }],
        });
    });

    it('refuses another version of an existing sheet @S-A65-BAD-ARCHIVE-ADD-SHEETS', async () => {
        const ready = await world();
        await seedVersion(ready, 'old-join', archiveMap('n', 'N + S', { origin: 'join', source: OLD_JOIN }));
        expect((await failureOf(join(ready, ['old-join', SOUTH]))).details).toMatchObject({ code: 'apiError.imagery.joinSameLayer' });
    });

    it('happyPath_aJoinRunAgainWithTheSamePartsStaysOnItsOwnLayer @S-A65-HAPPY-ARCHIVE-JOIN-AGAIN', async () => {
        const ready = await world({ state: 'joined', partOf: 'old-join' });
        await seedVersion(ready, NORTH, archiveMap('n', 'N', { state: 'joined', partOf: 'old-join' }));
        await seedVersion(ready, 'old-join', archiveMap('both', 'N + S', { origin: 'join', source: OLD_JOIN }));
        await seedLayer(ready, 'both', { currentVersion: 'old-join' });

        const answer = await join(ready, [NORTH, SOUTH]);

        expect(answer.layerId).toBe('both');
        expect((await readLayer(ready, 'both'))?.pendingVersion).toBe(answer.jobId);
    });
});

describe('imagery.join: archive join layer selection', () => {
    it('badPath_aJoinStampedByAJoinNotPublishedGetsANewLayer @S-A65-BAD-ARCHIVE-JOIN-AGAIN', async () => {
        const ready = await readyWorld();
        await seedVersion(ready, NORTH, archiveMap('n', 'N', { state: 'joined', partOf: 'old-join' }));
        await seedVersion(ready, SOUTH, archiveMap('s', 'S', { state: 'joined', partOf: 'old-join' }));
        await seedVersion(ready, 'old-join', archiveMap('both', 'N + S', { origin: 'join', state: 'rejected', source: OLD_JOIN }));

        const answer = await join(ready, [NORTH, SOUTH]);

        expect(answer.layerId).not.toBe('both');
    });

    it('badPath_aSupersededMapNoJoinHeldIsGone @S-A65-BAD-ARCHIVE-ADD-SHEETS', async () => {
        const ready = await world({ state: 'superseded' });

        expect((await failureOf(join(ready, [NORTH, SOUTH]))).details).toMatchObject({ code: 'apiError.imagery.joinPartGone' });
    });

    it('badPath_oneMapAloneIsNoJoin', async () => {
        const ready = await world();

        expect((await failureOf(join(ready, [NORTH, NORTH]))).details).toMatchObject({ code: 'apiError.invalidRequest' });
    });

    it('badPath_aLayerWithAVersionOnItsWayRefusesTheJoin', async () => {
        const ready = await world();
        await seedLayer(ready, 'n', { currentVersion: NORTH, pendingVersion: 'rg-other' });

        expect((await failureOf(join(ready, [NORTH, SOUTH]))).details).toMatchObject({ code: 'apiError.imagery.joinLayerBusy' });
    });

    it('happyPath_aJoinThatFailedHoldsTheLayerNoMore @S-A65-HAPPY-ARCHIVE', async () => {
        const ready = await world();
        await seedJob(ready, 'jn-failed', runningJob({ status: 'failed' }));
        await seedLayer(ready, 'n', { currentVersion: NORTH, pendingVersion: 'jn-failed' });

        const answer = await join(ready, [NORTH, SOUTH]);

        expect((await readLayer(ready, 'n'))?.pendingVersion).toBe(answer.versionId);
    });

    it('happyPath_withNoPartPublishedTheJoinReservesALayerOfItsOwn', async () => {
        const ready = await readyWorld();
        await seedVersion(ready, NORTH, archiveMap('n', 'N', { state: 'awaiting_approval' }));
        await seedVersion(ready, SOUTH, archiveMap('s', 'S', { state: 'awaiting_approval', output: { ...goldenOutput(), maxzoom: 18 } }));

        const answer = await join(ready, [NORTH, SOUTH]);

        expect(answer.layerId).not.toBe('n');
        expect((await readJob(ready, answer.jobId))?.params).toMatchObject({ maxzoom: 18 });
    });
});

describe('maxzoomOf', () => {
    it('happyPath_aFineSheetDeterminesTheJoinZoomEvenWhenItsTilesStoppedAt17', () => {
        const version = archiveMap('sheet', '1990');
        const nativeResolution = { crsMetresPerPixel: 0.16, metresPerPixel: 0.11, width: 800, height: 900, measuredAt: version.createdAt };
        const output = { ...goldenOutput(), maxzoom: 17 };
        expect(maxzoomOf([{ version: { output } }, { version: { output, nativeResolution } }])).toBe(20);
    });

    it('happyPath_noOutputUsesTheDefaultAndExtremesClamp', () => {
        expect(maxzoomOf([{ version: {} }, { version: {} }])).toBe(17);
        expect(maxzoomOf([{ version: { output: { ...goldenOutput(), maxzoom: 4 } } }])).toBe(10);
        expect(maxzoomOf([{ version: { output: { ...goldenOutput(), maxzoom: 30 } } }])).toBe(22);
    });
});

describe('a join of archive maps: its title and credit', () => {
    const part = (ro: string, rights?: LayerVersionDoc['rights']) => ({ version: archiveMap('x', ro, { rights }) });

    it('happyPath_aSeriesSheetsJoinUnderTheSeriesTitleAndCredit @S-A65-HAPPY-ARCHIVE-CREDIT', () => {
        const rights = { licence: 'CC-BY-4.0' as const, state: 'clear' as const, author: 'AIGA', year: '2017' };
        const parts = [part('Ortofotoplan 2017 57_32'), part('Ortofotoplan 2017 57_33', rights)];

        expect(labelOf(parts)).toEqual({ ro: 'Ortofotoplan 2017', en: 'Ortofotoplan 2017' });
        expect(rightsOf(parts)).toEqual(rights);
        expect(commonTitle(['Plan (n)', 'Plan (s)'])).toBe('Plan');
        expect(commonTitle(['Plan -', 'Plan -'])).toBe('Plan');
    });

    it('badPath_mapsWithNoSharedTitleKeepEveryNameAndNoRights @S-A65-BAD-ARCHIVE-CREDIT', () => {
        const parts = [part('N'), part('S')];

        expect(labelOf(parts).ro).toBe('N + S');
        expect(rightsOf(parts)).toBeUndefined();
        expect(commonTitle([])).toBe('');
    });

    it('badPath_aLongSeriesWithNoSharedTitleBecomesItsCommonStartAndCount', () => {
        const sheets = (prefix: string) => Array.from({ length: 15 }, (_, index) => part(`${prefix}${String(index)} foaia lungă de hartă`));

        // The labels share " Plan" inside their first word: cut back to the space before it, then trimmed away.
        expect(labelOf(sheets(' Plan'))).toEqual({ ro: '(15 foi)', en: '(15 sheets)' });
        expect(labelOf(sheets('Plan')).ro).toBe('(15 foi)');
        // A first label that is all the labels share is the start as it is.
        expect(labelOf([part(''), ...sheets('Z')]).ro).toBe('(16 foi)');
    });
});

describe('imagery.join: onto a target layer', () => {
    async function recordedJoin() {
        const ready = await world({ state: 'failed', error: { code: 'apiError.imagery.cityNotFound' } });
        await seedVersion(ready, 'old-join', archiveMap('n', 'Both', { origin: 'join', source: OLD_JOIN }));
        await seedLayer(ready, 'n', { currentVersion: 'old-join' });
        return ready;
    }

    function rejoin(ready: ImageryWorld) {
        return joinFunction(() => ready.deps).run(adminCall({ cityId: CITY, versionIds: [NORTH, SOUTH], targetLayerId: 'n' }));
    }

    it('happyPath_archiveRejoinUsesTheCurrentSheetAndKeepsTheMosaicLayer @S-A65-HAPPY-LAYER-ARCHIVE-REJOIN', async () => {
        const ready = await recordedJoin();
        await seedVersion(ready, 'south-new', archiveMap('s', 'South'));
        await seedLayer(ready, 's', { currentVersion: 'south-new' });

        const answer = await rejoin(ready);

        expect(await readLayer(ready, 'n')).toMatchObject({ currentVersion: 'old-join', pendingVersion: answer.versionId });
        expect((await readJob(ready, answer.jobId))?.params).toMatchObject({
            parts: [
                { layerId: 'n', versionId: NORTH },
                { layerId: 's', versionId: 'south-new' },
            ],
        });
        expect((await readVersion(ready, SOUTH))?.partOf).toBeUndefined();
    });

    it('badPath_archiveRejoinWithNoUsableSheetKeepsThePublishedMosaic @S-A65-BAD-LAYER-ARCHIVE-REJOIN', async () => {
        const ready = await recordedJoin();

        expect((await failureOf(rejoin(ready))).details).toMatchObject({ code: 'apiError.imagery.joinPartGone' });
        expect((await readLayer(ready, 'n'))?.pendingVersion).toBeUndefined();
        expect((await readVersion(ready, NORTH))?.partOf).toBeUndefined();
    });

    it('happyPath_newSheetsJoinOntoATargetLayerAndAWaitingJoinGivesWay @S-A65-HAPPY-JOIN-TARGET', async () => {
        const ready = await world();
        await seedLayer(ready, 'plan-1911', { currentVersion: 'jn-old' });
        await seedJob(
            ready,
            'jn-wait',
            runningJob({ type: 'layer-join', status: 'awaiting_approval', layerId: 'plan-1911', versionId: 'jn-wait' }),
        );
        await seedVersion(
            ready,
            'jn-wait',
            renderedVersion({ jobId: 'jn-wait', layerId: 'plan-1911', origin: 'join', source: OLD_JOIN, state: 'awaiting_approval' }),
        );
        await seedLayer(ready, 'plan-1911', { currentVersion: 'jn-old', pendingVersion: 'jn-wait' });

        const east = 'ar-east';
        await seedVersion(ready, east, archiveMap('e', 'E'));
        const answer = await joinFunction(() => ready.deps).run(
            adminCall({ cityId: CITY, versionIds: [SOUTH, east], targetLayerId: 'plan-1911' }),
        );

        expect(answer.layerId).toBe('plan-1911');
        expect((await readVersion(ready, 'jn-wait'))?.state).toBe('rejected');
        expect((await readJob(ready, 'jn-wait'))?.status).toBe('cancelled');
        expect((await readLayer(ready, 'plan-1911'))?.pendingVersion).toBe(answer.versionId);
        const parts = [
            { versionId: SOUTH, layerId: 's' },
            { versionId: east, layerId: 'e' },
        ];
        expect(await readJob(ready, answer.jobId)).toMatchObject({ layerId: 'plan-1911', params: { parts } });
        expect((await readVersion(ready, answer.versionId))?.source).toEqual({
            kind: 'join',
            parts: parts.map((part) => ({ ...part, entityId: part.versionId })),
        });
    });

    it('badPath_aMissingTargetOrOneWithARunningVersionRefusesTheJoin @S-A65-BAD-JOIN-TARGET', async () => {
        const ready = await world();
        const onto = (targetLayerId: string) =>
            joinFunction(() => ready.deps).run(adminCall({ cityId: CITY, versionIds: [NORTH, SOUTH], targetLayerId }));
        expect((await failureOf(onto('gone'))).details).toMatchObject({ code: 'apiError.notFound' });

        await seedJob(ready, 'rg-run', runningJob({ layerId: 'busy' }));
        await seedLayer(ready, 'busy', { currentVersion: NORTH, pendingVersion: 'rg-run' });
        expect((await failureOf(onto('busy'))).details).toMatchObject({ code: 'apiError.imagery.joinLayerBusy' });
        expect((await readJob(ready, 'rg-run'))?.status).not.toBe('cancelled');
    });
});
