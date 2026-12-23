import { create } from '@bufbuild/protobuf';

import { type Engine, findEngine } from './engine.ts';
import {
	createNamer,
	isReserved,
	lowerFirst,
	type Namer,
	numberRepeats,
} from './names.ts';
import { type Options, type Override } from './options.ts';
import {
	type Column,
	ColumnSchema,
	type GenerateRequest,
	type Identifier,
	type Query,
	type Schema,
} from './proto/codegen_pb.ts';
import { Refusal } from './refusal.ts';

/** A name a generated file imports. */
export type Import = { from: string; name: string; isType: boolean };

/** One element: a column's value, or an array column's item. */
export type Scalar = {
	type: string;
	/** Functions to call in turn, from PostgreSQL's text to the value. */
	decode: string[];
	/** Whether what `decode` gives has to be asserted to be a `type`. */
	assert: boolean;
	/** Functions to call in turn, from the value to what pg sends. */
	encode: string[];
	imports: Import[];
};

export type Field = {
	property: string;
	/** What an error calls it. */
	label: string;
	comment: string;
	nullable: boolean;
	array: boolean;
	scalar: Scalar;
};

export type Model = {
	type: string;
	decode: string;
	comment: string;
	fields: Field[];
};

export type Enum = {
	type: string;
	name: string;
	constant: string;
	decode: string;
	comment: string;
	values: string[];
};

/** Part of a row: one column, or a whole table by `sqlc.embed`. */
export type Part =
	| { kind: 'field'; field: Field }
	| { kind: 'embed'; property: string; model: Model };

export type Result =
	/** The row is exactly a table's. */
	| { kind: 'model'; model: Model }
	/** One column, given by itself. */
	| { kind: 'value'; field: Field }
	| { kind: 'row'; type: string; parts: Part[] };

export type Command =
	| { kind: 'exec' | 'execrows' }
	| { kind: 'execlastid'; id: Scalar }
	| { kind: 'one' | 'many'; result: Result };

export type QueryPlan = {
	name: string;
	functionName: string;
	constant: string;
	sql: string;
	comment: string;
	paramsType: string;
	/** What the caller passes. */
	params: Field[];
	/** What is sent: a parameter used twice can be here twice. */
	values: Field[];
	command: Command;
};

export type Plan = {
	engine: Engine;
	enums: Enum[];
	models: Model[];
	files: { name: string; queries: QueryPlan[] }[];
	importExtension: Options['importExtension'];
	/** Writes a global's name, which a table's type may have taken. */
	global: (name: string) => string;
};

type Table = { rel: Identifier; columns: Column[]; model: Model };
type Context = {
	engine: Engine;
	defaultSchema: string;
	overrides: Override[];
	namer: Namer;
	/** One without a plan is a set, which is a text. */
	enums: { schema: string; name: string; plan: Enum | undefined }[];
	global: (name: string) => string;
	/** How the generated files import `models`. */
	models: string;
};

