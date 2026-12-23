# The tools this repo is built and tested with. Sourced by the other scripts.
SQLC_VERSION=1.31.1
SQLC_SHA256=497ae4fcdfa64c5b0c311ffe4c2bd991e43991e82e5367792ed78bc2dca27354

export PATH="$root/node_modules/.tools:$PATH"

has_sqlc() { [[ $(sqlc version 2>/dev/null) == "v$SQLC_VERSION" ]]; }
