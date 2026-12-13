// The georeferencer's Map area in the scan pane and its panel (`georef/scan-area.ts`, `georef/map-area-panel.ts`;
// S-A16-HAPPY-MAP-AREA, S-A16-BAD-MAP-AREA).
import { html } from 'lit';
import { axeViolations } from '@hcm/test-support/axe';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { defineHcmScanViewer, type HcmScanViewer } from '../../../src/admin/georef/hcm-scan-viewer.js';
import { areaBetween } from '../../../src/admin/georef/scan-area.js';
import { button, click, defineImagery, georefPage, georefState, georefVersion } from '../imagery/fixtures.js';
import { blankImage } from '../imagery/fixtures.js';
import { cleanup, deep, deepAll, deepText, mount, updated } from '../shell/fake-app.js';

async function viewer(areaMode: boolean): Promise<HcmScanViewer & { readonly areas: unknown[] }> {
    const element = await mount<HcmScanViewer>(
        html`<hcm-scan-viewer
            style="inline-size: 400px; block-size: 240px"
            .src=${blankImage()}
            .scanWidth=${2000}
            .scanHeight=${1200}
            .previewScale=${0.5}
            .area=${{ left: 200, top: 100, right: 900, bottom: 700 }}
            ?area-mode=${areaMode}
            .label=${'The scan'}
        ></hcm-scan-viewer>`,
    );
    const areas: unknown[] = [];
    element.addEventListener('hcm-area', (event) => areas.push((event as CustomEvent<{ area: unknown }>).detail.area));
    await new Promise((resolve) => setTimeout(resolve, 50));
    await updated(element);
    return Object.assign(element, { areas });
}

function drag(element: HcmScanViewer, from: { x: number; y: number }, to: { x: number; y: number }, shift = false): void {
    const canvas = element.renderRoot.querySelector('canvas');
    const box = element.getBoundingClientRect();
    const at = (point: { x: number; y: number }) => ({
        clientX: box.left + point.x,
        clientY: box.top + point.y,
        pointerId: 1,
        shiftKey: shift,
        bubbles: true,
    });
    canvas?.dispatchEvent(new PointerEvent('pointerdown', at(from)));
    canvas?.dispatchEvent(new PointerEvent('pointermove', at(to)));
    canvas?.dispatchEvent(new PointerEvent('pointerup', at(to)));
}

const VERSION = georefVersion();

describe('the scan pane with the Map area tool', () => {
    beforeAll(() => {
        defineHcmScanViewer();
    });
    afterEach(cleanup);

    it('happyPath_aDragDrawsTheRectangleAndSaysItInScanPixels @S-A16-HAPPY-MAP-AREA', async () => {
        const element = await viewer(true);
        const before = element.view;

        drag(element, { x: 100, y: 60 }, { x: 300, y: 200 });

        expect(element.areas).toHaveLength(1);
        const area = element.areas[0] as { left: number; top: number; right: number; bottom: number };
        expect(area.right).toBeGreaterThan(area.left);
        expect(area.bottom).toBeGreaterThan(area.top);
        expect(element.view).toEqual(before);
        expect(areaBetween({ x: 5, y: 9 }, { x: 1, y: 20 })).toEqual({ left: 1, top: 9, right: 5, bottom: 20 });
    });

    it('badPath_aClickDrawsNothingAndWithoutTheToolOrWithShiftTheDragPansInstead @S-A16-BAD-MAP-AREA', async () => {
        const tool = await viewer(true);
        drag(tool, { x: 100, y: 60 }, { x: 100, y: 60 });
        drag(tool, { x: 100, y: 60 }, { x: 160, y: 90 }, true);
        const shifted = tool.areas.length;
        cleanup();
        const plain = await viewer(false);
        const start = plain.view;

        drag(plain, { x: 100, y: 60 }, { x: 160, y: 90 });

        expect(shifted).toBe(0);
        expect(plain.areas).toEqual([]);
        expect(plain.view.offset).not.toEqual(start.offset);
    });
});

describe('the georeferencer page with the Map area tool', () => {
    beforeAll(defineImagery);
    afterEach(cleanup);

    it('happyPath_theButtonOpensThePanelAndTheSidesTypedAreSaid @S-A16-HAPPY-MAP-AREA', async () => {
        const closed = await georefPage();
        click(button(closed.element, 'Map area'));
        const toggled = closed.area.calls.filter((call) => call.startsWith('setAreaTool'));
        cleanup();
        const { element, area } = await georefPage(georefState({ areaTool: true }));

        expect(toggled).toEqual(['setAreaTool true']);
        expect(deepText(element)).toContain('Drag a rectangle on the scan');
        const left = deep(element, 'input[name="left"]') as HTMLInputElement;
        expect(deepAll(element, '.area-panel input').map((input) => (input as HTMLInputElement).value)).toEqual(['0', '0', '2000', '1000']);
        const margin = deep(element, 'select[name="paper-margin"]') as HTMLSelectElement;
        expect(margin.value).toBe('off');
        margin.value = 'edge';
        margin.dispatchEvent(new Event('change'));
        expect(area.calls).toContain('setMarginMode "edge"');
        left.value = '120';
        left.dispatchEvent(new Event('change'));
        click(button(element, 'Whole scan'));
        click(button(element, 'Clear the drawn area'));
        expect(area.calls.filter((call) => call.startsWith('setArea'))).toEqual([
            'setArea {"left":120,"top":0,"right":2000,"bottom":1000}',
            'setArea {"left":0,"top":0,"right":2000,"bottom":1000}',
            'setArea null',
        ]);
        expect(await axeViolations(element)).toEqual([]);
    });

    it('badPath_aSavedAreaIsSaidToBeReplacedAndTheToolStaysClosedWithoutAScan @S-A16-BAD-MAP-AREA', async () => {
        const { element } = await georefPage(
            georefState({ areaTool: true, areaRefused: true, version: { ...VERSION, crop: [{ lat: 1, lng: 2 }] } }),
        );
        const text = deepText(element);
        cleanup();
        const noScan = await georefPage(georefState({ areaTool: true, version: { ...VERSION, scan: null } }));

        expect(text).toContain('A map area is saved here');
        expect(text).toContain('That area was not kept');
        expect(deepAll(noScan.element, '.area-panel')).toHaveLength(0);
        cleanup();
        const hull = await georefPage(georefState({ areaTool: true, marginChoice: 'hull' }));
        const sheet = await georefPage(georefState({ areaTool: true, version: { ...VERSION, marginMode: 'off' } }));
        expect((deep(hull.element, 'select[name="paper-margin"]') as HTMLSelectElement).value).toBe('hull');
        expect((deep(sheet.element, 'select[name="paper-margin"]') as HTMLSelectElement).value).toBe('off');
        expect(button(noScan.element, 'Map area').hasAttribute('disabled')).toBe(true);
    });
});
