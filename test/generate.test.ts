import assert from 'node:assert/strict';
import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

import { create, type MessageInitShape } from '@bufbuild/protobuf';
import { Linter } from 'eslint';
import simpleImportSort from 'eslint-plugin-simple-import-sort';
import * as prettier from 'prettier';
import ts from 'typescript-eslint';

import { generate } from '../src/generate.ts';
import { createNamer, lowerFirst, numberRepeats } from '../src/names.ts';
import {
	ColumnSchema,
	GenerateRequestSchema,
	type QuerySchema,
	type SchemaSchema,
} from '../src/proto/codegen_pb.ts';

const home = process.cwd();
afterEach(() => process.chdir(home));

type ColumnInit = MessageInitShape<typeof ColumnSchema>;
type QueryInit = MessageInitShape<typeof QuerySchema>;

type ColumnMore = {
	length?: number;
	isNamedParam?: boolean;
	notNull?: boolean;
	isArray?: boolean;
	arrayDims?: number;
	isSqlcSlice?: boolean;
	originalName?: string;
	table?: { name: string };
	embedTable?: { name: string };
};

const column = (name: string, type: string, more: ColumnMore = {}) =>
	create(ColumnSchema, { name, type: { name: type }, notNull: true, ...more });

const select = (more: QueryInit = {}): QueryInit => ({
	name: 'SelectAll',
	cmd: ':many',
	text: 'select name from team',
	filename: 'team.sql',
	columns: [column('name', 'text')],
	...more,
});

type Setup = {
	queries?: QueryInit[];
	options?: unknown;
	engine?: string;
	tables?: { rel: { name: string }; columns: ColumnInit[] }[];
	enums?: { name: string; vals: string[] }[];
	folder?: string;
	schemas?: MessageInitShape<typeof SchemaSchema>[];
	schema?: string[];
	paths?: string[];
};

function run(setup: Setup) {
	const request = create(GenerateRequestSchema, {
		settings: {
			engine: setup.engine ?? 'postgresql',
			codegen: { out: setup.folder ?? 'out' },
			schema: setup.schema ?? [],
			queries: setup.paths ?? [],
		},
		catalog: {
			defaultSchema: 'public',
			schemas: setup.schemas ?? [
				{
					name: 'public',
					tables: setup.tables ?? [],
					enums: setup.enums ?? [],
				},
			],
		},
		queries: setup.queries ?? [select()],
		pluginOptions: new TextEncoder().encode(
			JSON.stringify(setup.options ?? {}),
		),
	});
	return generate(request);
}

async function textOf(name: string, setup: Setup): Promise<string> {
	const files = await run(setup);
	const file = files.find((file) => file.name === name);
	assert(file, `no ${name} in ${files.map(({ name }) => name).join(', ')}`);
	return file.text;
}

