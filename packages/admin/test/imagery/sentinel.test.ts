import { describe, expect, it, vi } from 'vitest';

import { CallableFailure } from '../../src/firebase/ports.js';
import { importSentinel } from '../../src/imagery/sentinel.js';
import { CITY, answer, callsOf, imageryWorld } from './world.js';

describe('Sentinel imports', () => {
    it('happyPath_returnsTheVersionToOpenForTheRequestedCityAndYear', async () => {
        const notify = vi.fn();
        const world = imageryWorld({ notify });
        answer(world.callables, 'imagery.sentinelImport', () => ({ jobId: 'job', versionId: 'version', layerId: 'layer' }));

        expect(await importSentinel(world.services, 2020)).toBe('version');
        expect(callsOf(world.callables, 'imagery.sentinelImport')).toEqual([{ cityId: CITY, year: 2020 }]);
        expect(notify).not.toHaveBeenCalled();
    });

    it('badPath_reportsTheRefusalAndDoesNotReturnAVersion', async () => {
        const notify = vi.fn();
        const world = imageryWorld({ notify });
        answer(world.callables, 'imagery.sentinelImport', () => {
            throw new CallableFailure('failed-precondition', { code: 'apiError.imagery.alreadyImported', params: { layer: 'Summer' } });
        });

        expect(await importSentinel(world.services, 2020)).toBeNull();
        expect(notify).toHaveBeenCalledWith({ key: 'apiError.imagery.alreadyImported', params: { layer: 'Summer' } });
    });
});
