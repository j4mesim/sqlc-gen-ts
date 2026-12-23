create table author (
	author integer primary key,
	name varchar(200) not null unique,
	bio text,
	born date
);

-- Every kind of column.
create table book (
	book integer primary key,
	author integer not null references author (author),
	title text not null,
	pages integer not null,
	shelf smallint,
	sold bigint not null default 0,
	lent int8,
	in_print boolean not null default true,
	signed boolean,
	rating real,
	price decimal(10, 2) not null,
	cover blob,
	meta json not null,
	notes json,
	added_at datetime not null default current_timestamp
);

-- A type of its own, which only an override can read.
create table event (
	event integer primary key,
	at unixtime not null,
	note text
);

-- A type that no option names.
create table place (
	place integer primary key,
	at geopoint not null
);
