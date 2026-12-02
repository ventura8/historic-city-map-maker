/**
 * The callables whose server-side work writes state every admin test shares after the page that asked has gone. The
 * Functions emulator finishes a callable whose page closed, so one still on its way at a test's end lands after the next
 * test's reset:
 * - the harvest and the browse copies (`imagery.search`, `imagery.browse`) write the shared city's scenes: a copy of the
 *   test before recorded `browse.state: 'copied'` on the next test's scene (`docs/LESSONS.md` 341);
 * - the Setup Assistant's callables (`setup.*`, `setup.recordCloud` above all) write the singleton `setup/status`: a record
 *   of the test before left `secrets: ok` and a linked billing account in the next test's fresh status (split24,
 *   2026-12-02: S-A04-BAD-TOKEN-EXPIRED-MID-RUN, S-A04-BAD-SEVERAL-ACCOUNTS).
 */
const SHARED_WRITERS = /\/us-central1\/(imagery-(search|browse)|setup-[A-Za-z]+)$/;

/** Whether a request is a call of one of those callables (callables are POSTs; a preflight is not one). */
export function writesShared(url: string, method: string): boolean {
    return method === 'POST' && SHARED_WRITERS.test(url);
}
