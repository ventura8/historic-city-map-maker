import { layerRightsOf, type LayerRights } from './imagery-archive.js';
import type { LayerVersionDoc } from './imagery.js';
import { SPOT_RIGHTS, isSpotDataset } from './spot.js';

/** CNES's credit for a version made of its SPOT scene (M32). */
function spotRights({ source }: LayerVersionDoc): LayerRights | undefined {
    return source?.kind === 'usgs' && isSpotDataset(source.dataset) ? SPOT_RIGHTS : undefined;
}

/** The rights that a first publish can carry from its version to the public layer. */
export function versionLayerRights(version: LayerVersionDoc): LayerRights | undefined {
    if (version.rights !== undefined) {
        return layerRightsOf(version.rights);
    }
    return spotRights(version) ?? (version.approvedLicence === undefined ? undefined : { licence: version.approvedLicence });
}
