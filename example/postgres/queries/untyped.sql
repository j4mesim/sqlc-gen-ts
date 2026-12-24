-- name: SelectUntyped :one
-- sqlc can't tell the type of a record.
select row(name, 1) as pair
from author;
