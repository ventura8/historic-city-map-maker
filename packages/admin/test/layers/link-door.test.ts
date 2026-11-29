// The Link dialog's door (`link-door.ts`): before the dialog's chunk arrives nothing is open, so editing, checking, sending and
// closing do nothing.
import { describe, expect, it, vi } from 'vitest';

import type { ContentServices } from '../../src/content/services.js';
import { linkDoor } from '../../src/layers/link-door.js';

describe('the Link dialog door', () => {
    it('badPath_beforeTheDialogArrivesNothingIsOpen', async () => {
        const changed = vi.fn();
        const door = linkDoor({ notify: vi.fn() } as unknown as ContentServices, changed);

        door.editLink({ address: 'e2e-user.plan-1911' });
        door.closeLink();

        await expect(door.checkLink()).resolves.toBeUndefined();
        await expect(door.submitLink()).resolves.toBeNull();
        expect(changed).not.toHaveBeenCalled();
    });
});
