-- name: InsertBook :execlastid
insert into book (
	author, title, size, second_size, labels, in_print, signed, tiny, shelf, medium, pages, sold, price,
	rating, weight, made, cover, digest, flags, meta, notes, added_at, published_at, opens
) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);

-- name: SelectWithAuthor :many
select sqlc.embed(book), sqlc.embed(author), author.name
from book
join author on author.author = book.author
order by book.book;

-- name: Sell :execrows
update book set sold = sold + sqlc.arg(number)
where sold = sqlc.arg(sold);

-- name: SelectBySize :many
select title, size
from book
where size in (sqlc.slice(sizes)) and in_print = ?
order by title;

-- name: SelectTotals :one
-- MySQL gives the text of some of these numbers.
select
	cast(sum(pages) as signed) as pages,
	cast(avg(pages) as double) as average,
	cast(sum(sold) as decimal(30)) as sold,
	pages > 1 as many,
	pages + 1 as more
from book
group by book.pages;

-- name: SelectUntyped :one
-- sqlc can't tell the type of a sum.
select sum(pages) as pages, sum(shelf) as shelf
from book;
