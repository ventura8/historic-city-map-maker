#!/usr/bin/env bash
# Runs one pipeline stage with its Playwright runs split between this machine and a second Docker machine reached over
# ssh (the NUC by default), both from this working tree, uncommitted changes included:
#
#   PIPELINE_STAGE=quality bash scripts/ci/e2e-split.sh     # or e2e, tour-matrix, all (the default, as run-all-checks.sh)
#
# Here the whole stage runs through scripts/ci/run-all-checks.sh with E2E_SHARD set to this machine's part of every
# Playwright run. Meanwhile the second machine receives the tree (rsync of what git sees: no ignored file, so no local
# secret, no .git, no node_modules) and runs only the stage's Playwright stages (e2e, tour-matrix) with the other part,
# in its own quality image. Both outputs stream with a [local] or [<host>] prefix. Then the second machine's reports
# come back to reports/split/<host>/, the two blob reports of each Playwright run are merged in the image (`playwright
# merge-reports`) into the usual reports/junit/e2e*.xml and reports/playwright*/, and one verdict line ends the run:
# `[SUCCESS] stage '<x>' passed` only when both parts and the merge passed; otherwise `[FAILURE] ...`, exit 1, and the
# stage's green marker is removed.
#
# With none of HCM_SPLIT_HOSTS, HCM_SPLIT_HOST and HCM_SPLIT_PARTS set, the stage splits between this machine, w5090 and
# the NUC by measured shares (default_hosts).
# HCM_SPLIT_HERE   auto (the default): when this machine's 1-minute load average reaches half its cores (the owner's live worker,
#                  a local AI server), it takes no part: its Playwright share goes to the hosts and the last host also runs
#                  static, tests and build (sonar stays with CI); none always does so, always never does
# HCM_SPLIT_HOST   one ssh host (empty: this machine only); setting it chooses the one-host form
# HCM_SPLIT_RSH    the remote shell (default ssh); for a Windows PC whose ssh lands in cmd, a shim that enters WSL:
#                  `tutti rsh w5090` (Tutti's WSL transport) or `~/Projects/hcm-wt/pc-test.sh --rsh`
# HCM_SPLIT_DIR    the tree's folder on it, under its home (default hcm-ci; a git clone, or created)
# HCM_SPLIT_PARTS  this machine's parts and the remote's; they become E2E_SHARD ranges of every tier but the admin
#                  tier: the remote takes the head of the queue (the long tour tests), this machine the tail (short
#                  functional tests). Defaults, measured (docs/research/pipeline-baseline.md): "2:3" for e2e and
#                  tour-matrix ("1-3/5" there, "4-5/5" here), "1:2" for quality and all, where this machine also runs
#                  static, tests and build first. Measured again on 2026-10-18 after the per-push tiering
#                  (DECISIONS-for-review.md §42g): `quality` in 460 s, this machine's part (static, tests, 228 s of
#                  Playwright, build) about 20 s shorter than the NUC's 447 s, so "1:2" stays.
#
# The admin tier's locked tests run one at a time on each machine (one Firebase project in its emulators; its content
# tests, a city each, run on every worker), so the admin tier is not counted into those ranges: each machine runs its own part of the admin projects (E2E_ADMIN_PART=1-2/3 on the remote,
# 3/3 here; e2e/split.ts), each with its own emulators, at the same time (docs/research/DECISIONS-for-review.md §32f,
# §33a).
#
# When the host does not answer within 5 s (ssh BatchMode), lacks docker or rsync, or another split holds it (a lock
# folder next to HCM_SPLIT_DIR, stale after two hours), the stage runs here only, exactly as run-all-checks.sh runs it.
# When a host drops out during the run (ssh exit 255, its reports cannot be copied back, its part never wrote
# reports/split-finished because its WSL VM stopped, or it misses three probes in a row and its silent shell is killed:
# watch_host), its part runs again on a host whose own part passed, else on this machine, so one dropout does not fail
# the stage (docs/CI_PIPELINE.md).
# When Tutti is installed here and refuses the host (`tutti may-run <host>`: paused by its owner or the heat guard, too hot,
# limited hours, no free slot), the host is never touched and the stage runs here only, with Tutti's reason.
set -euo pipefail

