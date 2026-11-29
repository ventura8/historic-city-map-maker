/**
 * `firebase/storage`, in its own lazily imported module (`loadStorageSdk` in `sdk.ts`): the build emits it as the
 * `storage-sdk` chunk, fetched the first time the admin uploads or reads a file of the private bucket, so the entry does
 * not carry the Storage SDK (about 10 KB gzip; DECISIONS-for-review.md §34b). The production build connects to no
 * emulator, so its table holds a refusal instead of the connector, as `sdk.ts` does for the other services (§81e).
 */
import { connectStorageEmulator, getBlob, getStorage, ref, uploadBytes, uploadBytesResumable } from 'firebase/storage';

function noEmulator(): never {
    throw new Error('the production build connects to no emulator');
}

const connectEmulator: typeof connectStorageEmulator = import.meta.env.MODE === 'production' ? noEmulator : connectStorageEmulator;

export const storageSdk = {
    getStorage,
    ref,
    uploadBytes,
    uploadBytesResumable,
    getBlob,
    connectStorageEmulator: connectEmulator,
};

export type StorageSdk = typeof storageSdk;
