import type { Engine, EngineScalar } from './engine.ts';

const scalar = (
	type: string,
	decode: string,
	encode?: string,
): EngineScalar => ({ type, decode, encode });

function normalizeType(name: string): string {
	const bare = name.replace(/^pg_catalog\./, '');
	return aliases[bare] ?? bare;
}

const aliases: Record<string, string> = {
	boolean: 'bool',
	smallint: 'int2',
	smallserial: 'int2',
	serial2: 'int2',
	int: 'int4',
	integer: 'int4',
	serial: 'int4',
	serial4: 'int4',
	bigint: 'int8',
	bigserial: 'int8',
	serial8: 'int8',
	real: 'float4',
	float: 'float8',
	'double precision': 'float8',
	decimal: 'numeric',
	'character varying': 'varchar',
	'timestamp with time zone': 'timestamptz',
	'timestamp without time zone': 'timestamp',
	'time with time zone': 'timetz',
	'time without time zone': 'time',
};

/**
 * Any type not listed is a `string`, as PostgreSQL writes it: a number that
 * doesn't fit in a `number`, or a date that isn't an instant and so would
 * change with the time zone as a `Date`.
 */
function postgresScalar(name: string): EngineScalar {
	switch (name) {
		case 'bool':
			return scalar('boolean', 'sqlc.asBoolean');
		case 'int2':
		case 'int4':
		case 'oid':
		case 'float4':
		case 'float8':
			return scalar('number', 'sqlc.asNumber');
		case 'json':
		case 'jsonb':
			return scalar('unknown', 'sqlc.asJSON', 'sqlc.encodeJSON');
		case 'timestamptz':
			return scalar('Date', 'sqlc.asDate', 'sqlc.encodeDate');
		case 'bytea':
			return scalar('Buffer', 'sqlc.asBytes');
		default:
			return scalar('string', 'sqlc.asText');
	}
}

export const postgres: Engine = {
	runtime: ['postgres.ts', 'enums.ts', 'shared.ts'],
	isSync: false,
	isText: true,
	defaultSchema: 'public',
	castHint: '::text',
	hasSlices: false,
	hasInsertID: false,
	normalizeType,
	typeOf: ({ type }) => normalizeType(type?.name ?? ''),
	scalar: postgresScalar,
	isSet: () => false,
	// They aren't split by commas.
	refusedArrays: ['box', 'geometry', 'geography'],
	// Its parameters have numbers, which pg takes.
	place: ({ text, params }) => {
		const columns = [...params]
			.sort((a, b) => a.number - b.number)
			.flatMap(({ column }) => column ?? []);
		return { text, params: columns, order: [...columns.keys()] };
	},
};
