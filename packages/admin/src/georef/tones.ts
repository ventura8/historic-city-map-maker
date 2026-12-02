/** Residual bands for the shared badges on both panes. */
import { badgeToneOf, errorTagOf, type BadgeTone } from '@hcm/ui/admin/georef/marker-badge';

export function tonesOf(residuals: Readonly<Record<string, number>>, thresholdM: number): Readonly<Record<string, BadgeTone>> {
    const tones: Record<string, BadgeTone> = {};
    for (const [id, metres] of Object.entries(residuals)) {
        tones[id] = badgeToneOf(metres, thresholdM);
    }
    return tones;
}

/** Each pair's error as its pin on the map shows it (`12 m`). */
export function errorsOf(residuals: Readonly<Record<string, number>>): Readonly<Record<string, string>> {
    const errors: Record<string, string> = {};
    for (const [id, metres] of Object.entries(residuals)) {
        const error = errorTagOf(metres);
        if (error !== undefined) {
            errors[id] = error;
        }
    }
    return errors;
}
