import { UNCLEAR_CREDIT, type LayerDoc } from '@hcm/shared';

const SEPARATOR = ' · ';
const MAX_ATTRIBUTION_LENGTH = 500;

/** Keep the rights note in the public credit even when the saved attribution was edited separately. */
export function publicLayerCredit(layer: Pick<LayerDoc, 'attribution' | 'rights'>): string | undefined {
    const { attribution, rights } = layer;
    if (rights === undefined) {
        return attribution;
    }
    const licence = rights.licence === 'unclear' ? UNCLEAR_CREDIT : rights.licence;
    if (attribution === undefined) {
        return licence;
    }
    if (attribution.split(SEPARATOR).includes(licence)) {
        return attribution;
    }
    const credit = attribution.slice(0, MAX_ATTRIBUTION_LENGTH - SEPARATOR.length - licence.length).trimEnd();
    return `${credit}${SEPARATOR}${licence}`;
}
