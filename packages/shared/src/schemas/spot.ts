/**
 * M32 (`docs/research/M32-spot.md`): SPOT 1 to 5 from CNES's SPOT World Heritage archive, through the GEODES portal. The scenes are
 * level 1A (the satellite's raw geometry, not georeferenced), so each goes through the same calibration as a declassified frame.
 * The images are under the Etalab Open Licence 2.0: public display is allowed with CNES's credit.
 */
import { SPOT_DATASETS, type SCENE_DATASETS } from './firestore.js';
import type { LayerRights } from './imagery-archive.js';

export { SCENE_DATASETS, SPOT_DATASETS } from './firestore.js';

type SpotDataset = (typeof SPOT_DATASETS)[number];

const SPOT_SET: ReadonlySet<string> = new Set(SPOT_DATASETS);

/** True for one of CNES's SPOT collections (never a USGS dataset). */
export function isSpotDataset(dataset: (typeof SCENE_DATASETS)[number]): dataset is SpotDataset {
    return SPOT_SET.has(dataset);
}

/** The credit CNES asks for, with the licence's name (the layer itself shows the scene's date). */
export const SPOT_ATTRIBUTION = "SPOT images acquired by CNES's Spot World Heritage Programme (Etalab Open Licence 2.0)";

/** What a SPOT layer records of its rights: the licence, the author and where the images come from. */
export const SPOT_RIGHTS: LayerRights = {
    licence: 'etalab-2.0',
    author: 'CNES',
    source: { label: 'Spot World Heritage', url: 'https://geodes.cnes.fr/projects/swh-spot5-l1a/' },
};

/** The harvest keeps SPOT scenes at most this cloudy, as Landsat's. */
export const SPOT_SEARCH_MAX_CLOUD = 40;

/** A scene is 60 km wide: its pixels are 20, 10, 5 or 2.5 m by the number of columns. */
const RESOLUTION_BY_COLUMNS: ReadonlyMap<number, number> = new Map([
    [3000, 20],
    [6000, 10],
    [12_000, 5],
    [24_000, 2.5],
]);

/** The ground size of a scene's pixel from its columns, or undefined for a width no 60 km SPOT scene has. */
export function spotResolutionM(columns: number): number | undefined {
    return RESOLUTION_BY_COLUMNS.get(columns);
}
