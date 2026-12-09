import { layerRightsOf, type LayerRights } from './imagery-archive.js';
import type { LayerVersionDoc } from './imagery.js';

/** The rights that a first publish can carry from its version to the public layer. */
export function versionLayerRights(version: LayerVersionDoc): LayerRights | undefined {
    if (version.rights !== undefined) {
        return layerRightsOf(version.rights);
    }
    return version.approvedLicence === undefined ? undefined : { licence: version.approvedLicence };
}