const refusals: [why: string, message: RegExp, setup: Setup][] = [
	['another engine', /engine oracle is not supported/, { engine: 'oracle' }],
	[
		'a nameless parameter beside a list',
		/SelectAll uses \? beside sqlc\.slice; name every parameter/,
		{
			engine: 'sqlite',
			...one({
				text: 'select name from team where a = ? and b in (/*SLICE:ids*/?)',
				params: [
					{ number: 1, column: column('a', 'text') },
					{ number: 2, column: column('ids', 'text', { isSqlcSlice: true }) },
				],
			}),
		},
	],
	['a command', /:copyfrom is not supported/, one({ cmd: ':copyfrom' })],
	['no columns', /returns no columns/, one({ columns: [] })],
	[
		'arrays of arrays',
		/array of arrays/,
		one({ columns: [column('x', 'text', { isArray: true, arrayDims: 2 })] }),
	],
	[
		'arrays of box',
		/arrays of box/,
		one({ columns: [column('x', 'box', { isArray: true })] }),
	],
	[
		'arrays of geometry',
		/arrays of geometry/,
		one({ columns: [column('x', 'geometry', { isArray: true })] }),
	],
	[
		'to run away from the config',
		/no schema\.sql or db in .*; run sqlc in the folder/,
		{
			schema: ['schema.sql', '*.sql'],
			paths: ['db'],
			options: { prettier: true },
		},
	],
	[
		'running away from the folder of the config, with only patterns',
		/no db\/migrations or queries in .*; run sqlc in the folder/,
		{
			schema: ['db/migrations/*.sql', '*.sql'],
			paths: ['queries/a?.sql'],
			options: { prettier: true },
		},
	],
	[
		'an override of a column that is not there',
		/there is no column team\.nmae; write table\.column/,
		override([{ type: 'X', column: 'team.nmae' }]),
	],
	[
		'a raw that is no boolean',
		/raw must be true or false/,
		override([{ type: 'X', raw: 'yes', db_type: 'text' }]),
	],
	[
		'a type named like a table',
		/models: two things would be named Team/,
		{
			tables: [{ rel: { name: 'team' }, columns: [column('x', 'text')] }],
			...override([{ type: 'Team', from: './x', db_type: 'text' }]),
		},
	],
	[
		'one name from two files',
		/team\.sql: two things would be named ID/,
		{
			...one({ columns: [column('x', 'text'), column('y', 'uuid')] }),
			...override([
				{ type: 'ID', from: './x', db_type: 'text' },
				{ type: 'ID', from: './y', db_type: 'uuid' },
			]),
		},
	],
	[
		'a decode named like a variable of ours',
		/uses the name "value" itself/,
		override([{ type: 'X', from: './x', decode: 'value', db_type: 'text' }]),
	],
	[
		'sqlc.slice',
		/use "= any\(@ids::int4\[\]\)"/,
		one({
			params: [
				{ number: 1, column: column('ids', 'int4', { isSqlcSlice: true }) },
			],
		}),
	],
	[
		'an embed of no table',
		/no table nope to embed/,
		one({ columns: [column('x', '', { embedTable: { name: 'nope' } })] }),
	],
	[
		'two functions of one name',
		/team\.sql: two things would be named selectAll/,
		{ queries: [select(), select({ name: 'selectAll' })] },
	],
	[
		'two tables of one name',
		/models: two things would be named UserTeam/,
		{
			tables: [
				{ rel: { name: 'user_team' }, columns: [] },
				{ rel: { name: 'userTeam' }, columns: [] },
			],
		},
	],
	[
		':execlastid where there is returning',
		/:execlastid is only for MySQL; use :one with returning/,
		one({ cmd: ':execlastid' }),
	],
	[
		'a parameter that sqlc left in the SQL',
		/SelectAll: sqlc loses the parameter sqlc\.arg\(id\)/,
		mysql("select 'sqlc.arg(x)', sqlc.arg(id)", []),
	],
	[
		'more marks than parameters',
		/SelectAll: sqlc doesn't list parameter 2/,
		mysql('select ?, ?', [column('a', 'int')]),
	],
	[
		'more parameters than marks',
		/sqlc lists 2 parameters, but the SQL has 1/,
		mysql('select ?', [column('a', 'int'), column('b', 'int')]),
	],
	[
		'a list that is not where sqlc says',
		/sqlc doesn't list parameter 1/,
		mysql('select /*SLICE:b*/?', [column('a', 'int', { isSqlcSlice: true })]),
	],
	[
		'one name for two types',
		/SelectAll: a has several types; give it a name for each/,
		mysql('select ?, ?', [
			column('a', 'int', { isNamedParam: true }),
			column('a', 'text', { isNamedParam: true }),
		]),
	],
	[
		'an argument that sqlc left in the SQL',
		/SelectAll: sqlc loses the parameter sqlc\.arg\(id\)/,
		{ engine: 'sqlite', ...one({ text: "select '@a', sqlc.arg(id)" }) },
	],
	[
		'a name that sqlc left in the SQL',
		/SelectAll: sqlc loses the parameter @id/,
		{ engine: 'sqlite', ...one({ text: "select '@a', @id" }) },
	],
	[
		'a parameter that sqlc does not list',
		/SelectAll: sqlc loses the parameter \?2/,
		{
			engine: 'sqlite',
			...one({
				text: 'select ?, ?',
				params: [{ number: 1, column: column('a', 'text') }],
			}),
		},
	],
	['an unknown option', /unknown "overides"/, { options: { overides: [] } }],
	[
		'an unknown extension',
		/must be none, js or ts/,
		{ options: { import_extension: 'mjs' } },
	],
	[
		'an omit_unused_models that is no boolean',
		/must be true or false/,
		{ options: { omit_unused_models: 'yes' } },
	],
	['a Prettier option', /must be true, false or/, { options: { prettier: 1 } }],
	[
		'a Prettier config that is not there',
		/there is no .*nope\.json/,
		{ options: { prettier: 'nope.json' } },
	],
	['overrides that are no list', /must be a list/, override({})],
	['initialisms that are no words', /list of words/, initialisms([1])],
	['an override without a type', /needs a type/, override([{ column: 'a.b' }])],
	[
		'an override of nothing',
		/needs either db_type or column/,
		override([{ type: 'X' }]),
	],
	[
		'an override of two things',
		/needs either db_type or column/,
		override([{ type: 'X', db_type: 'text', column: 'a.b' }]),
	],
	[
		'a type that cannot be imported',
		/"X\[\]" is not a name/,
		override([{ type: 'X[]', from: './x', db_type: 'text' }]),
	],
	[
		'a decode that cannot be called',
		/"a b" is not a name/,
		override([{ type: 'X', decode: 'a b', db_type: 'text' }]),
	],
	[
		'an override key',
		/unknown "import"/,
		override([{ type: 'X', import: './x', db_type: 'text' }]),
	],
	[
		'an override value',
		/type must be a text/,
		override([{ type: 1, db_type: 'text' }]),
	],
];