/** Decides everything that is written. Every refusal is made here. */
export function createPlan(request: GenerateRequest, options: Options): Plan {
	const engine = findEngine(request.settings?.engine ?? '');
	const catalog = request.catalog;
	const defaultSchema = catalog?.defaultSchema || engine.defaultSchema;
	const namer = createNamer(options.initialisms);
	const typeName = (schema: string, name: string) =>
		namer.type(
			schema === defaultSchema || schema === '' ? name : `${schema}_${name}`,
		);
	const schemas = (catalog?.schemas ?? []).filter(
		({ name }) => name !== 'pg_catalog' && name !== 'information_schema',
	);
	const enums = schemas.flatMap((schema) =>
		schema.enums.map((found) => {
			const type = typeName(schema.name, found.name);
			const plan: Enum = {
				type,
				name: found.name,
				constant: `${lowerFirst(type)}Values`,
				decode: `as${type}`,
				comment: found.comment,
				values: found.vals,
			};
			const isSet = schema.tables.some(({ columns }) =>
				columns.some(
					(column) =>
						column.type?.name === found.name &&
						engine.isSet(column, found.vals),
				),
			);
			return {
				schema: schema.name,
				name: found.name,
				plan: isSet ? undefined : plan,
			};
		}),
	);
	refuseUnknownColumns(options.overrides, schemas, defaultSchema);
	const isUsed = (rel: Identifier, columns: Column[]) =>
		request.queries.some(
			(query) =>
				isWholeTable({ engine, defaultSchema }, { rel, columns }, query) ||
				query.columns.some(
					({ embedTable }) =>
						embedTable && sameTable({ engine, defaultSchema }, embedTable, rel),
				),
		);
	// Left out before they are planned, so what they hold can't be refused.
	const tables = schemas.flatMap((schema) =>
		schema.tables.flatMap(({ rel, columns, comment }) => {
			if (!rel || (options.omitUnusedModels && !isUsed(rel, columns)))
				return [];
			return [{ rel, columns, comment, type: typeName(schema.name, rel.name) }];
		}),
	);
	const taken = new Set([
		...enums.flatMap(({ plan }) => plan?.type ?? []),
		...tables.map(({ type }) => type),
	]);
	const context: Context = {
		engine,
		defaultSchema,
		overrides: options.overrides,
		namer,
		enums,
		global: (name) => (taken.has(name) ? `globalThis.${name}` : name),
		models: `./models${extension(options.importExtension)}`,
	};
	const models = tables.map(({ rel, columns, comment, type }): Table => {
		const fields = planFields(context, rel.name, columns);
		return {
			rel,
			columns,
			model: { type, decode: `to${type}`, comment, fields },
		};
	});
	const names = [...new Set(request.queries.map(({ filename }) => filename))];
	const files = names.map((name) => ({
		name,
		queries: request.queries
			.filter(({ filename }) => filename === name)
			.map((query) => planQuery(context, models, query)),
	}));
	const used = new Set([
		...files.flatMap(({ queries }) => queries.flatMap(importedNames)),
		...models.flatMap(({ model }) =>
			model.fields.flatMap(({ scalar }) =>
				scalar.imports.map(({ name }) => name),
			),
		),
	]);
	const usedEnums = enums
		.flatMap(({ plan }) => plan ?? [])
		.filter(
			({ type, decode }) =>
				!options.omitUnusedModels || used.has(type) || used.has(decode),
		);
	refuseRepeats('models', [
		'sqlc',
		...usedEnums.flatMap((item) => [item.type, item.constant, item.decode]),
		...models.flatMap(({ model }) => [model.type, model.decode]),
		...distinctNames(
			models.flatMap(({ model }) => modelImports(context.models, model)),
		),
	]);
	files.forEach(({ name, queries }) => {
		refuseRepeats(name, [
			'sqlc',
			...distinctNames(
				queries.flatMap((query) => queryImports(context.models, query)),
			),
			...queries.flatMap(declaredNames),
		]);
	});
	return {
		engine,
		enums: usedEnums,
		models: models.map(({ model }) => model),
		files,
		importExtension: options.importExtension,
		global: context.global,
	};
}

/** A misspelled column would otherwise go unnoticed. */
function refuseUnknownColumns(
	overrides: Override[],
	schemas: Schema[],
	defaultSchema: string,
) {
	const known = schemas.flatMap((schema) =>
		schema.tables.flatMap(({ rel, columns }) =>
			columns.flatMap(({ name }) => [
				`${schema.name}.${rel?.name}.${name}`,
				...(schema.name === defaultSchema ? [`${rel?.name}.${name}`] : []),
			]),
		),
	);
	overrides.forEach(({ target }) => {
		if (!('column' in target) || known.includes(target.column)) return;
		throw new Refusal(
			`override: there is no column ${target.column}; ` +
				'write table.column, or schema.table.column',
		);
	});
}

export const extension = (kind: Options['importExtension']): string =>
	kind === 'none' ? '' : `.${kind}`;

function planQuery(context: Context, tables: Table[], query: Query): QueryPlan {
	const functionName = lowerFirst(query.name);
	const columns = query.params.flatMap(({ column }) =>
		column ? [column] : [],
	);
	const slice = columns.find((column) => column.isSqlcSlice);
	if (slice && !context.engine.hasSlices) {
		throw new Refusal(
			`${query.name}: use "= any(@${slice.name}::${slice.type?.name}[])" for a list; ` +
				'sqlc.slice is not for PostgreSQL',
		);
	}
	const { text, params, order } = context.engine.place(query);
	const fields = planFields(context, query.name, params);
	return {
		name: query.name,
		functionName,
		constant: `${functionName}SQL`,
		sql: `-- name: ${query.name} ${query.cmd}\n${text}`,
		comment: query.comments.join('\n'),
		paramsType: `${query.name}Params`,
		params: fields,
		values: order.flatMap((index) => fields[index] ?? []),
		command: planCommand(context, tables, query),
	};
}

