# Reimporting a large sheet series at full resolution

Operational guide for importing or reimporting a large sheet series (hundreds to thousands of scanned sheets, such as a 1:500 or 1:2000 city plan or a multi-volume cadastral atlas) from a local archive at full resolution.

Read alongside:

- [M20-import-local.md](M20-import-local.md) (archive intake, grid series, native scan pixels, local replace, per-sheet georeferencing, and holder sharing)
- [M26-governor.md](M26-governor.md) (hardware governor, thermal step-down, WSL commit memory, and remote profiles)

## 1. Never build a downscaled mosaic

Never pre-stitch or downsample a sheet series into a single reduced image before importing it.

- **Keep the original sheets untouched.** The worker streams windows of the original sheets through their recorded layout (`parts.json`) into a native-resolution canvas (`stitched.tif` / `scan.tif`).
- **Reduced copies are internal only.** The matcher uses downsampled working copies to find frames and place the series, and the browser reads `scan-preview.jpg` and `scan-tiles.bin`, while the warp runs at native projected metres per pixel.
- **Zoom follows native resolution.** `export` derives `maxzoom` from the scan's native ground resolution (`zRes`), capped only by the tile archive budget (`zBudget`, 2 GB default) and zoom 21. Downscaling before import permanently throws away street-level detail that cannot be recovered later.
- **Replacing a live layer.** When reimporting a sharper or full-resolution series over a layer already on the map, use **Replace existing layer** (`replaces: <layerId>`, `M20-import-local.md` §8.9 and §23). The new version joins as `pendingVersion` while the live layer keeps its ID, tiles, year, credit, and rights until you approve the replacement.

## 2. Naming of sheets to grid

A grid series (`class (b)`) is placed from its file names before any pixel matching runs.

- **Supported grammars.** The classifier recognises the international 1:1M / Romanian Stereo 70 scheme, generic `row-col` and `col+row+quarter` city grids, and folder-row cadastral plans:
  - 1:500 quarters: `17A'3` (columns `A…Z` west, `A'…Z'` east; rows `n` south, `n'` north; 500 m cells; quarter permutation chosen by lowest seam residual);
  - 1:2000 2×2 blocks: `29-30cb`;
  - folder-row cadastral sheets: `Seria 11/C1` (`A1…H1` for primed columns) and leading-letter descriptions such as `Seria 15/B halale Unirii`.
- **Acceptance threshold.** A grammar is accepted for a folder when at least 80 % of its rasters parse into a connected set with consistent dimensions and DPI.
- **One edition per layer.** Sheets of different editions (`_62`, `_64`, `_71`) form separate partial layers for their edition year. Keep editions separated in the scan report rather than mixing them into one series.
- **Odd or landmark-only names.** Sheets whose names give no grid cell (for example `Seria 11/pta lahovari`) are flagged as `no-name` instead of being silently dropped. They appear in the report's odd-names table and in the tile wizard's **Sheets left out** list, where you can place them by hand (**Put back** → move to cell) or skip them (**Go on without it**).
- **Sidecar override.** If automatic detection splits or misclassifies a large folder, place a schema-checked `hcm-archive.json` sidecar (data only, never code) at the archive root to declare series, grids, years, authors, and licences.

## 3. Margins and neat-line framing

Scanned map sheets carry paper margins, border ticks, titles, and scanner skew that must be stripped before mosaicking.

- **Per-sheet frame detection.** `prepare` runs on a 1/8 downsample (morphological close and largest near-rectangular contour) and refines the four corners at full resolution by sub-pixel line intersection. Where a printed grid crosses the sheet, Hough line crossings add tens of control points per sheet.
- **Hard seams, no feathering.** Each sheet is cut at its neat line with a hard seam (weights 0 or 1 in the block compositor). Never feather line art: blending across seams doubles lines.
- **Content-only matching.** Automatic feature extraction masks outside the neat line (`frame.content_box`) and drops street points and junctions within 3 % of the content edges (`EDGE_INSET_SHARE`) so neat lines, margin ticks, and title blocks do not produce false pins.
- **Unframed sheets.** A sheet whose frame cannot be found (`no-frame` / `frame-not-found`) never blocks the rest of a grid series. In an automatic layout, unframed sheets pause the series in the tile wizard so you can place them whole in their cell (**Put back**) or exclude them (**Go on without it**).

## 4. Worker choice (NUC vs PC) and staging

Archive series are pinned `localOnly: true` (`runOn: 'local'`): originals never leave your computer, and local-only jobs do not count against the daily Cloud Run job cap.

