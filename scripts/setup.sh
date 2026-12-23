#!/usr/bin/env bash
# setup.sh installs the npm packages, and the pinned sqlc unless it is there already. The databases need Docker, or
# a DATABASE_URL and a MYSQL_URL of your own.
#
#   bash scripts/setup.sh
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
source "$root/scripts/versions.sh"

npm --prefix "$root" ci
if ! has_sqlc; then
	if [[ $(uname -sm) != "Linux x86_64" ]]; then
		echo "setup.sh only knows Linux x86_64; install sqlc $SQLC_VERSION yourself" >&2
		exit 1
	fi
	archive=$(mktemp)
	curl -fsSL -o "$archive" "https://github.com/sqlc-dev/sqlc/releases/download/v$SQLC_VERSION/sqlc_${SQLC_VERSION}_linux_amd64.tar.gz"
	echo "$SQLC_SHA256  $archive" | sha256sum -c --quiet
	mkdir -p "$root/node_modules/.tools"
	tar xzf "$archive" -C "$root/node_modules/.tools"
fi
has_sqlc
