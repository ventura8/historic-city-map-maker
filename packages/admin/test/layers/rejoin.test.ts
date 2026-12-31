import { describe, expect, it, vi } from 'vitest';

import type { ContentServices } from '../../src/content/services.js';
import { CallableFailure } from '../../src/firebase/ports.js';
import { LayerRejoin, parseFrameIds, rejoinTargetOf, type RejoinState } from '../../src/layers/rejoin.js';
import { CITY, VERSIONS, answer, callsOf, imageryWorld, versionDoc } from '../imagery/world.js';

function services(overrides: { readonly readOnly?: boolean; readonly call?: ReturnType<typeof vi.fn> } = {}) {
    const notify = vi.fn();
    const call = overrides.call ?? vi.fn().mockResolvedValue({ jobId: 'jn-2', versionId: 'jn-2', layerId: 'corona' });
    const value = {
        cityId: 'bucharest',
        readOnly: () => overrides.readOnly ?? false,
        notify,
        callables: { call },
    } as unknown as ContentServices;
    return { services: value, notify, call };
}

/** A callable answer the test settles when it chooses. */
function deferred(): { readonly promise: Promise<unknown>; resolve(value: unknown): void; reject(error: unknown): void } {
    const handles: { resolve?: (value: unknown) => void; reject?: (error: unknown) => void } = {};
    const promise = new Promise<unknown>((resolve, reject) => {
        handles.resolve = resolve;
        handles.reject = reject;
    });
    return {
        promise,
        resolve: (value) => handles.resolve?.(value),
        reject: (error) => handles.reject?.(error),
    };
}

describe('LayerRejoin', () => {
    it('happyPath_parsesFrameIdsAndQueuesNewVersionOfSameLayer', async () => {
        const { services: svc, notify, call } = services();
        const states: (RejoinState | null)[] = [];
        const rejoin = new LayerRejoin(svc, (state) => {
            states.push(state);
        });

        expect(parseFrameIds(' F039, F040 \n F039 \n F041 ')).toEqual(['F039', 'F040', 'F041']);
        await rejoin.open('corona', ['F039', 'F040']);
        rejoin.edit('F039\nF040\nF041');
        const versionId = await rejoin.submit();

        expect(versionId).toBe('jn-2');
        expect(call).toHaveBeenCalledWith('imagery.join', {
            cityId: 'bucharest',
            entityIds: ['F039', 'F040', 'F041'],
            targetLayerId: 'corona',
        });
        expect(notify).toHaveBeenCalledWith({ key: 'adminContent.imagery.layer.rejoinStarted' });
        expect(states.at(-1)).toBeNull();
    });

    it('happyPath_archiveRejoinReadsTheCurrentJoinAndSendsItsRecordedVersions', async () => {
        const world = imageryWorld();
        const parts = Array.from({ length: 48 }, (_, index) => {
            const versionId = `sheet-${String(index)}`;
            return { versionId, entityId: versionId, layerId: versionId };
        });
        world.store.docs.set(VERSIONS('published-join'), versionDoc({ origin: 'join', source: { kind: 'join', parts } }));
        answer(world.callables, 'imagery.join', () => ({ jobId: 'new-join', versionId: 'new-join', layerId: 'plan' }));
        const rejoin = new LayerRejoin(world.services, vi.fn());

        await rejoin.open('plan', ['stale'], 'published-join');
        rejoin.edit('other ids');
        expect(await rejoin.submit()).toBe('new-join');
        expect(callsOf(world.callables, 'imagery.join')).toEqual([
            { cityId: CITY, versionIds: parts.map((part) => part.versionId), targetLayerId: 'plan' },
        ]);
    });

    it('badPath_missingJoinRecordCannotSubmitStaleProvenance', async () => {
        const world = imageryWorld();
        const changed = vi.fn();
        const rejoin = new LayerRejoin(world.services, changed);

        await rejoin.open('plan', ['stale-1', 'stale-2'], 'gone');
        expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ refusal: { code: 'apiError.notFound' } }));
        expect(await rejoin.submit()).toBeNull();
        expect(callsOf(world.callables, 'imagery.join')).toEqual([]);
    });

    it('badPath_refusesWhenTooFewFramesReadOnlyOrServerRefuses', async () => {
        const call = vi.fn().mockRejectedValue(new CallableFailure('failed-precondition', { code: 'apiError.imagery.joinLayerBusy' }));
        const { services: svc } = services({ call });
        const states: (RejoinState | null)[] = [];
        const rejoin = new LayerRejoin(svc, (state) => {
            states.push(state);
        });

        await rejoin.open('corona', ['F039']);
        expect(await rejoin.submit()).toBeNull();
        expect(call).not.toHaveBeenCalled();

        rejoin.edit('F039\nF040');
        expect(await rejoin.submit()).toBeNull();
        expect(states.at(-1)).toMatchObject({
            sending: false,
            refusal: { code: 'apiError.imagery.joinLayerBusy' },
        });

        const { services: ro } = services({ readOnly: true });
        const readOnlyRejoin = new LayerRejoin(ro, (state) => {
            states.push(state);
        });
        await readOnlyRejoin.open('corona', ['F039', 'F040']);
        expect(await readOnlyRejoin.submit()).toBeNull();
    });

    it('happyPath_rejoinTargetOfExtractsJoinedLayerParts', () => {
        expect(rejoinTargetOf(null)).toBeNull();
        expect(rejoinTargetOf({ id: 'corona', draft: { base: null } })).toBeNull();
        expect(
            rejoinTargetOf({
                id: 'corona',
                draft: { base: { data: { provenance: { usgsParts: ['F039', 'F040'] } } as never } },
            }),
        ).toEqual({ id: 'corona', parts: ['F039', 'F040'] });
    });
});

