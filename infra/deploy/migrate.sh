#!/usr/bin/env bash
# Runs the one-off tasks before the services roll (M12 plan 4.4 and 4.7), each to completion:
#   - on a new environment's first release only (no released tag recorded yet), the database
#     bootstrap (the roles and the database, with the master secret);
#   - then the migrations (the api image, the rent_owner secret only).
# The services roll only after both exit 0.
set -euo pipefail
: "${STACK_CLUSTER:?}" "${RENT_ENV:?}" "${RELEASED_TAG_PARAMETER:?}"

output() {
  aws cloudformation describe-stacks --stack-name "$STACK_CLUSTER" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text
}
cluster="$(output ClusterName)"
subnets="$(output TaskSubnets)"
security_group="$(output TaskSecurityGroup)"

run_task() { # process task-definition
  local process="$1" task id exit_code reason
  task="$(aws ecs run-task --cluster "$cluster" --task-definition "$2" \
    --launch-type FARGATE --count 1 --started-by "deploy-${GITHUB_RUN_ID:-manual}" \
    --network-configuration "awsvpcConfiguration={subnets=[$subnets],securityGroups=[$security_group],assignPublicIp=DISABLED}" \
    --query 'tasks[0].taskArn' --output text)"
  echo "$process task: $task"
  # `aws ecs wait tasks-stopped` gives up after 10 minutes; a long migration waits again. One
  # still running after 30 minutes is stopped, so the next deploy can never start a second
  # migration beside it.
  local stopped=false
  for _ in 1 2 3; do
    if aws ecs wait tasks-stopped --cluster "$cluster" --tasks "$task"; then
      stopped=true
      break
    fi
  done
  if [ "$stopped" != true ]; then
    aws ecs stop-task --cluster "$cluster" --task "$task" \
      --reason "deploy ${GITHUB_RUN_ID:-manual}: still running after 30 minutes" > /dev/null
    aws ecs wait tasks-stopped --cluster "$cluster" --tasks "$task" || true
    echo "::error::The $process task ran past 30 minutes and was stopped; the services were not rolled"
    exit 1
  fi
  read -r exit_code reason < <(aws ecs describe-tasks --cluster "$cluster" --tasks "$task" \
    --query 'tasks[0].[containers[0].exitCode, stoppedReason]' --output text)
  id="${task##*/}"
  echo "$process log:"
  aws logs get-log-events --log-group-name "/rent/$RENT_ENV/$process" \
    --log-stream-name "$process/$process/$id" --query 'events[].message' --output text || true
  if [ "$exit_code" != 0 ]; then
    echo "::error::The $process task exited with ${exit_code} (${reason}); the services were not rolled"
    exit 1
  fi
}

if ! aws ssm get-parameter --name "$RELEASED_TAG_PARAMETER" > /dev/null 2>&1; then
  echo "No release recorded for $RENT_ENV: bootstrapping the database first."
  run_task db-bootstrap "$(output BootstrapTaskDefinition)"
fi
run_task migration "$(output MigrationTaskDefinition)"
