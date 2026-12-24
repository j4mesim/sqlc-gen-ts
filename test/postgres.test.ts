import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, beforeEach, test } from 'node:test';

import pg from 'pg';

import * as author from '../example/postgres/generated/author.sql.ts';
import * as book from '../example/postgres/generated/book.sql.ts';
import * as sample from '../example/postgres/generated/sample.sql.ts';
import * as sqlc from '../example/postgres/generated/sqlc.ts';
import * as untyped from '../example/postgres/generated/untyped.sql.ts';
import { encodeAuthorID } from '../example/postgres/ids.ts';

// What an app may do for its other queries. The generated types have to hold.
[16, 17, 20, 23, 114, 700, 701, 1009, 1082, 1184, 1700, 3802].forEach((oid) =>
	pg.types.setTypeParser(oid, () => 'replaced'),
);

const pool = new pg.Pool({ connectionString: process.env['DATABASE_URL'] });
after(() => pool.end());
beforeEach(async () => {
	await pool.query('truncate author, book, date, archive.sample');
});

/** Always closes the connection: a failed test would wait for it forever. */
async function withClient(run: (client: pg.PoolClient) => Promise<void>) {
	const client = await pool.connect();
	try {
		await run(client);
	} finally {
		client.release(true);
	}
}

async function insertAuthor(name: string) {
	const [found] = await author.insertMany(pool, {
		authors: [randomUUID()],
		names: [name],
	});
	assert(found);
	return found;
}

const plainBook = (id: string): book.InsertBookParams => ({
	book: randomUUID(),
	author: id,
	title: 'Emma',
	genre: 'fiction',
	secondGenre: null,
	class: 'hardback',
	default: false,
	pages: 1,
	shelf: null,
	sold: 0n,
	price: '0.00',
	rating: null,
	weight: null,
	cover: null,
	imageURL: null,
	tags: [],
	scores: null,
	meta: { isbn: '1', editions: [] },
	notes: null,
	links: [],
	opens: null,
	printedAt: null,
	loan: null,
	publishedAt: null,
});

test('every kind of column comes back as it was sent', async () => {
	const { author: id } = await insertAuthor('Jane');
	const full: book.InsertBookParams = {
		...plainBook(encodeAuthorID(id)),
		genre: 'it\'s "odd"',
		secondGenre: 'non-fiction',
		default: true,
		pages: -2147483648,
		shelf: 32767,
		sold: 9223372036854775807n,
		price: '12345678.90',
		rating: 0.1,
		weight: 1.5,
		cover: Buffer.from([0, 255, 92, 39]),
		imageURL: 'https://example.com/é',
		tags: ['a,b', '', 'NULL', '{"x"}', 'back\\slash', 'new\nline', ' é '],
		scores: [1, -2],
		meta: { isbn: '2', editions: [1, 2] },
		notes: { text: 'a "note"' },
		links: ['text', 1, null, [1, 'b'], { a: [true] }],
		opens: '09:30:00',
		printedAt: '2026-12-23 01:02:03.456789',
		loan: '1 mon 2 days 03:04:05',
		publishedAt: new Date('2026-12-23T01:02:03.456Z'),
	};
	assert.deepEqual(await book.insertBook(pool, full), full);
	const [joined] = await book.selectWithAuthor(pool);
	assert.deepEqual(joined?.book, full);
	assert.equal(joined?.name, 'Jane');
	assert.equal(joined?.author.author, id);
});

test('nulls stay null', async () => {
	const { author: id } = await insertAuthor('Jane');
	const plain = plainBook(encodeAuthorID(id));
	assert.deepEqual(await book.insertBook(pool, plain), plain);
});

test('arrays of every kind of element', async () => {
	const full: sample.InsertSampleParams = {
		sample: 1,
		flags: [true, false],
		numbers: [1n, -9223372036854775808n],
		ratios: [0.1, -Infinity, NaN],
		blobs: [Buffer.from([0, 255]), Buffer.from([])],
		genres: ['it\'s "odd"', 'fiction'],
		moments: [new Date('1999-12-31T23:59:59.999Z')],
		documents: ['a"b', [1, { b: '\\' }], null],
		ids: [randomUUID()],
	};
	assert.deepEqual(await sample.insertSample(pool, full), full);
	const empty: sample.InsertSampleParams = {
		sample: 2,
		flags: [],
		numbers: [],
		ratios: [],
		blobs: [],
		genres: [],
		moments: [],
		documents: [],
		ids: null,
	};
	assert.deepEqual(await sample.insertSample(pool, empty), empty);
});

