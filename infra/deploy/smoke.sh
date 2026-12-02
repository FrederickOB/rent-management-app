#!/usr/bin/env bash
# Smoke checks after a release (M12 plan 4.7): every health route through CloudFront, the links
# pages and the tenant site. Production stops there: no sign-in with real accounts. Each URL gets
# up to 5 minutes, while the last tasks of the old release drain.
set -euo pipefail
: "${API_HOST:?}" "${WEB_HOST:?}" "${LINKS_HOST:?}" "${TENANT_HOST:?}"

urls=(
  "https://$API_HOST/health/ready"
  "https://$API_HOST/health/worker"
  "https://$WEB_HOST/health"
  "https://$LINKS_HOST/health"
  "https://$TENANT_HOST/"
)
for url in "${urls[@]}"; do
  if ! timeout 300 bash -c "until curl -fsS -o /dev/null --max-time 10 '$url'; do sleep 10; done"; then
    echo "::error::$url did not answer 2xx within 5 minutes"
    exit 1
  fi
  echo "ok $url"
done
# A links page with a token nobody holds answers "not found", from the links server itself.
status="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "https://$LINKS_HOST/p/not-a-real-token")"
case "$status" in
  200 | 404) echo "ok links page ($status)" ;;
  *) echo "::error::links page answered $status"; exit 1 ;;
esac
