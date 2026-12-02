// M20 §23 (docs/research/M20-import-local.md §23): Replace layers from files on a computer, the rows the owner pastes and the
// city's queued replacements live, over the fake store and the fake callables.
import { FIRESTORE_PATHS } from '@hcm/shared';
import { describe, expect, it } from 'vitest';

import { parseRows } from '../../src/archive/replace-model.js';
import { createReplaceFeed } from '../../src/archive/replace-feed.js';
import { failure } from '../app/fakes.js';
import { at, CITY, contentWorld } from '../content/world.js';

const T0 = '2026-12-02T08:00:00.000Z';
const DOWNLOADS = '/home/owner/Downloads';

function item(more: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        ...{ layerId: 'plan-1911', path: `${DOWNLOADS}/plan 1911.tif`, state: 'queued' },
        ...{ createdBy: 'admin-uid', createdAt: at(T0), updatedBy: 'admin-uid', updatedAt: at(T0), ...more },
    };
}

async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('the pasted rows', () => {
    it('happyPath_eachLineIsALayerAPathAndMaybeAComputerBlankAndHashLinesSkipped', () => {
        const text = `# order 1\nplan-1911\t${DOWNLOADS}/plan 1911.tif\tNUC\r\n\n1974-02\t${DOWNLOADS}/harti.zip:Harti/1974/\n`;

        expect(parseRows(text)).toEqual({
            items: [
                { layerId: 'plan-1911', path: `${DOWNLOADS}/plan 1911.tif`, machine: 'NUC' },
                { layerId: '1974-02', path: `${DOWNLOADS}/harti.zip:Harti/1974/` },
            ],
        });
    });

    it('badPath_aLineWithoutATabAnOddComputerOrTooManyPartsIsNamedByItsNumber', () => {
        const text = `plan-1911 ${DOWNLOADS}/a.tif\nok\t${DOWNLOADS}/b.tif\nx\t${DOWNLOADS}/c.tif\tbad name\nx\t/d\tNUC\textra`;

        expect(parseRows(text)).toEqual({ badLines: [1, 3, 4] });
        expect(parseRows('\n# only a note\n')).toEqual({ empty: true });
        const many = Array.from({ length: 51 }, (_, n) => `layer-${String(n)}\t${DOWNLOADS}/${String(n)}.tif`).join('\n');
        expect(parseRows(many)).toEqual({ tooMany: 51 });
    });
});

describe('the replacements feed', () => {
    it('happyPath_queueSendsTheRowsAndTheItemsShowLiveNewestFirst @S-A236-HAPPY-CARD', async () => {
        const world = contentWorld();
        world.store.docs.set(FIRESTORE_PATHS.localImport(CITY, 'li-a-old'), item({ state: 'failed', reason: 'outside-folders' }));
        world.callables.answer('imagery.queueLocalReplace', () => ({ items: [{ id: 'li-b-new', layerId: 'plan-1911' }] }));
        const feed = createReplaceFeed(world.services);
        feed.start();
        await settle();

        expect(feed.state.rows).toEqual([
            expect.objectContaining({ id: 'li-a-old', state: 'failed', reason: 'outside-folders', machine: null, versionId: null }),
        ]);
        await expect(feed.intents.queue(`plan-1911\t${DOWNLOADS}/plan 1911.tif\tnuc`)).resolves.toBe(true);
        expect(world.callables.calls.at(-1)?.request).toEqual({
            cityId: CITY,
            items: [{ layerId: 'plan-1911', path: `${DOWNLOADS}/plan 1911.tif`, machine: 'nuc' }],
        });
        expect(feed.state.outcome).toEqual({ kind: 'queued', count: 1 });
        world.store.put(FIRESTORE_PATHS.localImport(CITY, 'li-b-new'), item({ state: 'waiting', jobId: 'ar-job', machine: 'nuc' }));
        await settle();
        expect(feed.state.rows.map((row) => [row.id, row.state, row.versionId])).toContainEqual(['li-b-new', 'waiting', 'ar-job']);
        feed.stop();
        expect(world.store.listeners()).toBe(0);
    });

    it('badPath_badLinesQueueNothingAndARefusalIsSaid @S-A236-BAD-CARD', async () => {
        const world = contentWorld();
        world.callables.fail('imagery.queueLocalReplace', failure('failed-precondition', 'apiError.imagery.localQueued'));
        const feed = createReplaceFeed(world.services);
        feed.start();
        await settle();

        await expect(feed.intents.queue('not a row')).resolves.toBe(false);
        expect(feed.state.outcome).toEqual({ kind: 'badLines', lines: [1] });
        expect(world.callables.calls.filter((call) => call.name === 'imagery.queueLocalReplace')).toHaveLength(0);
        await expect(feed.intents.queue(`plan-1911\t${DOWNLOADS}/a.tif`)).resolves.toBe(false);
        expect(feed.state.refusal).not.toBeNull();
        expect(feed.state.queueing).toBe(false);
        feed.intents.retry();
        feed.stop();
    });
});
