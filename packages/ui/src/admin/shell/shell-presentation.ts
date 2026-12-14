import type { AdminShellKey, ThemeTokens } from '@hcm/shared';
import { html, type TemplateResult } from 'lit';

import type { WindowSize } from '../../layout/window-class.js';
import { BASELINE_THEME } from '../../theme/baseline.js';
import { accentTokens } from '../../theme/device-accent.js';
import type { WindowClass } from '../../theme/tokens.js';
import type { AdminAuthStatePort, AdminStatePort } from '../admin-port.js';
import { welcomeOf } from '../auth/hcm-sign-in.js';
import type { AdminNavVariant } from './hcm-admin-nav.js';
import { shellLanguage, shellText } from './text.js';

/** How the shell lays out a window: its navigation, and whether it has a top app bar. */
export interface ShellLayout {
    readonly nav: AdminNavVariant;
    readonly topBar: boolean;
}

const NAV_BY_WIDTH: Readonly<Record<WindowClass, AdminNavVariant>> = {
    compact: 'bar',
    medium: 'rail',
    expanded: 'rail',
    large: 'expanded',
    'extra-large': 'expanded',
};

/** §1.2: a landscape phone (compact height) gets the rail and no top bar; otherwise the width decides. */
export function shellLayout(size: Pick<WindowSize, 'widthClass' | 'heightClass'>): ShellLayout {
    return size.heightClass === 'compact' ? { nav: 'rail', topBar: false } : { nav: NAV_BY_WIDTH[size.widthClass], topBar: true };
}

export type Screen = 'loading' | 'signIn' | 'claim' | 'join' | 'blocked' | 'visitor' | 'shell';

export const SCREENS: Readonly<Record<AdminAuthStatePort, Screen>> = {
    starting: 'loading',
    probing: 'loading',
    signingIn: 'loading',
    claiming: 'loading',
    signedOut: 'signIn',
    claimPending: 'claim',
    joinPending: 'join',
    configMissing: 'blocked',
    notOwner: 'blocked',
    notAdmin: 'blocked',
    backendDown: 'blocked',
    contributeClosed: 'blocked',
    bootstrap: 'shell',
    admin: 'shell',
    visitor: 'visitor',
};

/** What the loading indicator says the admin waits for (anything else: "Loading"). */
const LOADING_TEXTS: Readonly<Partial<Record<AdminAuthStatePort, AdminShellKey>>> = {
    signingIn: 'adminShell.auth.signingIn',
    claiming: 'adminShell.auth.claiming',
};

/** M13 §3: what a contributor waits for on the Contribute page: never the owner's check with Google. */
const CONTRIBUTOR_LOADING_TEXTS: Readonly<Partial<Record<AdminAuthStatePort, AdminShellKey>>> = {
    signingIn: 'adminShell.auth.signingIn',
};

export function loadingText(state: AdminStatePort): string {
    const texts = welcomeOf(state) === null ? LOADING_TEXTS : CONTRIBUTOR_LOADING_TEXTS;
    return shellText(state.locale, texts[state.auth] ?? 'adminShell.loading');
}

/** The theme shown: Settings' live preview, else the city's, else the kit's baseline. */
export function themeTokensOf(state: AdminStatePort): ThemeTokens {
    return state.theme.preview ?? state.theme.city ?? BASELINE_THEME;
}

/**
 * The tokens the shell wears: `themeTokensOf` in the device's accent unless the admin chose the map's colours
 * (`theme/device-accent.ts`, the viewer's rule); Settings' live preview always shows the seed's own colours.
 */
export function shownTokens(state: AdminStatePort, doc: Document): ThemeTokens {
    const tokens = themeTokensOf(state);
    return state.theme.preview === null ? accentTokens(tokens, state.theme.accent ?? 'device', doc) : tokens;
}

/** The open page's name: its navigation label (the top bar's title, or the hidden heading without a top bar). */
export function pageName(state: AdminStatePort): TemplateResult {
    const key: AdminShellKey = `adminShell.nav.${state.route.id}`;
    return html`<span lang=${shellLanguage(state.locale, key)}>${shellText(state.locale, key)}</span>`;
}
