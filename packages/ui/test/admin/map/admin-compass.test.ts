// The editor's compass (`admin-compass.ts`): over a Mapbox map it reads the camera's tilt in the admin's language, and without a map it is not drawn.
import { FakeMapboxGl } from '@hcm/test-support/fake-map';
import { render } from 'lit';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { adminCompass } from '../../../src/admin/map/admin-compass.js';
import { createMapboxPort } from '../../../src/map/mapbox-adapter.js';
import { defineHcmCompass } from '../../../src/viewer/hcm-compass.js';
import { fakeAdapterEnv, settle } from '../../map/support.js';

beforeAll(() => {
    defineHcmCompass();
});

afterEach(() => {
    document.body.replaceChildren();
});

describe('adminCompass', () => {
    it('happyPath_overAMapboxMapTheCompassReadsTheTilt', async () => {
        const gl = new FakeMapboxGl();
        const port = createMapboxPort(gl, fakeAdapterEnv());
        const mounting = port.mount(document.createElement('div'), {
            style: 'mapbox://styles/mapbox/standard-satellite',
            accessToken: 'pk.test',
            view: { center: [26.08, 44.42], zoom: 14, bearing: 30 },
            minZoom: 10,
            maxZoom: 20,
            locale: 'en',
            reducedMotion: false,
        });
        gl.map.fire('load');
        await mounting;
        await settle();
        gl.map.pitch = 40;
        const host = document.createElement('div');
        document.body.append(host);
        render(adminCompass(port, 'ro'), host);
        const compass = host.querySelector('hcm-compass');
        await compass?.updateComplete;

        expect([compass?.locale, compass?.camera]).toEqual(['ro', { bearing: 30, pitch: 40 }]);
    });

    it.each([null, undefined])('badPath_withoutAMap_%s_noCompass', (port) => {
        const host = document.createElement('div');
        render(adminCompass(port, 'en'), host);

        expect(host.querySelector('hcm-compass')).toBeNull();
    });
});
