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

        expect(parseRows(text, 'desk')).toEqual({
            items: [
                { layerId: 'plan-1911', path: `${DOWNLOADS}/plan 1911.tif`, machine: 'NUC' },
                { layerId: '1974-02', path: `${DOWNLOADS}/harti.zip:Harti/1974/`, machine: 'desk' },
            ],
        });
    });

    it('uses the picker for a blank third column and leaves the machine unset for any computer', () => {
        const path = `${DOWNLOADS}/map.tif`;
        const row = `plan-1911\t${path}\t  `;
        expect(parseRows(row, 'desk')).toEqual({ items: [{ layerId: 'plan-1911', path, machine: 'desk' }] });
        expect(parseRows(row, '')).toEqual({ items: [{ layerId: 'plan-1911', path }] });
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
        const workers = FIRESTORE_PATHS.workers(CITY);
        const worker = {
            ...{ uid: 'owner', version: '1', state: 'idle', startedAt: at(T0), lastSeenAt: at(T0) },
            updatedAt: at(T0),
            updatedBy: 'owner',
        };
        world.store.docs.set(`${workers}/connected`, { ...worker, host: 'nuc' });
        world.store.docs.set(`${workers}/second`, { ...worker, host: 'desk' });
        world.store.docs.set(`${workers}/duplicate`, { ...worker, host: 'nuc' });
        world.store.docs.set(`${workers}/unnamed`, worker);
        world.store.docs.set(`${workers}/removed`, { ...worker, host: 'old', revokedAt: at(T0) });
        world.store.docs.set(FIRESTORE_PATHS.localImport(CITY, 'li-a-old'), item({ state: 'failed', reason: 'outside-folders' }));
        world.callables.answer('imagery.queueLocalReplace', () => ({ items: [{ id: 'li-b-new', layerId: 'plan-1911' }] }));
        const feed = createReplaceFeed(world.services);
        feed.start();
        await settle();

        expect(feed.state.computers).toEqual(['desk', 'nuc']);
        expect(feed.state.rows).toEqual([
            expect.objectContaining({ id: 'li-a-old', state: 'failed', reason: 'outside-folders', machine: null, versionId: null }),
        ]);
        await expect(feed.intents.queue(`plan-1911\t${DOWNLOADS}/plan 1911.tif`, 'nuc')).resolves.toBe(true);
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

    it('happyPath_removeAsksTheServerAndARefusalIsSaid @S-A236-HAPPY-REMOVE', async () => {
        const world = contentWorld();
        world.callables.answer('imagery.removeLocalReplace', () => ({ itemId: 'li-a-old' }));
        const feed = createReplaceFeed(world.services);
        feed.start();
        await settle();

        await expect(feed.intents.remove('li-a-old')).resolves.toBe(true);
        expect(world.callables.calls.at(-1)).toMatchObject({
            name: 'imagery.removeLocalReplace',
            request: { cityId: CITY, itemId: 'li-a-old' },
        });
        expect(feed.state.refusal).toBeNull();
        world.callables.fail('imagery.removeLocalReplace', failure('failed-precondition', 'apiError.imagery.localUnderWay'));
        await expect(feed.intents.remove('li-a-old')).resolves.toBe(false);
        expect(feed.state.refusal).not.toBeNull();
        feed.stop();
    });

    it('badPath_tooManyOrNoRowsQueueNothing_aDeniedReadIsSaid_andListenersHearEachChange', async () => {
        const world = contentWorld();
        const feed = createReplaceFeed(world.services);
        const heard: unknown[] = [];
        const unsubscribe = feed.subscribe((state) => heard.push(state.outcome));
        feed.start();
        world.store.fail(FIRESTORE_PATHS.localImports(CITY), { kind: 'denied', code: 'permission-denied' });
        await settle();

        expect(world.denials.count).toBeGreaterThan(0);
        const many = Array.from({ length: 51 }, (_, n) => `layer-${String(n)}\t${DOWNLOADS}/${String(n)}.tif`).join('\n');
        await expect(feed.intents.queue(many)).resolves.toBe(false);
        expect(feed.state.outcome).toEqual({ kind: 'tooMany', count: 51 });
        await expect(feed.intents.queue('# nothing\n')).resolves.toBe(false);
        expect(feed.state.outcome).toEqual({ kind: 'empty' });
        expect(heard).toContainEqual({ kind: 'tooMany', count: 51 });
        expect(world.callables.calls.filter((call) => call.name === 'imagery.queueLocalReplace')).toHaveLength(0);
        unsubscribe();
        feed.stop();
    });

    it('badPath_aSecondQueueWhileTheFirstIsSentWaits', async () => {
        const world = contentWorld();
        let release = (): void => undefined;
        const sent = new Promise<void>((resolve) => {
            release = resolve;
        });
        world.callables.answer('imagery.queueLocalReplace', () => sent.then(() => ({ items: [] })));
        const feed = createReplaceFeed(world.services);
        const row = `plan-1911\t${DOWNLOADS}/a.tif`;

        const first = feed.intents.queue(row);
        await expect(feed.intents.queue(row)).resolves.toBe(false);
        release();
        await expect(first).resolves.toBe(true);
        expect(world.callables.calls.filter((call) => call.name === 'imagery.queueLocalReplace')).toHaveLength(1);
    });
});