function planCommand(context: Context, tables: Table[], query: Query): Command {
	switch (query.cmd) {
		case ':exec':
			return { kind: 'exec' };
		case ':execrows':
			return { kind: 'execrows' };
		case ':execlastid':
			if (!context.engine.hasInsertID) {
				throw new Refusal(
					`${query.name}: :execlastid is only for MySQL; use :one with returning`,
				);
			}
			return { kind: 'execlastid', id: planInsertID(context, query) };
		case ':one':
		case ':many': {
			if (query.columns.length === 0) {
				throw new Refusal(
					`${query.name} is ${query.cmd} but returns no columns`,
				);
			}
			return {
				kind: query.cmd === ':one' ? 'one' : 'many',
				result: planResult(context, tables, query),
			};
		}
		default:
			throw new Refusal(
				`${query.name}: ${query.cmd} is not supported; ` +
					'use :one, :many, :exec or :execrows',
			);
	}
}

/** The id is as a `bigint` column is, with its override. */
function planInsertID(context: Context, { name }: Query): Scalar {
	const column = create(ColumnSchema, {
		name: 'id',
		notNull: true,
		type: { name: 'bigint' },
	});
	return planScalar(context, `${name}.id`, column, false);
}

function planResult(context: Context, tables: Table[], query: Query): Result {
	const whole = tables.find((table) => isWholeTable(context, table, query));
	if (whole && query.columns.length > 1) {
		return { kind: 'model', model: whole.model };
	}

	const embeds = query.columns.map(({ embedTable }) => {
		if (!embedTable) return undefined;
		const table = tables.find(({ rel }) => sameTable(context, rel, embedTable));
		if (table) return table.model;
		throw new Refusal(`${query.name}: no table ${embedTable.name} to embed`);
	});
	const properties = planProperties(context, query.columns);
	const parts = query.columns.map((column, index): Part => {
		const property = properties[index] ?? '';
		const model = embeds[index];
		return model ?
				{ kind: 'embed', property, model }
			:	{
					kind: 'field',
					field: planField(context, query.name, property, column),
				};
	});
	const [first] = parts;
	if (parts.length === 1 && first?.kind === 'field') {
		return { kind: 'value', field: first.field };
	}
	if (parts.length === 1 && first?.kind === 'embed') {
		return { kind: 'model', model: first.model };
	}
	return { kind: 'row', type: `${query.name}Row`, parts };
}

function isWholeTable(
	context: Pick<Context, 'engine' | 'defaultSchema'>,
	table: Pick<Table, 'rel' | 'columns'>,
	query: Query,
): boolean {
	return (
		query.columns.length === table.columns.length &&
		query.columns.every((column, index) => {
			const own = table.columns[index];
			return (
				column.table !== undefined &&
				sameTable(context, column.table, table.rel) &&
				column.name === own?.name &&
				// An alias, or a CTE named like the table, can change what it holds.
				(column.originalName || column.name) === own.name &&
				sameType(context, column, own) &&
				// An outer join can make a column null that never is in its table.
				column.notNull === own.notNull
			);
		})
	);
}

function sameType(
	{ engine }: Pick<Context, 'engine'>,
	a: Column,
	b: Column,
): boolean {
	const typeOf = (column: Column) => {
		const { type, isArray, arrayDims } = column;
		return [
			type?.schema.replace(/^pg_catalog$/, ''),
			engine.typeOf(column),
			isArray || arrayDims > 0,
		].join();
	};
	return typeOf(a) === typeOf(b);
}

function sameTable(
	context: Pick<Context, 'engine' | 'defaultSchema'>,
	a: Identifier,
	b: Identifier,
): boolean {
	const schema = (table: Identifier) => table.schema || context.defaultSchema;
	return a.name === b.name && schema(a) === schema(b);
}

