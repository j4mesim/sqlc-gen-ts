-- name: InsertBook :one
insert into book (
	book, author, title, pages, shelf, sold, lent, in_print, signed, rating, price,
	cover, meta, notes, added_at
) values (
	@book, @author, @title, @pages, @shelf, @sold, @lent, @in_print, @signed, @rating, @price,
	@cover, @meta, @notes, @added_at
)
returning *;

-- name: SelectWithAuthor :many
select sqlc.embed(book), sqlc.embed(author), author.name
from book
join author on author.author = book.author
order by book.book;

-- name: SelectBySold :many
select title
from book
where sold in (sqlc.slice(sold)) and in_print = @in_print
order by title;
