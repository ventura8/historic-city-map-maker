import { afterEach, describe, expect, it } from 'vitest';

import { shadowQuery } from './doubles.js';
import { EXPANDED, mountViewer } from './viewer-harness.js';

/** A layer's own credit in Mapbox's attribution, as on the admin's map (CR-M3-47): the box is light in every theme. */

/** The two rules of `mapbox-gl.css` 3.34.1 that colour the attribution (the stylesheet itself is not loaded here). */
const MAPBOX_RULES = '.mapboxgl-ctrl.mapboxgl-ctrl-attrib{background-color:#ffffff80}.mapboxgl-ctrl-attrib a{color:#000000bf}';

describe("<hcm-map-viewer>: a layer's credit in the attribution", () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it('badPath_aPlainTextCreditReadsInTheLinksColourUnderTheDarkSchemesLightText', async () => {
        const { element } = await mountViewer(undefined, EXPANDED);
        element.style.color = 'rgb(230, 224, 233)';
        const style = document.createElement('style');
        style.textContent = MAPBOX_RULES;
        element.shadowRoot?.append(style);
        const control = document.createElement('div');
        control.className = 'mapboxgl-ctrl mapboxgl-ctrl-attrib';
        const credit = document.createElement('div');
        credit.className = 'mapboxgl-ctrl-attrib-inner';
        const link = document.createElement('a');
        credit.append('USGS EROS | ', link);
        control.append(credit);
        shadowQuery(element, '.map').append(control);

        expect(getComputedStyle(credit).color).toBe('rgba(0, 0, 0, 0.75)');
        expect(getComputedStyle(credit).color).toBe(getComputedStyle(link).color);
    });
});
