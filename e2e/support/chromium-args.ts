/**
 * The Chromium switches of the e2e projects (`e2e/projects.ts`), here so a spec that needs its own browser
 * (`test.use({ launchOptions })`) starts it with the same firewall and WebGL.
 */

/** Only loopback resolves in Chromium: defence in depth behind the firewall fixture (support/network.ts). */
export const HOST_RULES = '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost';
/** WebGL without a GPU: ANGLE on SwiftShader, which the containers and CI runners always have. */
export const GL_ARGS: readonly string[] = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', HOST_RULES];
/**
 * The page composited on the CPU, WebGL still on SwiftShader: the tour's frames, whose compositing on SwiftShader's
 * GPU thread was the queue every frame of a busy run waited in (four viewer journeys on two workers, 2026-12-02: 75 s
 * at 3840 px, 48 s with it; 1920 px 51 s, 44 s; 412 px 61 s, 47 s). The checks see the same page: only how its frames
 * are assembled changes (e2e/projects.ts, `tourArgs`).
 */
export const SOFTWARE_COMPOSITING = '--disable-gpu-compositing';
/**
 * Chrome's dark theme for sites ("Auto Dark Mode"), on by default on Android while the system is dark: it repaints
 * every element whose used colour scheme is light, which no computed style shows (the Pixel 9 Pro review, P2).
 */
export const FORCE_DARK = '--blink-settings=forceDarkModeEnabled=true';
