#!/usr/bin/env bash
# Uploads this environment's tenant web build, made by the build job with no credentials and the
# environment's API address fixed in it (M12 plan 4.3; review S3), and invalidates CloudFront.
# Hashed files are cached for a year; everything else is checked on every visit, as
# scripts/serve-spa.mjs serves it in CI.
#
#   bash infra/deploy/tenant-web.sh <build directory>
set -euo pipefail
: "${TENANT_BUCKET:?}" "${STACK_EDGE:?}"
build="${1:?usage: $0 <build directory>}"
[ -f "$build/index.html" ] || { echo "::error::no $build/index.html"; exit 1; }

for hashed in _expo/static assets; do
  if [ -d "$build/$hashed" ]; then
    aws s3 sync "$build/$hashed" "s3://$TENANT_BUCKET/$hashed" --region us-east-1 \
      --cache-control 'public, max-age=31536000, immutable'
  fi
done
aws s3 sync "$build" "s3://$TENANT_BUCKET" --region us-east-1 --delete \
  --exclude '_expo/static/*' --exclude 'assets/*' --cache-control 'no-cache'

distribution="$(aws cloudformation describe-stacks --region us-east-1 --stack-name "$STACK_EDGE" \
  --query "Stacks[0].Outputs[?OutputKey=='TenantDistributionId'].OutputValue" --output text)"
aws cloudfront create-invalidation --distribution-id "$distribution" --paths '/*' \
  --query 'Invalidation.Id' --output text