function planFields(
	context: Context,
	owner: string,
	columns: Column[],
): Field[] {
	const properties = planProperties(context, columns);
	return columns.map((column, index) =>
		planField(context, owner, properties[index] ?? '', column),
	);
}

function planProperties(context: Context, columns: Column[]): string[] {
	return numberRepeats(
		columns.map(
			({ name }, index) => context.namer.property(name) || `column${index + 1}`,
		),
	);
}

function planField(
	context: Context,
	owner: string,
	property: string,
	column: Column,
): Field {
	const label = `${owner}.${column.name || property}`;
	if (column.arrayDims > 1) {
		throw new Refusal(`${label} is an array of arrays; use jsonb instead`);
	}
	const array = column.isArray || column.arrayDims > 0;
	const isList = array || column.isSqlcSlice;
	const scalar = planScalar(context, label, column, array);
	// Nothing rules out a null in a value of an unknown type.
	const isUnknown = !isList && scalar.type === 'unknown' && isUntyped(column);
	return {
		property,
		label,
		comment: column.comment,
		nullable: isUnknown || (!column.notNull && !column.isSqlcSlice),
		array: isList,
		scalar,
	};
}

function planScalar(
	context: Context,
	label: string,
	column: Column,
	array: boolean,
): Scalar {
	const override = findOverride(context, column);
	if (!override && isUntyped(column)) return unknownValue(context.engine);
	const type = context.engine.typeOf(column);
	if (array && context.engine.refusedArrays.includes(type)) {
		throw new Refusal(`${label}: arrays of ${type} are not supported`);
	}
	const base =
		override?.raw ?
			rawValue(context.engine)
		:	planBase(context, column, override !== undefined);
	if (!override) return base;
	// Where every value is text, a text needs no step.
	const decoded = base.decode.filter(
		(step) => !context.engine.isText || step !== 'sqlc.asText',
	);
	const { from, decode, encode } = override;
	const imports = [
		{ name: override.type, isType: true },
		{ name: decode, isType: false },
		{ name: encode, isType: false },
	].flatMap(({ name, isType }): Import[] =>
		from === undefined || name === undefined || builtIns.includes(name) ?
			[]
		:	[{ from, name, isType }],
	);
	return {
		type: override.type,
		decode: decode === undefined ? base.decode : [...decoded, decode],
		assert: decode === undefined && override.type !== base.type,
		encode: encode === undefined ? base.encode : [encode, ...base.encode],
		imports: [...base.imports.filter(({ isType }) => !isType), ...imports],
	};
}

/** Whether sqlc gave up on finding the type. */
const isUntyped = ({ type }: Column): boolean =>
	['', 'any', 'anyelement', 'anyarray', 'unknown', 'record'].includes(
		(type?.name ?? '').replace(/^pg_catalog\./, ''),
	);

/** What the driver gives, for an override to turn into its type. */
const rawValue = ({ isText }: Engine): Scalar => ({
	type: isText ? 'string' : 'sqlc.Value',
	decode: isText ? ['sqlc.asText'] : [],
	assert: false,
	encode: [],
	imports: [],
});

/** What the driver gives, for the caller to check. */
const unknownValue = (engine: Engine): Scalar => ({
	...rawValue(engine),
	type: 'unknown',
});

/** Never imported, so that a `from` can hold only the functions. */
const builtIns = [
	'any',
	'bigint',
	'boolean',
	'null',
	'number',
	'object',
	'string',
	'symbol',
	'undefined',
	'unknown',
	'BigInt',
	'Boolean',
	'Buffer',
	'Date',
	'Number',
	'String',
];

function planBase(
	context: Context,
	column: Column,
	isOverridden: boolean,
): Scalar {
	const { engine } = context;
	const known = findEnum(context, column);
	const found = known?.plan;
	if (found) {
		return {
			type: found.type,
			decode: [found.decode],
			assert: false,
			encode: [],
			imports: [
				{ from: context.models, name: found.type, isType: true },
				{ from: context.models, name: found.decode, isType: false },
			],
		};
	}
	const scalar = engine.scalar(known ? 'text' : engine.typeOf(column));
	if (!scalar) {
		return isOverridden ? rawValue(engine) : unknownValue(engine);
	}
	return {
		type:
			/^[A-Z]/.test(scalar.type) ? context.global(scalar.type) : scalar.type,
		decode: [scalar.decode],
		assert: false,
		encode: scalar.encode === undefined ? [] : [scalar.encode],
		imports: [],
	};
}

