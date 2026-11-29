import { html, type TemplateResult } from 'lit';

import { dialogMode, isDialogSheet } from './input-commands.js';
import type { Ready, ViewerHandlers, ViewerView } from './viewer-render-types.js';

export function aboutDialog(view: ViewerView, { state, manifest }: Ready, handlers: ViewerHandlers): TemplateResult {
    return html`<hcm-about-dialog
        .open=${isDialogSheet(state.sheet)}
        .mode=${dialogMode(state.sheet)}
        .shortcuts=${state.shortcuts}
        .city=${manifest.city}
        .manifest=${manifest}
        .manifestUrl=${view.manifestUrl}
        .locale=${view.locale}
        .engineVersion=${view.engineVersion}
        .consent=${state.consent}
        .analytics=${manifest.city.analytics.measurementId !== undefined}
        ?fullscreen=${view.layout.aboutFullscreen}
        @hcm-close=${handlers.onSheetClose}
        .theme=${state.theme}
        .accent=${state.accent}
        @hcm-consent=${handlers.onConsent}
        @hcm-locale-change=${handlers.onLocaleChange}
        @hcm-theme-change=${handlers.onThemeChange}
        @hcm-shortcuts-change=${handlers.onShortcuts}
        @hcm-help-open=${handlers.onHelpOpen}
        @hcm-licence-open=${handlers.onLicenceOpen}
    ></hcm-about-dialog>`;
}
