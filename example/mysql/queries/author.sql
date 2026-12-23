-- name: Insert :execlastid
insert into author (name, bio, born)
values (sqlc.arg(name), sqlc.narg(bio), sqlc.narg(born));

-- name: InsertWithID :execlastid
insert into author (author, name)
values (?, ?);

-- name: SelectOne :one
select *
from author
where author = ?;

-- name: SelectOnly :one
select *
from author;

-- name: SelectByNames :many
-- None of these is a parameter: ? '?'
select name, 'it\'s ?' as `mark?` /* ? */
from author -- ?
where name in (sqlc.slice(names)) and name <> sqlc.arg(other) # ?
order by name;

-- name: SelectExceptNames :many
select name
from author
where name not in (sqlc.slice(names))
order by name;

-- name: SelectNamedOrWritten :many
-- One parameter in two places, around another.
select name
from author
where name = sqlc.arg(text) or name = sqlc.arg(other) or bio = sqlc.arg(text)
order by name;

-- name: SelectBetween :many
select name
from author
where name between sqlc.arg(low) and sqlc.arg(high)
order by name
limit ? offset ?;

-- name: UpdateBio :execrows
update author set bio = sqlc.narg(bio)
where author = ?;

-- name: Delete :exec
delete from author;

-- name: Count :one
select count(*)
from author;
