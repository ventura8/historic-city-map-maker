// Each outline starts at twelve o'clock and runs clockwise through the same number of quadratic segments.
// SVG can therefore interpolate every control point, including across the last-to-first transition.
const SAMPLES = 90;
const TURN = 2 * Math.PI;

interface Point {
    readonly x: number;
    readonly y: number;
}

function midpoint(a: Point, b: Point): string {
    return `${((a.x + b.x) / 2).toFixed(2)} ${((a.y + b.y) / 2).toFixed(2)}`;
}

function outline(radius: (angle: number) => number): string {
    function pointAt(index: number): Point {
        const angle = (TURN * (index % SAMPLES)) / SAMPLES;
        const r = radius(angle);
        return { x: 20 + r * Math.sin(angle), y: 20 - r * Math.cos(angle) };
    }
    let point = pointAt(0);
    let path = `M${midpoint(pointAt(SAMPLES - 1), point)}`;
    for (let index = 1; index <= SAMPLES; index++) {
        const next = pointAt(index);
        path += `Q${point.x.toFixed(2)} ${point.y.toFixed(2)} ${midpoint(point, next)}`;
        point = next;
    }
    return path + 'Z';
}

function lobes(count: number, depth: number): string {
    return outline((angle) => 19 - depth * (1 - Math.cos(count * angle)));
}

const softBurst = lobes(10, 2.5);
const cookieNine = lobes(9, 1.15);
const pentagon = outline((angle) => (19 * Math.cos(Math.PI / 5)) / Math.cos((angle % (TURN / 5)) - Math.PI / 5));
// A capsule with two straight sides and semicircular ends, sampled along rays from its centre.
const pill = outline((angle) => {
    const x = Math.abs(Math.sin(angle));
    const y = Math.abs(Math.cos(angle));
    return 12 * x <= 7 * y ? 12 / y : 7 * x + Math.sqrt(144 - 49 * y * y);
});
const sunny = lobes(8, 2);
const cookieFour = lobes(4, 2.2);
const oval = outline((angle) => 1 / Math.hypot(Math.sin(angle) / 19, Math.cos(angle) / 14));

export const LOADING_SHAPES = [softBurst, cookieNine, pentagon, pill, sunny, cookieFour, oval, softBurst] as const;
