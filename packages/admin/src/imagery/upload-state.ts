/**
 * The GeoTIFF upload's state (`upload.ts`): its shape and the idle state, which the Imagery area's state holds from the start,
 * while the uploader itself is a lazy chunk fetched with the first chosen file.
 */
import type { NoticeInput } from '../state/state.js';

/** What the page hands over of a chosen file (a `File`). */
export interface ChosenFile {
    readonly name: string;
    readonly size: number;
    slice(start: number, end: number): Blob;
}

/**
 * `idle`; `refused` (not a TIFF, too large); `ready` (the name says no year: the Year field, then Upload); `uploading`;
 * `checking` (sent: the server sniffs it and creates the job); `done` (the job exists: its page opens); `failed`.
 */
type UploadPhase = 'idle' | 'refused' | 'ready' | 'uploading' | 'checking' | 'done' | 'failed';

export interface UploadState {
    readonly phase: UploadPhase;
    readonly fileName: string | null;
    readonly bytes: number;
    /** The Year field as typed (prefilled from the name). */
    readonly year: string;
    /** The name says no year: the field is required. */
    readonly needsYear: boolean;
    readonly refusal: NoticeInput | null;
    /** 0 to 1 while uploading. */
    readonly progress: number;
    /** The upload's id: its job's and its version's. */
    readonly jobId: string | null;
    /** Replace image: the layer whose image it replaces. */
    readonly layerId: string | null;
}

export const IDLE_UPLOAD: UploadState = {
    ...{ phase: 'idle', fileName: null, bytes: 0, year: '', needsYear: false },
    ...{ refusal: null, progress: 0, jobId: null, layerId: null },
};
