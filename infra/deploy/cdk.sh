#!/usr/bin/env bash
# Deploys the named stacks of one environment, and only those (.github/workflows/deploy.yml).
#
#   RENT_ENV=staging TAG=<commit> bash infra/deploy/cdk.sh Rent-Staging-Cluster
#
# requireRealValues makes synth refuse while infra/config still holds an M12b placeholder.
set -euo pipefail
: "${RENT_ENV:?}" "${TAG:?}"
[ $# -gt 0 ] || { echo "usage: $0 <stack>..." >&2; exit 2; }
cd "$(dirname "$0")/.."
node_modules/.bin/cdk deploy --exclusively --require-approval never --progress events \
  -c environment="$RENT_ENV" -c imageTag="$TAG" -c requireRealValues=true "$@"
