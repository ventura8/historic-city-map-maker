/**
 * The Settings screen's states of the tour inventory (`ADMIN_STATES` of e2e/tour/states.ts spreads them inside its settings
 * section, which keeps that file within its line limit): ids `settings.<state>`, each reached by the tour file in `visit`.
 */
const VISIT = 'tour/admin-settings.tour.ts';

export const ADMIN_SETTINGS_STATES = {
    'settings.sections': { title: 'Settings: the sections, none open', visit: VISIT },
    'settings.area': { title: "Settings: the city's bounds and start view, the map with the bounds", visit: VISIT },
    'settings.area-drawing': {
        title: 'Settings: the area drawn on the map, its first corner clicked',
        visit: VISIT,
    },
    'settings.area-invalid': { title: 'Settings: bounds of no width, Save off', visit: VISIT },
    'settings.area-refused': { title: 'Settings: bounds refused, what they leave out', visit: VISIT },
    'settings.texts-link-refused': { title: 'Settings: a non-https link in About', visit: VISIT },
    'settings.theme': { title: 'Settings: seed colour, presets, basemap', visit: VISIT },
    'settings.theme-preview': { title: 'Settings: a seed colour previewed', visit: VISIT },
    'settings.categories': { title: 'Settings: the place categories', visit: VISIT },
    'settings.category-editor': { title: 'Settings: a category, its icon not bundled', visit: VISIT },
    'settings.category-low-contrast': { title: 'Settings: an unreadable colour, a tone offered', visit: VISIT },
    'settings.category-delete-move': { title: 'Settings: delete a category in use (a dialog)', visit: VISIT },
    'settings.categories-limit': { title: 'Settings: fifty categories, Add off', visit: VISIT },
    'settings.overlays': { title: 'Settings: the default opacities', visit: VISIT },
} as const;