readonly SSH_OPTIONS=(-o BatchMode=yes -o ConnectTimeout=5 -o ServerAliveInterval=30)
readonly SSH_FAILED=255

# The Playwright stages inside a stage (scripts/ci/pipeline.py: STAGES and COMPOSITE_STAGES; pinned by
# scripts/ci/tests/test_e2e_split.py).
playwright_stages() {
	case "$1" in
	e2e | tour-matrix | repeat) echo "$1" ;;
	quality) echo e2e ;;
	all) echo e2e tour-matrix ;;
	esac
	return 0
}

# The stages besides the Playwright ones that a busy machine hands to the last host (`all` keeps sonar here: it reads this
# machine's token and the CI job runs it too).
lead_stages() {
	case "$1" in
	quality | all) echo static tests build ;;
	esac
	return 0
}

# Whether this machine is too busy to take a part (the owner's live worker, a local AI server, 2026-12-02): HCM_SPLIT_HERE=none
# always, =always never, else (auto) when its 1-minute load average reaches half its cores. HCM_SPLIT_LOADAVG and HCM_SPLIT_CPUS
# stand in for /proc/loadavg and nproc in the tests.
local_busy() {
	case ${HCM_SPLIT_HERE:-auto} in
	none) return 0 ;;
	always) return 1 ;;
	esac
	local load cpus
	read -r load _ <"${HCM_SPLIT_LOADAVG:-/proc/loadavg}" || return 1
	cpus=${HCM_SPLIT_CPUS:-$(nproc)}
	((${load%%.*} * 2 >= cpus))
}

default_parts() {
	case "$1" in
	e2e | tour-matrix | repeat) echo 2:3 ;;
	*) echo 1:2 ;;
	esac
	return 0
}

# "first-last/total" of one side, or "index/total" for a single slice.
shard_range() {
	local first=$1 last=$2 total=$3
	if ((first == last)); then
		echo "$first/$total"
	else
		echo "$first-$last/$total"
	fi
	return 0
}

# The blob, junit and HTML report names of a Playwright stage (e2e/playwright.config.ts).
report_name() {
	if [[ $1 == tour-matrix || $1 == repeat ]]; then
		echo "e2e-$1"
	else
		echo e2e
	fi
	return 0
}

say() {
	echo "[split] $*"
	return 0
}

prefix() {
	sed -u "s/^/[$1] /"
	return 0
}

# The remote shell of host `$1`: HCM_SPLIT_RSH_<host> (its name with every other character than letters and digits as _),
# else HCM_SPLIT_RSH, else ssh.
rsh_of() {
	local var="HCM_SPLIT_RSH_${1//[^A-Za-z0-9]/_}"
	echo "${!var:-${HCM_SPLIT_RSH:-ssh}}"
	return 0
}

# Selects remote `$1` (its index): sets host and RSH.
use_host() {
	host=${hosts[$1]}
	read -ra RSH <<<"$(rsh_of "$host")"
	return 0
}

# Checks the host and takes its lock; exit 3 when docker or rsync is missing, 4 when another split holds the lock.
prepare_remote() {
	"${RSH[@]}" "${SSH_OPTIONS[@]}" "$host" bash -s -- "$dir" <<'REMOTE'
set -u
command -v docker >/dev/null && command -v rsync >/dev/null || exit 3
lock="$1.split-lock"
find "$lock" -maxdepth 0 -mmin +120 -exec rm -rf {} + 2>/dev/null
# bash's noclobber opens the lock with O_EXCL; never mkdir: uutils coreutils' mkdir (Ubuntu 25.10+) checks, then creates,
# so two splits could both take the host (docs/LESSONS.md)
(set -C; echo $$ >"$lock") 2>/dev/null || exit 4
mkdir -p -- "$1" && cd -- "$1" && { [ -d .git ] || git init -q; }
REMOTE
}

release_remote() {
	"${RSH[@]}" "${SSH_OPTIONS[@]}" "$host" bash -s -- "$dir" <<'REMOTE' || true
rm -rf -- "$1.split-lock" 2>/dev/null
exit 0
REMOTE
	return 0
}

release_all() {
	local index
	for index in "${!hosts[@]}"; do
		use_host "$index"
		release_remote
	done
	return 0
}

