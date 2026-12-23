-- name: InsertMany :many
insert into author (author, name)
select
	unnest(@authors::uuid[]),
	unnest(@names::text[])
returning *;

-- name: SelectOne :one
select *
from author
where author = @author;

-- name: SelectByName :many
-- Finds authors by their exact names.
--
-- A name nobody has is left out. */
select *
from author
where name = any(@names::text[]);

-- name: SelectBio :one
select bio
from author
where author = @author;

-- name: UpdateBio :execrows
update author set
	bio = sqlc.narg(bio),
	born = sqlc.narg(born)
where author = @author;

-- name: Delete :exec
delete from author;

-- name: SelectOnly :one
select *
from author;

-- name: Count :one
select count(*)
from author;

-- name: SelectCreatedBetween :many
select name
from author
where created_at > $1 and created_at < $2;
