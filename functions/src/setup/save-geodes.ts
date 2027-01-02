import type { CallableRequest, CallableResponse } from '@hcm/shared';

import type { VerifiedCaller } from '../api/access.js';
import type { Ports } from '../ports/index.js';
import { SECRET_FAILURES, upstream } from './failures.js';
import { commitStatus, nextSecretsRev, stampOf } from './records.js';
import { toSetupStatusView } from './view.js';

export type SaveGeodesDeps = Pick<Ports, 'documents' | 'secrets' | 'clock' | 'log'>;

/**
 * `setup.saveGeodes` (the project's owner, App Check consumed; M32, `docs/research/M32-spot.md` §3): the key of the owner's GEODES
 * account at CNES, stored in Secret Manager only; `setup/status.geodes` keeps when. CNES documents no call that only checks a key, so
 * the first download is what tries it (`apiError.geodes.keyRefused`), and the card says so.
 */
export async function saveGeodes(
    deps: SaveGeodesDeps,
    caller: VerifiedCaller,
    request: CallableRequest<'setup.saveGeodes'>,
): Promise<CallableResponse<'setup.saveGeodes'>> {
    await upstream(deps.secrets.write('geodes-api-key', request.apiKey), SECRET_FAILURES);
    const stamp = stampOf(caller.uid, deps);
    const status = await commitStatus(deps.documents, stamp, (current) => ({
        ...current,
        geodes: { savedAt: stamp.updatedAt },
        secretsRev: nextSecretsRev(current),
    }));
    deps.log.info('geodes key saved', { uid: caller.uid });
    return { status: toSetupStatusView(status, deps.clock.now()) };
}