function one(query: QueryInit): Setup {
	return { queries: [select(query)] };
}

function mysql(text: string, columns: ColumnInit[]): Setup {
	const params = columns.map((column, index) => ({
		number: index + 1,
		column,
	}));
	return { engine: 'mysql', ...one({ text, params }) };
}

function override(overrides: unknown): Setup {
	return { options: { overrides } };
}

function initialisms(words: unknown[]): Setup {
	return { options: { initialisms: words } };
}

refusals.forEach(([why, message, setup]) =>
	test(`refuses ${why}`, () =>
		assert.rejects(run(setup), { name: 'Refusal', message })),
);

test('imports get the extension that was asked for', async () => {
	const importOf = async (options: object) =>
		/from '(.*sqlc.*)'/.exec(await textOf('team.sql.ts', { options }))?.[1];
	assert.equal(await importOf({}), './sqlc');
	assert.equal(await importOf({ import_extension: 'js' }), './sqlc.js');
	assert.equal(await importOf({ import_extension: 'ts' }), './sqlc.ts');
});

const unknowns: [engine: string, type: string][] = [
	['postgresql', 'any'],
	['postgresql', 'pg_catalog.record'],
	['mysql', 'any'],
	['mysql', 'geometry'],
	['sqlite', 'any'],
	['sqlite', 'geopoint'],
];

unknowns.forEach(([engine, type]) =>
	test(`${type} in ${engine} is unknown`, async () => {
		const text = await textOf('team.sql.ts', {
			engine,
			...one({
				columns: [column('x', type), column('y', type, { notNull: false })],
			}),
		});
		assert.match(text, /\{\n\tx: unknown;\n\ty: unknown;\n\}/);
	}),
);

test('an override leaves what sqlc cannot type nullable', async () => {
	const text = await textOf('team.sql.ts', {
		...one({ columns: [column('x', 'any'), column('y', 'text')] }),
		...override([{ db_type: 'any', type: 'string', decode: 'String' }]),
	});
	assert.match(text, /x: string \| null;\s+y: string\b(?! \|)/);
});

test('a raw override replaces our conversion', async () => {
	const text = await textOf('team.sql.ts', {
		...one({
			columns: [column('x', 'timestamptz'), column('y', 'jsonb')],
			params: [{ number: 1, column: column('x', 'timestamptz') }],
		}),
		...override([
			{ db_type: 'timestamptz', type: 'string', raw: true },
			{ db_type: 'jsonb', type: 'Big', from: './x', decode: 'big', raw: true },
		]),
	});
	assert.match(text, /'?"?SelectAll\.x"?'?, sqlc\.asText\)/);
	assert.match(text, /SelectAll\.y"?'?, big\)/);
	assert.match(text, /\[params\.x\]/);
	assert.doesNotMatch(text, /asDate|encodeDate|asJSON/);
});

