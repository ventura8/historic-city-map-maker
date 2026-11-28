import { describe, expect, it, vi } from 'vitest';

import type { ContentServices } from '../../src/content/services.js';
import { CallableFailure } from '../../src/firebase/ports.js';
import { LayerRejoin, parseFrameIds, rejoinTargetOf, type RejoinState } from '../../src/layers/rejoin.js';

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

describe('LayerRejoin', () => {
    it('happyPath_parsesFrameIdsAndQueuesNewVersionOfSameLayer', async () => {
        const { services: svc, notify, call } = services();
        const states: (RejoinState | null)[] = [];
        const rejoin = new LayerRejoin(svc, (state) => {
            states.push(state);
        });

        expect(parseFrameIds(' F039, F040 \n F039 \n F041 ')).toEqual(['F039', 'F040', 'F041']);
        rejoin.open('corona', ['F039', 'F040']);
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

    it('badPath_refusesWhenTooFewFramesReadOnlyOrServerRefuses', async () => {
        const call = vi.fn().mockRejectedValue(new CallableFailure('failed-precondition', { code: 'apiError.imagery.joinLayerBusy' }));
        const { services: svc } = services({ call });
        const states: (RejoinState | null)[] = [];
        const rejoin = new LayerRejoin(svc, (state) => {
            states.push(state);
        });

        rejoin.open('corona', ['F039']);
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
        readOnlyRejoin.open('corona', ['F039', 'F040']);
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
