/** The georeferencer's Map area intents (`./map-area.ts`): the tool and the rectangle. */
import { clampArea } from './map-area.js';
import type { GeorefIntentActions } from './intents.js';
import type { GeorefIntents } from './state.js';

/** The Map area: the tool and the rectangle; a refit counts it among the unsaved changes (`dirty`). */
export function areaIntents(actions: GeorefIntentActions): Pick<GeorefIntents, 'setAreaTool' | 'setArea'> {
    return {
        setAreaTool: (areaTool) => {
            actions.cell.update({ areaTool, areaRefused: false, adding: false, half: null });
            actions.map.setAdding(false);
            actions.syncHalf();
        },
        setArea: (drawn) => {
            const scan = actions.cell.state.version?.scan;
            const area = drawn === null || scan === null || scan === undefined ? null : clampArea(drawn, scan);
            actions.cell.update({ area, areaRefused: drawn !== null && area === null });
            actions.refit(actions.cell.state.pairs, actions.cell.state.transform);
        },
    };
}
