# Material 3 Expressive Guidelines & `@hcm/ui` Audit

**Date:** 2026-12-13  
**Scope:** (1) Current Material 3 Expressive guidelines (`m3.material.io`, 2025–2026) and `@material/web` component status; (2) line-level audit of `packages/ui` (the Material 3 Expressive Lit kit), `packages/ui/src/viewer`, and `packages/ui/src/admin`, ranked by user impact.

---

## 1. Material 3 Expressive Guidelines (2025–2026)

Material 3 Expressive (M3E), introduced by Google in 2025 and expanded through 2026, evolves Material Design 3 from static geometry and fixed easing curves into a research-backed system built around **spring physics**, **dynamic shape morphing**, **emphasized typography**, **expressive colour roles**, and **tactile, adaptive components**.

### 1.1 Motion Physics & Springs

M3 Expressive replaces fixed duration/cubic-bezier easing curves with a **physics-based spring system** defined by stiffness and damping ratio:

- **Two motion schemes:**
  - **Expressive (default):** spatial springs slightly overshoot (`damping < 1.0`, typically `0.8`–`0.9`) to create energetic, tactile feedback for hero transitions, button presses, and component state changes.
  - **Standard:** critically damped or lightly damped (`damping ≈ 0.9`–`1.0`) for calmer, utilitarian surfaces.
- **Spatial vs. Effects springs:**
  - **Spatial springs** (`fast-spatial`, `default-spatial`, `slow-spatial`) animate position, size, scale, and corner radius, and are allowed to overshoot.
  - **Effects springs** (`fast-effects`, `default-effects`, `slow-effects`) animate colour, opacity, and elevation fades, and **never** overshoot (`damping = 1.0`).
- **Web implementation:** Modern browsers (Chrome 113+, Firefox 112+, Safari 17.2+) support CSS `linear()` for true spring curves; cubic-bezier approximations remain a fallback but can clip or distort overshoot on `border-radius`. Under `prefers-reduced-motion: reduce`, spatial springs collapse to instant or non-overshooting standard transitions while effects fades remain subtle.

### 1.2 Shape System & Shape Morphing

- **Expanded corner scale:** Adds `large-increased` (`20dp`), `extra-large-increased` (`32dp`), and `extra-extra-large` (`48dp`) alongside `none` (`0`), `extra-small` (`4`), `small` (`8`), `medium` (`12`), `large` (`16`), `extra-large` (`28`), and `full` (`9999px`).
- **35+ organic/geometric shapes:** M3E introduces rounded polygons (such as `soft-burst`, `cookie-4`, `cookie-9`, `pentagon`, `pill`, `sunny`, `oval`, `arch`, `clover`) used in loading indicators, avatars, and media frames.
- **State-driven shape morphing:** Interactive controls morph corners on press and selection — e.g. pill buttons (`full`) square off to `small` (`8dp`) or `medium` (`12dp`) on press; connected button groups morph inner corners from `small` (`8dp`) to `full` when selected; FABs morph from `large` (`16dp`) to `full` (circle) when opening a FAB menu.

### 1.3 Type Scale & Emphasis

- **30 type styles (15 baseline + 15 emphasized):** Every role (`Display`, `Headline`, `Title`, `Body`, `Label` across `Large`, `Medium`, `Small`) has both a baseline style and an **emphasized** style with heavier weight and tuned tracking/line-height.
- **Usage:** Emphasized styles establish hierarchy, highlight selected navigation/tab labels, and reinforce editorial moments without inventing ad-hoc font weights or raw `px` sizes.

### 1.4 Colour Roles & Emphasis

- **Semantic tonal roles:** `primary`, `secondary`, `tertiary`, `error`, their `on-*` pairs, `*-container` / `on-*-container` pairs, and `inverse-surface` / `inverse-on-surface` / `inverse-primary`.
- **Surface container hierarchy:** Five tonal surface levels (`surface-container-lowest`, `surface-container-low`, `surface-container`, `surface-container-high`, `surface-container-highest`) establish depth and containment without heavy shadows.
- **Vibrant vs. standard containers:** Components such as floating toolbars and FAB menus offer a `standard` (`surface-container`) and a `vibrant` (`primary-container` / `on-primary-container`) colour scheme to match visual emphasis.

### 1.5 Expressive Components

