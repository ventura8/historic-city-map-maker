/**
 * The admin's lazy `worker-household` chunk (W5, household computers: `docs/research/M7-local-worker.md` *Household computers*; its
 * budget in `scripts/ci/check_bundle_budget.py`): the city's computers, Add another computer and Remove this computer, fetched by
 * the worker's panel (`WorkerFeed.intents.household`) together with their element and texts (`@hcm/ui/admin/worker/household`, its
 * own `hcm-worker-household` chunk since 2026-12-02, when the two together went over this chunk's 10 KB).
 */
export { createHousehold } from './household.js';
