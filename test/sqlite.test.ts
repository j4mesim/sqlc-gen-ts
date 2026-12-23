import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';

import Database from 'better-sqlite3';

import * as author from '../example/sqlite/generated/author.sql.ts';
import * as book from '../example/sqlite/generated/book.sql.ts';
import * as event from '../example/sqlite/generated/event.sql.ts';
import * as place from '../example/sqlite/generated/place.sql.ts';
import * as sqlc from '../example/sqlite/generated/sqlc.ts';

const schema = readFileSync(
	new URL('../example/sqlite/schema.sql', import.meta.url),
	'utf8',
);

let db = new Database(':memory:');
beforeEach(() => {
	db.close();
	db = new Database(':memory:');
	db.exec(schema);
});

const jane = { author: 1, name: 'Jane', bio: null, born: null };
const mary = { author: 2, name: 'Mary', bio: 'Jane', born: '1797-08-30' };

const plain: book.InsertBookParams = {
	book: 1,
	author: 1,
	title: '',
	pages: 0,
	shelf: null,
	sold: '0',
	lent: null,
	inPrint: false,
	signed: null,
	rating: null,
	price: 0,
	cover: null,
	meta: {},
	notes: null,
	addedAt: '2026-12-23 01:02:03',
};

test('every kind of column comes back as it was sent', () => {
	author.insert(db, jane);
	const full: book.InsertBookParams = {
		...plain,
		title: 'it\'s "odd" ?',
		pages: Number.MAX_SAFE_INTEGER,
		shelf: -1,
		sold: '9223372036854775807',
		lent: '-9223372036854775808',
		inPrint: true,
		signed: false,
		rating: 0.1,
		price: 12,
		cover: Buffer.from([0, 255]),
		meta: ['text', 1, null, { a: [true] }],
		notes: 'a "note"',
	};
	assert.deepEqual(book.insertBook(db, full), full);
	const [joined] = book.selectWithAuthor(db);
	assert.deepEqual(joined, { book: full, author: jane, name: 'Jane' });
	assert.deepEqual(book.insertBook(db, { ...plain, book: 2 }), {
		...plain,
		book: 2,
	});
});

test('JSON that is a number comes back as one', () => {
	author.insert(db, jane);
	[12, -0.5, 1e21, '12', true, false].forEach((meta, index) => {
		const params = { ...plain, book: index + 1, meta, notes: meta };
		assert.deepEqual(book.insertBook(db, params), params);
	});
});

test('a list is as many parameters as it has items', () => {
	author.insert(db, jane);
	author.insert(db, mary);
	const find = (names: string[], except = '') =>
		author.selectByNames(db, { names, except }).map(({ name }) => name);
	assert.deepEqual(find(['Mary', 'Jane', 'nobody']), ['Jane', 'Mary']);
	assert.deepEqual(find(['Mary', 'Jane'], 'Jane'), ['Mary']);
	assert.deepEqual(find(['Mary']), ['Mary']);
	assert.deepEqual(find([]), []);
	assert.deepEqual(author.selectExceptNames(db, { names: [] }), [
		'Jane',
		'Mary',
	]);
	assert.deepEqual(author.selectExceptNames(db, { names: ['Jane'] }), ['Mary']);
});

test('a list of a type that is converted', () => {
	author.insert(db, jane);
	const sold = '9007199254740993';
	book.insertBook(db, { ...plain, title: 'Emma', sold, inPrint: true });
	const find = (sold: string[]) =>
		book.selectBySold(db, { sold, inPrint: true });
	assert.deepEqual(find(['1', sold]), ['Emma']);
	assert.deepEqual(find(['9007199254740992']), []);
});

test('a parameter in two places is passed once', () => {
	author.insert(db, jane);
	author.insert(db, mary);
	const find = (text: string, other: string) =>
		author.selectNamedOrWritten(db, { text, other });
	assert.deepEqual(find('Jane', ''), ['Jane', 'Mary']);
	assert.deepEqual(find('', 'Jane'), ['Jane']);
});