test(':one gives undefined for no row, and refuses several', async () => {
	assert.equal(await author.selectOnly(pool), undefined);
	const jane = await insertAuthor('Jane');
	assert.deepEqual(await author.selectOnly(pool), jane);
	assert.deepEqual(await author.selectOne(pool, jane), jane);
	await insertAuthor('Mary');
	await assert.rejects(author.selectOnly(pool), {
		name: 'DecodeError',
		message: 'SelectOnly is :one but found 2 rows',
	});
});

test('a single column comes by itself, null or missing', async () => {
	const { author: id } = await insertAuthor('Jane');
	assert.equal(await author.count(pool), 1n);
	assert.equal(await author.selectBio(pool, { author: id }), null);
	const nobody = author.selectBio(pool, {
		author: `author:${randomUUID()}` as typeof id,
	});
	assert.equal(await nobody, undefined);
});

test(':execrows counts, and an override converts both ways', async () => {
	const { author: id } = await insertAuthor('Jane');
	assert.match(id, /^author:/);
	const params = { author: id, bio: '$1 `', born: '1775-12-16' };
	assert.equal(await author.updateBio(pool, params), 1);
	const found = await author.selectOne(pool, { author: id });
	assert.equal(found?.bio, '$1 `');
	// As a Date this would be another day in some time zones.
	assert.equal(found?.born, '1775-12-16');
	await author.updateBio(pool, { ...params, bio: '' });
	assert.equal(await author.selectBio(pool, { author: id }), '');
	await author.delete(pool);
	assert.equal(await author.updateBio(pool, params), 0);
});

test('lists, two parameters of one name, and two columns of one name', async () => {
	const jane = await insertAuthor('Jane');
	const mary = await insertAuthor('Mary');
	await book.insertBook(pool, plainBook(encodeAuthorID(jane.author)));

	const names = ['Mary', 'Nobody'];
	assert.deepEqual(await author.selectByName(pool, { names }), [mary]);
	const fiction = await book.selectByGenre(pool, {
		genres: ['fiction', 'non-fiction'],
	});
	assert.deepEqual(fiction, [{ title: 'Emma', genre: 'fiction' }]);

	const [past, future] = [new Date(0), new Date('2999-01-01')];
	const between = (createdAt: Date, createdAt2: Date) =>
		author.selectCreatedBetween(pool, { createdAt, createdAt2 });
	assert.equal((await between(past, future)).length, 2);
	assert.equal((await between(future, past)).length, 0);

	const rows = await book.selectAuthorsBooks(pool);
	assert.deepEqual(
		rows.find((row) => row.author === mary.author),
		{
			author: mary.author,
			author2: null,
			title: null,
			meta: null,
			tags: null,
		},
	);
	const janes = rows.find((row) => row.author === jane.author);
	assert.equal(janes?.author2, encodeAuthorID(jane.author));
});

test('columns named after each other keep their values', async () => {
	const { author: id } = await insertAuthor('Jane');
	await book.insertBook(pool, plainBook(encodeAuthorID(id)));
	assert.deepEqual(await book.selectSwapped(pool), [
		{ class: 'Emma', title: 'hardback' },
	]);
});

test('names and SQL that TypeScript reads differently', async () => {
	const row = { aB: '`${1}\\', class: 'x', '1st': 1 };
	assert.deepEqual(await book.selectOdd(pool), row);
	const date = {
		date: '2026-12-23',
		oddName: 'x',
		seenAt: new Date(0),
	};
	assert.deepEqual(await sample.insertDate(pool, date), date);
});

test('the caller decides the transaction', async () => {
	await withClient(async (client) => {
		await client.query('begin');
		const names = ['Jane'];
		await author.insertMany(client, { authors: [randomUUID()], names });
		assert.equal(await author.count(client), 1n);
		assert.equal(await author.count(pool), 0n);
		await client.query('rollback');
	});
	assert.equal(await author.count(pool), 0n);
});

test('an answer the types rule out is an error', async () => {
	await assert.rejects(sample.selectNull(pool), {
		message: 'SelectNull.sample is null, but sqlc says it never is',
	});
	await assert.rejects(sample.selectNullInArray(pool), /holds a null/);
	await assert.rejects(sample.selectNested(pool), /holds arrays/);
	assert.deepEqual(await sample.selectBounds(pool), ['a', 'b']);
});

test('random texts survive an array', async () => {
	const characters = ['"', '\\', ',', '{', '}', ' ', 'NULL', 'é', '😀', '\n'];
	const pick = () => characters[Math.floor(Math.random() * 10)] ?? '';
	const texts = Array.from({ length: 2000 }, () =>
		Array.from({ length: Math.floor(Math.random() * 6) }, pick).join(''),
	);
	assert.deepEqual(await sample.selectTexts(pool, { texts }), texts);
});

