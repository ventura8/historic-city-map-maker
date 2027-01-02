/** The Setup Assistant's Platform and Sources cards (M28, and M32's SPOT row): the states their specs visit. */
export const SETUP_SOURCES_STATES = {
    // M28 (docs/research/M28-sources.md): the app's platform in one card, and the map's sources.
    'setup-platform': { title: "Setup, the app's platform: five sections with their state and steps", visit: 'journey.spec.ts, step 5b' },
    'setup-sources-spot': {
        title: "Setup, the map's sources: SPOT on, its account and the box for the CNES key",
        visit: 'steps/spot-key.spec.ts',
    },
    'setup-sources': { title: "Setup, the map's sources: switches, accounts and the month's estimate", visit: 'journey.spec.ts, step 5b' },
} as const;