test('an override means a type in one schema', async () => {
	const inSchema = (name: string, schema: string) => ({
		...column('x', name),
		type: { name, schema },
	});
	const typesOf = async (db_type: string) => {
		const text = await textOf('team.sql.ts', {
			schemas: [
				{ name: 'public', enums: [{ name: 'mood', vals: ['a'] }] },
				{ name: 's2', enums: [{ name: 'mood', vals: ['b'] }] },
			],
			queries: [
				{
					...select(),
					columns: [
						inSchema('mood', ''),
						inSchema('mood', 's2'),
						inSchema('s2.mood', ''),
					] as ReturnType<typeof column>[],
				},
			],
			...override([{ db_type, type: 'X', from: './x', decode: 'toX' }]),
		});
		return [...text.matchAll(/\bx\d?: ([A-Z]\w*)/g)].map(([, type]) => type);
	};
	assert.deepEqual(await typesOf('mood'), ['X', 'S2Mood', 'S2Mood']);
	assert.deepEqual(await typesOf('s2.mood'), ['Mood', 'X', 'X']);
});

test('an enum that only an override decodes is still written', async () => {
	const text = await textOf('models.ts', {
		enums: [{ name: 'mood', vals: ['a'] }],
		...one({ columns: [column('x', 'mood')] }),
		options: {
			omit_unused_models: true,
			overrides: [{ db_type: 'mood', type: 'X', from: './x', decode: 'toX' }],
		},
	});
	assert.match(text, /asMood/);
});

test('built-in names are not imported', async () => {
	const text = await textOf('team.sql.ts', {
		...one({ columns: [column('x', 'numeric'), column('y', 'text')] }),
		...override([
			{ db_type: 'numeric', type: 'number', from: './x', decode: 'parse' },
			{ db_type: 'text', type: 'Cents', from: './x', decode: 'Number' },
		]),
	});
	assert.match(text, /import \{ type Cents, parse \} from/);
	assert.match(text, /x: number;?/);
});

test('an override of a column wins over one of its type', async () => {
	const table = { table: { name: 'team' }, originalName: 'name' };
	const text = await textOf('team.sql.ts', {
		...one({
			columns: [column('name', 'text', table), column('other', 'text')],
		}),
		tables: [{ rel: { name: 'team' }, columns: [column('name', 'text')] }],
		options: {
			overrides: [
				{ db_type: 'text', type: 'ByType', from: './x' },
				{ column: 'public.team.name', type: 'ByColumn', from: './x' },
			],
		},
	});
	assert.match(text, /name: ByColumn\b/);
	assert.match(text, /other: ByType\b/);
});

test('a row is a table only when it matches exactly', async () => {
	const team = { table: { name: 'team' } };
	const typeOf = async (columns: ReturnType<typeof column>[]) => {
		const text = await textOf('team.sql.ts', {
			tables: [
				{
					rel: { name: 'team' },
					columns: [
						column('team', 'uuid'),
						column('name', 'text'),
						column('note', 'text'),
					],
				},
			],
			queries: [select({ columns })],
		});
		return /Promise<(\w+)\[\]>/.exec(text)?.[1];
	};
	const id = column('team', 'uuid', team);
	const name = column('name', 'text', team);
	const note = column('note', 'text', team);
	const own = { originalName: 'name', ...team };
	const other = { table: { name: 'other' } };
	assert.equal(await typeOf([id, name, note]), 'Team');
	assert.equal(await typeOf([id]), 'string');
	const lone = await textOf('team.sql.ts', {
		tables: [{ rel: { name: 'team' }, columns: [column('team', 'uuid')] }],
		queries: [select({ columns: [id] })],
	});
	assert.match(lone, /Promise<string\[\]>/);
	const rows = {
		'in another order': [id, note, name],
		'with one more': [id, name, note, note],
		'with one less': [id, name],
		'as after an outer join': [
			id,
			column('name', 'text', { ...team, notNull: false }),
			note,
		],
		'of another table': [
			column('team', 'uuid', other),
			column('name', 'text', other),
			column('note', 'text', other),
		],
		'as in "other as name"': [
			id,
			column('name', 'text', { ...team, originalName: 'other' }),
			note,
		],
		'as in "name as title"': [id, column('title', 'text', own), note],
		'of a CTE named team': [id, column('name', 'integer', team), note],
		'of lists': [id, column('name', 'text', { ...team, isArray: true }), note],
	};
	const types = Object.entries(rows).map(async ([why, columns]) => {
		assert.equal(await typeOf(columns), 'SelectAllRow', why);
	});
	await Promise.all(types);
});