# The quality image's `hcm.inputs` label (scripts/ci/build-and-test.sh) here, or on the host with `remote`; empty when none.
image_label() {
	local format='{{ index .Config.Labels "hcm.inputs" }}'
	if [[ ${1:-} != remote ]]; then
		docker image inspect --format "$format" "$image" 2>/dev/null || true
		return 0
	fi
	"${RSH[@]}" "${SSH_OPTIONS[@]}" "$host" bash -s -- "$image" <<'REMOTE' || true
# The format stays in the script: ssh joins its arguments, and one with spaces arrives in pieces (docs/LESSONS.md)
docker image inspect --format '{{ index .Config.Labels "hcm.inputs" }}' "$1" 2>/dev/null
exit 0
REMOTE
	return 0
}

# Copies this machine's quality image to the host when their labels differ, so a host that cannot build it as fast
# (w5090 has no buildx) never builds it: `docker save | gzip | <rsh> 'gunzip | docker load'`. A failed copy is said and
# the host builds its own, as before.
ship_image() {
	local mine theirs
	mine=$(image_label)
	[[ -n $mine ]] || return 0
	theirs=$(image_label remote)
	[[ $theirs != "$mine" ]] || return 0
	say "copying $image to $host (its label ${theirs:-none}, here $mine)"
	docker save "$image" | gzip -1 | "${RSH[@]}" "${SSH_OPTIONS[@]}" "$host" 'gunzip | docker load' >/dev/null ||
		say "could not copy $image to $host: it builds its own"
	return 0
}

sync_tree() {
	rsync -a --delete -e "${RSH[*]} ${SSH_OPTIONS[*]}" --exclude .git --exclude node_modules --exclude reports \
		--exclude '.docker-build-cache*' --filter=':- .gitignore' "$root/" "$host:$dir/"
}

