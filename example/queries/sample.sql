-- name: InsertSample :one
insert into archive.sample (sample, flags, numbers, ratios, blobs, genres, moments, documents, ids)
values (@sample, @flags, @numbers, @ratios, @blobs, @genres, @moments, @documents, sqlc.narg(ids))
returning *;

-- name: InsertDate :one
insert into date (date, "odd name", seen_at) values (@date, sqlc.narg('odd name'), @seen_at)
returning *;

-- name: SelectTexts :one
select @texts::text[] as texts;

-- name: SelectNullInArray :one
select array['a', null]::text[] as texts;

-- name: SelectNested :one
select '{{a,b},{c,d}}'::text[] as texts;

-- name: SelectBounds :one
select '[0:1]={a,b}'::text[] as texts;

-- name: SelectMoment :one
select cast(@moment::text as timestamptz) as moment;

-- name: SelectNull :one
-- sqlc says this is never null.
select max(sample)::integer as sample
from archive.sample
where false;

-- name: SelectNumber :one
select @number::double precision as number;

-- name: SelectSameMoment :one
select @moment::timestamptz as moment;

-- name: SelectBlobs :one
select @blobs::bytea[] as blobs;

-- name: SelectNextNumber :one
-- sqlc says this is an integer, and it is a bigint.
select numbers[1] + 1 as next
from archive.sample;

-- name: SelectNoBoolean :one
-- sqlc says this is a boolean, and it is a text.
select nullif(name, '') as name
from author;