test('models no query uses can be left out, whatever they hold', async () => {
	const own = column('role', 'role', { table: { name: 'team' } });
	const embed = column('user', '', { embedTable: { name: 'user' } });
	const setup = {
		tables: [
			{ rel: { name: 'team' }, columns: [own] },
			{ rel: { name: 'user' }, columns: [column('user', 'uuid')] },
			{
				rel: { name: 'matrix' },
				columns: [column('cells', 'text', { arrayDims: 2 })],
			},
		],
		enums: [
			{ name: 'role', vals: ['owner'] },
			{ name: 'mood', vals: ['happy'] },
		],
		queries: [
			select({ columns: [own] }),
			select({ name: 'SelectUsers', columns: [embed] }),
		],
	};
	await assert.rejects(run(setup), /array of arrays/);
	const text = await textOf('models.ts', {
		...setup,
		options: { omit_unused_models: true },
	});
	const types = [...text.matchAll(/export type (\w+)/g)].map(
		([, name]) => name,
	);
	assert.deepEqual(types, ['Role', 'Team', 'User']);
	const mood = await textOf('models.ts', { enums: setup.enums });
	assert.match(mood, /export type Mood/);
});

test('imports are in the order simple-import-sort wants', async () => {
	const from = ['./b', 'ulid', '../../z', '../a', '@scope/x', './a10', './a9'];
	const text = await textOf('team.sql.ts', {
		...one({ columns: from.map((_, index) => column('c', `t${index}`)) }),
		options: {
			overrides: from.map((path, index) => ({
				db_type: `t${index}`,
				type: `T${index}`,
				from: path,
				decode: `decode${index}`,
			})),
		},
	});
	const messages = new Linter().verify(text, {
		languageOptions: { parser: ts.parser },
		plugins: { sort: simpleImportSort },
		rules: { 'sort/imports': 'error' },
	});
	assert.deepEqual(messages, []);
	assert.match(text, /@scope/);
});

test('parameters are sent in the order of their numbers', async () => {
	const text = await textOf(
		'team.sql.ts',
		one({
			params: [
				{ number: 2, column: column('second', 'text') },
				{ number: 1, column: column('first', 'text') },
			],
		}),
	);
	assert.match(text, /\[\s*params\.first,\s*params\.second,?\s*\]/);
});

test('a ? in a string, a name or a comment is no parameter', async () => {
	const kept = `'?1' "?1" \`?1\` [?1] /* ?1 ' */`;
	const text = await textOf('team.sql.ts', {
		engine: 'sqlite',
		...one({
			text: `select ${kept}, ?2 -- it's ?1\n, ?1, ?2`,
			params: [
				{ number: 1, column: column('first', 'text') },
				{ number: 2, column: column('second', 'text') },
			],
		}),
	});
	const sent = text.replaceAll('\\`', '`');
	assert(sent.includes(`select ${kept}, ? -- it's ?1\n, ?, ?`), sent);
	assert.match(
		text,
		/\[\s*params\.second,\s*params\.first,\s*params\.second,?\s*\]/,
	);
	assert.match(text, /second: string;\s*first: string/);
});

test("sqlc's quirks with MySQL's parameters", async () => {
	const named = (name: string, type: string, more: ColumnMore = {}) =>
		column(name, type, { isNamedParam: true, ...more });
	const between = [1, 1, 2, 2].map((number) => ({
		number,
		column: named(number === 1 ? 'low' : 'high', 'int'),
	}));
	const text = await textOf('team.sql.ts', {
		engine: 'mysql',
		...one({
			text: "select 'a\\\\'?' -- ?\nbetween ? and ? # it's ?\n, ? > 1--?, ?",
			params: [
				...between,
				// Numbers follow no order.
				{ number: 9, column: named('low', 'int', { notNull: false }) },
				{ number: 5, column: column('low', 'text') },
				{ number: 4, column: column('low', 'int') },
			],
		}),
	});
	assert.match(
		text,
		/low: number;\s*high: number;\s*low2: string;\s*low3: number/,
	);
	const sent = [...text.matchAll(/params\.(\w+)/g)].map(([, name]) => name);
	assert.deepEqual(sent, ['low', 'high', 'low', 'low2', 'low3']);
});

