#!/usr/bin/env bash
set -euo pipefail
artifact=$1
producer=$2
for ((i=0;i<200;i++)); do
  if gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/artifacts?per_page=100" --jq '.artifacts[].name' | grep -Fxq "$artifact"; then exit 0; fi
  result=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/jobs?per_page=100" --jq ".jobs[]|select(.name==\"$producer\")|.conclusion")
  case "$result" in failure|cancelled|skipped|timed_out) echo "$producer: $result"; exit 1;; esac
  sleep 45
done
echo "No $artifact"; exit 1
