import { describe, expect, test } from 'vitest';

import {
    ADMIN_BY_DURATION,
    adminPartFrom,
    excludedPositions,
    inPart,
    secondsLookup,
    shardRangeFrom,
    shardRangeOf,
    sliceBounds,
    weightedBounds,
    type QueuedTest,
} from '../split.js';

/** e2e/split.ts: how a split run takes its part of the queue (scripts/ci/e2e-split.sh, DECISIONS-for-review.md §32f). */

describe('secondsLookup', () => {
    const timings = new Map([
        ['admin-c360-ro › import.spec.ts › imports › a scan', 90],
        ['admin-l1440-ro › import.spec.ts › imports › a scan', 250],
    ]);

    test('happyPath_theProjectsOwnTimeWins', () => {
        expect(secondsLookup(timings)('admin-c360-ro › import.spec.ts › imports › a scan')).toBe(90);
    });

    test('happyPath_anUnmeasuredProjectTakesTheTestsLongestTimeElsewhere', () => {
        expect(secondsLookup(timings)('admin-m768-ro › import.spec.ts › imports › a scan')).toBe(250);
    });

    test.each(['admin-m768-ro › import.spec.ts › imports › another scan', 'admin-m768-ro › other.spec.ts › imports › a scan'])(
        'badPath_aTestMeasuredNowhereHasNoTime_%s',
        (key) => {
            expect(secondsLookup(timings)(key)).toBeUndefined();
        },
    );
});

describe('shardRangeOf', () => {
    test('happyPath_oneSliceOrARange', () => {
        expect(shardRangeOf('2/3')).toEqual({ first: 2, last: 2, total: 3 });
        expect(shardRangeOf('1-3/5')).toEqual({ first: 1, last: 3, total: 5 });
    });

    test.each(['', 'x', '0/3', '4/3', '3-2/5', '1-6/5', '1/0'])('badPath_refuses_%s', (value) => {
        expect(() => shardRangeOf(value)).toThrow(`got "${value}"`);
    });
});

describe('shardRangeFrom', () => {
    test('happyPath_unsetOrEmptyIsTheWholeQueue', () => {
        expect(shardRangeFrom(undefined)).toBeNull();
        expect(shardRangeFrom('')).toBeNull();
        expect(shardRangeFrom('4-5/5')).toEqual({ first: 4, last: 5, total: 5 });
    });
});

describe('adminPartFrom', () => {
    test('happyPath_aPartOrNone', () => {
        expect(adminPartFrom(undefined)).toBeNull();
        expect(adminPartFrom('')).toBeNull();
        expect(adminPartFrom(ADMIN_BY_DURATION)).toBeNull();
        expect(adminPartFrom('2/2')).toEqual({ first: 2, last: 2, total: 2 });
        expect(adminPartFrom('1-2/3')).toEqual({ first: 1, last: 2, total: 3 });
    });

    test.each(['1', '0/2', '3/2', '2-1/2', 'a/b'])('badPath_refuses_%s', (value) => {
        expect(() => adminPartFrom(value)).toThrow(
            `E2E_ADMIN_PART must be "index/total" or "first-last/total" within 1..total, got "${value}"`,
        );
    });
});

describe('inPart', () => {
    test('happyPath_roundRobin', () => {
        const positions = [0, 1, 2, 3, 4];
        expect(positions.filter((position) => inPart(position, { first: 1, last: 1, total: 2 }))).toEqual([0, 2, 4]);
        expect(positions.filter((position) => inPart(position, { first: 2, last: 2, total: 2 }))).toEqual([1, 3]);
        expect(positions.filter((position) => inPart(position, { first: 1, last: 2, total: 3 }))).toEqual([0, 1, 3, 4]);
        expect(positions.filter((position) => inPart(position, { first: 3, last: 3, total: 3 }))).toEqual([2]);
        expect(positions.filter((position) => inPart(position, null))).toEqual(positions);
    });
});

describe('sliceBounds', () => {
    test('happyPath_theSlicesOfBothMachinesMeet', () => {
        const head = sliceBounds(613, { first: 1, last: 3, total: 5 });
        const tail = sliceBounds(613, { first: 4, last: 5, total: 5 });
        expect(head.from).toBe(0);
        expect(head.to).toBe(tail.from);
        expect(tail.to).toBe(613);
    });

    test('badPath_anEmptyQueueHasEmptySlices', () => {
        expect(sliceBounds(0, { first: 1, last: 1, total: 2 })).toEqual({ from: 0, to: 0 });
    });
});

