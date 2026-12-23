-- name: Insert :one
insert into author (author, name, bio, born)
values (@author, @name, sqlc.narg(bio), sqlc.narg(born))
returning *;

-- name: SelectOne :one
select *
from author
where author = @author;

-- name: SelectOnly :one
select *
from author;

-- name: SelectByNames :many
-- Neither a ? here nor the one below is a parameter.
select author, name, '?' as "mark?"
from author
where name in (sqlc.slice(names)) and name <> @except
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
where name = @text or name = @other or bio = @text
order by name;

-- name: SelectBetween :many
select name
from author
where name > ? and name < ?
order by name;

-- name: UpdateBio :execrows
update author set bio = sqlc.narg(bio)
where author = @author;

-- name: Rename :execrows
-- Rows that come back are only counted.
update author set name = @name
where author = @author
returning author;

-- name: Delete :exec
delete from author;

-- name: Count :one
select count(*)
from author;

-- name: SelectLongestBio :one
select cast(max(length(bio)) as integer)
from author;
