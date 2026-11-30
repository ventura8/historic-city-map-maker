#!/usr/bin/env bash
# Builds the quality image (docker/Dockerfile.quality) and tags it hcm-quality:local (override with
# HCM_IMAGE). Docker's layer cache makes a rebuild with unchanged manifests take seconds.
# scripts/ci/run-all-checks.sh calls this before every stage; CI calls it as the image job.
# Extra `docker buildx build` flags (CI cache import/export) come from HCM_DOCKER_BUILD_FLAGS.
# When those flags are set, use the active Buildx builder (CI's docker-container from
# `.github/actions/quality-image`); plain `docker build` cannot export type=gha (DECISIONS §255).
# Locally, with no flags, pin `--builder default` so another project's selected docker-container
# builder cannot steal the build and skip loading the tag into the daemon.
#
# The image carries the label `hcm.inputs`: the SHA-256 of the Dockerfile, .dockerignore and every
# file the .dockerignore allowlist sends as the build context. A local image whose label matches is
# current and is not built again (the split's Windows PC has no buildx and runs the image as copied);
# any other image, or none, is built. Without buildx, plain `docker build` (DECISIONS §260).
set -euo pipefail

readonly LABEL=hcm.inputs

# The context's files, one per line, sorted: the .dockerignore allowlist's `!` patterns expanded.
context_files() {
	local root=$1 pattern
	shopt -s globstar nullglob
	while IFS= read -r pattern; do
		if [[ $pattern == '!'* ]]; then
			(cd "$root" && compgen -G "${pattern#!}" || true)
		fi
	done <"$root/.dockerignore" | while IFS= read -r path; do
		if [[ -f "$root/$path" ]]; then
			echo "$path"
		fi
	done | LC_ALL=C sort -u
	return 0
}

# The hash of what the image is built from.
inputs_hash() {
	local root=$1
	{
		(cd "$root" && sha256sum docker/Dockerfile.quality .dockerignore)
		context_files "$root" | (cd "$root" && xargs -r -d '\n' sha256sum)
	} | sha256sum | cut -d ' ' -f 1
	return 0
}

current_label() {
	docker image inspect --format "{{ index .Config.Labels \"$LABEL\" }}" "$1" 2>/dev/null || true
	return 0
}

build() {
	local root=$1 image=$2 hash=$3
	local -a common=(--file "$root/docker/Dockerfile.quality" --tag "$image" --label "$LABEL=$hash")
	if [[ -n "${HCM_DOCKER_BUILD_FLAGS:-}" ]]; then
		local -a extra=()
		read -r -a extra <<<"${HCM_DOCKER_BUILD_FLAGS}"
		DOCKER_BUILDKIT=1 docker buildx build "${common[@]}" "${extra[@]}" "$root"
	elif docker buildx version >/dev/null 2>&1; then
		DOCKER_BUILDKIT=1 docker buildx build --builder default "${common[@]}" "$root"
	else
		docker build "${common[@]}" "$root"
	fi
	return 0
}

main() {
	local root image hash
	root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
	image="${HCM_IMAGE:-hcm-quality:local}"
	hash="$(inputs_hash "$root")"
	if [[ -z "${HCM_DOCKER_BUILD_FLAGS:-}" && "$(current_label "$image")" == "$hash" ]]; then
		echo "[image] $image is current (inputs $hash): not built again"
		return 0
	fi
	build "$root" "$image" "$hash"
	return 0
}

main "$@"