test('nameless parameters go in the order of the text', () => {
	author.insert(db, jane);
	author.insert(db, mary);
	const find = (name: string, name2: string) =>
		author.selectBetween(db, { name, name2 });
	assert.deepEqual(find('A', 'K'), ['Jane']);
	assert.deepEqual(find('K', 'A'), []);
});

test('a row, no row, several rows', () => {
	assert.equal(author.selectOnly(db), undefined);
	author.insert(db, jane);
	assert.deepEqual(author.selectOnly(db), jane);
	assert.deepEqual(author.selectOne(db, { author: 1 }), jane);
	author.insert(db, mary);
	assert.throws(
		() => author.selectOnly(db),
		new sqlc.DecodeError('SelectOnly is :one but found 2 rows'),
	);
	assert.equal(author.count(db), 2);
});

test(':execrows counts, :exec gives nothing', () => {
	author.insert(db, jane);
	assert.equal(author.updateBio(db, { author: 1, bio: 'Wrote.' }), 1);
	assert.equal(author.updateBio(db, { author: 3, bio: null }), 0);
	assert.equal(author.selectOne(db, { author: 1 })?.bio, 'Wrote.');
	assert.equal(author.rename(db, { author: 1, name: 'J.' }), 1);
	assert.equal(author.rename(db, { author: 3, name: 'M.' }), 0);
	assert.equal(author.delete(db), undefined);
	assert.equal(author.count(db), 0);
});

test('a transaction rolls back', () => {
	const run = db.transaction(() => {
		author.insert(db, jane);
		throw new Error('stop');
	});
	assert.throws(run, /stop/);
	assert.equal(author.count(db), 0);
});

test('an override reads a type only the app knows', () => {
	const at = new Date('2026-12-23T01:02:03Z');
	const expected = { event: 1, at, note: null };
	assert.deepEqual(event.insertEvent(db, { event: 1, at }), expected);
});

test('a type sqlc does not know is unknown, as the driver gives it', () => {
	const paris = { place: 1, at: '48.9,2.4' };
	assert.deepEqual(place.insertPlace(db, paris), paris);
	const numbered = place.insertPlace(db, { place: 2, at: 5n });
	assert.deepEqual(numbered, { place: 2, at: 5n });
});

test('null where sqlc says there is none throws', () => {
	assert.throws(() => author.selectLongestBio(db), /column1 is null/);
	author.insert(db, mary);
	assert.equal(author.selectLongestBio(db), 4);
});

// SQLite lets any column hold any type.
const strays: [column: string, sql: string, message: RegExp][] = [
	['title', "x'00'", /bytes are not a text/],
	['pages', "'many'", /string "many" is not an integer that fits/],
	['pages', '1.5', /number "1.5" is not an integer/],
	['pages', '9007199254740992', /not an integer that fits in a number/],
	['sold', '1.5', /number "1.5" is not an integer/],
	['in_print', '2', /bigint "2" is not a boolean/],
	['price', "'free'", /string "free" is not/],
	['price', '9007199254740993', /not an integer that fits in a number/],
	['cover', "'text'", /string "text" is not bytes/],
	['meta', "x'00'", /bytes are not JSON/],
	['added_at', '12', /bigint "12" is not a text/],
];
strays.forEach(([column, sql, message]) =>
	test(`${column} holding ${sql} throws`, () => {
		author.insert(db, jane);
		book.insertBook(db, plain);
		db.exec(`update book set ${column} = ${sql}`);
		assert.throws(() => book.selectWithAuthor(db), {
			name: 'DecodeError',
			message,
		});
	}),
);

test('what is no integer is not sent as one', () => {
	author.insert(db, jane);
	const send = (more: Partial<book.InsertBookParams>) => () =>
		book.insertBook(db, { ...plain, ...more });
	assert.throws(send({ sold: '' }), /"" is not an integer/);
	assert.throws(send({ sold: '1.5' }), /"1.5" is not an integer/);
	assert.throws(send({ pages: 1.5 }), RangeError);
	assert.throws(send({ sold: '9223372036854775808' }), RangeError);
});
