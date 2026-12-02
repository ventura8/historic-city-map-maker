/**
 * The admin's map (docs/research/M2c-interfaces.md §3): the viewer's `MapPort` and Mapbox adapter (`@hcm/ui/map`), one
 * map per page visit, starting on the Standard style without 3D objects. Photos alone can add current satellite imagery
 * beneath a pin. The georeferencer uses OSM and Sentinel-2 to align historical imagery. The token is the admin's own
 * URL-restricted public token (`setup/status.mapbox.adminToken`); without it the page shows the unavailable map and
 * every field still works. Mapbox GL JS is loaded on the first map of the session; the drawing tools on first use:
 * Terra Draw when its loader is given and succeeds, else the click-only tools (`createClickDrawPort`).
 */
import {
    bboxExpand,
    PHOTO_LOCATION_SLACK_DEG,
    viewerLocaleOf,
    type BBox,
    type Logger,
    type MapView,
    type UiLocale,
    type ViewerLocale,
} from '@hcm/shared';
import { createMapboxPort, mapboxGeocoder, type AdapterEnv, type GeocodedPlace, type MapboxGl, type MapPort } from '@hcm/ui/map';
import { createClickDrawPort, createTerraDrawPort, type MapDrawPort, type TerraDrawModules } from '@hcm/ui/map/draw';

import { createMapPreview, type MapPreview } from './preview.js';
import { withMapProjection, type ProjectableMapPort } from './projection.js';

/** The map's own words exist in the viewer's languages; any other interface language shows the English ones. */
function mapLocale(locale: UiLocale): ViewerLocale {
    return viewerLocaleOf(locale) ?? 'en';
}

/** The only style the admin's map ever loads. */
export const ADMIN_MAP_STYLE = 'mapbox://styles/mapbox/standard';

/** Standard's configuration: no 3D buildings over the edited shapes. */
const ADMIN_MAP_CONFIG: Readonly<Record<string, boolean>> = { show3dObjects: false };

const ADMIN_MAP_MIN_ZOOM = 9;
const ADMIN_MAP_MAX_ZOOM = 20;

export interface AdminMapOptions {
    /** The city's bounds: the camera stays within them plus `PHOTO_LOCATION_SLACK_DEG`. */
    readonly bounds: BBox;
    readonly view: MapView;
    readonly locale: UiLocale;
    /** M5 (`docs/research/M5-interfaces.md` §1.6): the New city map zooms out further; 9 by default. */
    readonly minZoom?: number;
    /** A drag with no throw after it (the georeferencer's reference map). */
    readonly noThrow?: boolean;
    /** M13: the city whose public token serves an account that cannot read Setup's (`docs/research/M13-roles.md` §8). */
    readonly cityId?: string;
    /** M13: a token the page already has (the Contribute page's visitor reads no Firestore). */
    readonly token?: string;
}

export interface AdminMapHandle {
    readonly port: ProjectableMapPort;
    readonly preview: MapPreview;
    /** The drawing tools, made on first use (the same ones afterwards). */
    draw(): Promise<MapDrawPort>;
    /** Removes the map (and the drawing tools); a new page visit creates a new one. */
    destroy(): void;
    /** Places by name within the map's bounds (Mapbox's forward geocoder with the map's token; never stored). */
    places?(query: string, signal: AbortSignal): Promise<readonly GeocodedPlace[]>;
}

export type AdminMapResult =
    { readonly ok: true; readonly map: AdminMapHandle } | { readonly ok: false; readonly reason: 'no-token' | 'no-webgl' | 'failed' };

export interface AdminMapFactory {
    /** Mounts the page's map into `container`: Standard style, the admin's token, the city's bounds and view. */
    create(container: HTMLElement, options: AdminMapOptions): Promise<AdminMapResult>;
}

export interface AdminMapDeps {
    /** The page's `mapboxgl`, loaded on the first map (`loadMapboxGl` of `@hcm/ui/map`). */
    readonly gl: () => Promise<MapboxGl>;
    /** `setup/status.mapbox.adminToken`, or null before Setup minted it; M13: else the public token of `cityId`. */
    readonly token: (cityId?: string) => Promise<string | null>;
    /** Terra Draw's constructors, loaded on first use; null: the click-only tools. */
    readonly terraDraw: (() => Promise<TerraDrawModules>) | null;
    readonly reducedMotion: () => boolean;
    /** The browser parts of the adapter (the node tests pass fakes); the page's `window` by default. */
    readonly env: AdapterEnv;
    readonly log: Logger;
    /** The network for the place search; the page's `fetch` by default. */
    readonly fetch?: (url: URL, init: { signal: AbortSignal }) => Promise<Response>;
}

/** What the place search asks with: the map's token, bounds and language. */
interface PlaceScope {
    readonly token: string;
    readonly bounds: BBox;
    readonly locale: UiLocale;
}

