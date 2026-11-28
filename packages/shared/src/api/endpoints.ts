import { ASSIST_GEOCODE_QUEUE } from '../schemas/assist.js';
import { EXPORT_QUEUE } from './city-export.js';
import { MANIFEST_QUEUE, OPS_TICK_SCHEDULE } from './content.js';
import { IMAGERY_PUBLISH_QUEUE, IMAGERY_TICK_SCHEDULE } from './imagery.js';
import type { FunctionOwner } from './function-owners.js';
import { ERROR_REPORT_MAX_BYTES, errorReportSchema } from './telemetry.js';
import { workerStarterQuerySchema } from './worker.js';

/** The public HTTPS endpoints (`onRequest`): no Firebase SDK on the caller's side. */
export const HTTP_ENDPOINTS = {
    'telemetry.reportError': {
        method: 'POST',
        maxBytes: ERROR_REPORT_MAX_BYTES,
        maxInstances: 2,
        request: errorReportSchema,
        owner: 'fn-admin',
    },
    /** Finding 73 of 2026-11-03: the starter file of "Use this computer", as a download (its query, no body). */
    'worker.starter': {
        method: 'GET',
        maxBytes: 0,
        maxInstances: 2,
        request: workerStarterQuerySchema,
        owner: 'fn-worker',
    },
} as const;

export type BackgroundTrigger = 'firestore' | 'storage' | 'taskQueue' | 'schedule' | 'pubsub';

/** Functions nobody calls: what triggers them, and who builds them. */
export const BACKGROUND_FUNCTIONS = {
    'history.onCityWrite': { trigger: 'firestore', source: 'cities/{city}', owner: 'fn-admin' },
    'history.onLayerWrite': { trigger: 'firestore', source: 'cities/{city}/layers/{id}', owner: 'fn-admin' },
    'history.onPhotoWrite': { trigger: 'firestore', source: 'cities/{city}/photos/{id}', owner: 'fn-admin' },
    'history.onPoiWrite': { trigger: 'firestore', source: 'cities/{city}/pois/{id}', owner: 'fn-admin' },
    'history.onPoiCategoryWrite': { trigger: 'firestore', source: 'cities/{city}/poiCategories/{id}', owner: 'fn-admin' },
    // M17 (docs/research/M17-stories.md §2): stories keep their versions and rebuild the manifest as places do.
    'history.onStoryWrite': { trigger: 'firestore', source: 'cities/{city}/stories/{id}', owner: 'fn-admin' },
    'publish.onCityWrite': { trigger: 'firestore', source: 'cities/{city}', owner: 'fn-content' },
    'publish.onLayerWrite': { trigger: 'firestore', source: 'cities/{city}/layers/{id}', owner: 'fn-content' },
    'publish.onPhotoWrite': { trigger: 'firestore', source: 'cities/{city}/photos/{id}', owner: 'fn-content' },
    'publish.onPoiWrite': { trigger: 'firestore', source: 'cities/{city}/pois/{id}', owner: 'fn-content' },
    'publish.onPoiCategoryWrite': { trigger: 'firestore', source: 'cities/{city}/poiCategories/{id}', owner: 'fn-content' },
    'publish.onStoryWrite': { trigger: 'firestore', source: 'cities/{city}/stories/{id}', owner: 'fn-content' },
    'publish.buildManifest': { trigger: 'taskQueue', source: MANIFEST_QUEUE, owner: 'fn-content' },
    'photos.onUpload': { trigger: 'storage', source: 'uploads/photos/{city}/{uid}/{photo}/{file}', owner: 'fn-content' },
    'ops.tick': { trigger: 'schedule', source: OPS_TICK_SCHEDULE, owner: 'fn-content' },
    'ops.onBudget': { trigger: 'pubsub', source: 'budget', owner: 'fn-content' },
    // M6 (docs/research/M6-interfaces.md §3.2): answers the self-test's events probe, so a missing run.invoker shows.
    'ops.onProbe': { trigger: 'firestore', source: 'ops/probe', owner: 'fn-content' },
    'imagery.onJobWrite': { trigger: 'firestore', source: 'cities/{city}/jobs/{id}', owner: 'fn-imagery' },
    'imagery.onRasterUpload': { trigger: 'storage', source: 'uploads/rasters/{city}/{uid}/{upload}/{file}', owner: 'fn-imagery' },
    'imagery.publish': { trigger: 'taskQueue', source: IMAGERY_PUBLISH_QUEUE, owner: 'fn-imagery' },
    'imagery.tick': { trigger: 'schedule', source: IMAGERY_TICK_SCHEDULE, owner: 'fn-imagery' },
    // M4 assists and notifications (owner fn-assist-notify).
    'assist.geocode': { trigger: 'taskQueue', source: ASSIST_GEOCODE_QUEUE, owner: 'fn-assist-notify' },
    'notify.onEvent': { trigger: 'firestore', source: 'notificationEvents/{eventId}', owner: 'fn-assist-notify' },
    // M5 static export (owner fn-export): the zip's build, one task per export.
    'export.build': { trigger: 'taskQueue', source: EXPORT_QUEUE, owner: 'fn-export' },
} as const satisfies Readonly<Record<string, { trigger: BackgroundTrigger; source: string; owner: FunctionOwner }>>;
