#!/usr/bin/env bash
# Pushes the release's images to this environment's ECR, tagged by commit, and mirrors the
# third-party images (clamd; Mailpit in staging) pinned by digest (review S7), scanned first like
# our own (scripts/scan-images.sh). Tags are immutable in ECR, so an image already there is left
# alone. Writes `repository digest` lines, sorted, to the digests file: production compares its
# own with staging's, so it runs exactly the bytes staging ran (review S5).
#
#   bash infra/deploy/push-images.sh images.tar.zst digests.txt
set -euo pipefail
: "${TAG:?}" "${ECR_REGISTRY:?}" "${AWS_REGION:?}" "${BUILT_IMAGES:?}" "${MIRRORED_IMAGES:?}"
archive="${1:?usage: $0 <images.tar.zst> <digests.txt>}"
digests="${2:?usage: $0 <images.tar.zst> <digests.txt>}"
mkdir -p "$(dirname "$digests")"
: > "$digests.unsorted"

zstd -d -c "$archive" | docker load
aws ecr get-login-password --region "$AWS_REGION" |
  docker login --username AWS --password-stdin "$ECR_REGISTRY"

digest_of() { # repository tag
  aws ecr describe-images --repository-name "$1" --image-ids "imageTag=$2" \
    --query 'imageDetails[0].imageDigest' --output text 2> /dev/null
}

for pair in $BUILT_IMAGES; do
  image="${pair%%=*}"
  repository="${pair#*=}"
  if digest_of "$repository" "$TAG" > /dev/null; then
    echo "$repository:$TAG is already in ECR"
  else
    docker tag "rent/$image:$TAG" "$ECR_REGISTRY/$repository:$TAG"
    docker push "$ECR_REGISTRY/$repository:$TAG"
  fi
  echo "$repository $(digest_of "$repository" "$TAG")" >> "$digests.unsorted"
done

for pair in $MIRRORED_IMAGES; do
  upstream="${pair%%=*}" # image:tag@sha256:...
  repository="${pair#*=}"
  tag="${upstream%%@*}"
  tag="${tag##*:}"
  if digest_of "$repository" "$tag" > /dev/null; then
    echo "$repository:$tag is already in ECR"
  else
    docker pull --platform linux/arm64 "$upstream"
    bash scripts/scan-images.sh "$upstream"
    docker tag "$upstream" "$ECR_REGISTRY/$repository:$tag"
    docker push "$ECR_REGISTRY/$repository:$tag"
  fi
  echo "$repository $(digest_of "$repository" "$tag")" >> "$digests.unsorted"
done

sort "$digests.unsorted" > "$digests"
rm -f "$digests.unsorted"
cat "$digests"