# The admin tier's part of each machine (E2E_ADMIN_PART). `duration` (the default): the split reporter slices the admin
# tests by E2E_SHARD too, by their measured durations (e2e/timings.json, e2e/split.ts), so each machine runs its share of
# the admin time, locked chain included, against its own emulators. HCM_SPLIT_ADMIN=projects keeps the older dealing of
# whole admin projects with one host: of three parts the remote runs the first two, this machine the third (e2e/projects.ts).
admin_parts() {
	if [[ ${HCM_SPLIT_ADMIN:-duration} == projects && ${#hosts[@]} -eq 1 ]]; then
		echo "3/3 1-2/3"
	else
		echo "duration duration"
	fi
	return 0
}

# The remote part: each Playwright stage with the remote's shard and admin part, every stage even after a failure. The
# remote shell splits the arguments again, so E2E_TIER travels as `tier=<value>` (an empty value would vanish).
run_remote() {
	local shard=$1 commit
	shift
	commit=$(git -C "$root" rev-parse HEAD 2>/dev/null) || commit=
	"${RSH[@]}" "${SSH_OPTIONS[@]}" "$host" bash -s -- "$dir" "$shard" "$remote_admin" "tier=${E2E_TIER:-}" "$image" "commit=$commit" "$@" <<'REMOTE'
dir=$1 shard=$2 admin=$3 tier=${4#tier=}
# The image chosen here (HCM_IMAGE), which ship_image copied: else the host builds its own default one (docs/LESSONS.md)
export HCM_IMAGE=$5
# The commit the build stamps its release with: the host's folder has the files, not this history
commit=${6#commit=}
[ -z "$commit" ] || export HCM_COMMIT=$commit
shift 6
cd -- "$dir" || exit 2
rm -f reports/split-finished
rc=0
for stage in "$@"; do
	PIPELINE_STAGE=$stage E2E_SHARD=$shard E2E_ADMIN_PART=$admin E2E_TIER=$tier bash scripts/ci/run-all-checks.sh </dev/null || rc=1
done
mkdir -p reports && echo "$rc" >reports/split-finished
exit "$rc"
REMOTE
}

run_local() {
	PIPELINE_STAGE=$stage E2E_SHARD=$local_shard E2E_ADMIN_PART=$local_admin bash "$root/scripts/ci/run-all-checks.sh"
}

# The stages remote `$1` (its index) runs: the Playwright ones, after the busy machine's others for the last host.
stages_of() {
	if (($1 == ${#hosts[@]} - 1)); then
		echo "${lead_extra[*]} ${stages[*]}"
	else
		echo "${stages[*]}"
	fi
	return 0
}

# A remote's part (shard `$1`, stages `$2`) on this machine, after a dropped connection.
run_remote_here() {
	local rc=0 part
	for part in $2; do
		PIPELINE_STAGE=$part E2E_SHARD=$1 E2E_ADMIN_PART=$remote_admin bash "$root/scripts/ci/run-all-checks.sh" || rc=1
	done
	return "$rc"
}

# Copies this machine's blob reports aside: a later Playwright run here (the fallback) empties reports/blob/.
keep_blobs() {
	local from=$1 part name
	for part in "${stages[@]}"; do
		name=$(report_name "$part")
		mkdir -p "$merge_root/$name"
		cp "$from/$name/"*.zip "$merge_root/$name/" 2>/dev/null || say "no blob report of $part in ${from#"$root"/}"
	done
	return 0
}

# Merges the two parts of every Playwright run into reports/junit/<name>.xml and, when `$1` is html (a part failed),
# into one HTML report, reports/playwright<suffix>/ (each part keeps its own: reports/playwright*/ of this machine's,
# reports/split/<host>/playwright*/ of the host's). The e2e config gives the merge this tree's test folders: the
# host's blob names its own paths.
merge_reports() {
	local reporters=junit rc=0 part name suffix
	[[ $1 != html ]] || reporters=junit,html
	for part in "${stages[@]}"; do
		name=$(report_name "$part")
		suffix=${name#e2e}
		docker run --rm --init --user "$(id -u):$(id -g)" --env HOME=/tmp --env PLAYWRIGHT_HTML_OPEN=never \
			--env PLAYWRIGHT_JUNIT_OUTPUT_FILE="$root/reports/junit/$name.xml" \
			--env PLAYWRIGHT_HTML_OUTPUT_DIR="$root/reports/playwright$suffix" \
			--volume "$root:$root" --workdir "$root/e2e" "$image" "$root/node_modules/.bin/playwright" \
			merge-reports --config playwright.config.ts --reporter "$reporters" "$merge_root/$name" || rc=1
	done
	return "$rc"
}

# Tutti's verdict on the host; prints the reason and fails when it refuses. No Tutti here (CI) or one without may-run: no verdict.
tutti_refusal() {
	command -v tutti >/dev/null || return 0
	local why rc=0
	why=$(tutti may-run "$host" 2>&1 >/dev/null) || rc=$?
	# 3 is Tutti's refusal; anything else (an older Tutti without may-run exits 2) gives no verdict.
	((rc == 3)) || return 0
	why=${why//$'\n'/; }
	printf '%s' "${why:-no reason given}"
	return 1
}

local_only() {
	say "$1: stage '$stage' runs here only"
	exec bash "$root/scripts/ci/run-all-checks.sh"
}

# The default machines of a stage and their shares, "<here weight> <host:weight ...>": this machine, w5090 (through
# `tutti rsh w5090`) and the NUC, weighted so the three finish together. Measured on the `all` of 2026-12-02 (split27):
# one share in eight of the Playwright time cost about 1,126 s here, 948 s on w5090 and 898 s on the NUC, and this
# machine also runs static, tests and build (about 905 s) in `quality` and `all`. Each share is a share of the measured
# test time of e2e/timings.json, read at run time by e2e/split-reporter.ts; a host that is refused or does not answer
# takes no part and the others share its part by the same weights.
default_hosts() {
	case "$1" in
	e2e | tour-matrix | repeat) echo "8 w5090:10 nuc:10" ;;
	*) echo "5 w5090:10 nuc:9" ;;
	esac
	return 0
}

# The remotes and their weights: HCM_SPLIT_HOSTS ("host[:weight] ...", e.g. "w5090:10 nuc:9" with HCM_SPLIT_PARTS=5:1), else HCM_SPLIT_HOST
# (default nuc) with the remote's side of HCM_SPLIT_PARTS. Sets hosts, weights and here (this machine's weight).
read_hosts() {
	local parts entry
	hosts=() weights=()
	if [[ -z ${HCM_SPLIT_HOSTS:-} && -z ${HCM_SPLIT_HOST+set} && -z ${HCM_SPLIT_PARTS:-} ]]; then
		# Nothing chosen: the default three machines.
		local defaults
		read -r here defaults <<<"$(default_hosts "$stage")"
		HCM_SPLIT_HOSTS=$defaults
		export HCM_SPLIT_RSH_w5090=${HCM_SPLIT_RSH_w5090:-tutti rsh w5090}
	else
		here=
	fi
	parts=${HCM_SPLIT_PARTS:-$(default_parts "$stage")}
	[[ $parts =~ ^([1-9][0-9]*):([1-9][0-9]*)$ ]] || local_only "HCM_SPLIT_PARTS must be <here>:<remote>, got '$parts'"
	here=${here:-${BASH_REMATCH[1]}}
	if [[ -z ${HCM_SPLIT_HOSTS:-} ]]; then
		host=${HCM_SPLIT_HOST-nuc}
		[[ -n $host ]] || local_only "HCM_SPLIT_HOST is empty"
		hosts=("$host") weights=("${BASH_REMATCH[2]}")
		return 0
	fi
	for entry in $HCM_SPLIT_HOSTS; do
		[[ $entry =~ ^([A-Za-z0-9._@-]+)(:([1-9][0-9]*))?$ ]] || local_only "HCM_SPLIT_HOSTS must be 'host[:weight] ...', got '$entry'"
		hosts+=("${BASH_REMATCH[1]}") weights+=("${BASH_REMATCH[3]:-1}")
	done
	return 0
}

# Prepares every remote; drops (with its reason) each one Tutti refuses or that cannot take the run.
prepare_hosts() {
	local index refusal prepared kept_hosts=() kept_weights=()
	for index in "${!hosts[@]}"; do
		use_host "$index"
		if ! refusal=$(tutti_refusal); then
			say "Tutti refuses $host ($refusal): it takes no part"
			continue
		fi
		prepared=0
		prepare_remote || prepared=$?
		case $prepared in
		0) kept_hosts+=("$host") kept_weights+=("${weights[$index]}") ;;
		3) say "$host has no docker or no rsync: it takes no part" ;;
		4) say "another split holds $host ($dir.split-lock): it takes no part" ;;
		"$SSH_FAILED") say "$host does not answer: it takes no part" ;;
		*)
			release_remote
			say "$host could not prepare $dir (exit $prepared): it takes no part"
			;;
		esac
	done
	hosts=("${kept_hosts[@]}") weights=("${kept_weights[@]}")
	return 0
}

# Each remote's E2E_SHARD range (the head of the queue, in the order given) and this machine's (the tail).
assign_shards() {
	local total=$here index first=1
	for index in "${!weights[@]}"; do
		total=$((total + weights[index]))
	done
	shards=()
	for index in "${!weights[@]}"; do
		shards+=("$(shard_range "$first" $((first + weights[index] - 1)) "$total")")
		first=$((first + weights[index]))
	done
	local_shard=
	((here == 0)) || local_shard=$(shard_range "$first" "$total" "$total")
	return 0
}

# Kills process `$1` and every descendant (a remote shell's pipeline and its local helpers).
kill_tree() {
	local child
	for child in $(pgrep -P "$1" 2>/dev/null); do
		kill_tree "$child"
	done
	kill "$1" 2>/dev/null || true
	return 0
}

# Watches the host of the current RSH while process `$1` (its part) runs: every HCM_SPLIT_PROBE_EVERY seconds (60) a probe
# (`true` within HCM_SPLIT_PROBE_TIMEOUT, 30 s); after HCM_SPLIT_PROBE_MISSES (3) missed probes in a row the host is gone
# (its WSL VM stopped, the machine asleep) and its part is killed, so the run does not wait forever on a silent shell.
watch_host() {
	local pid=$1 misses=0
	while kill -0 "$pid" 2>/dev/null; do
		sleep "${HCM_SPLIT_PROBE_EVERY:-60}"
		kill -0 "$pid" 2>/dev/null || return 0
		if timeout "${HCM_SPLIT_PROBE_TIMEOUT:-30}" "${RSH[@]}" "${SSH_OPTIONS[@]}" "$host" true </dev/null >/dev/null 2>&1; then
			misses=0
			continue
		fi
		misses=$((misses + 1))
		((misses >= ${HCM_SPLIT_PROBE_MISSES:-3})) || continue
		say "$host has not answered $misses probes in a row: stopping its part"
		kill_tree "$pid"
		return 0
	done
	return 0
}

# Whether a remote part (exit `$1`, its reports copied to `$2` when `$3` is 1) was lost with its host rather than failed:
# the reports could not be copied (even after a pass: its blobs are missing), the connection dropped (ssh 255), or the part never wrote reports/split-finished (the
# host's VM stopped mid-run, the watchdog killed a silent shell). A part that finished says so even when a test failed.
host_dropped() {
	(($3 == 1)) || return 0
	(($1 != 0)) || return 1
	(($1 != SSH_FAILED)) || return 0
	[[ ! -f $2/split-finished ]]
}

# Copies the reports of the current host to reports/split/`$1`/; prints 1 when they came back, 0 when not.
copy_reports() {
	mkdir -p "$root/reports/split/$1"
	if rsync -a -e "${RSH[*]} ${SSH_OPTIONS[*]}" "$host:$dir/reports/" "$root/reports/split/$1/" >&2; then
		echo 1
	else
		say "could not copy the reports of $host" >&2
		echo 0
	fi
	return 0
}

# Runs the part of dropped remote `$1` (its index) again: on the first remote whose own part finished, else here. Sets
# rc_of_rerun.
rerun_part() {
	local index=$1 shard=${shards[$1]} lost=${hosts[$1]} own target rc copied label
	read -ra own <<<"$(stages_of "$index")"
	for target in "${finished[@]}"; do
		use_host "$target"
		say "running the part of $lost ($shard) on $host"
		rc=0
		run_remote "$shard" "${own[@]}" 2>&1 | prefix "$host" || rc=${PIPESTATUS[0]}
		label=${host//[^A-Za-z0-9._-]/_}-for-${lost//[^A-Za-z0-9._-]/_}
		copied=$(copy_reports "$label")
		if ! host_dropped "$rc" "$root/reports/split/$label" "$copied"; then
			keep_blobs "$root/reports/split/$label/blob"
			rc_of_rerun=$rc
			return 0
		fi
		say "$host dropped out too (exit $rc)"
	done
	say "running the part of $lost ($shard) here"
	rc=0
	run_remote_here "$shard" "${own[*]}" 2>&1 | prefix local || rc=${PIPESTATUS[0]}
	keep_blobs "$root/reports/blob"
	rc_of_rerun=$rc
	return 0
}

# Runs every remote's part in the background, each watched by watch_host, and this machine's here; then copies the
# remotes' reports back. A remote lost with its host (host_dropped) has its part run again by rerun_part, on a remote
# that finished or here, so one host dropping out does not fail the stage. Sets local_rc and remote_rc.
run_parts() {
	local started=$SECONDS index pids=() watchers=() rc label copied dropped=() rc_of_rerun
	finished=()
	for index in "${!hosts[@]}"; do
		use_host "$index"
		(
			rc=0
			read -ra own <<<"$(stages_of "$index")"
			run_remote "${shards[$index]}" "${own[@]}" 2>&1 | prefix "$host" || rc=${PIPESTATUS[0]}
			say "$host: exit $rc after $((SECONDS - started)) s"
			exit "$rc"
		) &
		pids+=($!)
		watch_host "${pids[-1]}" &
		watchers+=($!)
	done
	local_rc=0 remote_rc=0
	if [[ -n $local_shard ]]; then
		run_local 2>&1 | prefix local || local_rc=${PIPESTATUS[0]}
		say "here: exit $local_rc after $((SECONDS - started)) s"
		keep_blobs "$root/reports/blob"
	fi
	for index in "${!hosts[@]}"; do
		use_host "$index"
		rc=0
		wait "${pids[$index]}" || rc=$?
		kill_tree "${watchers[$index]}"
		label=${host//[^A-Za-z0-9._-]/_}
		copied=$(copy_reports "$label")
		if host_dropped "$rc" "$root/reports/split/$label" "$copied"; then
			say "$host dropped out (exit $rc, no finished part came back): its part (${shards[$index]}) runs again"
			dropped+=("$index")
			continue
		fi
		keep_blobs "$root/reports/split/$label/blob"
		if ((rc == 0)); then
			finished+=("$index")
		else
			remote_rc=$rc failed_hosts+=("$host")
		fi
	done
	for index in "${dropped[@]}"; do
		rerun_part "$index"
		((rc_of_rerun == 0)) || remote_rc=$rc_of_rerun failed_hosts+=("${hosts[$index]}")
	done
	return 0
}

main() {
	root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
	stage=${PIPELINE_STAGE:-all}
	export PIPELINE_STAGE=$stage
	image=${HCM_IMAGE:-hcm-quality:local}
	dir=${HCM_SPLIT_DIR:-hcm-ci}
	read -ra stages <<<"$(playwright_stages "$stage")"
	((${#stages[@]} > 0)) || local_only "no Playwright run in it"
	read_hosts
	[[ ${hosts[*]} =~ ^[A-Za-z0-9._@\ -]+$ && $dir =~ ^[A-Za-z0-9._/-]+$ && ${E2E_TIER:-} =~ ^[a-z,-]*$ ]] ||
		local_only "HCM_SPLIT_HOST, HCM_SPLIT_DIR or E2E_TIER has characters this script does not pass on"
	command -v rsync >/dev/null || local_only "rsync is not installed here"
	if ((${#hosts[@]} == 1)); then
		# One host: its refusal or failure names the reason the whole stage runs here.
		local refusal prepared=0
		use_host 0
		refusal=$(tutti_refusal) || local_only "Tutti refuses $host ($refusal)"
		prepare_remote || prepared=$?
		case $prepared in
		0) ;;
		3) local_only "$host has no docker or no rsync" ;;
		4) local_only "another split holds $host ($dir.split-lock)" ;;
		"$SSH_FAILED") local_only "$host does not answer" ;;
		*)
			release_remote
			local_only "$host could not prepare $dir (exit $prepared)"
			;;
		esac
	else
		prepare_hosts
		((${#hosts[@]} > 0)) || local_only "no host of HCM_SPLIT_HOSTS can take a part"
	fi
	trap release_all EXIT
	read -r local_admin remote_admin <<<"$(admin_parts)"
	lead_extra=()
	if local_busy; then
		here=0
		read -ra lead_extra <<<"$(lead_stages "$stage")"
		say "this machine is busy (load $(cut -d' ' -f1 "${HCM_SPLIT_LOADAVG:-/proc/loadavg}"), HCM_SPLIT_HERE=${HCM_SPLIT_HERE:-auto}): its part goes to the hosts, ${hosts[-1]} also runs ${lead_extra[*]:-no other stage}"
	fi
	assign_shards
	merge_root="$root/reports/split/merge"
	rm -rf "$merge_root"
	# This machine's image first, current for this tree, so the hosts can take a copy of it.
	bash "$root/scripts/ci/build-and-test.sh"
	local index places=()
	for index in "${!hosts[@]}"; do
		use_host "$index"
		rm -rf "$root/reports/split/${host//[^A-Za-z0-9._-]/_}"
		sync_tree
		ship_image
		places+=("${shards[$index]} on $host")
	done
	local where
	where=$(
		IFS=,
		echo "${places[*]}"
	)
	where=${where//,/, }
	local mine=${local_shard:-nothing}
	say "stage '$stage': $mine here, $where (${stages[*]}; admin part $local_admin here, $remote_admin there)"

	local started=$SECONDS failed_hosts=()
	run_parts
	local merge_rc=0 html=no
	((local_rc == 0 && remote_rc == 0)) || html=html
	merge_reports "$html" 2>&1 | prefix merge || merge_rc=${PIPESTATUS[0]}
	local marker="reports/pipeline/green-$stage.json"
	if ((local_rc == 0 && remote_rc == 0 && merge_rc == 0)); then
		echo "[SUCCESS] stage '$stage' passed ($marker; Playwright split: $mine here, $where, $((SECONDS - started)) s)"
		return 0
	fi
	rm -f "$root/$marker"
	local named=${hosts[*]}
	((${#hosts[@]} == 1)) || named="${failed_hosts[*]:-the hosts}"
	echo "[FAILURE] stage '$stage' failed: here (exit $local_rc), $named (exit $remote_rc), report merge (exit $merge_rc); logs above, reports in reports/split/"
	return 1
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
	main "$@"
fi
