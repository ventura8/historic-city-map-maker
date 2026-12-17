import { FUNNEL_EVENT, type FunnelSignal, type FunnelSnapshot } from '@hcm/shared/funnels';
import { describe, expect, it, vi } from 'vitest';

import { trackAreaFunnels } from '../../../src/admin/editing/area-funnel.js';

interface FakeView {
    readonly step: string;
}

function makeSnapshot(step: string): FunnelSnapshot {
    return {
        wizard: 'setup',
        order: ['intro', 'done'],
        step,
        done: [],
        errors: {},
        complete: false,
    };
}

describe('area funnel tracking', () => {
    it('happyPath_tracksEachSnapshotFromTheView', () => {
        const target = new EventTarget();
        const signals: FunnelSignal[] = [];
        target.addEventListener(FUNNEL_EVENT, (event) => {
            signals.push((event as CustomEvent<FunnelSignal>).detail);
        });

        const funnels = (view: FakeView): readonly (FunnelSnapshot | null)[] => [makeSnapshot(view.step), null];

        trackAreaFunnels(target, { step: 'intro' }, funnels);
        trackAreaFunnels(target, { step: 'done' }, funnels);

        expect(signals).toEqual([
            { kind: 'view', wizard: 'setup', step: 'intro', back: false },
            { kind: 'view', wizard: 'setup', step: 'done', back: false },
        ]);
    });

    it('badPath_doesNothingWhenViewIsNull', () => {
        const target = new EventTarget();
        const onFunnel = vi.fn();
        const funnels = vi.fn(() => [makeSnapshot('intro')]);
        target.addEventListener(FUNNEL_EVENT, onFunnel);

        trackAreaFunnels<FakeView>(target, null, funnels);

        expect(funnels).not.toHaveBeenCalled();
        expect(onFunnel).not.toHaveBeenCalled();
    });
});
