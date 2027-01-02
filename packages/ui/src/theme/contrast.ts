/**
 * WCAG 2 contrast of `#rrggbb` colours, without the colour library of `dynamic-color.ts`: the public map's elements use it too.
 */
function channel(value: number): number {
    const srgb = value / 255;
    return srgb <= 0.040_45 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2 relative luminance of `#rrggbb`. */
export function relativeLuminance(hex: string): number {
    const value = Number.parseInt(hex.slice(1), 16);
    return 0.2126 * channel((value >> 16) & 0xff) + 0.7152 * channel((value >> 8) & 0xff) + 0.0722 * channel(value & 0xff);
}

/** WCAG 2 contrast ratio of two `#rrggbb` colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
    const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].toSorted((x, y) => y - x) as [number, number];
    return (light + 0.05) / (dark + 0.05);
}

const WHITE = '#ffffff';
const BLACK = '#000000';

/**
 * The ink of an icon on a category's own colour: white or black, the one of more contrast (at least 4.5:1 on any colour). The
 * category's colour is the same in the light and the dark theme, so a theme's colour on it is right in one of them only.
 */
export function inkOn(color: string): string;
export function inkOn(color: string | undefined): string | undefined;
export function inkOn(color: string | undefined): string | undefined {
    if (color === undefined) {
        return undefined;
    }
    return contrastRatio(color, WHITE) >= contrastRatio(color, BLACK) ? WHITE : BLACK;
}
