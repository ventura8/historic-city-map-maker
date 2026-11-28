/**
 * The workstreams that implement the functions (`docs/research/M2-interfaces.md` §5; `fn-imagery`:
 * `docs/research/M3-interfaces.md` §9, the M3 raster backend; `fn-orders` and `fn-assist-notify`:
 * `docs/research/M4-interfaces.md` §6, the M4 orders, assists and notifications; `fn-cities`:
 * `docs/research/M5-interfaces.md` §6, the M5 multi-city workstream; `fn-export`: the M5 static export, §5; `fn-worker`:
 * `docs/research/M7-local-worker.md` §2.4, the local worker's callables).
 */
export const FUNCTION_OWNERS = [
    'fn-admin',
    'fn-setup',
    'fn-content',
    'fn-imagery',
    'fn-orders',
    'fn-assist-notify',
    'fn-cities',
    'fn-export',
    'fn-worker',
] as const;
export type FunctionOwner = (typeof FUNCTION_OWNERS)[number];
