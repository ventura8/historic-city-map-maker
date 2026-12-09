/**
 * The layer editor's Crop (`docs/research/M3-interfaces.md` §10.5, §9.1 `imagery.crop`; CR-M3-7), in the lazy
 * `layer-geometry` chunk: the admin draws the area to keep as a polygon on the editor's map with the drawing tools (a
 * click per corner, or the keyboard's way: pan the map with the arrow keys and add a corner at its centre), may drag its
 * corners or draw it again, and Save sends
 * its outer ring to `imagery.crop`, which renders the layer's current version again inside it as a new version.
 */
import type { BBox, CropRing, Geometry, LngLat } from '@hcm/shared';
import type { MapPort } from '@hcm/ui/map';
import { checkGeometry, roundPosition, type DrawChange, type DrawLimits, type DrawnFeature, type MapDrawPort } from '@hcm/ui/map/draw';

import type { Unsubscribe } from '../../app/ports.js';
import { callImagery, refusalOf } from '../../imagery/api.js';
import type { CropState, CropTool, CropToolDeps, CropToolFactory } from './types.js';

/** The drawn polygon's id in the drawing tools. */
export const CROP_DRAW_ID = 'crop';
/** The polygon's colour: magenta, apart from the layers' own colours and the basemap. */
const CROP_COLOR = '#d81b60';
/** `cropRingSchema`'s cap. */
const CROP_MAX_VERTICES = 500;

/** The first polygon's outer ring, or none. */
function outerRing(features: readonly DrawnFeature[]): readonly LngLat[] {
    for (const { geometry } of features) {
        if (geometry.type === 'Polygon') {
            return geometry.coordinates[0] ?? [];
        }
    }
    return [];
}

/** A GeoJSON ring repeats its first position last. */
function closed(ring: readonly LngLat[]): boolean {
    return ring.length > 1 && String(ring[0]) === String(ring.at(-1));
}

/** The drawn polygon's corners as `imagery.crop` takes them, or null with fewer than three. */
export function cropRingOf(features: readonly DrawnFeature[]): CropRing | null {
    const ring = outerRing(features);
    const corners = closed(ring) ? ring.slice(0, -1) : ring;
    return corners.length < 3 ? null : corners.map(([lng, lat]) => ({ lat, lng }));
}

/** Show even the first two clicks while the ring is being traced. */
function sketch(corners: CropRing, next: [number, number]): Geometry {
    const prior = corners.map(({ lng, lat }) => roundPosition([lng, lat]));
    const first = prior[0] ?? next;
    const points = [...prior, next];
    if (points.length === 1) {
        return { type: 'Point', coordinates: first };
    }
    return points.length === 2 ? { type: 'LineString', coordinates: points } : { type: 'Polygon', coordinates: [[...points, first]] };
}

const WORLD: BBox = [
    [-180, -90],
    [180, 90],
];

class MapCropTool implements CropTool {
    readonly #deps: CropToolDeps;
    #state: CropState = { phase: 'loading', vertices: 0, refusal: null };
    #draw: MapDrawPort | null = null;
    #port: MapPort | null = null;
    /** The last accepted outline, shared by pointer and keyboard input. */
    #corners: CropRing = [];
    readonly #listeners: Unsubscribe[] = [];
    #limits: DrawLimits = { limits: WORLD, maxVertices: CROP_MAX_VERTICES, maxRings: 1 };
    #closed = false;

    constructor(deps: CropToolDeps) {
        this.#deps = deps;
    }

    async start(): Promise<void> {
        const drawing = await this.#deps.map.drawing(this.#deps.layerId).catch(() => null);
        if (this.#closed) {
            return;
        }
        if (drawing === null) {
            this.#set({ phase: 'no-map', vertices: 0, refusal: null });
            return;
        }
        const { draw, port, image } = drawing;
        this.#limits = { ...this.#limits, limits: image ?? WORLD };
        draw.attach(port, { ...this.#limits, color: CROP_COLOR });
        this.#draw = draw;
        this.#port = port;
        this.#listeners.push(
            port.onMapClick((position) => {
                if (draw.mode === 'static') {
                    this.#append(position);
                }
            }),
            draw.on('refused', (reason) => {
                this.#refuse(reason.kind === 'outside');
            }),
            draw.on('change', (change) => {
                this.#changed(change);
            }),
        );
        this.redraw();
    }

    redraw(): void {
        const draw = this.#draw;
        if (draw === null) {
            return;
        }
        this.#corners = [];
        draw.load([]);
        draw.setMode('static');
        this.#set({ phase: 'drawing', vertices: 0, refusal: null });
    }

    addCorner(): void {
        if (this.#port !== null) {
            this.#append(this.#port.getView().center);
        }
    }

    editCorners(): void {
        if (this.#state.phase !== 'drawn') {
            return;
        }
        const editing = !this.#state.editing;
        this.#draw?.setMode(editing ? 'select' : 'static', CROP_DRAW_ID);
        this.#set({ ...this.#state, editing, refusal: null });
    }

    #append(position: LngLat): void {
        if (this.#state.phase === 'saving') {
            return;
        }
        const [lng, lat] = roundPosition(position);
        const corners = [...this.#corners, { lat, lng }];
        const geometry = sketch(this.#corners, [lng, lat]);
        const refusal = checkGeometry(geometry, this.#limits);
        if (refusal !== null) {
            this.#refuse(refusal.kind === 'outside');
            return;
        }
        const id = geometry.type === 'Polygon' ? CROP_DRAW_ID : geometry.type;
        this.#draw?.load([{ id, geometry }]);
        this.#accept(corners);
    }

    #refuse(outside: boolean): void {
        const key = outside ? 'adminContent.layers.cropOutside' : 'adminContent.layers.cropInvalid';
        this.#set({ ...this.#state, refusal: { key } });
    }

    async save(): Promise<boolean> {
        const ring = this.#corners;
        const { services, layerId } = this.#deps;
        if (this.#state.phase !== 'drawn' || services.readOnly()) {
            return false;
        }
        this.#set({ ...this.#state, phase: 'saving' });
        try {
            await callImagery(services.callables, 'imagery.crop', { cityId: services.cityId, layerId, ring });
        } catch (error) {
            this.#set({ ...this.#state, phase: 'drawn', refusal: refusalOf(error) });
            return false;
        }
        services.notify({ key: 'adminContent.imagery.layer.cropStarted' });
        this.#deps.done();
        return true;
    }

    close(): void {
        this.#closed = true;
        for (const stop of this.#listeners.splice(0)) {
            stop();
        }
        this.#draw?.detach();
        this.#draw = null;
        this.#port = null;
    }

    #changed(change: DrawChange): void {
        if (!change.final || this.#state.phase === 'saving') {
            return;
        }
        this.#accept(cropRingOf(change.features) ?? []);
    }

    #accept(corners: CropRing): void {
        this.#corners = corners;
        this.#set({ ...this.#state, phase: corners.length < 3 ? 'drawing' : 'drawn', vertices: corners.length, refusal: null });
    }

    #set(state: CropState): void {
        this.#state = state;
        if (!this.#closed) {
            this.#deps.changed(state);
        }
    }
}

export const createCropTool: CropToolFactory = (deps) => new MapCropTool(deps);
