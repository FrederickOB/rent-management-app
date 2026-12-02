#!/usr/bin/env bash
# The end-to-end suites and Lighthouse against the container images (M12 plan, section 1 item 1 and
# section 6), as CI's e2e job runs them:
#
#   scripts/e2e-images.sh [run]           up, every suite, down; exits non-zero if any suite failed
#   scripts/e2e-images.sh up              a fresh database, the images built and started, the tenant
#                                         web build served
#   scripts/e2e-images.sh test [suite..]  suites against the running stack: web, links, tenant,
#                                         lighthouse (all four when none is named)
#   scripts/e2e-images.sh down            stops what `up` started (logs kept) and drops the database
#   scripts/e2e-images.sh env             the exports to run one spec by hand
#
# It needs the services of docker-compose.yml (PostgreSQL and SeaweedFS) and starts them if they are
# not running, without recreating them. The rest runs in a Compose project of its own
# (docker-compose.images.yml): the four app images, a fake provider server and a Mailpit. The images
# migrate and seed the database themselves, as the deploy pipeline's one-off tasks do, so no .env
# file is read anywhere.
#
# The database is rent_m12_images (E2E_IMAGES_DB may name another rent_m12_images_<suffix>). The
# script refuses any other name and any URL that does not name it: it never touches `rent`.
#
# Ports: api 4700, web 4701, links 4702, fake providers 4710, Mailpit 8725 (SMTP 1725), tenant web
# build 4091. It refuses to start while anything else listens on them. Lighthouse writes its results
# to apps/links/lighthouse/.results, so it must not run alongside another Lighthouse run.
#
# Settings: E2E_IMAGES_STATE (logs, the tenant web build and Playwright's results; default a folder
# in $RUNNER_TEMP or $TMPDIR), E2E_IMAGES_REPORTS (Playwright's JSON reports; default
# $E2E_IMAGES_STATE/reports), E2E_IMAGES_KEEP=1 (`run` leaves the stack up), E2E_IMAGES_BUILD=0 (use
# the rent/*:e2e images already built instead of building them).
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO"

DB="${E2E_IMAGES_DB:-rent_m12_images}"
STATE="${E2E_IMAGES_STATE:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/rent-e2e-images}"
STATE="${STATE%/}"
REPORTS="${E2E_IMAGES_REPORTS:-$STATE/reports}"
IMAGES=(docker compose -f docker-compose.images.yml)
SERVICES=(docker compose -f docker-compose.yml)

# The addresses docker-compose.images.yml publishes, as the browser and the specs reach them.
API_URL=http://localhost:4700
WEB_URL=http://localhost:4701
LINKS_URL=http://localhost:4702
FAKE_URL=http://localhost:4710
MAIL_URL=http://localhost:8725
TENANT_PORT=4091
TENANT_URL="http://localhost:$TENANT_PORT"
PORTS=(4700 4701 4702 4710 8725 1725 "$TENANT_PORT")

refuse() {
  echo "e2e-images: refusing: $*" >&2
  exit 3
}
log() { echo "e2e-images: $*"; }

# Never the development database: only rent_m12_images or rent_m12_images_<suffix>.
case "$DB" in
  rent_m12_images | rent_m12_images_*) ;;
  *) refuse "E2E_IMAGES_DB must be rent_m12_images or rent_m12_images_<suffix>, not '$DB'" ;;
esac
[[ "$DB" =~ ^[a-z0-9_]{1,63}$ ]] || refuse "E2E_IMAGES_DB may hold only a-z, 0-9 and _"

# The roles packages/db/sql/bootstrap.sql creates, with their published development passwords, on
# docker-compose.yml's `postgres`, which the images reach on that project's network.
export E2E_IMAGES_DATABASE_URL="postgres://rent_app:rent_app_dev@postgres:5432/$DB"
export E2E_IMAGES_DATABASE_OWNER_URL="postgres://rent_owner:rent_owner_dev@postgres:5432/$DB"
for url in "$E2E_IMAGES_DATABASE_URL" "$E2E_IMAGES_DATABASE_OWNER_URL"; do
  case "$url" in
    */"$DB") ;;
    *) refuse "a database URL does not name $DB" ;;
  esac
