import type { ExpectedConsoleError } from '../../support/test.js';

/**
 * The server cut on purpose (an aborted Listen channel, the browser offline): the channel's refusals and the Firestore SDK's
 * own notice that it went offline, which it logs once its reconnection fails, at a moment that follows the machine's load
 * (after `takeMatching` on a busy run, 2026-11-30). Only these two texts, only in the tests that cut the server.
 */
export const SERVER_CUT: readonly ExpectedConsoleError[] = [
    {
        text: /ERR_CONNECTION_RESET|ERR_INTERNET_DISCONNECTED/,
        url: /\/google\.firestore\.v1\.Firestore\/Listen\/channel/,
        why: 'the test aborts the Listen channel and takes the browser offline',
    },
    {
        text: /@firebase\/firestore: Firestore \([\d.]+\): Could not reach Cloud Firestore backend/,
        url: /.*/,
        why: 'the SDK says so when the cut outlasts its first reconnection',
    },
];
