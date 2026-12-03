#!/usr/bin/env bash
# Deploy the Cloud Functions of a given tag or ref (default: origin/feat/engine-rewrite) with nothing done by hand.
#   bash scripts/release/deploy-functions.sh v1.0.0-beta.2            # every function, in batches
#   bash scripts/release/deploy-functions.sh v1.0.0-beta.2 imagery     # only the named groups (comma-separated)
# It checks the ref out into its own worktree, builds inside the quality image in this order: npm ci, the engine
# (`@hcm/engine`, whose build the functions bundle reads), the functions; then installs the deploy lock in
# functions/dist (`npm ci --omit=dev`), because firebase-tools loads functions/dist/index.js before it deploys.
# The deploy uses the host's own `firebase login`; batches of about 20 functions, 2 minutes apart, keep under
# Cloud Run's write quota (lesson of the beta.1 deploy). Deploying is ask-first (AGENTS.md) except where DECISIONS
# pre-approves it.
set -euo pipefail

REF=${1:-origin/feat/engine-rewrite}
ONLY_GROUPS=${2:-}
PROJECT=${HCM_DEPLOY_PROJECT:-bucurestiul-disparut}
FIREBASE=${HCM_FIREBASE:-npx -y firebase-tools@15.34.2}
PAUSE=${HCM_DEPLOY_PAUSE:-120}
IMAGE=hcm-quality:local
REPO=$(git rev-parse --show-toplevel)
WT=$(mktemp -d "${TMPDIR:-/tmp}/hcm-fn-deploy.XXXXXX")

cleanup() { git -C "$REPO" worktree remove --force "$WT" >/dev/null 2>&1 || rm -rf "$WT"; }
trap cleanup EXIT

git -C "$REPO" fetch -q --tags origin
git -C "$REPO" worktree add -q --detach "$WT" "$REF"
SHA=$(git -C "$WT" rev-parse HEAD)
echo "deploy-functions: ${REF} at ${SHA:0:9} into ${PROJECT}"

# The worktree's .git points outside the container, so the release stamp (functions/build.mjs) gets the commit and its
# time from the environment; without them every function reported a bare release and Setup read it as newer.
STAMP_TIME=$(git -C "$WT" log -1 --format=%ct)
docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp/hcm-home -e HCM_COMMIT="$SHA" -e SOURCE_DATE_EPOCH="$STAMP_TIME" -v "$WT:$WT" -w "$WT" "$IMAGE" bash -c '
	set -euo pipefail
	mkdir -p "$HOME"
	npm ci --no-audit --no-fund
	npm run build --workspace @hcm/engine
	npm run build --workspace @hcm/functions
	cd functions/dist && npm ci --omit=dev --ignore-scripts --no-audit --no-fund'

# The worktree's firebase.json without the predeploy: the build above already ran.
python3 - "$WT" <<'PY'
import json, sys
root = sys.argv[1]
config = json.load(open(f"{root}/firebase.json"))
functions = config["functions"] if isinstance(config["functions"], list) else [config["functions"]]
for entry in functions:
    entry.pop("predeploy", None)
json.dump({"functions": functions}, open(f"{root}/firebase.fn.json", "w"), indent=2)
PY

deploy() {
	echo "deploy-functions: $1"
	(cd "$WT" && $FIREBASE deploy --only "$1" --project "$PROJECT" --config firebase.fn.json --non-interactive --force)
}

BATCHES=(
	"functions:imagery,functions:worker"
	"functions:photos,functions:publish,functions:review,functions:suggestions,functions:wikipedia"
	"functions:history,functions:layers,functions:notify,functions:ops,functions:telemetry"
	"functions:setup,functions:admin,functions:admins,functions:cities,functions:contribute,functions:contributors,functions:assist,functions:usgs"
)
if [ -n "$ONLY_GROUPS" ]; then
	BATCHES=("functions:${ONLY_GROUPS//,/,functions:}")
fi
first=1
for batch in "${BATCHES[@]}"; do
	[ "$first" = 1 ] || sleep "$PAUSE"
	first=0
	deploy "$batch"
done
echo "deploy-functions: deployed ${SHA:0:9} (${REF}) to ${PROJECT}"