| Component | M3 Expressive Specification (2025–2026) |
| --- | --- |
| **Buttons** | Five sizes (`xsmall` 32dp, `small` 40dp, `medium` 56dp, `large` 96dp, `xlarge` 136dp), `round` and `square` resting shapes, five styles (`filled`, `tonal`, `elevated`, `outlined`, `text`), toggle state support, and press shape morphing. Disabled container is `12%` of `on-surface`; disabled label/icon is `38%`. |
| **Button Groups** | **Standard** (independent buttons that slightly expand on press) and **Connected** (replaces legacy Segmented Buttons: `2dp` gap between buttons instead of overlapping `1px` borders, pill outer corners, `8dp` inner corners that morph to `full` on selection/press). |
| **Split Buttons** | Paired primary action button + trailing menu trigger button separated by a `2dp` gap, with leading/trailing asymmetric corners and a rotating chevron when the menu opens. |
| **FAB & FAB Menu** | FAB sizes updated to `medium` (56dp), `medium-expressive` (80dp), and `large` (96dp); legacy 40dp small FAB is deprecated. **FAB Menu** fans out 2–6 pill-shaped action items (`56dp` high) above the FAB while the FAB morphs into a circular close button (`primary` / `on-primary`). |
| **Loading Indicator** | Morphs smoothly through a sequence of rounded geometric polygons (`38dp` indicator inside a `48dp` box, optional `primary-container` disc when `contained`) for short indeterminate waits. |
| **Toolbars** | **Floating toolbars** (horizontal or vertical `64dp` pill at elevation 3, `standard` or `vibrant`) and **Docked toolbars** (`64dp` full-width bar) replace legacy Bottom App Bars. |
| **Navigation Bar & Rail** | **Short Navigation Bar** (`64dp` high, vertical or horizontal icon+label items); **Navigation Rail** (`96dp` collapsed, `220`–`360dp` expanded) with an explicit expand/collapse menu button and spring-animated active pill indicator. |
| **Menus & Exposed Dropdowns** | Anchored popover surface (`surface-container`, elevation 2, `medium` / `extra-small` corners, `48dp` rows, arrow-key navigation, light dismiss) — never a centered modal dialog with a full-screen scrim. |

### 1.6 Adaptive Layouts & Accessibility Targets

