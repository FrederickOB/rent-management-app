#!/usr/bin/env bash
# Scans container images for known vulnerabilities (M12 plan 4.3 and section 6), as CI's End-to-end
# job and the deploy workflow do: fails when any image has a high or critical finding that has a fix.
#
#   scripts/scan-images.sh rent/api:ci rent/worker:ci rent/web:ci rent/links:ci
#
# The scanner is Trivy, run from its own container image pinned by digest, never through
# aquasecurity/trivy-action or setup-trivy, and never from a tag: in March 2026 attackers published a
# malicious Trivy release and Docker Hub images, and rewrote both actions' tags (GHSA-69fq-xp46-6x23).
# Images referenced by digest were not affected. The digest below is ghcr.io's index for v0.76.1
# (an immutable GitHub release of 2026-10-21), whose cosign signature was verified against
# aquasecurity/trivy's release workflow before it was pinned:
#
#   cosign verify ghcr.io/aquasecurity/trivy@sha256:790fd66d... \
#     --certificate-identity-regexp '^https://github\.com/aquasecurity/trivy/\.github/workflows/' \
#     --certificate-oidc-issuer https://token.actions.githubusercontent.com
#
# A new version is pinned the same way: an immutable release at least two weeks old, its signature
# verified, its digest here. The scanner gets each image as a saved archive, read-only; it never gets
# the Docker socket, and no secret is passed to it.
set -euo pipefail

TRIVY_IMAGE='ghcr.io/aquasecurity/trivy:0.76.1@sha256:790fd66d1697395d8693d1acaa1ea702406a20f109b6fc7bac8db623eca6c06c'

[ $# -gt 0 ] || {
  echo "usage: $0 <image>..." >&2
  exit 2
}

# The approved, dated exceptions: .trivyignore.yaml at the repository root.
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
work="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/rent-scan.XXXXXX")"
trap 'rm -rf "$work"' EXIT
# The vulnerability database, downloaded once and shared by the scans of this run.
cache=rent-trivy-cache

status=0
for image in "$@"; do
  name="$(printf '%s' "$image" | tr -c 'A-Za-z0-9._-' '_')"
  docker save "$image" -o "$work/$name.tar"
  echo "== $image"
  docker run --rm \
    -v "$work:/scan:ro" \
    -v "$repo/.trivyignore.yaml:/rent/.trivyignore.yaml:ro" \
    -v "$cache:/root/.cache/trivy" \
    "$TRIVY_IMAGE" image \
    --input "/scan/$name.tar" \
    --ignorefile /rent/.trivyignore.yaml \
    --scanners vuln \
    --severity HIGH,CRITICAL \
    --ignore-unfixed \
    --exit-code 1 \
    --timeout 30m \
    --skip-version-check \
    --no-progress \
    --format table || status=1
  rm -f "$work/$name.tar"
done
exit "$status"
