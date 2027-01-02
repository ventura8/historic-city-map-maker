# M32: CNES's SPOT scenes as a source

SPOT 1 to 5 photographed the Earth from 1986 to 2015 at 20 to 2.5 m: sharper than Landsat for the years between the declassified frames and Sentinel-2. CNES's SPOT World Heritage archive gives the 1A scenes free. ESA's and Theia's SPOT sets are not used: their terms do not allow a public map.

**State: built from CNES's documentation, not tried on the real archive.** Its portal did not answer while this was built (closed for the holidays) and a download needs the owner's own key. §7 lists what the first real import must prove. The Sources card says so to the owner.

## 1. Licence and credit

Etalab Open Licence 2.0 (`etalab-2.0` in `LAYER_LICENSES`): reuse and public display are allowed with the source and the date of the image. `SPOT_RIGHTS` and `SPOT_ATTRIBUTION` (`packages/shared/src/schemas/spot.ts`) hold the credit CNES asks for, "SPOT images acquired by CNES's Spot World Heritage Programme". It is CNES's own wording, so it reads the same in every language of the viewer.

## 2. The API, as documented

Sources: [the API's guide](https://geodes.cnes.fr/support/api/), [the STAC metadata](https://geodes.cnes.fr/metadonnees-offertes-par-lapi-stac-de-geodes/), [the official Python client](https://github.com/CNES/pyGeodes), and the pages of the three sets ([SPOT 1-2-3](https://geodes.cnes.fr/projects/swh-spot1-2-3-l1a/), [SPOT 4](https://geodes.cnes.fr/projects/swh-spot4-l1a/), [SPOT 5](https://geodes.cnes.fr/projects/swh-spot5-l1a/)).

| What | Fact | Where it is used |
| --- | --- | --- |
| Datasets | `SWH_SPOT123_L1`, `SWH_SPOT4_L1`, `SWH_SPOT5_L1` | `SPOT_DATASETS` |
| Search | `POST https://geodes-portal.cnes.fr/api/stac/search`, no key; `page`, `limit` (80 at most), `bbox`, `query` with `in`, `eq`, `lte`, `gte`, `sortBy` | `functions/src/adapters/geodes.ts`, `pipeline/src/hcm_pipeline/spot/geodes.py` |
| Answer | `features`, `context.matched`, `context.returned` | the same |
| An item | `scene_id`, `identifier`, `platform`, `instrument`, `start_datetime`, `eo:cloud_cover`, `nb_cols` and `nb_rows` as text, a polygon | the scene's record |
| Its files | assets with `roles` `["data"]` (the zip) or `["overview"]`; the description holds `File size` and `Checksum MD5` | the download's size and checksum |
| Download | `GET` the file's address with the header `X-API-Key`, redirects followed; 403: the key; 429: the quota | `spot/fetch.py` |
| Slow files | some products are on tape and are first brought back to disk | the wait `geodes-preparing` |
| The key | the portal: Log In, Create account, confirm by e-mail; then the name at the top right, My information, Generate | the card's steps |

`datetime` is the day of publication in the archive; the day of the photo is `start_datetime`. The pixel size is not in the record: it follows from the columns of a 60 km scene (`spotResolutionM`: 3000, 6000, 12000 or 24000), and any other count leaves it unknown.

## 3. Setup

- **The row** (Sources, off by default): cost, pros and cons, the four steps, the licence. Turned on, it asks for the account with a link to CNES and the box for the key. A paste saves it; so does Enter. Text that is not a whole key is said at the box and never sent.
- **The key** is stored as the other keys are: `setup.saveGeodes` (project owner, App Check consumed) writes it to Secret Manager as `geodes-api-key`, `setup/status.geodes.savedAt` says when, and no page, log or document holds it. Prepare the project creates the secret (`PROVISION_SET_VERSION` 6), so a map set up earlier presses **Update the map** once.
- No documented call only checks a key, so it is checked at the first import; a refusal says to make a new one.

## 4. Search and import (functions)

- `SpotScenes` (`functions/src/ports/spot-scenes.ts`) is the port, `createGeodesScenes` its adapter. A search asks it for the SPOT datasets only while the city's source is on, with at most 40 % cloud, and needs neither a key nor a USGS account. With the USGS photos or Landsat on too and no USGS account, SPOT alone is searched; Find says so and links to the USGS step, and the log has a warning. The monthly search does the same.
- **Import** (`imagery.import`) makes a `usgs-import` job with the SPOT dataset. Without the key it is refused with `apiError.geodes.notConfigured` and a link to the box. It runs on Google Cloud only (`runOn: 'cloud'`; `imagery.runOn` refuses a move with `apiError.geodes.cloudOnly`), because a computer never receives a key, and counts in the daily limit.
- A scene shows no preview: the documentation does not say that an overview opens without the key. Its page says so, and its job is never offered the owner's computer. SPOT scenes are not imported on their own and are not joined by date.

## 5. The pipeline (`pipeline/src/hcm_pipeline/spot/`)

1. `fetch` finds the scene again by `scene_id`, downloads the zip into the private bucket (resumable, as a USGS delivery) and checks size and MD5. The key goes to the portal's host only: redirects are followed by hand, https alone, five at most, without the key on another host. Certificates are verified. Not ready (202, 408, 5xx, a timeout) and the quota (429) wait 30 minutes, 48 times at most; then the job fails with `apiError.geodes.unavailable`, and Retry starts a new day of waits. A wait gives back the attempt its run took (`waitRefund` in `functions/src/imagery/tick-jobs.ts`), so the three attempts of a job count only runs that were lost or failed. 401 and 403 from the portal end with `apiError.geodes.keyRefused`, and the version's page links to the key's box. The same answers, or 410, from the storage host a redirect names are about its address, not the key: the portal is asked for a fresh one, three times, then the job waits.
2. `extract` finds the DIMAP record by its root element and the image by what the record names, then writes one grey band: panchromatic, else red, else the first. Anything else ends with `apiError.geodes.badFile` and the delivery is deleted.
3. `stitch`, `locate`, `reference`, `georef`, `warp` and the rest are a declassified frame's (`M9-calibration.md`): an L1A scene has no position to trust, so the calibration places it and its proof and approval rules hold unchanged. What it cannot place goes to the shared queue of points.

`HCM_GEODES_URL` replaces the portal's address in tests.

## 6. Tests

Behaviours A244 (admin) and P36 (pipeline) in `e2e/scenarios.json`. The fixtures `packages/test-support/src/api-fixtures/geodes/` have the documented shape with made-up values; the pipeline's scene is synthetic.

## 7. What only a real run proves

- The files and folders inside a real zip, and the names of its bands.
- That `scene_id` names one scene; the values of real items.
- What the portal answers for a wrong key, a used-up quota and a scene on tape; how long a tape takes.
- That its certificate verifies (CNES's own client switches the check off; ours does not) and where its redirects lead.
- How well the calibration places a 10 or 20 m scene: its search was tuned on sharper frames.

The first import: make the key, turn SPOT on, import one clear panchromatic scene over the city, and compare its streets with today's map before approving.
