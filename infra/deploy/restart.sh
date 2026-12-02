#!/usr/bin/env bash
# Rolling restart of chosen services, with no build, push or migration (deploy.yml `restart`).
# A rotated secret reaches a task only when it starts (docs/runbooks/secrets-and-keys.md). Each
# service starts new tasks with the same task definition, and ECS stops the old ones once the new
# ones are healthy. Success means each new deployment COMPLETED: a circuit-breaker rollback also
# ends "stable", on the old tasks, and is reported as the failure it is (review S8).
#
#   CLUSTER=rent-staging bash infra/deploy/restart.sh api,worker   # or all
set -euo pipefail
: "${CLUSTER:?}"
choice="${1:?usage: $0 <api,worker|web,links|all>}"

case "$choice" in
  all) services=(api worker web links) ;;
  *) IFS=',' read -r -a services <<< "$choice" ;;
esac
for service in "${services[@]}"; do
  case "$service" in
    api | worker | web | links) ;;
    *)
      echo "::error::$service cannot be restarted here (api, worker, web or links)"
      exit 2
      ;;
  esac
done

declare -A deployment
for service in "${services[@]}"; do
  deployment[$service]="$(aws ecs update-service --cluster "$CLUSTER" --service "$service" \
    --force-new-deployment \
    --query "service.deployments[?status=='PRIMARY'] | [0].id" --output text)"
  echo "$service: deployment ${deployment[$service]}"
done

# `aws ecs wait services-stable` gives up after 10 minutes; a slow roll waits again.
stable=false
for attempt in 1 2 3; do
  if aws ecs wait services-stable --cluster "$CLUSTER" --services "${services[@]}"; then
    stable=true
    break
  fi
  echo "Still rolling after attempt $attempt"
done
[ "$stable" = true ] || {
  echo "::error::${services[*]} did not become stable within 30 minutes"
  exit 1
}

failed=0
for service in "${services[@]}"; do
  id="${deployment[$service]}"
  state="$(aws ecs describe-services --cluster "$CLUSTER" --services "$service" \
    --query "services[0].deployments[?id=='$id'] | [0].rolloutState" --output text)"
  if [ "$state" = COMPLETED ]; then
    echo "$service: restarted ($id completed)"
  else
    echo "::error::$service: the restart did not complete (${state:-gone}); ECS rolled it back"
    failed=1
  fi
done
exit "$failed"
