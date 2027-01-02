/**
 * The HTTP request a callable's `CallableRequest` carries: a real `IncomingMessage` with nothing in it, for the handlers that
 * never read it.
 */
import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';

import type { CallableRequest } from 'firebase-functions/https';

export function emptyRequest(): CallableRequest['rawRequest'] {
    return new IncomingMessage(new Socket()) as CallableRequest['rawRequest'];
}