done

psql_admin() {
  "${SERVICES[@]}" exec -T postgres psql --username=postgres --dbname=postgres -v ON_ERROR_STOP=1 -q "$@"
}

ports_free() {
  local busy port args=()
  for port in "${PORTS[@]}"; do args+=("-iTCP:$port"); done
  busy=$(lsof -nP "${args[@]}" -sTCP:LISTEN 2>/dev/null | awk 'NR>1{print $1" "$2" "$9}' | sort -u || true)
  if [ -n "$busy" ]; then
    echo "e2e-images: refusing: ports ${PORTS[*]} must be free; in use:" >&2
    echo "$busy" >&2
    exit 4
  fi
}

create_database() {
  psql_admin -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)"
  psql_admin -c "CREATE DATABASE $DB OWNER rent_owner"
  psql_admin -c "REVOKE ALL ON DATABASE $DB FROM PUBLIC" -c "GRANT CONNECT ON DATABASE $DB TO rent_app"
}

stop_tenant_web() {
  if [ -f "$STATE/tenant-web.pid" ]; then
    kill "$(cat "$STATE/tenant-web.pid")" 2>/dev/null || true
    rm -f "$STATE/tenant-web.pid"
  fi
}

up() {
  mkdir -p "$STATE"
  stop_tenant_web
  "${IMAGES[@]}" down --remove-orphans >/dev/null 2>&1 || true
  ports_free
  log "services of docker-compose.yml (PostgreSQL, SeaweedFS)"
  "${SERVICES[@]}" up -d --wait --no-recreate postgres seaweedfs >"$STATE/services.log" 2>&1
  if [ "${E2E_IMAGES_BUILD:-1}" = 0 ]; then
    log "using the images already built (E2E_IMAGES_BUILD=0)"
  else
    log "building the images (log: $STATE/build.log)"
    "${IMAGES[@]}" build >"$STATE/build.log" 2>&1
  fi
  log "fresh database $DB"
  create_database
  # Migrations as the deploy pipeline runs them: a one-off task with the api image and the owner role.
  log "migrations, from the api image"
  "${IMAGES[@]}" run --rm --no-deps -e DATABASE_OWNER_URL="$E2E_IMAGES_DATABASE_OWNER_URL" api \
    sh -c 'cd /app/packages/db && /app/apps/api/node_modules/.bin/tsx src/cli/migrate.ts &&
      cd /app/packages/server && /app/apps/api/node_modules/.bin/tsx scripts/jobs-migrate.ts' \
    >"$STATE/migrate.log" 2>&1
  # The Accra demo seed from the worker image, which carries Chromium for the notices' PDFs. It
  # takes its payments through this project's fake provider, which keeps them in memory, so the
  # fake keeps running from here on.
  log "demo seed, from the worker image"
  "${IMAGES[@]}" run --rm -e DATABASE_OWNER_URL="$E2E_IMAGES_DATABASE_OWNER_URL" worker \
    sh -c 'cd /app/packages/server && /app/apps/worker/node_modules/.bin/tsx --tsconfig tsconfig.runtime.json scripts/seed.ts' \
    >"$STATE/seed.log" 2>&1
  tail -3 "$STATE/seed.log"
  log "starting api, worker, web and links"
  "${IMAGES[@]}" up -d --wait --wait-timeout 300 api worker web links >"$STATE/up.log" 2>&1 ||
    {
      cat "$STATE/up.log" >&2
      exit 1
    }
  # The tenant app's web export (its `build` script, into a folder of this run's own, so a build
  # another stack serves is left alone), pointed at this API.
  log "tenant web build (log: $STATE/tenant-build.log)"
  rm -rf "$STATE/tenant-web"
  (
    cd apps/tenant
    EXPO_PUBLIC_API_URL="$API_URL" EXPO_UNSTABLE_METRO_OPTIMIZE_GRAPH=1 EXPO_UNSTABLE_TREE_SHAKING=1 \
      pnpm exec expo export --platform web --output-dir "$STATE/tenant-web"
  ) >"$STATE/tenant-build.log" 2>&1
  grep -rqF "$API_URL" "$STATE/tenant-web/_expo" || refuse "the tenant web build does not name $API_URL"
  nohup node scripts/serve-spa.mjs "$STATE/tenant-web" "$TENANT_PORT" >"$STATE/tenant-web.log" 2>&1 &
  echo $! >"$STATE/tenant-web.pid"
  for url in "$API_URL/health/ready" "$WEB_URL/health" "$LINKS_URL/health" "$TENANT_URL"; do
    for _ in $(seq 1 120); do
      curl -fsS -o /dev/null "$url" && break
      sleep 1
    done
    curl -fsS -o /dev/null "$url" || refuse "$url did not answer; logs in $STATE"
  done
  log "stack up on $DB; logs in $STATE"
}

