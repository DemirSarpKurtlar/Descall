#!/usr/bin/env bash
# Promote a Descall Dev desktop release to production ("yayınla", docs/desktop/dev-channel.md).
#
#   desktop/tools/publish/promote.sh <version> [--no-electron] [--dry-run]
#
# Production gets exactly the build Descall Dev shipped: both workflows are dispatched on the
# desktop-dev-v<version> tag, so they build that commit.
#   1. tauri-release.yml channel=production -> desktop-v<version>, moves desktop-latest (Rust app,
#      download page, Descall-Setup.exe swap). Its preflight refuses another commit.
#   2. release.yml version=<version> -> v<version> (the Electron bridge: latest.yml for the
#      Electron updater, which then moves people to the Rust app). Skip with --no-electron.
# iOS TestFlight, Android and the web / backend are not part of the Dev channel: they keep
# their own flow (docs/RELEASE_WORKFLOW.md).
#
# Needs: gh (signed in, with workflow rights on the repo). DESCALL_REPO overrides the repo.
set -euo pipefail

repo="${DESCALL_REPO:-DemirSarpKurtlar/Descall}"
version=""
electron=1
dry=0
for arg in "$@"; do
  case "$arg" in
    --no-electron) electron=0 ;;
    --dry-run) dry=1 ;;
    -h|--help) sed -n '2,17p' "$0"; exit 0 ;;
    -*) echo "unknown option: $arg" >&2; exit 2 ;;
    *) [ -z "$version" ] || { echo "one version only" >&2; exit 2; }; version="$arg" ;;
  esac
done
version="${version#desktop-dev-v}"; version="${version#desktop-v}"; version="${version#v}"
if ! [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]]; then
  echo "usage: $0 <version like 4.6.0> [--no-electron] [--dry-run]" >&2
  exit 2
fi

dev_tag="desktop-dev-v$version"
run() {
  echo "+ $*"
  [ "$dry" = 1 ] || "$@"
}

# The Dev release must exist and be published (a draft or a missing tag = nothing to promote).
if ! gh api "repos/$repo/releases/tags/$dev_tag" --jq .tag_name >/dev/null 2>&1; then
  echo "error: $dev_tag is not a published release of $repo. Ship it to Descall Dev first:" >&2
  echo "  gh workflow run tauri-release.yml -R $repo --ref main -f channel=dev -f version=$version" >&2
  exit 1
fi
sha="$(gh api "repos/$repo/commits/$dev_tag" --jq .sha)"
echo "Descall Dev $version = $sha"

if gh api "repos/$repo/releases/tags/desktop-v$version" --jq .tag_name >/dev/null 2>&1; then
  echo "error: desktop-v$version already exists: this version is already in production." >&2
  exit 1
fi

run gh workflow run tauri-release.yml -R "$repo" --ref "$dev_tag" -f channel=production -f "version=$version"
if [ "$electron" = 1 ]; then
  if gh api "repos/$repo/releases/tags/v$version" --jq .tag_name >/dev/null 2>&1; then
    echo "note: v$version already exists; release.yml is not dispatched (it refuses to overwrite)."
  else
    run gh workflow run release.yml -R "$repo" --ref "$dev_tag" -f "version=$version"
  fi
fi
echo "Dispatched. Follow: gh run list -R $repo --workflow tauri-release.yml --limit 3"