test('a value of a type sqlc does not know is unknown', async () => {
	assert.equal(await untyped.selectUntyped(pool), undefined);
	await insertAuthor('Jane');
	const pair: unknown = await untyped.selectUntyped(pool);
	assert.equal(pair, '(Jane,1)');
});

test('an expression that sqlc gives the wrong type is an error', async () => {
	await insertAuthor('t or f');
	await assert.rejects(sample.selectNoBoolean(pool), /is not a boolean/);
	await sample.insertSample(pool, {
		sample: 3,
		flags: [],
		numbers: [9007199254740992n],
		ratios: [],
		blobs: [],
		genres: [],
		moments: [],
		documents: [],
		ids: null,
	});
	await assert.rejects(sample.selectNextNumber(pool), {
		message: '9007199254740993 is too large for a number',
	});
});

test('array items of many megabytes survive', async () => {
	const blobs = [Buffer.alloc(20_000_000, 1), Buffer.from([2])];
	const found = await sample.selectBlobs(pool, { blobs });
	assert.equal(found?.length, 2);
	assert(found[0]?.equals(blobs[0] ?? Buffer.of()));
	const texts = ['\\"'.repeat(1_000_000), 'x'.repeat(20_000_000)];
	const again = await sample.selectTexts(pool, { texts });
	assert(again?.length === 2 && again.every((text, i) => text === texts[i]));
});

test('a Date of any year can be sent', async () => {
	const moments = [
		'2026-12-23T01:02:03.456Z',
		'0001-01-01T00:00:00.000Z',
		'0000-06-01T00:00:00.000Z',
		'-000043-03-15T12:00:00.000Z',
		'+012026-01-01T00:00:00.000Z',
	].map((text) => new Date(text));
	const found = await Promise.all(
		moments.map((moment) => sample.selectSameMoment(pool, { moment })),
	);
	assert.deepEqual(found, moments);
	await assert.rejects(
		sample.selectSameMoment(pool, { moment: new Date(NaN) }),
		RangeError,
	);
});

test('numbers survive', async () => {
	const numbers = [0, -0, 5e-324, 1.7976931348623157e308, NaN, -Infinity];
	const found = await Promise.all(
		numbers.map((number) => sample.selectNumber(pool, { number })),
	);
	// pg sends -0 as 0.
	assert.deepEqual(found, [0, 0, ...numbers.slice(2)]);
});

test('instants match PostgreSQL in any time zone', async () => {
	const moments = [
		'2026-12-23 01:02:03.4+00',
		'2026-07-01 12:00:00.123999+00',
		'1969-12-31 23:59:59.5+00',
		// Offsets had seconds then.
		'1850-01-01 00:00:00+00',
		'0099-02-03 04:05:06+00',
		'0044-03-15 12:00:00+00 BC',
		'12026-01-01 00:00:00+00',
	];
	const zones = ['UTC', 'America/New_York', 'Asia/Kolkata', 'Pacific/Chatham'];
	const pairs = zones.flatMap((zone) =>
		moments.map((moment) => ({ zone, moment })),
	);
	await withClient(async (client) => {
		// One connection, whose time zone changes, so one at a time.
		for (const { zone, moment } of pairs) {
			await client.query(`set time zone '${zone}'`);
			const found = await sample.selectMoment(client, { moment });
			const { rows } = await client.query(
				"select floor(extract(epoch from date_trunc('milliseconds', $1::timestamptz)) * 1000)::text as ms",
				[moment],
			);
			assert.equal(
				String(found?.getTime()),
				rows[0].ms,
				`${moment} in ${zone}`,
			);
		}
		await assert.rejects(
			sample.selectMoment(client, { moment: 'infinity' }),
			/doesn't fit in a Date/,
		);
		await assert.rejects(
			sample.selectMoment(client, { moment: '290000-01-01 00:00:00+00' }),
			/doesn't fit in a Date/,
		);
	});
});

test('text of another type is an error, as after a schema change', () => {
	assert.throws(() => sqlc.asNumber('Jane'), /"Jane" is not a number/);
	assert.throws(() => sqlc.asNumber(''), /"" is not a number/);
	assert.throws(() => sqlc.asBoolean('true'), /"true" is not a boolean/);
	assert.equal(sqlc.asBoolean('f'), false);
	assert.throws(() => sqlc.asBytes('\\x0zz0'), /other than hex/);
	assert.throws(() => sqlc.asBytes('abc'), /bytea_output/);
	assert.throws(() => sqlc.asDate('23/12/2026 01:02:03 UTC'), /DateStyle/);
});

test('an enum value newer than the generated code is an error', async () => {
	const { asGenre } = await import('../example/postgres/generated/models.ts');
	assert.throws(() => asGenre('poetry'), {
		message: '"poetry" is not in enum genre',
	});
});
