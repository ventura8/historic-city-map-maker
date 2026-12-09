/** The georeferencer's Map area intents (`./map-area.ts`): the tool and the rectangle. */
import type { GeorefTransform, Gcp } from '@hcm/shared';

import type { Store } from '../state/store.js';
import type { GeorefMap } from './georef-map.js';
import { areaFrom } from './map-area.js';
import type { GeorefIntents, GeorefState } from './state.js';

/** What the Map area intents need of the store. */
interface AreaHost {
    readonly cell: Store<GeorefState>;
    readonly map: Pick<GeorefMap, 'setAdding'>;
    syncHalf(): void;
    refit(pairs: readonly Gcp[], transform: GeorefTransform): void;
}

/** The Map area: the tool and the rectangle; a refit counts it among the unsaved changes (`dirty`). */
export function areaIntents(actions: AreaHost): Pick<GeorefIntents, 'setAreaTool' | 'setArea' | 'setMarginMode'> {
    return {
        setMarginMode: (mode) => {
            actions.cell.update({ marginChoice: mode === actions.cell.state.version?.marginMode ? undefined : mode });
            actions.refit(actions.cell.state.pairs, actions.cell.state.transform);
        },
        setAreaTool: (areaTool) => {
            actions.cell.update({ areaTool, areaRefused: false, adding: false, half: null });
            actions.map.setAdding(false);
            actions.syncHalf();
        },
        setArea: (drawn) => {
            const area = areaFrom(drawn, actions.cell.state.version?.scan);
            actions.cell.update({ area, areaRefused: drawn !== null && area === null });
            actions.refit(actions.cell.state.pairs, actions.cell.state.transform);
        },
    };
}