test('what MySQL has instead of booleans and sets', async () => {
	const labels = column('labels', 'team_labels', { length: 8 });
	// In bytes, of which an é has two.
	const size = column('size', 'team_size', { length: 8 });
	const setup = {
		engine: 'mysql',
		tables: [{ rel: { name: 'team' }, columns: [labels, size] }],
		enums: [
			{ name: 'team_labels', vals: ['new', 'sale'] },
			{ name: 'team_size', vals: ['modéré', 'big'] },
		],
	};
	const text = await textOf('models.ts', setup);
	assert.match(text, /labels: string;/);
	assert.match(text, /size: TeamSize\b/);
	assert.doesNotMatch(text, /TeamLabels/);
	const query = await textOf('team.sql.ts', {
		engine: 'mysql',
		...one({
			columns: [
				column('a', 'tinyint', { length: 1 }),
				column('b', 'tinyint', { length: 4 }),
				column('c', 'bigint unsigned'),
			],
		}),
		...override([
			{ db_type: 'boolean', type: 'Bool', from: './x' },
			{ db_type: 'tinyint', type: 'Tiny', from: './x' },
			{ db_type: 'bigint', type: 'Big', from: './x' },
		]),
	});
	assert.match(query, /a: Bool;\s*b: Tiny;\s*c: Big\b/);
	const id = await textOf('team.sql.ts', {
		engine: 'mysql',
		...one({ cmd: ':execlastid' }),
		...override([{ db_type: 'bigint', type: 'Big', from: './x' }]),
	});
	assert.match(id, /Promise<Big>/);
	assert.match(id, / as Big/);
	assert.match(id, /import type \{ Big \} from/);
});

test('a list is never null, though its column can be', async () => {
	const ids = column('ids', 'text', { isSqlcSlice: true, notNull: false });
	const text = await textOf('team.sql.ts', {
		engine: 'sqlite',
		...one({
			text: 'select name from team where id in (/*SLICE:ids*/?)',
			params: [{ number: 1, column: ids }],
		}),
	});
	assert.match(text, /ids: string\[\];/);
});

test('names', () => {
	const { type, property } = createNamer(['url', 'ID']);
	assert.equal(property('user_id'), 'userID');
	assert.equal(property('url_path'), 'urlPath');
	assert.equal(property('userName'), 'userName');
	assert.equal(property('ALL_CAPS'), 'allCaps');
	assert.equal(property('?column?'), 'column');
	assert.equal(property('??'), '');
	assert.equal(type('image_url'), 'ImageURL');
	assert.equal(type('2fa'), '_2fa');
	assert.equal(lowerFirst('SelectOne'), 'selectOne');
	assert.equal(lowerFirst('HTTPLog'), 'httpLog');
	assert.deepEqual(numberRepeats(['a', 'a2', 'a', 'a']), [
		'a',
		'a2',
		'a3',
		'a4',
	]);
	assert.deepEqual(numberRepeats(['id', 'id', 'id2']), ['id', 'id3', 'id2']);
});

const styles: Record<string, prettier.Options> = {
	defaults: {},
	tabs: {
		useTabs: true,
		singleQuote: true,
		experimentalTernaries: true,
		bracketSameLine: true,
		singleAttributePerLine: true,
	},
	narrow: { printWidth: 40, semi: false, trailingComma: 'none' },
	wide: { printWidth: 200, arrowParens: 'avoid', quoteProps: 'consistent' },
	twice: { printWidth: 50, experimentalOperatorPosition: 'start' },
	odd: { tabWidth: 3, bracketSpacing: false, objectWrap: 'collapse' },
};

/** A folder with nothing but this repo's Prettier installed. */
async function projectWithPrettier(): Promise<string> {
	const root = await mkdtemp(join(tmpdir(), 'project-'));
	await mkdir(join(root, 'node_modules'));
	await symlink(
		join(home, 'node_modules', 'prettier'),
		join(root, 'node_modules', 'prettier'),
	);
	return root;
}

