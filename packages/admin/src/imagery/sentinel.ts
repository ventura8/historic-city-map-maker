import type { ContentServices } from '../content/services.js';
import { callImagery, refusalOf } from './api.js';

export async function importSentinel(services: ContentServices, year: number): Promise<string | null> {
    try {
        const { versionId } = await callImagery(services.callables, 'imagery.sentinelImport', { cityId: services.cityId, year });
        return versionId;
    } catch (error) {
        services.notify(refusalOf(error));
        return null;
    }
}
