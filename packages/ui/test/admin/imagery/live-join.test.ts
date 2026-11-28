/**
 * Unit tests for `packages/ui/src/admin/imagery/join/live-join.ts`: short frame names, version marks, and live-join checks.
 */
import { describe, expect, it } from 'vitest';

import { frameName, liveJoin, liveJoinOver, versionMark } from '../../../src/admin/imagery/join/live-join.js';
import { versionItem } from './fixtures.js';

describe('frameName', () => {
    it('happyPath_extractsCameraAndThreeDigitFrame', () => {
        expect(frameName('D3C1202-200149F039')).toBe('F039');
        expect(frameName('DS1035-1057DA023')).toBe('A023');
        expect(frameName('D3C1202-200149L001002')).toBe('L001');
    });

    it('badPath_returnsEntityIdWhenSuffixDoesNotMatch', () => {
        expect(frameName('custom-upload-1966')).toBe('custom-upload-1966');
    });
});

describe('versionMark', () => {
    it('happyPath_returnsJoinedLabelForJoinOrigin', () => {
        expect(versionMark('en', 'join', 'D3C1202-200149F039')).toBe('Joined frames');
    });

    it('happyPath_returnsFrameNameForUsgsVersionWithEntityId', () => {
        expect(versionMark('en', 'usgs', 'D3C1202-200149F039')).toBe('F039');
    });

    it('badPath_returnsNullWhenNonJoinHasNoEntityId', () => {
        expect(versionMark('en', 'upload', undefined)).toBeNull();
    });
});

describe('liveJoin', () => {
    it('happyPath_trueWhenNamedJoinIsInListAndNotFailed', () => {
        const versions = [versionItem({ id: 'join-1', origin: 'join', state: 'processing' })];
        expect(liveJoin(versions, 'join-1')).toBe(true);
    });

    it('badPath_falseWhenPartOfIsNullOrMissingOrFailed', () => {
        const versions = [versionItem({ id: 'join-failed', origin: 'join', state: 'failed' })];
        expect(liveJoin(versions, null)).toBe(false);
        expect(liveJoin(versions, 'join-missing')).toBe(false);
        expect(liveJoin(versions, 'join-failed')).toBe(false);
    });
});

describe('liveJoinOver', () => {
    it('happyPath_returnsIdOfLiveJoinHoldingAnyFrame', () => {
        const versions = [
            versionItem({ id: 'single-1', origin: 'usgs', state: 'processing', entityIds: ['F1'] }),
            versionItem({ id: 'join-failed', origin: 'join', state: 'failed', entityIds: ['F1'] }),
            versionItem({ id: 'join-live', origin: 'join', state: 'awaiting_approval', entityIds: ['F2', 'F3'] }),
        ];
        expect(liveJoinOver(versions, ['F1', 'F3'])).toBe('join-live');
    });

    it('badPath_returnsNullWhenNoLiveJoinOverlapsFrames', () => {
        const versions = [
            versionItem({ id: 'join-failed', origin: 'join', state: 'failed', entityIds: ['F1'] }),
            versionItem({ id: 'join-other', origin: 'join', state: 'processing', entityIds: ['F9'] }),
        ];
        expect(liveJoinOver(versions, ['F1', 'F2'])).toBeNull();
    });
});
