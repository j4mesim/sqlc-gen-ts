-- name: InsertPlace :one
insert into place (place, at)
values (@place, @at)
returning *;
