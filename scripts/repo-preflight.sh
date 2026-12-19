#!/usr/bin/env bash
# Gate 1 from the release-hardening kit: ignored sources + fresh-clone build.
# Usage: bash scripts/repo-preflight.sh <repo> [--ignored-only]
# Env: INSTALL (npm ci), CHECK (npm run check), BUILD (npm run build), RUNTIME_PREFIX.
# The full check clones the exact committed HEAD; uncommitted changes are not included.
set -uo pipefail

REPO=$(realpath "${1:?usage: bash scripts/repo-preflight.sh <repo> [--ignored-only]}")
cd "$REPO" || exit 1
if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "PREFLIGHT: FAIL: $REPO is not a Git working tree" >&2
  exit 1
fi
REF=$(git rev-parse HEAD) || exit 1
fail=0

echo "== Source files ignored by .gitignore (must be empty)"
ignored=$(git ls-files --others --ignored --exclude-standard \
  -- 'src/**' 'scripts/**' 'tests/**' 'content/**' 'public/**' 'docs/**' \
  'lib/**' 'app/**' 'server/**' 'packages/**' 'cmd/**' 'internal/**' 2>/dev/null \
  | grep -vE '(^|/)(node_modules|dist|build|coverage|\.cache|__pycache__)/' || true)
if [ -n "$ignored" ]; then
  echo "$ignored" | sed 's/^/  IGNORED: /'
  while IFS= read -r file; do
    git check-ignore -v "$file" | sed 's/^/  RULE: /'
  done <<< "$ignored"
  fail=1
else
  echo "  OK"
fi
if [ "${2:-}" = "--ignored-only" ]; then
  exit "$fail"
fi

echo "== Fresh clone of committed HEAD $REF"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
if ! git clone -q --no-hardlinks "$REPO" "$tmp/clone"; then
  echo "PREFLIGHT: FAIL: git clone" >&2
  exit 1
fi
cd "$tmp/clone" || exit 1
if ! git checkout -q "$REF"; then
  echo "PREFLIGHT: FAIL: cannot check out $REF in the fresh clone" >&2
  exit 1
fi
for step in "${INSTALL:-npm ci}" "${CHECK:-npm run check}" "${BUILD:-npm run build}"; do
  echo "-- $step"
  if ! bash -c "${RUNTIME_PREFIX:-} $step" > "$tmp/step.log" 2>&1; then
    tail -25 "$tmp/step.log"
    echo "  FAIL: $step"
    fail=1
    break
  fi
  tail -3 "$tmp/step.log" | sed 's/^/  /'
done
if [ "$fail" -eq 0 ]; then
  echo "PREFLIGHT: OK"
else
  echo "PREFLIGHT: FAIL"
fi
exit "$fail"
