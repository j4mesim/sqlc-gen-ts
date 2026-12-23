create table author (
	author bigint unsigned primary key auto_increment comment 'Ends a comment: */',
	name varchar(200) not null unique,
	bio text,
	born date
) comment 'Someone who writes books.';

-- Every kind of column.
create table book (
	book int unsigned primary key auto_increment,
	author bigint unsigned not null,
	title varchar(200) not null,
	size enum('small', 'extra-large', 'it''s "odd"') not null,
	second_size enum('é', 'ö€'),
	labels set('new', 'sale') not null,
	in_print boolean not null default true,
	signed tinyint(1),
	tiny tinyint not null,
	shelf smallint,
	medium mediumint not null,
	pages int not null,
	sold bigint not null default 0,
	price decimal(30, 2) not null,
	rating double,
	weight float,
	made year,
	cover blob,
	digest binary(4),
	flags bit(4),
	meta json not null,
	notes json,
	added_at datetime(6) not null,
	published_at timestamp null,
	opens time,
	foreign key (author) references author (author)
);
