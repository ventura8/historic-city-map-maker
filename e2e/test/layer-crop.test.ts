import type { BBox, LngLat } from '@hcm/shared';
import { FakeMap } from '@hcm/test-support/fake-map';
import { FakeMapDraw } from '@hcm/test-support/fake-map-draw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GEOMETRY } from '../../packages/admin/src/pages/layer-geometry.js';
import { defineHcmButton } from '../../packages/ui/src/components/button.js';
import { defineHcmLayerCrop } from '../../packages/ui/src/admin/layers/geometry/hcm-layer-crop.js';

const IMAGE: BBox = [
    [10, 10],
    [20, 20],
];

async function mountedCrop() {
    defineHcmButton();
    defineHcmLayerCrop();
    const element = document.createElement('hcm-layer-crop');
    const call = vi.fn(() => Promise.reject(new Error('offline')));
    const draw = new FakeMapDraw();
    const port = new FakeMap();
    const tool = GEOMETRY.crop({
        services: { cityId: 'city', readOnly: () => false, callables: { call }, notify: () => undefined },
        layerId: 'plan',
        map: { drawing: () => Promise.resolve({ draw, port, image: IMAGE, bounds: IMAGE }) },
        changed: (state) => {
            element.view = state;
        },
        done: () => {
            tool.close();
        },
    });
    element.locale = 'en';
    element.actions = {
        addCorner: tool.addCorner.bind(tool),
        editCorners: tool.editCorners.bind(tool),
        close: tool.close.bind(tool),
        redraw: tool.redraw.bind(tool),
        save: () => void tool.save(),
    };
    document.body.append(element);
    await tool.start();
    return { element, draw, port, tool, call };
}

afterEach(() => {
    document.body.replaceChildren();
});

describe('the mounted layer crop', () => {
    it('shows the clicked outline and saves the moved corner and inserted edge point', async () => {
        const { element, draw, port, tool, call } = await mountedCrop();
        const corners = [
            [10, 10],
            [20, 10],
            [20, 20],
        ] as const;
        for (const corner of corners) {
            port.clickMap(corner);
        }
        await element.updateComplete;
        expect(element.renderRoot.querySelector('[role="status"]')?.textContent).toContain('3 corners');
        const edit = Array.from(element.renderRoot.querySelectorAll('hcm-button')).find(
            (button) => button.textContent.trim() === 'Edit corners',
        );
        edit?.shadowRoot?.querySelector('button')?.click();
        expect(draw.drawId).toBe('crop');
        expect(draw.mode).toBe('select');

        const moved: [number, number] = [11, 10];
        const inserted: [number, number] = [15, 11];
        const editRing = (points: readonly LngLat[]): void => {
            const ring = points.map(([lng, lat]): [number, number] => [lng, lat]);
            draw.emitChange([{ id: 'crop', geometry: { type: 'Polygon', coordinates: [[...ring, moved]] } }]);
        };
        editRing([moved, corners[1], corners[2]]);
        editRing([moved, inserted, corners[1], corners[2]]);
        await element.updateComplete;
        expect(element.renderRoot.querySelector('[role="status"]')?.textContent).toContain('Corners: 4');
        await tool.save();
        expect(call).toHaveBeenCalledWith(
            'imagery.crop',
            {
                cityId: 'city',
                layerId: 'plan',
                ring: [moved, inserted, corners[1], corners[2]].map(([lng, lat]) => ({ lng, lat })),
            },
            {},
        );
        tool.close();
    });

    it('keeps the first edge corner when the next click misses the image', async () => {
        const { element, port, tool } = await mountedCrop();
        port.clickMap(IMAGE[0]);
        port.clickMap([9.99, 10]);
        await element.updateComplete;
        expect(element.renderRoot.querySelector('[role="alert"]')?.textContent).toContain('Choose a point on the image');
        expect(element.renderRoot.querySelector('[role="status"]')?.textContent).toContain('Corners: 1');
        port.clickMap(IMAGE[1]);
        await element.updateComplete;
        expect(element.renderRoot.querySelector('[role="alert"]')).toBeNull();
        expect(element.renderRoot.querySelector('[role="status"]')?.textContent).toContain('Corners: 2');
        tool.close();
    });
});