describe('excludedPositions', () => {
    const queue: QueuedTest[] = [
        { dependency: true, tier: 'setup' },
        { dependency: true, tier: 'admin' },
        { dependency: false, tier: 'admin' },
        { dependency: false, tier: 'smoke' },
        { dependency: false, tier: 'tour' },
        { dependency: false, tier: 'fn' },
        { dependency: false, tier: 'fn' },
    ];

    test('happyPath_theAdminAndDependencyTestsStayAndTheOthersAreSliced', () => {
        const head = excludedPositions(queue, { first: 1, last: 1, total: 2 });
        const tail = excludedPositions(queue, { first: 2, last: 2, total: 2 });
        expect(head).toEqual([5, 6]);
        expect(tail).toEqual([3, 4]);
    });

    test('badPath_aQueueOfAdminTestsOnlyExcludesNothing', () => {
        expect(excludedPositions(queue.slice(0, 3), { first: 2, last: 2, total: 2 })).toEqual([]);
    });
});

describe('weightedBounds', () => {
    test('happyPath_oneLongTestWeighsAsMuchAsTenShortOnes', () => {
        const weights = [10, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
        expect(weightedBounds(weights, { first: 1, last: 1, total: 2 })).toEqual({ from: 0, to: 1 });
        expect(weightedBounds(weights, { first: 2, last: 2, total: 2 })).toEqual({ from: 1, to: 11 });
    });

    test('happyPath_theSlicesOfThreeMachinesMeet', () => {
        const weights = [7, 3, 0.5, 12, 4, 4, 1, 9, 2, 2, 6];
        const parts = [
            weightedBounds(weights, { first: 1, last: 4, total: 7 }),
            weightedBounds(weights, { first: 5, last: 5, total: 7 }),
            weightedBounds(weights, { first: 6, last: 7, total: 7 }),
        ];
        expect(parts[0]?.from).toBe(0);
        expect(parts[0]?.to).toBe(parts[1]?.from);
        expect(parts[1]?.to).toBe(parts[2]?.from);
        expect(parts[2]?.to).toBe(weights.length);
    });

    test('badPath_aSliceSmallerThanItsOneTestIsEmpty', () => {
        expect(weightedBounds([100, 1], { first: 1, last: 1, total: 3 })).toEqual({ from: 0, to: 0 });
        expect(weightedBounds([100, 1], { first: 2, last: 2, total: 3 })).toEqual({ from: 0, to: 1 });
        expect(weightedBounds([100, 1], { first: 3, last: 3, total: 3 })).toEqual({ from: 1, to: 2 });
        expect(weightedBounds([], { first: 1, last: 1, total: 2 })).toEqual({ from: 0, to: 0 });
    });
});

describe('excludedPositions by measured time', () => {
    const queue: QueuedTest[] = [
        { dependency: true, tier: 'admin' },
        { dependency: false, tier: 'admin', seconds: 90 },
        { dependency: false, tier: 'admin', seconds: 10 },
        { dependency: false, tier: 'tour', seconds: 30 },
        { dependency: false, tier: 'fn', seconds: 2 },
        { dependency: false, tier: 'fn' },
        { dependency: false, tier: 'fn', seconds: 2 },
    ];

    test('happyPath_eachPartCarriesItsShareOfTheTime', () => {
        expect(excludedPositions(queue, { first: 1, last: 1, total: 2 })).toEqual([4, 5, 6]);
        expect(excludedPositions(queue, { first: 2, last: 2, total: 2 })).toEqual([3]);
    });

    test('happyPath_theAdminTierIsSlicedOnItsOwnByDuration', () => {
        expect(excludedPositions(queue, { first: 1, last: 1, total: 2 }, true)).toEqual([2, 4, 5, 6]);
        expect(excludedPositions(queue, { first: 2, last: 2, total: 2 }, true)).toEqual([1, 3]);
    });

    test('badPath_unmeasuredTestsWeighTheMedianOrFallBackToCounts', () => {
        const unmeasured: QueuedTest[] = [
            { dependency: false, tier: 'fn' },
            { dependency: false, tier: 'fn' },
        ];
        expect(excludedPositions(unmeasured, { first: 1, last: 1, total: 2 })).toEqual([1]);
        expect(excludedPositions(unmeasured, { first: 1, last: 1, total: 2 }, true)).toEqual([1]);
    });
});
