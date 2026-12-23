-- name: InsertBook :one
insert into book (
	book, author, title, genre, second_genre, class, "default", pages, shelf, sold, price, rating, weight, cover,
	image_url, tags, scores, meta, notes, links, opens, printed_at, loan, published_at
) values (
	@book, @author, @title, @genre, sqlc.narg(second_genre), @class, @default_, @pages, sqlc.narg(shelf), @sold, @price,
	sqlc.narg(rating), sqlc.narg(weight), sqlc.narg(cover), sqlc.narg(image_url), @tags, sqlc.narg(scores), @meta,
	sqlc.narg(notes), @links, sqlc.narg(opens), sqlc.narg(printed_at), sqlc.narg(loan), sqlc.narg(published_at)
)
returning *;

-- name: SelectByGenre :many
select title, genre
from book
where genre = any(@genres::genre[]);

-- name: SelectWithAuthor :many
select sqlc.embed(book), author.name, sqlc.embed(author)
from book
join author on author.author = book.author;

-- name: SelectAuthorsBooks :many
-- Two columns are called author, and a book may be missing.
select author.author, book.author, book.title, book.meta, book.tags
from author
left join book on book.author = author.author;

-- name: SelectOdd :one
select '`${1}\' as "a `b`", 'x' as class, 1::integer as "1st";

-- name: SelectSwapped :many
-- Each column is named after the other.
select title as class, class as title
from book;
