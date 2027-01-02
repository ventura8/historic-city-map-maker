# Historic City Map Maker

[![Coverage](.github/badges/coverage.svg)](docs/TESTING.md)
[![Branches](.github/badges/branches.svg)](docs/TESTING.md)
[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=ventura8_bucurestiuldisparut.github.io&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=ventura8_bucurestiuldisparut.github.io)

**Historic City Map Maker** is a data-driven historical map engine and a "do-everything" admin for any city: old photographs placed on today's map with the direction the camera faced, vanished places, stories, and historical imagery (declassified USGS photographs from the 1960s–1980s, Landsat, scanned maps of your own) georeferenced and published as layers to compare with today's city. A city starts from a three-file starter kit, or from a browser with no install, and its admin does almost everything automatically — setting up the Google Cloud, Mapbox and USGS accounts, finding and importing imagery, georeferencing and publishing layers, managing photos and points of interest, with a live transparency slider for every layer, the photos and each category of places. The interface is in Romanian (default) and English, Material Design 3, adaptive to every screen. In the viewer, the button at the bottom of Layers restores the city’s layers and filters.

Focus the year pill to browse years with Left and Right or cycle through a year’s maps with Up and Down. The gamepad D-pad and left stick follow the same directions.

The project's landing page: <https://ventura8.github.io/historic-city-map-maker/> (`sites/landing/`, built by `npm run build:landing`).

**Crop** in the layer editor enlarges the map for tracing. Click each corner, then choose **Edit corners** to drag a corner or pull the middle of an edge to insert one.

In the layer editor, **Join again** rebuilds a published archive mosaic from its recorded sheets. It uses a sheet’s current usable version when that sheet has been replaced.

On a published archive join, **Add sheets to this join** aligns one more sheet with the existing mosaic.

Historical imagery imports require at least 20% coverage of the city bounds and a ground sample distance of 30 m or finer. Find lists excluded frames with their reason. Version coverage measures the rendered footprint within the map rectangle saved in city settings at export time. A historical plan can cover the entire centre while filling a small share of that rectangle.