/**
 * An override of the column itself wins over one of its type. Without a schema,
 * a name is one in the default schema.
 */
function findOverride(context: Context, column: Column): Override | undefined {
	const { defaultSchema, overrides } = context;
	const withSchema = (schema: string, name: string) =>
		schema === '' || schema === defaultSchema ?
			[name, `${defaultSchema}.${name}`]
		:	[`${schema}.${name}`];
	const { table } = column;
	const columnNames =
		table ?
			withSchema(
				table.schema,
				`${table.name}.${column.originalName || column.name}`,
			)
		:	[];
	const { normalizeType, typeOf } = context.engine;
	const found = findEnum(context, column);
	const typeNames =
		found ? withSchema(found.schema, found.name) : [typeOf(column)];
	return (
		overrides.find(
			({ target }) => 'column' in target && columnNames.includes(target.column),
		) ??
		overrides.find(
			({ target }) =>
				'dbType' in target &&
				(typeNames.includes(target.dbType) ||
					(!found && typeNames.includes(normalizeType(target.dbType)))),
		)
	);
}

/** sqlc puts an enum's schema apart, or in its name. */
function findEnum({ enums, defaultSchema }: Context, { type }: Column) {
	const schema = type?.schema || defaultSchema;
	return enums.find(
		(item) =>
			(item.name === type?.name && item.schema === schema) ||
			`${item.schema}.${item.name}` === type?.name,
	);
}

const importedNames = (query: QueryPlan): string[] =>
	queryImports('', query).map(({ name }) => name);

/** The names of imports, once for each file they come from. */
function distinctNames(imports: Import[]): string[] {
	const keys = new Set(imports.map(({ from, name }) => `${name} ${from}`));
	return [...keys].map((key) => key.slice(0, key.indexOf(' ')));
}

/** What the file of models uses from other files. */
export function modelImports(models: string, model: Model): Import[] {
	return model.fields.flatMap(({ scalar }) =>
		scalar.imports.filter(
			({ from, name, isType }) =>
				from !== models && (isType || scalar.decode.includes(name)),
		),
	);
}

/** What a query's code uses from other files. */
export function queryImports(models: string, query: QueryPlan): Import[] {
	const ofParams = query.params.flatMap(({ scalar }) =>
		scalar.imports.filter(
			({ name, isType }) => isType || scalar.encode.includes(name),
		),
	);
	const ofScalar = (scalar: Scalar) =>
		scalar.imports.filter(
			({ name, isType }) => isType || scalar.decode.includes(name),
		);
	const ofModel = ({ type, decode }: Model) => [
		{ from: models, name: type, isType: true },
		{ from: models, name: decode, isType: false },
	];
	if (query.command.kind === 'execlastid') {
		return [...ofParams, ...ofScalar(query.command.id)];
	}
	if (query.command.kind !== 'one' && query.command.kind !== 'many') {
		return ofParams;
	}
	const { result } = query.command;
	switch (result.kind) {
		case 'model':
			return [...ofParams, ...ofModel(result.model)];
		case 'value':
			return [...ofParams, ...ofScalar(result.field.scalar)];
		case 'row':
			return [
				...ofParams,
				...result.parts.flatMap((part) =>
					part.kind === 'embed' ?
						ofModel(part.model)
					:	ofScalar(part.field.scalar),
				),
			];
	}
}

function declaredNames(query: QueryPlan): string[] {
	const { command, params } = query;
	const isRow = 'result' in command && command.result.kind === 'row';
	return [
		query.constant,
		localName(query),
		...(params.length > 0 ? [query.paramsType] : []),
		...(isRow ? [`${query.name}Row`] : []),
	];
}

/** A query named Delete can't be declared as `delete`, only exported as it. */
export const localName = ({ functionName }: QueryPlan): string =>
	isReserved(functionName) ? `${functionName}_` : functionName;

function refuseRepeats(file: string, names: string[]) {
	const seen = new Set<string>();
	names.forEach((name) => {
		if (seen.has(name)) {
			throw new Refusal(`${file}: two things would be named ${name}`);
		}
		seen.add(name);
	});
}
