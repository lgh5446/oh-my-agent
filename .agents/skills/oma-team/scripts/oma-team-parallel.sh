#!/usr/bin/env bash
set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

jobs_file="${1:?jobs file path}"
workspace="${PWD}"

shopt -s extglob

trim() {
  local value="$1"
  value="${value##+([[:space:]])}"
  value="${value%%+([[:space:]])}"
  printf '%s' "$value"
}

contains_status() {
  local file="$1"
  local line

  [[ -f "$file" ]] || return 1

  while IFS= read -r line || [[ -n "$line" ]]; do
    [[ "$line" == *"## Status:"* ]] && return 0
  done < "$file"

  return 1
}

vendors=()
roles=()
result_files=()

while IFS= read -r raw_line || [[ -n "$raw_line" ]]; do
  raw_line="${raw_line%$'\r'}"
  job_line="$(trim "$raw_line")"

  [[ -z "$job_line" ]] && continue
  [[ "${job_line:0:1}" == "#" ]] && continue

  vendor=
  role=
  result_file=
  task=
  IFS='|' read -r vendor role result_file task <<< "$job_line"

  vendor="$(trim "$vendor")"
  role="$(trim "$role")"
  result_file="$(trim "$result_file")"

  vendors+=("$vendor")
  roles+=("$role")
  result_files+=("$result_file")

  bash "$SCRIPT_DIR/oma-team-roundtrip.sh" "$vendor" "$role" "$workspace" par "$result_file" "$task" &
done < "$jobs_file"

wait

for index in "${!vendors[@]}"; do
  if contains_status "${result_files[$index]}"; then
    printf 'OK %s/%s\n' "${vendors[$index]}" "${roles[$index]}"
  else
    printf 'FAIL\n'
  fi
done