**Example: [București dispărut](https://bucurestiul-disparut.web.app/)** ("Lost Bucharest"), the first map made with it: Bucharest's old photographs and historical imagery.

Imagery approval checks where the rendered map lands. An out-of-city map waits for the city owner to review its points or choose **Publish anyway**.

> Status: **v1.0.0-beta.1**, the first beta of the engine rewrite ([docs/releases/v1.0.0-beta.1.md](docs/releases/v1.0.0-beta.1.md)). The viewer, the admin with its Setup Assistant and no-terminal install, the backend, the USGS imagery pipeline and the georeferencer, joins of one date's frames, the import of local archives, the start page, stories, roles and review, many cities in one project, the static export and the local worker are in it; the milestones' records are `docs/research/M3-status.md` to `docs/research/M6-status.md` and the later milestone documents. A beta can still change in a breaking way before v1.0.0.

Viewer search finds historical map entries and present-day streets and places within the city. In the Layers panel, long labels wrap beside switches with a 48 px touch target. Connected choice buttons retain a contrasting outline in selected and unselected states.

Dated lists in the admin and viewer use the capture date, then the year, then the range end. They show the newest first and place undated entries last, alphabetically. The admin’s More actions button opens a menu beside the button. The photo editor pins Mapbox Standard and Current satellite imagery above saved layers.

Jobs shows the pipeline version reported by each computer on its latest idle poll or job heartbeat. Older workers keep their last reported version.
If the local worker’s work drive refuses its sign-in file, the worker logs where it saved the session so it can resume after a restart.

The admin’s Jobs page shows why a local import worker is waiting and whether it resumes automatically. On Linux, the hardware governor reads each processor’s own thermal limit (`temp*_crit`, counting it hot 2 °C below that limit, never below 95 °C), and the **This computer** card shows the processor temperature and limit when heat slows the worker. A brief temperature spike leaves the profile in place; two consecutive hot readings step it down. Timeouts show how long the step ran and how long the governor paused it. See [local worker pauses](docs/research/M7-local-worker.md#automatic-holds-on-jobs).

Reject keeps the layer version in history and prevents publication. Rejecting a join makes its frames available for another join. **Delete this version** permanently removes the finished version.

## Your city

The viewer’s Layers panel groups its controls in collapsible outlined cards. It can show today’s streets over historical imagery, with street names from zoom 15.

Automatic point suggestions use the city bounds and a margin. [Archive placement](docs/research/M20-import-local.md) describes how the matcher handles distant points.

### Start your own map (no install)

**[Start the setup wizard for a new place →](https://start-historic-city.web.app/)**

Open the link, sign in with Google and name your place: the wizard makes your own Google Cloud project, installs the map and its admin there, and takes you to the admin's Setup Assistant, which finishes the rest (billing, Mapbox, USGS). Nothing to install and no terminal; terms, billing and every password stay on Google's and the providers' own pages. What it does, step by step: [docs/research/M14-start-your-map.md](docs/research/M14-start-your-map.md). Pornește-ți propria hartă: același link, în română.

If you reload Setup during **Update the map**, the imagery and site updates wait for the server to finish. Choose **Continue** on a waiting card if Setup asks for Google permission again.

### From a terminal

A new city starts from the starter kit (from v1.0.0-beta.1, once it is published on npm under the dist-tag `beta`, `docs/research/M5-status.md` §3): `npx create-historic-city@1.0.0-beta.2 my-city` asks for the city's name and its rectangle on the map and writes the three files (the page, `city.json`, the README), ready for GitHub Pages. With a Firebase project of your own and the admin app, `npx create-historic-city@1.0.0-beta.2 self-host my-city --project <id>` walks you through the steps, with a yes/no for each; signing in to Google, the terms and billing happen in Google's own pages only, and the admin's Setup Assistant finishes the rest ([docs/SELF_HOST.md](docs/SELF_HOST.md)).

In the layer editor, **Date as written on the map** preserves wording such as “c. 1935” or “1844-1846”. Visitors see it in Layers. The numeric year sets the timeline position.

Schematic and sketched plans can be kept as map pictures. Choose their year in the viewer to open and zoom the scan.

The layer editor and georeferencer use the viewer’s compass. Press it to return the preview or reference map to north. In the georeferencer, turn on **OSM streets** to match present-day roads, rivers and churches to the scan. A stitched archive map supports **Fit sheet by sheet**. For an older mosaic, **List the sheets** recovers their positions from the saved layout when available.
The layer editor and georeferencer use the viewer’s compass. Press it to return the preview or reference map to north. In the georeferencer, turn on **OSM streets** to match present-day roads, rivers and churches to the scan. Under **Map area → Paper margin**, keep the entire sheet (the default), remove its white border, or trim around the control points.

Street View opens from the map menu and photo details. Use the link’s context menu to choose split view where the browser offers it. Activating the link opens a new tab.

A second computer can process imagery for your city. Start its worker, then enter the code from its local page or log in **Jobs → Add another computer**. [Local worker setup](docs/research/M7-local-worker.md)

## Repository

An npm-workspaces monorepo:

| Path | Contents |
| --- | --- |
| `packages/engine` | `@hcm/engine`, the public viewer (Lit + Mapbox GL JS 3.34.1, loaded from Mapbox's CDN, never bundled); exposes `window.HistoricCityMap` |
| `packages/admin` | `@hcm/admin`, the admin: its Setup Assistant and the editors (photos, places, layers, settings, history, jobs, admins, crash reports); photo placement against current satellite imagery or the city’s maps and scans, listed newest first |
| `packages/ui` | `@hcm/ui`, the Material 3 Expressive component kit, its self-hosted fonts and the viewer's elements ([kit guide](packages/ui/README.md), [token audit](docs/research/M3-token-audit.md)) |
| `packages/shared` | `@hcm/shared`, schemas (City Manifest v1), the overlay model, the URL hash, i18n (25 languages for the viewer, the admin and the start page, RO and EN bundled, the others fetched when chosen, a missing text in English, `docs/I18N.md`), logging |
| `packages/test-support` | `@hcm/test-support`, fakes and fixtures for tests |
| `sites/<city>/`, `starter-kit/` | each city's optional GitHub Pages site (the public map itself is on Firebase Hosting; `sites/bucharest` at the root, every other city at `/<city>/`; `npm run site:add` writes a new one) and the M1 kit the site build makes (`config.js`, `site.json`, `site.css`; the page is generated by `scripts/site/`, see [starter-kit/README.md](starter-kit/README.md)) |
| `templates/starter-kit/` | the starter kit a new city copies (M5): `index.html` (the engine from jsDelivr at a pinned version, with Subresource Integrity), `city.json` and an English [README](templates/starter-kit/README.md) |
| `packages/create-historic-city` | the `create-historic-city` CLI (`npm create historic-city@1.0.0-beta.2`): a new city's three files with minimum input, and the guided steps for a Firebase project of the owner's own ([docs/SELF_HOST.md](docs/SELF_HOST.md)) |
| `functions/`, `firebase/`, `pipeline/`, `e2e/` | Cloud Functions, Firestore and Storage rules with their tests, the Python + GDAL raster pipeline, Playwright end-to-end tests behind mock APIs (`e2e/mock-apis/`) |
| `seed/bucharest` | the legacy photos and their metadata, migrated as they are |
| `docs/` | documentation; `docs/research/` holds the approved plan and the research behind it |

## Quick start

Everything runs in Docker; the host needs only Docker and git ([docs/SETUP.md](docs/SETUP.md)).

```bash
PIPELINE_STAGE=static bash scripts/ci/run-all-checks.sh   # lint, format, types, secrets, audits
PIPELINE_STAGE=tests bash scripts/ci/run-all-checks.sh    # unit, component and rules tests, 90 % coverage per file
PIPELINE_STAGE=e2e bash scripts/ci/run-all-checks.sh      # Playwright end-to-end tests (E2E_TIER=smoke,fn for a subset)
PIPELINE_STAGE=e2e bash scripts/ci/e2e-split.sh           # the same, split with a second Docker machine over ssh (the NUC)
PIPELINE_STAGE=build bash scripts/ci/run-all-checks.sh    # engine and admin bundles (and the admin's Hosting folder), then the sites in dist/site/ and the Pages tree dist/pages/
```

## Documentation

The [Sentinel-2 historical layer pipeline](docs/research/M30-sentinel.md) imports a summer scene for a selected year from 2015 and publishes the latest summer automatically in autumn.

[CNES's SPOT scenes](docs/research/M32-spot.md) (1986–2015) are an optional source with a free CNES key; the import follows CNES's documentation and is not yet tried on the real archive.

A published archive join opens with its current sheets selected. Keep, add or remove sheets to prepare the next version of the same layer.

Local archive imports keep native scan detail for calibration and map tiles, arrange quadrant folders as a 2×2 super-grid with true-size seams, stitch dense mosaics past 100,000 px (using a coverage check instead of a fixed pixel cap), hold sheets with no frame or no grid name in the tile wizard (**Put back** or **Go on without**), and validate computer names and allow removing waiting local replacements; in the georeferencer **Save points** keeps the pairs without starting a run, and **Put back this version** undoes a bad republish. See [local archive import](docs/research/M20-import-local.md#native-scan-pixels-on-import).
Each local worker claim reports the smaller free-space reading from the work folder and its `.scratch` folder. Before the first job creates scratch, the work folder supplies the reading.

Local archive imports render native sheet mosaics in tiled windows and stream the calibration detail tiles to disk. Per-sheet warps report the checkpoint error measured on the joined picture. See [local archive import](docs/research/M20-import-local.md#native-scan-pixels-on-import).
A single scan’s tile zoom follows its measured pixel size after georeferencing.
Deleting a pending replacement frees the layer for another archive import.
Local archive imports keep native scan detail for calibration and map tiles. Archive joins preserve the finest used sheet's projected pixel size. The worker reads one warped sheet at a time, writes each mosaic block when its sheets are ready, and releases their temporary pieces. Tile zoom follows the rendered mosaic. Full-resolution redraws keep the source version’s measured image size. The Version page confirms when the redraw is queued. See [local archive import](docs/research/M20-import-local.md#native-scan-pixels-on-import).
Local archive imports keep native scan detail for calibration and map tiles. Archive joins preserve the finest used sheet's projected pixel size. The worker composites the city in blocks and sets the tile zoom from the rendered mosaic. The layout check and version page name gaps in numbered cadastral series. See [local archive import](docs/research/M20-import-local.md#native-scan-pixels-on-import).

- [Roadmap](ROADMAP.md) — current priorities and completed work
- [Architecture](docs/ARCHITECTURE.md)
- [Engine API](docs/ENGINE_API.md) (config.js, the element, the JavaScript API, the URL hash, City Manifest v1)
- [OpenAPI 3.1](docs/openapi.yaml) (every Firebase callable and HTTPS endpoint, App Check, and the viewer's static contract)
- [CI pipeline](docs/CI_PIPELINE.md)
- [Testing](docs/TESTING.md)
- [Manual test plan and the local stack](docs/MANUAL_TEST_PLAN.md)
- [Developer setup](docs/SETUP.md)
- [Start your own map](docs/research/M14-start-your-map.md): the public start page, what it does from a browser, and what only a real run proves
- [Self-hosting a city](docs/SELF_HOST.md): the starter kit and `create-historic-city`
- [Admin guide](docs/ADMIN_GUIDE.en.md)
- [Lessons](docs/LESSONS.md)
- [Release notes](docs/releases/README.md)
- [Approved plan](docs/research/PLAN.md), the [M0 hand-off](docs/research/M0-handoff.md), the [M1 interfaces](docs/research/M1-interfaces.md) and the latest milestone's [status](docs/research/M6-status.md)
- For AI agents: [AGENTS.md](AGENTS.md)

## Credits

Historical photographs: their authors and rights holders, credited on each photo. Satellite imagery: USGS EROS, declassified (public domain). Base map: © Mapbox, © OpenStreetMap contributors.

## Licences

Every published historical layer carries its licence in the viewer credit. In the admin’s **Layers** list, open a row marked **Licence missing** to set it. For an unresolved scan, **Rights unclear — shown with credit** keeps that uncertainty visible to visitors.

The engine and the admin bundle third-party npm packages (Lit, zod, the Firebase JS SDK, Terra Draw and its Mapbox GL adapter, among others) and self-host two font families. Each build writes `THIRD_PARTY_NOTICES.txt` beside its entry script (`packages/engine/dist/`, `packages/admin/dist/`): every bundled package and every package a font comes from, with its exact version, its licence and the licence text, generated from the installed packages by `scripts/site/src/notices.ts`. The engine's file travels with the engine (the city sites, the GitHub Release and jsDelivr); Firebase Hosting serves the admin's next to the admin. The `notices` gate of the `build` stage checks each file against the build's source maps and allows only permissive licences (MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, OFL-1.1, 0BSD, CC0-1.0); the fonts' licences are also in [packages/ui/fonts/LICENSES.md](packages/ui/fonts/LICENSES.md). Mapbox GL JS is not bundled: pages load it from Mapbox's CDN under Mapbox's own terms. The project's own code carries no open-source licence yet (`UNLICENSED` in every `package.json`).

## Checking rendered image resolution

Each new layer version records the rendered GeoTIFF dimensions, projected metres per pixel,
ground metres per pixel at its centre, and the measurement time in `nativeResolution`.
Archive tiles use the first zoom whose pixel is at most 25% coarser than the native pixel, within the archive zoom limits.
The admin version page flags a maximum zoom more than one level below what that raster supports.
Older versions may have no measurement. To audit an offline city snapshot with Node 24, run
`node scripts/dev/resolution-shortfalls.mjs < city-snapshot.json`. Supply a `layers` array
with each layer's id, currentVersion and maxzoom, and a `versions` object keyed by version id.
Each output row gives the layer, version, published zoom and supported zoom.

### Place plans

Place cards can show georeferenced plans over the current map. Choose **Belongs to place** in the layer editor to make a plan available from its place card and remove it from the city timeline.

In the viewer’s Layers panel, **Featured sites** shows or hides featured places across categories, also of a category that is off. Press its name to list them; a place in the list opens on the map. Shared links remember this choice.

After you merge duplicate places, the place card shows their additional categories. You can remove an additional category in the place editor.