class Handle implements AdminMapHandle {
    readonly port: ProjectableMapPort;
    readonly preview: MapPreview;
    readonly #deps: AdminMapDeps;
    #draw: Promise<MapDrawPort> | null = null;
    /** The drawing tools once made: they leave the map before it is removed. */
    #tools: MapDrawPort | null = null;

    readonly #scope: PlaceScope;

    constructor(port: ProjectableMapPort, deps: AdminMapDeps, scope: PlaceScope) {
        this.port = port;
        this.#deps = deps;
        this.#scope = scope;
        this.preview = createMapPreview(port, deps.env.frames);
    }

    places(query: string, signal: AbortSignal): Promise<readonly GeocodedPlace[]> {
        const fetcher = this.#deps.fetch ?? ((url: URL, init: { signal: AbortSignal }) => globalThis.fetch(url, init));
        const { token, bounds, locale } = this.#scope;
        return mapboxGeocoder(fetcher).search({ query, bounds, token, locale: mapLocale(locale), signal });
    }

    draw(): Promise<MapDrawPort> {
        this.#draw ??= this.#makeDraw();
        return this.#draw;
    }

    async #makeDraw(): Promise<MapDrawPort> {
        const tools = await this.#loadDraw();
        this.#tools = tools;
        return tools;
    }

    async #loadDraw(): Promise<MapDrawPort> {
        const load = this.#deps.terraDraw;
        if (load === null) {
            return createClickDrawPort();
        }
        try {
            return createTerraDrawPort(await load());
        } catch (error) {
            this.#deps.log.warn('terra draw failed to load: click drawing', { error: String(error) });
            return createClickDrawPort();
        }
    }

    /**
     * The drawing tools leave the map first, while it still has its canvas: Terra Draw's adapter removes its listeners
     * from it, and after `map.remove()` that threw `Cannot read properties of undefined (reading 'removeEventListener')`
     * (CR-M3-34). Tools still loading are detached once they arrive (they were never attached).
     */
    destroy(): void {
        const draw = this.#draw;
        const tools = this.#tools;
        this.#draw = null;
        this.#tools = null;
        if (tools === null) {
            void draw?.then((late) => {
                late.detach();
            });
        } else {
            tools.detach();
        }
        this.port.destroy();
    }
}

async function glOf(deps: AdminMapDeps): Promise<MapboxGl | null> {
    try {
        return await deps.gl();
    } catch (error) {
        deps.log.warn('mapbox gl failed to load', { error: String(error) });
        return null;
    }
}

/** Where and how a map is mounted. */
interface Mounting {
    readonly container: HTMLElement;
    readonly options: AdminMapOptions;
    readonly token: string;
}

/** A map whose drag never throws it on asks for that; any other leaves the default. */
function noThrowOf(options: AdminMapOptions): { readonly noThrow?: true } {
    return options.noThrow === true ? { noThrow: true } : {};
}

/** Mounts the map; the reason it could not be, or null. */
async function mount(port: MapPort, mounting: Mounting, deps: AdminMapDeps): Promise<'no-webgl' | 'failed' | null> {
    const { container, options, token } = mounting;
    try {
        await port.mount(container, {
            style: ADMIN_MAP_STYLE,
            config: ADMIN_MAP_CONFIG,
            accessToken: token,
            view: options.view,
            minZoom: options.minZoom ?? ADMIN_MAP_MIN_ZOOM,
            maxZoom: ADMIN_MAP_MAX_ZOOM,
            maxBounds: bboxExpand(options.bounds, PHOTO_LOCATION_SLACK_DEG),
            locale: mapLocale(options.locale),
            reducedMotion: deps.reducedMotion(),
            ...noThrowOf(options),
        });
        return null;
    } catch (error) {
        deps.log.warn('admin map failed to mount', { error: String(error) });
        return error instanceof Error && error.message === 'webgl' ? 'no-webgl' : 'failed';
    }
}

class Factory implements AdminMapFactory {
    readonly #deps: AdminMapDeps;

    constructor(deps: AdminMapDeps) {
        this.#deps = deps;
    }

    #tokenFor(options: AdminMapOptions): Promise<string | null> {
        return options.token === undefined ? this.#deps.token(options.cityId) : Promise.resolve(options.token);
    }

    async create(container: HTMLElement, options: AdminMapOptions): Promise<AdminMapResult> {
        const token = await this.#tokenFor(options);
        if (token === null) {
            return { ok: false, reason: 'no-token' };
        }
        const gl = await glOf(this.#deps);
        if (gl === null) {
            return { ok: false, reason: 'failed' };
        }
        const port = withMapProjection(createMapboxPort(gl, this.#deps.env));
        if (!port.isWebGLSupported()) {
            return { ok: false, reason: 'no-webgl' };
        }
        const failure = await mount(port, { container, options, token }, this.#deps);
        if (failure !== null) {
            port.destroy();
            return { ok: false, reason: failure };
        }
        return { ok: true, map: new Handle(port, this.#deps, { token, bounds: options.bounds, locale: options.locale }) };
    }
}

export function createAdminMapFactory(deps: AdminMapDeps): AdminMapFactory {
    return new Factory(deps);
}
