-- name: InsertEvent :one
insert into event (event, at)
values (@event, @at)
returning *;