describe('LayerRejoin: the dialog', () => {
    it('happyPath_theIntentsOpenEditSubmitAndCloseTheTargetLayer', async () => {
        const { services: svc, call } = services();
        const states: (RejoinState | null)[] = [];
        const rejoin = new LayerRejoin(svc, (state) => {
            states.push(state);
        });
        let target: { id: string; parts: string[] } | null = null;
        const intents = rejoin.intents(() => target);

        intents.openRejoin();
        expect(states).toEqual([]);
        target = { id: 'corona', parts: ['F039', 'F040'] };
        intents.openRejoin();
        intents.editRejoin('F039 F041');
        expect(await intents.submitRejoin()).toBe('jn-2');
        intents.openRejoin();
        intents.closeRejoin();
        intents.closeRejoin();

        expect(call).toHaveBeenCalledWith('imagery.join', { cityId: 'bucharest', entityIds: ['F039', 'F041'], targetLayerId: 'corona' });
        expect(states.map((state) => state?.framesText ?? null)).toEqual([
            'F039\nF040',
            'F039 F041',
            'F039 F041',
            null,
            'F039\nF040',
            null,
        ]);
    });

    it('badPath_aRefusalKeepsItsParamsAndAnEditWithoutTheDialogIsIgnored', async () => {
        const refusal = new CallableFailure('failed-precondition', {
            code: 'apiError.imagery.joinPartMissing',
            params: { frame: 'F040' },
        });
        const { services: svc } = services({ call: vi.fn().mockRejectedValue(refusal) });
        const states: (RejoinState | null)[] = [];
        const rejoin = new LayerRejoin(svc, (state) => {
            states.push(state);
        });

        rejoin.edit('F039');
        expect(states).toEqual([]);
        await rejoin.open('corona', ['F039', 'F040']);
        expect(await rejoin.submit()).toBeNull();

        expect(states.at(-1)).toMatchObject({ refusal: { code: 'apiError.imagery.joinPartMissing', params: { frame: 'F040' } } });
    });

    it('badPath_whileSendingEditsWaitAndAClosedDialogIgnoresTheAnswer', async () => {
        const answer = deferred();
        const refuse = deferred();
        const call = vi.fn().mockReturnValueOnce(answer.promise).mockReturnValueOnce(refuse.promise);
        const { services: svc, notify } = services({ call });
        const states: (RejoinState | null)[] = [];
        const rejoin = new LayerRejoin(svc, (state) => {
            states.push(state);
        });

        await rejoin.open('corona', ['F039', 'F040']);
        const sent = rejoin.submit();
        rejoin.edit('F041');
        expect(await rejoin.submit()).toBeNull();
        rejoin.close();
        answer.resolve({ jobId: 'jn-3', versionId: 'jn-3', layerId: 'corona' });
        expect(await sent).toBeNull();

        await rejoin.open('corona', ['F039', 'F040']);
        const refused = rejoin.submit();
        rejoin.close();
        refuse.reject(new CallableFailure('unavailable', { code: 'apiError.unavailable' }));
        expect(await refused).toBeNull();

        expect(notify).not.toHaveBeenCalled();
        expect(states.map((state) => state?.sending ?? null)).toEqual([false, true, null, false, true, null]);
    });
});

describe('LayerRejoin: reading current sources', () => {
    it.each([
        ['denied', 'apiError.notAdmin'],
        ['unavailable', 'apiError.unavailable'],
    ] as const)('badPath_a%sReadCannotQueueStaleFrames', async (kind, code) => {
        const world = imageryWorld();
        world.store.setOffline(true);
        const changed = vi.fn();
        const rejoin = new LayerRejoin(world.services, changed);
        const opening = rejoin.open('plan', ['old-1', 'old-2'], 'current');
        world.store.fail(`cities/${CITY}/layerVersions`, { kind, code: kind });
        await opening;
        expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ sending: false, framesText: '', refusal: { code } }));
        expect(await rejoin.submit()).toBeNull();
    });

    it('happyPath_aNonJoinVersionKeepsEditableFrameIds', async () => {
        const world = imageryWorld();
        world.store.docs.set(VERSIONS('current'), versionDoc());
        const changed = vi.fn();
        const rejoin = new LayerRejoin(world.services, changed);
        await rejoin.open('plan', ['frame-1', 'frame-2'], 'current');
        rejoin.edit('frame-2 frame-3');
        expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ sending: false, framesText: 'frame-2 frame-3' }));
    });

    it('badPath_aReadThatFinishesAfterClosingDoesNotReopenTheDialog', async () => {
        const world = imageryWorld();
        world.store.setOffline(true);
        const changed = vi.fn();
        const rejoin = new LayerRejoin(world.services, changed);
        const opening = rejoin.open('plan', ['frame-1', 'frame-2'], 'current');
        rejoin.close();
        world.store.setOffline(false);
        await opening;
        expect(changed).toHaveBeenLastCalledWith(null);
        expect(changed).toHaveBeenCalledTimes(2);
    });

    it('badPath_aThrownReadShowsItsRefusal', async () => {
        const world = imageryWorld();
        const changed = vi.fn();
        vi.spyOn(world.store, 'watchQuery').mockImplementation(() => {
            throw new CallableFailure('unavailable', { code: 'apiError.unavailable' });
        });
        const rejoin = new LayerRejoin(world.services, changed);
        await rejoin.open('plan', ['frame-1', 'frame-2'], 'current');
        expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ sending: false, refusal: { code: 'apiError.unavailable' } }));
        expect(await rejoin.submit()).toBeNull();
    });
});
