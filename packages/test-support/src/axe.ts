/**
 * axe-core accessibility checks for component tests in Vitest browser mode (Chromium). The rule set is the one of the
 * e2e a11y tier (`docs/research/design-review-testability.md` §4.3): WCAG 2.0 A/AA, 2.1 AA and 2.2 AA. Import it from
 * `@hcm/test-support/axe`, only in browser-mode tests: axe needs a real DOM.
 */
import axe from 'axe-core';

export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] as const;

/** Every element under `root`, its shadow trees included. */
function deepElements(root: ParentNode): Element[] {
    return [...root.querySelectorAll('*')].flatMap((element) => [element, ...shadowElements(element)]);
}

function shadowElements(element: Element): Element[] {
    return element.shadowRoot === null ? [] : deepElements(element.shadowRoot);
}

/**
 * Waits for the transitions of `context` and everything in it: a dialog half way through its fade is see-through, so axe reads a
 * contrast no visitor has. The e2e tour waits for the same before it checks a state.
 */
async function settled(context: Element | Document): Promise<void> {
    const own = context instanceof Element ? [context, ...shadowElements(context)] : [];
    const transitions = [...own, ...deepElements(context)]
        .flatMap((element) => element.getAnimations())
        .filter((animation) => animation instanceof CSSTransition);
    await Promise.allSettled(transitions.map((transition) => transition.finished));
}

/**
 * The violations of `context` (an element and everything in its shadow trees), one line each:
 * `<rule id>: <selectors of the failing nodes>`. An empty array means the subtree passes.
 */
export async function axeViolations(context: Element): Promise<string[]> {
    await settled(context);
    const results = await axe.run(context, {
        runOnly: { type: 'tag', values: [...AXE_TAGS] },
        resultTypes: ['violations'],
    });
    return linesOf(results.violations);
}

/**
 * The violations of the named axe `rules` only (best practices among them, as the e2e tour runs them), one line each as
 * `axeViolations`. A page-level rule (`region`, `landmark-one-main`) needs the whole `document` as its context.
 */
export async function axeRuleViolations(context: Element | Document, rules: readonly string[]): Promise<string[]> {
    await settled(context);
    const results = await axe.run(context, {
        runOnly: { type: 'rule', values: [...rules] },
        resultTypes: ['violations'],
    });
    return linesOf(results.violations);
}

function linesOf(violations: readonly axe.Result[]): string[] {
    return violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`);
}
