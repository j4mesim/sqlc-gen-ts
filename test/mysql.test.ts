import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';

import mysql from 'mysql2/promise';

import * as author from '../example/mysql/generated/author.sql.ts';
import * as book from '../example/mysql/generated/book.sql.ts';
import * as sqlc from '../example/mysql/generated/sqlc.ts';

const uri = process.env['MYSQL_URL'] ?? '';
// What an app may do for its other queries. The generated types have to hold.
const pool = mysql.createPool({
	uri,
	timezone: '+05:00',
	typeCast: () => 'replaced',
	nestTables: true,
	namedPlaceholders: true,
	decimalNumbers: true,
	supportBigNumbers: false,
	dateStrings: false,
	jsonStrings: false,
});
const plainPool = mysql.createPool({ uri });
after(() => Promise.all([pool.end(), plainPool.end()]));
beforeEach(async () => {
	await plainPool.query('delete from book');
	await plainPool.query('delete from author');
	// One test takes an id near the last one, and MySQL counts on from it.
	await plainPool.query('alter table author auto_increment = 1');
});

const jane = { name: 'Jane', bio: null, born: null };
const mary = { name: 'Mary', bio: 'Jane', born: '1797-08-30' };

const plain: Omit<book.InsertBookParams, 'author'> = {
	title: '',
	size: 'small',
	secondSize: null,
	labels: '',
	inPrint: false,
	signed: null,
	tiny: 0,
	shelf: null,
	medium: 0,
	pages: 0,
	sold: 0n,
	price: '0.00',
	rating: null,
	weight: null,
	made: null,
	cover: null,
	digest: null,
	flags: null,
	meta: {},
	notes: null,
	addedAt: '2026-12-23 01:02:03.000000',
	publishedAt: null,
	opens: null,
};

[pool, plainPool].forEach((client, index) =>
	test(`every kind of column comes back as it was sent, ${index}`, async () => {
		const id = await author.insert(client, jane);
		const full: book.InsertBookParams = {
			author: id,
			title: 'it\'s "odd" \\ é 😀 ?',
			size: 'it\'s "odd"',
			secondSize: 'ö€',
			labels: 'new,sale',
			inPrint: true,
			signed: false,
			tiny: -128,
			shelf: 32767,
			medium: 8388607,
			pages: -2147483648,
			sold: 9223372036854775807n,
			price: '1234567890123456789012345678.90',
			rating: 0.1,
			weight: 1.5,
			made: 1999,
			cover: Buffer.from([0, 255, 92, 39]),
			digest: Buffer.from([1, 2, 3, 4]),
			flags: Buffer.from([5]),
			meta: ['text', 1, null, { a: [true] }],
			notes: 'a "note"',
			addedAt: '2026-12-23 01:02:03.456789',
			publishedAt: '2026-12-23 01:02:03',
			opens: '-12:30:00',
		};
		const first = Number(await book.insertBook(client, full));
		const second = { ...plain, author: id };
		await book.insertBook(client, second);
		const rows = await book.selectWithAuthor(client);
		const owner = { ...jane, author: id };
		assert.deepEqual(rows, [
			{ book: { ...full, book: first }, author: owner, name: 'Jane' },
			{ book: { ...second, book: first + 1 }, author: owner, name: 'Jane' },
		]);
	}),
);

test('an id is given in full', async () => {
	const insert = async (id: string) =>
		author.insertWithID(pool, { author: id, name: id });
	assert.equal(await insert('9007199254740993'), '9007199254740993');
	assert.equal(await insert('18446744073709551000'), '18446744073709551000');
	const found = await author.selectOne(pool, { author: '9007199254740993' });
	assert.equal(found?.name, '9007199254740993');
	const other = await author.selectOne(pool, { author: '9007199254740992' });
	assert.equal(other, undefined);
});

test('a raw bigint is a text, however small', async () => {
	const rows = await sqlc.query(pool, 'select 1, 9007199254740993', []);
	assert.deepEqual(rows, [['1', '9007199254740993']]);
});

test('arithmetic with a bigint is exact', async () => {
	const id = await author.insert(pool, jane);
	const sold = 9007199254740993n;
	await book.insertBook(pool, { ...plain, author: id, sold });
	const missed = await book.sell(pool, { number: 2n, sold: sold - 1n });
	assert.equal(missed, 0);
	assert.equal(await book.sell(pool, { number: 2n, sold }), 1);
	const [found] = await book.selectWithAuthor(pool);
	assert.equal(found?.book.sold, sold + 2n);
});

test('numbers that MySQL writes as text', async () => {
	assert.equal(await book.selectTotals(pool), undefined);
	const id = await author.insert(pool, jane);
	const sold = 9223372036854775807n;
	await book.insertBook(pool, { ...plain, author: id, pages: 3, sold });
	await book.insertBook(pool, { ...plain, author: id, pages: 3, sold });
	assert.deepEqual(await book.selectUntyped(pool), {
		pages: '6',
		shelf: null,
	});
	assert.deepEqual(await book.selectTotals(pool), {
		pages: '6',
		average: 3,
		sold: '18446744073709551614',
		many: true,
		more: 4,
	});
});