suite_env() {
  export API_BASE_URL="$API_URL" WEB_ORIGIN="$WEB_URL" LINKS_ORIGIN="$LINKS_URL" LINKS_BASE_URL="$LINKS_URL"
  export TENANT_WEB_ORIGIN="$TENANT_URL" FAKE_PROVIDERS_URL="$FAKE_URL" MAILPIT_URL="$MAIL_URL"
  export PLAYWRIGHT_HTML_OPEN=never
}

# One suite, with its results, HTML report and JSON report in folders of this run's own, so a run of
# the same suite elsewhere (the shared stack's) never shares or clears them.
run_suite() {
  local app=$1 config=()
  [ "$app" = links ] && config=(-c "$REPO/scripts/e2e-images/links.playwright.config.mjs")
  mkdir -p "$REPORTS"
  PLAYWRIGHT_JSON_OUTPUT_FILE="$REPORTS/e2e-$app.json" PLAYWRIGHT_HTML_OUTPUT_DIR="$STATE/html/$app" \
    pnpm --filter "@rent/$app" exec playwright test ${config[@]+"${config[@]}"} --output "$STATE/results/$app" \
    --reporter=list,html,json
}

test_suites() {
  local suites=("$@") status=0
  [ ${#suites[@]} -gt 0 ] || suites=(web links tenant lighthouse)
  suite_env
  for suite in "${suites[@]}"; do
    log "suite: $suite"
    case "$suite" in
      web | links | tenant) run_suite "$suite" || status=1 ;;
      lighthouse) pnpm test:lighthouse || status=1 ;;
      *) refuse "unknown suite '$suite' (web, links, tenant, lighthouse)" ;;
    esac
  done
  return "$status"
}

down() {
  stop_tenant_web
  mkdir -p "$STATE/logs"
  for service in api worker web links fake mail; do
    "${IMAGES[@]}" logs --no-color "$service" >"$STATE/logs/$service.log" 2>&1 || true
  done
  "${IMAGES[@]}" down --remove-orphans >/dev/null 2>&1 || true
  psql_admin -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)" || true
  log "stack down; $DB dropped; logs in $STATE/logs"
}

case "${1:-run}" in
  run)
    shift || true
    up
    status=0
    test_suites "$@" || status=$?
    [ "${E2E_IMAGES_KEEP:-}" = 1 ] || down
    exit "$status"
    ;;
  up) up ;;
  test)
    shift
    test_suites "$@"
    ;;
  down) down ;;
  env)
    echo "export API_BASE_URL='$API_URL' WEB_ORIGIN='$WEB_URL' LINKS_ORIGIN='$LINKS_URL' LINKS_BASE_URL='$LINKS_URL' TENANT_WEB_ORIGIN='$TENANT_URL' FAKE_PROVIDERS_URL='$FAKE_URL' MAILPIT_URL='$MAIL_URL'"
    echo "# links: pnpm --filter @rent/links exec playwright test -c '$REPO/scripts/e2e-images/links.playwright.config.mjs'"
    ;;
  *)
    echo "usage: $0 [run|up|test [web|links|tenant|lighthouse ...]|down|env]" >&2
    exit 2
    ;;
esac
