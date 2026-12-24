#!/usr/bin/env bash
# build-and-test.sh builds the plugin, checks that the generated folders in example/ are what it writes, and runs every
# generated query against its database.
#
#   bash scripts/build-and-test.sh                  the checks
#   bash scripts/build-and-test.sh mutants [TEXT]   the same tests against each deliberate bug in scripts/mutants.txt,
#                                                    or only those described with TEXT
#
# SQLite runs in memory, and the others are throwaway containers. DATABASE_URL names a PostgreSQL to use instead, whose
# public and archive schemas are DROPPED, and MYSQL_URL a MySQL that has the tables of example/mysql/schema.sql, which are
# emptied.
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
source "$root/scripts/versions.sh"
if ! has_sqlc || [[ ! -d $root/node_modules/pg ]]; then
	echo "needs sqlc $SQLC_VERSION and the npm packages: bash scripts/setup.sh" >&2
	exit 1
fi

containers=()
trap '((${#containers[@]} == 0)) || docker stop -t 0 "${containers[@]}" >/dev/null' EXIT

start_postgres() {
	if [[ -n ${DATABASE_URL:-} ]]; then
		{
			echo "drop schema if exists public, archive cascade; create schema public;"
			cat "$root/example/postgres/schema.sql"
		} | psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1
		return
	fi
	local container
	container=$(docker run -d --rm -e POSTGRES_PASSWORD=postgres -p 127.0.0.1::5432 postgres:18-alpine)
	containers+=("$container")
	# The image starts a first server on its socket only, to initialise. Asking over TCP waits for the second.
	until docker exec "$container" pg_isready -q -h 127.0.0.1; do sleep 0.2; done
	docker exec -i "$container" psql -q -v ON_ERROR_STOP=1 -U postgres <"$root/example/postgres/schema.sql"
	DATABASE_URL="postgres://postgres:postgres@$(docker port "$container" 5432/tcp)/postgres"
	export DATABASE_URL
}

start_mysql() {
	if [[ -n ${MYSQL_URL:-} ]]; then return; fi
	local container
	container=$(docker run -d --rm -e MYSQL_ROOT_PASSWORD=root -e MYSQL_DATABASE=shop -p 127.0.0.1::3306 mysql:8.4)
	containers+=("$container")
	# This image also starts a first server without TCP.
	until docker exec -e MYSQL_PWD=root "$container" mysql -h 127.0.0.1 -e "select 1" >/dev/null 2>&1; do sleep 0.5; done
	docker exec -i -e MYSQL_PWD=root "$container" mysql --default-character-set=utf8mb4 shop <"$root/example/mysql/schema.sql"
	MYSQL_URL="mysql://root:root@$(docker port "$container" 3306/tcp)/shop"
	export MYSQL_URL
}

# Each runs in the checkout in a FOLDER.
build() (cd "$1" && npm run -s build)
run_tests() (cd "$1" && npx tsc && npx prettier --check . && node --test --test-reporter=spec --test-concurrency=1 --test-timeout=60000 'test/*.test.ts')

# Installs what npm would publish in an empty project, and generates there without and with Prettier.
test_package() {
	local project tarball
	project=$(mktemp -d)
	tarball=$(cd "$root" && npm pack --silent --pack-destination "$project")
	mkdir "$project/queries"
	echo "create table author (author bigint primary key);" >"$project/schema.sql"
	printf '%s\n' "-- name: SelectAll :many" "select * from author;" >"$project/queries/author.sql"
	echo '{ "private": true, "scripts": { "generate": "sqlc generate", "diff": "sqlc diff" } }' >"$project/package.json"
	cat >"$project/sqlc.yaml" <<-'YAML'
		version: '2'
		plugins: [{ name: ts, process: { cmd: sqlc-gen-ts }, env: [PATH] }]
		sql:
		  - engine: postgresql
		    schema: schema.sql
		    queries: queries
		    codegen: [{ plugin: ts, out: db, options: { prettier: false } }]
	YAML
	(
		cd "$project"
		npm install --silent --no-audit --no-fund -D "./$tarball"
		[[ ! -d node_modules/prettier ]]
		npm run -s generate
		grep -q "export async function selectAll" db/author.sql.ts
		npm install --silent --no-audit --no-fund -D prettier@3
		sed -i 's/prettier: false/prettier: true/' sqlc.yaml
		npm run -s generate
		npx prettier --check db
		npm run -s diff
	)
}

case ${1:-all} in
all)
	build "$root"
	(cd "$root/example" && sqlc diff)
	(cd "$root" && npx eslint .)
	test_package
	start_postgres
	start_mysql
	run_tests "$root"
	;;
mutants)
	start_postgres
	start_mysql
	copy=$(mktemp -d)
	missed=0
	total=0
	# One copy of the working tree. Copying it again undoes a bug and what the bug generated.
	reset_copy() { git -C "$root" ls-files -z --cached --others --exclude-standard | (cd "$root" && xargs -0 cp --parents -t "$copy"); }
	reset_copy
	ln -s "$root/node_modules" "$copy/node_modules"
	# Without a bug the copy has to pass, or every bug below would look caught.
	if ! { build "$copy" && (cd "$copy/example" && sqlc generate) && run_tests "$copy"; } >"$copy/none.log" 2>&1; then
		echo "the tests fail before any bug is added" >&2
		cat "$copy/none.log" >&2
		exit 1
	fi
	while IFS=$'\t' read -r file from to why; do
		[[ -z $file || $file == \#* || $why != *"${2:-}"* ]] && continue
		total=$((total + 1))
		# Two tabs in a row would read as one, so no text needs a sign of its own.
		[[ $to == ∅ ]] && to=
		text=$(<"$root/$file")
		if [[ $text != *"$from"* ]]; then
			echo "STALE   $why: \`$from\` is not in $file" >&2
			exit 1
		fi
		printf '%s\n' "${text/"$from"/"$to"}" >"$copy/$file"
		if ! build "$copy" >"$copy/$total.log" 2>&1; then
			echo "BROKEN  $why: the plugin no longer compiles" >&2
			cat "$copy/$total.log" >&2
			exit 1
		fi
		# The generated text changing isn't counted: only failing to generate, compile or pass shows the bug matters.
		if (cd "$copy/example" && sqlc generate) >>"$copy/$total.log" 2>&1 && run_tests "$copy" >>"$copy/$total.log" 2>&1; then
			echo "MISSED  $why"
			missed=$((missed + 1))
		else
			echo "caught  $why"
		fi
		reset_copy
	done <"$root/scripts/mutants.txt"
	# If the runs broke a database, every bug after that looked caught.
	if ! { build "$copy" && (cd "$copy/example" && sqlc generate) && run_tests "$copy"; } >"$copy/none.log" 2>&1; then
		echo "the tests fail without a bug too, so the results mean nothing" >&2
		cat "$copy/none.log" >&2
		exit 1
	fi
	echo "$((total - missed)) of $total caught; logs in $copy"
	[[ $total != 0 && $missed == 0 ]]
	;;
*)
	echo "usage: build-and-test.sh [mutants [TEXT]]" >&2
	exit 2
	;;
esac