test('a list is as many parameters as it has items', async () => {
	await author.insert(pool, jane);
	await author.insert(pool, mary);
	const find = async (names: string[], other = '') => {
		const rows = await author.selectByNames(pool, { names, other });
		return rows.map(({ name, mark }) => `${name} ${mark}`);
	};
	assert.deepEqual(await find(['Mary', 'Jane', 'nobody']), [
		"Jane it's ?",
		"Mary it's ?",
	]);
	assert.deepEqual(await find(['Mary', 'Jane'], 'Jane'), ["Mary it's ?"]);
	assert.deepEqual(await find([]), []);
	const except = (names: string[]) => author.selectExceptNames(pool, { names });
	assert.deepEqual(await except([]), ['Jane', 'Mary']);
	assert.deepEqual(await except(['Jane']), ['Mary']);
});

test('a list of an enum', async () => {
	const id = await author.insert(pool, jane);
	const insert = (title: string, size: book.InsertBookParams['size']) =>
		book.insertBook(pool, { ...plain, author: id, title, size });
	await insert('Emma', 'extra-large');
	await insert('Lodge', 'small');
	const find = book.selectBySize(pool, {
		sizes: ['extra-large', 'it\'s "odd"'],
		inPrint: false,
	});
	assert.deepEqual(await find, [{ title: 'Emma', size: 'extra-large' }]);
});

test('a parameter in two places is passed once', async () => {
	await author.insert(pool, jane);
	await author.insert(pool, mary);
	const find = (text: string, other: string) =>
		author.selectNamedOrWritten(pool, { text, other });
	assert.deepEqual(await find('Jane', ''), ['Jane', 'Mary']);
	assert.deepEqual(await find('', 'Jane'), ['Jane']);
});

test('between, limit and offset', async () => {
	await author.insert(pool, jane);
	await author.insert(pool, mary);
	const find = (low: string, high: string, limit: number, offset: number) =>
		author.selectBetween(pool, { low, high, limit, offset });
	assert.deepEqual(await find('A', 'Z', 5, 0), ['Jane', 'Mary']);
	assert.deepEqual(await find('A', 'Z', 1, 1), ['Mary']);
	assert.deepEqual(await find('A', 'K', 5, 0), ['Jane']);
	assert.deepEqual(await find('K', 'A', 5, 0), []);
});

test('a row, no row, several rows', async () => {
	assert.equal(await author.selectOnly(pool), undefined);
	const id = await author.insert(pool, mary);
	assert.deepEqual(await author.selectOnly(pool), { ...mary, author: id });
	await author.insert(pool, jane);
	await assert.rejects(
		author.selectOnly(pool),
		new sqlc.DecodeError('SelectOnly is :one but found 2 rows'),
	);
	assert.equal(await author.count(pool), '2');
});

test(':execrows counts, :exec gives nothing', async () => {
	const id = await author.insert(pool, jane);
	const update = (bio: string | null) =>
		author.updateBio(pool, { author: id, bio });
	assert.equal(await update('Wrote.'), 1);
	assert.equal(await update('Wrote.'), 1);
	assert.equal(await author.updateBio(pool, { author: '99', bio: null }), 0);
	assert.equal((await author.selectOnly(pool))?.bio, 'Wrote.');
	assert.equal(await author.delete(pool), undefined);
	assert.equal(await author.count(pool), '0');
});

test('a transaction rolls back', async () => {
	const connection = await pool.getConnection();
	try {
		await connection.beginTransaction();
		await author.insert(connection, jane);
		assert.equal(await author.count(connection), '1');
		await connection.rollback();
	} finally {
		connection.destroy();
	}
	assert.equal(await author.count(pool), '0');
});

const wrong: [
	name: string,
	decode: (value: sqlc.Value) => unknown,
	value: sqlc.Value,
	message: RegExp,
][] = [
	['bytes as a text', sqlc.asText, Buffer.from('x'), /bytes are not a text/],
	['a number as a text', sqlc.asText, 1, /1 is not a text/],
	['a text as a number', sqlc.asNumber, 'x', /"x" is not a number/],
	['no text as a number', sqlc.asNumber, '', /"" is not a number/],
	['bytes as a number', sqlc.asNumber, Buffer.from('1'), /bytes are not/],
	['a fraction as an integer', sqlc.asInteger, '1.5', /"1.5" is not an int/],
	['a rounded integer', sqlc.asInteger, '9007199254740993', /fits in a/],
	['a fraction as a bigint', sqlc.asBigInteger, '1.5', /is not an integer/],
	['a text as a decimal', sqlc.asDecimal, 'x', /"x" is not a number/],
	['2 as a boolean', sqlc.asBoolean, 2, /2 is not a boolean/],
	['a text as bytes', sqlc.asBytes, 'x', /"x" is not bytes/],
];
wrong.forEach(([name, decode, value, message]) =>
	test(`${name} throws`, () => {
		assert.throws(() => decode(value), { name: 'DecodeError', message });
	}),
);

test('an enum value the code does not know throws', async () => {
	const id = await author.insert(pool, jane);
	await book.insertBook(pool, { ...plain, author: id });
	await plainPool.query("update ignore book set size = 'huge'");
	await assert.rejects(book.selectWithAuthor(pool), {
		name: 'DecodeError',
		message: '"" is not in enum book_size',
	});
});