- **Five window width classes:** `compact` (`< 600dp`), `medium` (`600–839dp`), `expanded` (`840–1199dp`), `large` (`1200–1599dp`), `extra-large` (`>= 1600dp`), plus height classes (`compact < 480dp`, `medium < 900dp`, `expanded >= 900dp`).
- **Touch targets:** Minimum **`48 × 48 dp`** interactive area for every control (exceeding WCAG 2.2 SC 2.5.8's `24 × 24 px` minimum). Visual elements smaller than 48dp (such as 40dp buttons or 32dp chips) must expand their hit area to 48×48dp via an invisible touch-target layer.
- **Contrast & Focus Rings:** Text `>= 4.5:1` (normal) / `>= 3:1` (large) per WCAG 1.4.3; UI boundaries and icons `>= 3:1` per WCAG 1.4.11; keyboard focus indicator `>= 2px` thick (M3 uses `3px` with `2px` outer offset) and `>= 3:1` contrast against adjacent colours per WCAG 2.4.7 / 2.4.13.

### 1.7 Latest `@material/web` Status

- **Version & Maintenance:** `@material/web` is at **`2.5.0`** on npm and remains in **maintenance mode** on `material-components/material-web` pending new maintainers.
- **M3 Expressive gap:** Official `@material/web` does **not** ship production M3 Expressive components (Button Groups, Split Buttons, FAB Menu, Loading Indicator, Floating Toolbars, Expressive Navigation Rail); only experimental `labs` utilities exist.
- **Impact on `@hcm/ui`:** Keeping `@hcm/ui` as a zero-runtime-dependency Lit 3 kit (with `@material/material-color-utilities` for dynamic colour) remains the right architectural choice (`packages/ui/README.md:114-119`), provided the kit itself stays aligned with M3 Expressive tokens and component contracts.

---

## 2. Audit of `packages/ui`, `packages/ui/src/viewer`, and `packages/ui/src/admin`

Findings are ranked from **P0 (Critical)** to **P3 (Low)** by user impact (accessibility, interaction clarity, visual consistency, and M3 Expressive fidelity).

### Summary Table

| Rank | ID | Area | Issue | Impact |
| --- | --- | --- | --- | --- |
| **P0** | M3E-01 | Kit (`fab.ts`) | Small FAB (`40 × 40 px`) lacks `touchTarget`, failing the 48dp touch-target minimum | Touch accessibility failure |
| **P0** | M3E-02 | Kit (`icon-button.ts`) | Toggle `filled` / `tonal` / `outlined` icon buttons do not switch container colours between unselected and selected states | Users cannot tell toggle state |
| **P1** | M3E-03 | Admin (`hcm-overflow-menu.ts`) | Overflow menu opens a centered modal `<hcm-dialog>` with scrim instead of an anchored M3 Menu | Disruptive UX anti-pattern |
| **P1** | M3E-04 | Viewer & Admin (16+ files) | Raw native `<select>` and `<input type="checkbox">` used instead of M3 Exposed Dropdown Menu and M3 Checkbox | Broken visual/touch consistency |
| **P1** | M3E-05 | Kit (`segmented-button.ts`) | Legacy M3 Segmented Button (overlapping 1px borders, no morphing) instead of M3 Expressive Connected Button Group | Outdated M3 component |
| **P1** | M3E-06 | Admin (`hcm-admin-nav.ts`) | Legacy `80px` bar height, `< 11px` shrunk labels at 320px, no expand/collapse rail toggle, and no spring motion on active indicator | Outdated navigation & readability |
| **P2** | M3E-07 | Viewer (`hcm-search.ts`) | Custom `48px` search input with detached external clear button instead of M3 `56px` Search Bar | Non-standard search UX |
| **P2** | M3E-08 | Kit (`button.ts`, `chip.ts`) | Disabled button uses `10%` fill (M3 is `12%`) and fills disabled outlined buttons; chip applies `8px 16px` padding even without an icon | Token & spacing drift |
| **P2** | M3E-09 | Kit (`loading-indicator.ts`) | Uses CSS `border-radius` blob animation instead of M3 Expressive 7-shape rounded polygon morphing | Visual fidelity gap |
| **P2** | M3E-10 | Viewer (`timeline-styles.ts`) | Hardcoded `350ms var(--hcm-timeline-spring)`, hardcoded `border-radius: 8px`, raw `11px`/`13px` font sizes, and `error-container` badge colour | Token & motion drift |
| **P2** | M3E-11 | Kit (`system.ts`, `styles.ts`) | Missing full emphasized type scale classes, missing `hcm-button-group` and `hcm-split-button`, and `cubic-bezier` spring approximations | Missing M3E primitives |
| **P3** | M3E-12 | Viewer & Admin (10+ files) | Hardcoded `border-radius: 2px`/`4px`/`6px` instead of `--md-sys-shape-corner-*` tokens; `fab-menu.ts` custom 3px border for checked items | Minor token hygiene |

---

### P0 — Critical (Accessibility & Broken State Feedback)

#### M3E-01: `<hcm-fab size="small">` has a 40×40px touch target

- **Location:** `packages/ui/src/components/fab.ts:5, 59-64, 97`
- **Finding:** `HcmFab` does not import or apply `touchTarget` from `styles.ts`. When `size="small"`, the inner `<button>` is `40px × 40px` (`min-width: var(--hcm-control-size, 40px); height: var(--hcm-control-size, 40px)`), violating M3's mandatory `48 × 48 dp` minimum touch target. Furthermore, M3 Expressive deprecates the 40dp small FAB in favour of `medium` (`56dp`), `medium-expressive` (`80dp`), and `large` (`96dp`).
- **Fix:** Import `touchTarget` in `fab.ts`, add `touch-target` to `<button>` in `render()` (line 97) with `overflow: visible`, and consider adding the M3 Expressive `80px` size while deprecating `small` or documenting it as legacy-only.

#### M3E-02: `<hcm-icon-button>` toggle variants (`filled`, `tonal`, `outlined`) fail to distinguish unselected vs. selected states

- **Location:** `packages/ui/src/components/icon-button.ts:62-83`
- **Finding:** In `icon-button.ts`, `:host([variant='filled']) button` unconditionally sets `background: var(--md-sys-color-primary); color: var(--md-sys-color-on-primary)` (lines 71–74), and `:host([variant='tonal']) button` unconditionally sets `secondary-container` (lines 76–79). Because these rules come *after* `:host([selected]) button` (lines 67–69), a `toggle` icon button with `variant="filled"` or `variant="tonal"` renders the **same** background and icon colour whether `selected` is `true` or `false` (only the corner radius and icon fill change). M3 Expressive specifies:
  - `filled` toggle: unselected = `surface-container-highest` / `primary`; selected = `primary` / `on-primary`.
  - `tonal` toggle: unselected = `surface-container-highest` / `on-surface-variant`; selected = `secondary-container` / `on-secondary-container`.
  - `outlined` toggle: unselected = transparent + `outline` border / `on-surface-variant`; selected = `inverse-surface` / `inverse-on-surface` (no border).
- **Fix:** Scope the unselected vs. selected rules with `[aria-pressed='false']` and `[aria-pressed='true']` (matching how `hcm-button` handles toggle state in `button.ts:88-98`).

---

### P1 — High (UX Anti-Patterns & Outdated Core Components)

#### M3E-03: `<hcm-overflow-menu>` uses a centered modal dialog instead of an anchored M3 Menu

- **Location:** `packages/ui/src/admin/editing/hcm-overflow-menu.ts:73-102`
- **Finding:** Clicking the `more_vert` overflow button opens a full modal `<hcm-dialog>` with a backdrop scrim and a list of `<hcm-button variant="text">` items. On desktop and tablet screens, this teleports the user's attention away from the trigger button to the center of the viewport and blocks the entire page.
- **Fix:** Introduce an `<hcm-menu>` kit component using the Popover API (`popover="auto"`) + CSS Anchor Positioning (with JS fallback) on `surface-container` at `--md-sys-elevation-level2`, `--md-sys-shape-corner-medium`, `48px` menu rows, and roving arrow-key navigation. Replace `<hcm-dialog>` in `hcm-overflow-menu.ts` with `<hcm-menu>`.

#### M3E-04: Raw native `<select>` and `<input type="checkbox">` across Viewer and Admin

- **Location:**
  - Viewer: `packages/ui/src/viewer/compare/hcm-compare.ts:142`
  - Admin (`<select>`): `packages/ui/src/admin/worker/hcm-run-place.ts:139`, `packages/ui/src/admin/editing/place-links.ts:95`, `packages/ui/src/admin/imagery/approval-card.ts:49`, `packages/ui/src/admin/layers/rights-group.ts:55`, `packages/ui/src/admin/layers/link-dialog.ts:43,54`, `packages/ui/src/admin/history/hcm-history-page.ts:135,147`, `packages/ui/src/admin/stories/hcm-stories-page.ts:302`, `packages/ui/src/admin/admins/roles.ts:69`, `packages/ui/src/admin/contribute/hcm-contribute-page.ts:229`, `packages/ui/src/admin/settings/categories-section.ts:172`, `packages/ui/src/admin/georef/map-area-panel.ts:140`, `packages/ui/src/admin/georef/georef-panes.ts:241`, `packages/ui/src/admin/photos/hcm-photos-page.ts:138`, `packages/ui/src/admin/photos/photo-dialogs.ts:117`, `packages/ui/src/admin/photos/editor-fields.ts:129`
  - Admin (`<input type="checkbox">`): `packages/ui/src/admin/imagery/low-resolution.ts:48`
- **Finding:** `@hcm/ui` lacks `<hcm-select>` (M3 Exposed Dropdown Menu) and `<hcm-checkbox>` (M3 Checkbox), so 16+ screens fall back to OS-styled native `<select>` and `<input type="checkbox">`. Native controls break dark-mode/dynamic-colour theming on several platforms, ignore M3 shape/state-layer tokens, and native checkboxes default to ~13–16px targets unless wrapped carefully.
- **Fix:** Add `<hcm-checkbox>` (`18px` visual box inside a `48px` `touchTarget`, `corner-extra-small` 2px, `primary` / `on-primary` checked state, `error` state) and `<hcm-select>` (M3 outlined/filled text-field trigger + `<hcm-menu>` popover), then migrate the listed call sites.

#### M3E-05: `<hcm-segmented-button>` implements legacy M3 Segmented Buttons instead of M3 Expressive Connected Button Groups

- **Location:** `packages/ui/src/components/segmented-button.ts:68-112`
- **Finding:** `HcmSegmentedButton` uses legacy M3 outlined segments joined by `margin-inline-start: -1px` (line 81) and `border: 1px solid var(--md-sys-color-outline)` (line 82), with no corner-radius morphing on press or selection. In M3 Expressive, **Connected Button Groups** replace segmented buttons: segments are separated by a `2px` gap, use filled/tonal containers (`surface-container` / `secondary-container`), have pill outer corners and `8px` (`--md-sys-shape-corner-small`) inner corners, and morph selected/pressed corners to `full` (`9999px`) with `--md-sys-motion-spring-fast-spatial-*`.
- **Fix:** Evolve `hcm-segmented-button` (or add `hcm-button-group` with `connected` and `standard` variants) to use `gap: 2px`, M3E tonal/filled container tokens, and spring-animated corner morphing on `:active` and `[aria-checked='true']`.

#### M3E-06: `<hcm-admin-nav>` misses M3 Expressive Navigation Bar and Rail updates

- **Location:** `packages/ui/src/admin/shell/hcm-admin-nav.ts:57-80, 136-161`
- **Finding:**
    1. **Legacy bar height:** `:host([variant='bar']) nav` uses `min-block-size: 80px` (line 59); M3 Expressive's **Short Navigation Bar** is `64px` high, freeing vertical viewport space on phones.
    2. **Sub-minimum label size at 320px:** `:host([variant='bar']) .label` sets `font-size: min(var(--md-sys-typescale-label-medium-size, 0.75rem), 17cqi)` (line 137), which shrinks to `10.9px` at 320px — below M3's `11px` (`label-small`) floor.
    3. **No spring motion:** `.indicator` (lines 140–147) and rail width (lines 72–80) have no transition, missing M3 Expressive's `fast-spatial` active-pill expansion and `default-spatial` rail expand/collapse motion.
    4. **No user-controlled rail toggle:** M3 Expressive Navigation Rail includes a leading expand/collapse toggle button (`menu` / `menu_open`) on `medium` and `expanded` windows; currently `hcm-admin-shell.ts:44-50` locks the rail to collapsed until `large` (`1200px`).
- **Fix:** Update the compact bar to `64px` (with `label-small` floor instead of `17cqi` shrinking), add `fast-spatial` transitions to `.indicator`, and add an optional expand/collapse button to the rail on `medium`/`expanded` windows.

---

### P2 — Medium (Component Fidelity, Tokens & Motion)

#### M3E-07: `<hcm-search>` diverges from the M3 Search Bar spec

- **Location:** `packages/ui/src/viewer/hcm-search.ts:60-112`
- **Finding:** `HcmSearch` uses a `48px`-tall `<input>` (line 80) with `body-medium` (`14px`, line 90) and a **detached** circular `<button class="clear">` outside the pill (lines 98–112). M3 Search Bar specifies a `56px`-tall pill container (`surface-container-high`, `corner-full`, `body-large` `16px` text) with the leading search icon and trailing `<hcm-icon-button>` clear action **inside** the pill.
- **Fix:** Increase the search bar container to `56px`, use `--md-sys-typescale-body-large-*` for the input text, and place `<hcm-icon-button icon="close">` inside the trailing end of the pill container (adjusting input padding so the clear button never occludes text).

#### M3E-08: Token and spacing drift in `<hcm-button>` and `<hcm-chip>`

- **Location:** `packages/ui/src/components/button.ts:100-104`, `packages/ui/src/components/chip.ts:41`
- **Finding:**
    1. `button.ts:102`: Disabled button background uses `10%` of `on-surface` (`color-mix(in srgb, var(--md-sys-color-on-surface) 10%, transparent)`). M3 specifies **`12%`** for filled/tonal disabled containers, and **`transparent`** background with a `12%` `on-surface` border for disabled `outlined` buttons (currently disabled `outlined` buttons get a solid 10% fill).
    2. `chip.ts:41`: `padding-inline: 8px 16px` is applied unconditionally, even when `icon` is empty and `selected` is `false`. M3 filter chips use `16px` symmetric horizontal padding without a leading icon, and `8px` leading / `16px` trailing only when an icon or checkmark is rendered.
- **Fix:** Update `button.ts:100-104` to `12%` and keep disabled `outlined` / `text` buttons transparent; in `chip.ts`, add a `.has-icon` class (or `:has(hcm-icon)`) to switch between `padding-inline: 16px` and `padding-inline: 8px 16px`.

#### M3E-09: `<hcm-loading-indicator>` uses CSS `border-radius` blobs instead of M3 Expressive polygon morphing

- **Location:** `packages/ui/src/components/loading-indicator.ts:35-73`
- **Finding:** `HcmLoadingIndicator` animates asymmetric `border-radius` percentages (`30% 70% 70% 30% / ...`) on a `<div>`. M3 Expressive's Loading Indicator morphs through a defined sequence of 7 rounded geometric polygons (`soft-burst`, `cookie-9`, `pentagon`, `pill`, `sunny`, `cookie-4`, `oval`) with continuous rotation.
- **Fix:** Replace the `border-radius` keyframes with an inline `<svg>` morphing between matching-vertex-count rounded polygon `<path>`s (or CSS `clip-path: path(...)` / SMIL/WAAPI), keeping the existing `@media (prefers-reduced-motion: reduce)` pulse fallback.

#### M3E-10: Hardcoded motion timings, radii, typography, and wrong badge colour in Viewer Timeline

- **Location:** `packages/ui/src/viewer/timeline-styles.ts:154, 162, 190-191, 230, 232, 273-278`
- **Finding:**
  - Lines 162 & 232: `transition: inline-size 350ms var(--hcm-timeline-spring)` and `transition: 350ms var(--hcm-timeline-spring)` hardcode `350ms` instead of `--md-sys-motion-spring-fast-spatial-duration` and `--md-sys-motion-spring-fast-spatial-easing`.
  - Lines 190–191, 230, 276–277: Hardcoded `font-size: 13px`, `line-height: 16px`, `font-weight: 600`, `font-size: 11px` instead of `--md-sys-typescale-label-medium-*` / `label-small-*` and emphasized weight tokens.
  - Lines 273–275: `.badge` uses hardcoded `border-radius: 8px` (should be `--md-sys-shape-corner-full`) and `error-container` / `on-error-container` instead of M3's badge colour roles `error` / `on-error` (which `hcm-admin-nav.ts:180` already uses).
- **Fix:** Replace hardcoded motion, font, radius, and badge colour values in `timeline-styles.ts` with `--md-sys-*` system tokens.

#### M3E-11: Missing M3 Expressive primitives and emphasized type helpers in `@hcm/ui`

- **Location:** `packages/ui/src/theme/system.ts:47-87`, `packages/ui/src/components/styles.ts:129-161`
- **Finding:**
    1. `typeStyles` (`styles.ts:129-161`) only exposes 4 baseline utility classes (`.label-large`, `.body-medium`, `.title-medium`, `.headline-small`) and **zero** emphasized classes, even though `system.ts:144` emits `--md-sys-typescale-emphasized-*-weight`.
    2. `@hcm/ui` has no **Split Button** (`hcm-split-button`) or **Standard Button Group** (`hcm-button-group`), which would simplify multi-action toolbars in the admin editors and georeferencer.
    3. `MOTION_SPRINGS` (`system.ts:80-87`) uses `cubic-bezier(...)` approximations; modern browsers support CSS `linear()` for exact spring physics without cubic-bezier overshoot clipping.
- **Fix:** Add emphasized type utility classes to `styles.ts`; add `hcm-button-group` and `hcm-split-button` as needed by admin editors; evaluate migrating `MOTION_SPRINGS` to CSS `linear()` with `@supports` fallback.

---

### P3 — Low (Token Hygiene & Minor Customizations)

#### M3E-12: Hardcoded `border-radius` values and custom checked-item border in `fab-menu.ts`

- **Location:**
  - `packages/ui/src/viewer/viewer-styles.ts:337` (`border-radius: 6px`), `packages/ui/src/viewer/date-menu-row.ts:129` (`2px`), `packages/ui/src/admin/worker/hcm-worker-household.ts:74` (`4px`), `packages/ui/src/admin/tiles/tile-preview.ts:103,111` (`4px`), `packages/ui/src/admin/georef/place-search.ts:55` (`4px`), `packages/ui/src/admin/georef/georef-styles.ts:231` (`2px`), `packages/ui/src/admin/photos/photo-styles.ts:114` (`2px`), `packages/ui/src/admin/pois/poi-styles.ts:81` (`2px`), `packages/ui/src/components/list-filter.ts:92` (`4px`)
  - `packages/ui/src/components/fab-menu.ts:127-129` (`.item[aria-checked='true'] { border: 3px solid; }`)
- **Finding:** Raw pixel `border-radius` values bypass `--md-sys-shape-corner-extra-small` (`4px`) / `--md-sys-shape-corner-small` (`8px`). In `fab-menu.ts`, checked items draw a custom `3px solid` border rather than using an M3 selected container role (`primary` / `on-primary` or a leading checkmark).
- **Fix:** Replace `4px` / `6px` with `--md-sys-shape-corner-extra-small` / `--md-sys-shape-corner-small` (and `2px` with `calc(var(--md-sys-shape-corner-extra-small) / 2)` where intentional for thin tracks/bars). In `fab-menu.ts`, consider using a selected container fill + checkmark icon instead of a 3px border.

---

## Status, 2027-01-01: the public map

The owner asked for the whole app on M3 Expressive, the public map first, then the admin. What the public map has now, beside the
findings fixed earlier (M3E-02, 03, 05 to 10, and the springs and weights of M3E-11):

- **Lists** are M3 Expressive's segmented lists (`rowStyles`, `packages/ui/src/viewer/shared-styles.ts`): rows 2 px apart, large corners outside,
  extra-small ones between, a row's corners growing while it is pressed. Stories, Favorites, the photo list, a story's places and
  photos, About's credits and the keys use it.
- **Type:** sheet titles and section titles take the emphasized weight of title large and title medium; text is body large, its notes body medium.
- **Place, photo and story pages:** the favourite star shares the first line (`.lead-line`) instead of a row of its own; the years are a title; a
  place's facts are a table on their own surface; a plan that is on the map is the filled one of its list.
- **Menus** (the map's, a year's dates, `hcm-menu`): large corners, rows with medium corners 4 px inside them.
- **M3E-04:** `selectStyles` (`packages/ui/src/components/select-styles.ts`) keeps the browser's `<select>` and, where `appearance: base-select` exists,
  draws its list as an M3 menu. No page-drawn replacement: the keyboard, type-ahead and a phone's own picker stay. The language
  field and swipe compare use it.
- **Search bar:** the focus ring goes around the whole pill; the results are an extra-large surface with 56 px rows.
- **Connected button group:** the chosen segment is filled in `secondary`; every segment keeps its edge of 3:1.
- **Error card:** a neutral surface with the icon in the error colour.

## Status, 2027-01-01: the admin

- **Lists** (`.rows` in `editingStyles`, `packages/ui/src/admin/editing/editing-styles.ts`): the same segmented list; the whole chosen row, its check
  box and buttons included, is one large-cornered shape in the secondary container.
- **Panes** (`hcm-list-detail`): the detail is a rounded surface beside the list, with no line between them.
- **Fields:** inputs and selects share one 56 px shape with medium corners; every native `<select>` in the editors takes `selectStyles`.
- **Check boxes:** one drawing for every native one, `checkboxStyles` (`packages/ui/src/components/checkbox-styles.ts`), instead of three copies.
- **Type:** page, pane and section titles take the emphasized weights. **Surfaces:** cards, alerts, banners and the snackbar have large corners.
- **Menus:** `hcm-menu` names its implicit anchor (`position-anchor: auto`), so the overflow menus open at their button (lesson 939).

## Status, 2027-01-02: the kit's second pass

A second look at rendered pictures of every kit element, light and dark. Fixed at the shared level, so the map and the admin both have it:

- **Corner morph:** buttons, icon buttons and connected segments rest on half their height, not on `corner-full`, and change with
  `cornerMorph` (`packages/ui/src/components/styles.ts`), which never overshoots. From 9999 px a button stayed a pill, flashed square corners and
  only then rounded; the 8 px inner corners of the end segments, and the slider's track ends, were drawn square.
- **Disabled:** checked boxes and radios, filled and tonal icon buttons and chips take the 12 % container and 38 % content. The icon
  button's container is opaque, so a zoom button at its limit and the lightbox's arrows stay visible on a map and on the black scrim.
- **State layers:** the switch, the check box and the radio have a 40 px disc for hover and press; `hcm-menu` and the map's menu have a pressed
  layer, and the map's menu draws its ring for the keyboard only.
- **Motion:** the dialog with its scrim and `hcm-menu` enter and leave, the snackbar enters, the FAB menu's items fan out nearest first. The
  slider's handle narrows while it is dragged. Reduced motion keeps only the short fades.
- **Layers:** its sections are segmented lists like the map's other lists, with no outlined card; every row's text starts at the same edge, with
  or without sub-groups.
- **Category icons** are white or black by contrast with the category's own colour (`inkOn`, `packages/ui/src/theme/contrast.ts`).
- **Labels:** a long label grows its button; the list filter's label, padding and focus ring are the fields'.
- **Right to left:** the headers of the sheet and the dialog mirror.
- **Not added (M3E-11, part 2):** a standard button group and a split button. No screen has a control that needs one: the editors' toolbars
  wrap independent buttons, and a second action sits in the overflow menu. An element nobody uses would only cost the bundle; add one with the
  first toolbar that needs it.

## Status, 2027-01-02: the public map's second pass

Ten findings from a review of rendered pictures (V-02 to V-16), at 360 x 800 and 1440 x 900, light and dark:

- **A year's dates beside its sliders (V-02):** each of the two keeps 152 px, so a 360 px phone stacks them as a 320 px one did
  (`pairStacks`, `packages/ui/src/viewer/date-menu-place.ts`). From 404 px they stay side by side. Too tall to end above the map's
  buttons (393 x 659), the stacked pair goes beside them (`besideControls`).
- **The timeline's edges (V-03):** nothing of the years shows under an edge button, 48 px or as wide as a long word for today
  ("Aujourd'hui"); they fade in over the 8 px past it, along the card in right-to-left languages too.
- **The full-size photo (V-05):** the contained loading indicator turns over the scrim until the image has loaded, after a 200 ms wait.
- **Credits (V-08):** a layer's credit on Mapbox's light box takes the links' dark colour in every theme, as in the admin.
- **Layers' headers (V-10):** the state layer reaches 8 px past the name, which keeps its edge; the chevron is at the row's end. The Featured
  sites row had its padding from the kit's pass; its chevron moved, and its ring fits inside the row at the 10-foot width too.
- **Hover (V-12):** a date under the mouse has the 8 % layer alone. The date under a sliding finger keeps its ring: the finger hides the layer.
  The map's menu was already right.
- **The phone's opacity sheet (V-13):** the menu button steps aside while it is open.
- **The loading screen (V-14):** one progress indicator; the shimmer bar is gone.
- **A photo's map years (V-15):** the button of the year on the map is filled and `aria-pressed`.
- **A story's pictures (V-16):** 16 px above and below, none before a story's first block.

## Status, 2027-01-02: the admin and the start page, second pass

Every admin and start-page finding of the final check, looked at in rendered pictures (360 and 1440 px wide, light and dark):

- **Start page and the census:** the kit's own look. Its site now ships the kit's fonts (`fonts/`, `font-src 'self'`), and its links and submit
  buttons take `buttonStyles` (`packages/ui/src/components/button-styles.ts`), which the admin's native links (EarthExplorer, billing) share.
- **Lists:** the filter and the heads sit in `.list-head`; the chosen row is one rule whatever its control (`aria-current` true or page), a
  ticked row is tinted, rows have a state layer and grow their corners while pressed; Restore, Cancel and the row's chips keep the insets.
- **Navigation:** state layers on the indicator, the emphasized label on the current destination. Where the label is beside the icon (the expanded
  rail, the More list) the whole item is the pill, and the indicator has no fill of its own.
- **City menu:** an anchored `hcm-menu`, not a dialog. A menu is never taller than the space beside its button: a long list scrolls to its last row.
- **Setup:** the step list beside the open step is a segmented list; emphasized titles; 56 px fields with the 3 px secondary ring.
- **Choices and progress:** a household computer's kind and share are `hcm-segmented-button` (which can now be
  `disabled` without losing the focus, and `manual`: the arrow keys move, Enter chooses), sharing is `hcm-progress`, the old map's strength `hcm-slider` (which can now carry a `description`).
