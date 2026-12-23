create type genre as enum ('fiction', 'non-fiction', 'it''s "odd"');

comment on type genre is 'Where a book is shelved.';

create table author (
	author uuid primary key,
	name text not null unique,
	bio text,
	born date,
	created_at timestamptz not null default now()
);

comment on table author is 'Someone who writes books.';
comment on column author.bio is 'Ends a comment: */';

-- Every kind of column, and columns named after TypeScript keywords.
create table book (
	book uuid primary key,
	author uuid not null references author (author),
	title varchar(200) not null,
	genre genre not null,
	second_genre genre,
	class text not null default 'paperback',
	"default" boolean not null default false,
	pages integer not null,
	shelf smallint,
	sold bigint not null default 0,
	price numeric(10, 2) not null,
	rating double precision,
	weight real,
	cover bytea,
	image_url text,
	tags text[] not null default '{}',
	scores integer[],
	meta jsonb not null,
	notes json,
	links jsonb[] not null default '{}',
	opens time,
	printed_at timestamp,
	loan interval,
	published_at timestamptz
);

-- Named after a global that generated code uses.
create table date (
	date date primary key,
	"odd name" text,
	seen_at timestamptz not null
);

-- An array of every kind of element, outside the default schema.
create schema archive;

create table archive.sample (
	sample integer primary key,
	flags boolean[] not null,
	numbers bigint[] not null,
	ratios double precision[] not null,
	blobs bytea[] not null,
	genres genre[] not null,
	moments timestamptz[] not null,
	documents jsonb[] not null,
	ids uuid[]
);
