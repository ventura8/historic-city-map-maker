/**
 * The bindings of `@hcm/shared` the extras take from the engine (`host.ts`): the messages and the manifest's helpers, one
 * copy and one catalogue state on the page, and the field chunk's event guard and web-vitals mapping, which need zod (the
 * engine's own copy), and (M31) the Wikipedia file's schema with `validate`. The build fails when an extra imports a binding this list does not hold
 * (`scripts/site/src/engine-extras.ts`).
 */
export {
    DEFAULT_FOV,
    PHOTOS_OVERLAY_ID,
    compareNewestFirst,
    timelineLayers,
    conePolygon,
    createViewerGuard,
    findOverlay,
    groupShown,
    isFeaturedPoi,
    isHttpsUrl,
    isPhotoNearYear,
    localized,
    observeWebVitals,
    overlayLabel,
    overlaysWithPlan,
    poiIcon,
    poiInYear,
    rasterAdjustmentPaint,
    translate,
    validate,
    wikipediaFileSchema,
    wikipediaPois,
    withOverlayVisibility,
} from '@hcm/shared';
// Swipe compare's labels word the layers' credits in the visitor's language (`@hcm/shared/credits`, the same host entry).
export { localizedCredit } from '@hcm/shared/credits';