Object.entries(styles).forEach(([name, style]) =>
	test(`satisfies the project's Prettier: ${name}`, async () => {
		const root = await projectWithPrettier();
		await writeFile(join(root, '.prettierrc.json'), JSON.stringify(style));
		const folder = join(root, 'src', 'db');
		const params = ['first', 'second', 'third'].map((name, index) => ({
			number: index + 1,
			column: column(name, 'timestamptz', { notNull: false }),
		}));
		const columns = [column('a', 'text'), column('b-c', 'jsonb')];
		const files = await run({
			folder,
			options: { prettier: true },
			tables: [{ rel: { name: 'team' }, columns }],
			queries: [select({ params, columns }), select({ name: 'Delete' })],
		});
		assert.equal(files.length, 3);
		const checks = files.map(({ name, text }) =>
			prettier.check(text, { ...style, filepath: join(folder, name) }),
		);
		assert.deepEqual(await Promise.all(checks), [true, true, true]);
	}),
);

test('formats with the config file that was asked for', async () => {
	const root = await projectWithPrettier();
	await writeFile(join(root, '.prettierrc.json'), '{"semi":true}');
	await writeFile(join(root, 'other.json'), '{"semi":false,"tabWidth":3}');
	process.chdir(root);
	const setup = { folder: 'db', options: { prettier: 'other.json' } };
	assert.match(await textOf('team.sql.ts', setup), /^ {3}return rows.*\)$/m);
});

test('without the option, Prettier is not used', async () => {
	const root = await mkdtemp(join(tmpdir(), 'plain-'));
	process.chdir(root);
	await writeFile(join(root, '.prettierrc.json'), '{"semi":false}');
	const folder = join(root, 'db');
	const text = await textOf('team.sql.ts', { folder });
	assert.match(text, /^\treturn rows.*;$/m);
	assert.equal(
		await textOf('team.sql.ts', { folder, options: { prettier: false } }),
		text,
	);
	const setup = { folder, options: { prettier: true } };
	await assert.rejects(run(setup), {
		name: 'Refusal',
		message: /no prettier is installed for/,
	});
});

test('uses the Prettier of the project, when the output is outside it', async () => {
	process.chdir(await projectWithPrettier());
	const folder = await mkdtemp(join(tmpdir(), 'outside-'));
	const text = await textOf('team.sql.ts', {
		folder,
		options: { prettier: true },
	});
	assert.match(text, /^ {2}return rows/m);
});

test('reads .editorconfig, as the Prettier command does', async () => {
	const root = await projectWithPrettier();
	await writeFile(
		join(root, '.editorconfig'),
		'root = true\n[*]\nindent_style = tab\n',
	);
	const text = await textOf('team.sql.ts', {
		folder: join(root, 'db'),
		options: { prettier: true },
	});
	assert.match(text, /^\treturn rows/m);
});

test("uses the project's own Prettier and its plugins", async () => {
	const root = await mkdtemp(join(tmpdir(), 'own-'));
	const install = async (name: string, code: string) => {
		const folder = join(root, 'node_modules', name);
		await mkdir(folder, { recursive: true });
		await writeFile(
			join(folder, 'package.json'),
			JSON.stringify({ name, type: 'module', exports: './index.js' }),
		);
		await writeFile(join(folder, 'index.js'), code);
	};
	await install(
		'prettier',
		`export * from ${JSON.stringify(import.meta.resolve('prettier'))};
		import * as real from ${JSON.stringify(import.meta.resolve('prettier'))};
		export const format = async (text, options) =>
			'// own\\n' + (await real.format(text, options));`,
	);
	await install(
		'prettier-plugin-mine',
		'process.env.PLUGIN_LOADED = "yes"; export const languages = [];',
	);
	await writeFile(
		join(root, '.prettierrc.json'),
		JSON.stringify({ plugins: ['prettier-plugin-mine'] }),
	);
	const text = await textOf('team.sql.ts', {
		folder: join(root, 'db'),
		options: { prettier: true },
	});
	assert.match(text, /^\/\/ own\n/);
	assert.equal(process.env['PLUGIN_LOADED'], 'yes');
});