- **Stage large archives on disk.** For hundreds or thousands of sheets, copy the zip or folder directly into `~/hcm-worker/import/` (mounted as `/work`) instead of streaming through the browser picker. For scripted replacements of existing layers, use **Replace layers from files on a computer** (`imagery.queueLocalReplace`, `M20-import-local.md` §23) and name the target computer explicitly (`Asus-NUC`, `w5090`, etc.).
- **PC / desktop (e.g. `w5090`).** Best for multi-thousand-sheet `prepare`, `merge`, and `tiles` runs and for GPU-accelerated matching (CUDA).
  - Under WSL, Windows kills the VM if total commit reaches RAM + page file. Keep `autoMemoryReclaim=dropCache` in `.wslconfig` and let the governor's `commit` thresholds (`HCM_COMMIT_QUIET_MB`, `HCM_COMMIT_PAUSE_MB`) step down when other heavy Windows programs run.
  - If you need the GPU for other work on the PC, turn off **Use the graphics card** on the **This computer** card so the matcher runs on CPU without touching the card.
- **NUC (dedicated, always-on).** Best for unattended overnight runs when the PC is busy or off. It has no CUDA GPU (the processor matcher runs at half resolution with 2,048 keypoints) and tighter thermal headroom under sustained all-core GDAL warps (see §5).
- **Disk headroom.** The worker refuses new jobs below the 15 GB free-space floor (`DISK_FLOOR_BYTES`). A large series also needs scratch space for `prepare`, the native canvas, and `tiles.pmtiles`. Sweep finished scratch with **Free space now** on the **Computers** card before starting.
- **Multi-computer sharing.** If you scan an archive on one computer and want another to run it, keep the holder computer turned on and not owner-paused: a governor-paused holder still shares sheets at 512 KiB/s, whereas an owner-paused or disconnected holder leaves the series waiting (`archive-holder`). A computer whose owner is actively using it (`user-active`) will not claim another computer's archive series.

## 5. Heat pauses and the hardware governor

Long `prepare`, `warp`, and `tiles` runs heat compact machines. The M26 governor manages this automatically:

- **Proportional throttling before the limit.** Starting at `WARM_C` (80 °C), the governor shrinks worker threads proportionally toward the thermal limit so the worker's own load rarely trips a hard pause.
- **Thermal step-down (`why: thermal`).** At 95 °C on the processor — or 2 °C below the processor's own `temp*_crit` / TjMax when higher (for example 103 °C on the NUC's Core Ultra 7 255H with TjMax 105 °C) — or 83 °C on a GPU, the profile steps down one level (`full` → `quiet` → `paused`). Once hot, it holds for at least 2 minutes (`HOT_HOLD_S`) and steps back up only when 5 °C below both limits.
- **Safe pauses.** While paused, `RunFlags.check()` and `RunFlags.gdal_progress()` wait at the gate with zero CPU use, extending the step's time limit. `prepare` checkpoints per sheet (`prepare.checkpoint.json`), so a pause or restart never redoes finished sheets.
- **Avoiding repeated thermal pauses.** If a compact machine repeatedly hits its thermal limit under **Full** or **Automatic**, switch that computer to **Quiet** from **Jobs → Computers** (remotely via `worker.manage`). Quiet caps threads to a quarter of the cores, keeping temperatures steady so a multi-hour series finishes faster overall than cycling through thermal pauses.

## 6. Placing points

- **Grid solve.** For a grid series, the worker renders the framed sheets in grid space and solves the city grid once against OSM (with the GPU or CPU matcher as a second voter). If the proof gates refuse the automatic solve, drop **3 sheets** on the map (about 6 clicks) in the georeferencer to seed the grid; per-sheet homographies and joint seam alignment across neighbours then refine every sheet.
- **Whole-map vs per-sheet georeferencing.**
  - When a series fits one global transform (most surveyed grid series), check the blocked checkpoint error (10 % of sheets, at least 20, held out in spatial blocks) against the map threshold (`min(max(cityThresholdM, 1 mm × scale), 60 m)`).
  - When a large series bends from page to page because each sheet was drawn, cut, or scanned independently (up to `SHEETS_MAX` = 1,000 sheets, `M20-import-local.md` §24), open the version page and choose **Fit sheet by sheet** (`#/georef/<version>/<sheet>`). Place at least 3 pairs on each sheet that is off (or **Exclude sheet** for one that cannot be placed), save each sheet, then click **Draw with each sheet's points** (`imagery.applySheets`) to warp each sheet through its own transform from the originals.
- **Guards and approval.** Automatic placements are checked against the city area and, when replacing a live layer, against the live version's bounds (`off-place` if off centre by more than 1 km or area by more than 30 %). No series publishes without held-out checkpoints; review the own-tiles preview and sheet residuals before clicking **Approve**.