- **Disclosures:** one look for every `<summary>`, `disclosureStyles` (`packages/ui/src/components/disclosure-styles.ts`).
- **Jobs' error, review and history cards, the link dialog, Statistics' numbers, the map's zoom buttons:** the kit's alert, surfaces, spacing,
  emphasized weights and neutral buttons.

## 3. Sources

1. [Material Design 3 — Expressive Overview & Motion Physics (`m3.material.io`)](https://m3.material.io/styles/motion/overview/how-it-works)
2. [Material Design 3 — Shape & Shape Morphing (`m3.material.io`)](https://m3.material.io/styles/shape/overview-principles)
3. [Material Design 3 — Typography & Emphasized Type Scale (`m3.material.io`)](https://m3.material.io/styles/typography/overview)
4. [Material Design 3 — Button Groups (`m3.material.io`)](https://m3.material.io/components/button-groups/overview)
5. [Material Design 3 — Split Buttons (`m3.material.io`)](https://m3.material.io/components/split-button/overview)
6. [Material Design 3 — FAB Menu (`m3.material.io`)](https://m3.material.io/components/fab-menu/overview)
7. [Material Design 3 — Toolbars (`m3.material.io`)](https://m3.material.io/components/toolbars/overview)
8. [Material Design 3 — Accessibility & Touch Targets (`m3.material.io`)](https://m3.material.io/foundations/designing/structure)
9. [WCAG 2.2 — Target Size (Minimum) SC 2.5.8 & Focus Appearance SC 2.4.13 (`w3.org`)](https://www.w3.org/TR/WCAG22/)
10. [`@material/web` on npm (`v2.5.0`, maintenance mode)](https://www.npmjs.com/package/@material/web)
11. [`material-components/material-web` on GitHub](https://github.com/material-components/material-web)
