import { WIZARD_IDS, type WizardId } from '@hcm/shared/funnels';
import { render } from 'lit';
import { afterEach, describe, expect, it } from 'vitest';

import type { StepNumbersPort } from '../../../src/admin/crashes/crashes-port.js';
import { type FunnelNames, funnelsSection } from '../../../src/admin/crashes/statistics-funnels.js';
import { NUMBERS } from './statistics-fixtures.js';

const containers: HTMLElement[] = [];

function shown(template: Parameters<typeof render>[0]): HTMLElement {
    const container = document.createElement('div');
    document.body.append(container);
    containers.push(container);
    render(template, container);
    return container;
}

const STEP_NAMES: Record<string, string> = { names: 'City names', area: 'Map area' };

function makeNames(overrides: Partial<FunnelNames> = {}): FunnelNames {
    return {
        locale: 'en',
        period: '28 days',
        order: (wizard: WizardId) => (wizard === 'new_city' ? ['names', 'area'] : []),
        stepName: (step: string) => STEP_NAMES[step] ?? step,
        wizardName: (wizard: WizardId) => `Wizard ${wizard}`,
        ...overrides,
    };
}

describe('statistics funnels section', () => {
    afterEach(() => {
        containers.splice(0).forEach((container) => {
            container.remove();
        });
    });

    it('happyPath_ordersKnownStepsFirstThenUnknownByVisitors_andCapsErrorsAtThree', () => {
        const steps: StepNumbersPort[] = [
            { wizard: 'new_city', step: 'extra_low', visitors: 2, averageMs: 5_000, errors: [] },
            {
                wizard: 'new_city',
                step: 'area',
                visitors: 7,
                averageMs: 60_000,
                errors: [
                    { name: 'apiError.invalidRequest', count: 4 },
                    { name: 'err_two', count: 3 },
                    { name: 'err_three', count: 2 },
                    { name: 'err_four', count: 1 },
                ],
            },
            { wizard: 'new_city', step: 'extra_high', visitors: 8, averageMs: null, errors: [] },
            { wizard: 'new_city', step: 'names', visitors: 10, averageMs: 30_000, errors: [] },
        ];
        const root = shown(funnelsSection(makeNames(), { ...NUMBERS, steps }));

        const items = [...root.querySelectorAll<HTMLElement>('[data-funnel="new_city"] li.step')];
        expect(items.map((item) => item.querySelector('.step-name')?.textContent.trim())).toEqual([
            'City names names',
            'Map area area',
            'extra_high',
            'extra_low',
        ]);
        expect(items.map((item) => item.querySelector<HTMLElement>('.bar-fill')?.style.getPropertyValue('--hcm-bar'))).toEqual([
            '100%',
            '70%',
            '80%',
            '20%',
        ]);
        const leftValues = items.map((item) => item.querySelectorAll('dd')[1]?.textContent.trim());
        expect(leftValues).toEqual(['—', '3 (30%)', '0 (0%)', '6 (75%)']);
        expect(items[0]?.querySelector('.step-errors')).toBeNull();
        expect(items[1]?.querySelectorAll('.step-errors li')).toHaveLength(3);
        expect(root.querySelector('[data-statistics-unused]')?.textContent).toContain('Not used in the last 28 days:');
    });

    it('badPath_zeroVisitorsDrawsEmptyBarsAndDashForLeftCount', () => {
        const steps: StepNumbersPort[] = [
            { wizard: 'upload', step: 'choose', visitors: 0, averageMs: null, errors: [] },
            { wizard: 'upload', step: 'year', visitors: 0, averageMs: null, errors: [] },
        ];
        const root = shown(funnelsSection(makeNames(), { ...NUMBERS, steps }));

        const items = [...root.querySelectorAll<HTMLElement>('[data-funnel="upload"] li.step')];
        expect(items.map((item) => item.querySelector<HTMLElement>('.bar-fill')?.style.getPropertyValue('--hcm-bar'))).toEqual([
            '0%',
            '0%',
        ]);
        expect(items.map((item) => item.querySelectorAll('dd')[1]?.textContent.trim())).toEqual(['—', '—']);
    });

    it('happyPath_allWizardsUsedRendersNoQuietNote', () => {
        const steps: StepNumbersPort[] = WIZARD_IDS.map((wizard) => ({
            wizard,
            step: 'one',
            visitors: 5,
            averageMs: 1_000,
            errors: [],
        }));
        const root = shown(funnelsSection(makeNames(), { ...NUMBERS, steps }));

        expect(root.querySelectorAll('[data-funnel]')).toHaveLength(WIZARD_IDS.length);
        expect(root.querySelector('[data-statistics-unused], [data-statistics-no-wizard]')).toBeNull();
    });

    it('badPath_noWizardUsedShowsSingleEmptyPeriodNote', () => {
        const root = shown(funnelsSection(makeNames({ locale: 'ro', period: '28 de zile' }), { ...NUMBERS, steps: [] }));

        expect(root.querySelectorAll('[data-funnel]')).toHaveLength(0);
        expect(root.querySelector('[data-statistics-no-wizard]')?.textContent.trim()).toBe(
            'Niciun asistent n-a fost folosit în ultimele 28 de zile.',
        );
    });
});
