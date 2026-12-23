/** How a PostgreSQL type is written in TypeScript, and how it is converted. */
export type Scalar = {
	type: string;
	/** An expression for a function from PostgreSQL's text to `type`. */
	decode: string;
	/** An expression for a function from `type` to what pg sends, if needed. */
	encode: string | undefined;
};

const scalar = (type: string, decode: string, encode?: string): Scalar => ({
	type,
	decode,
	encode,
});

/** One name for each type: sqlc reports what the schema or query wrote. */
export function normalizeType(name: string): string {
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
export function postgresScalar(name: string): Scalar {
	switch (normalizeType(name)) {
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

/** Whether sqlc gave up on finding the type. */
export const isUntyped = (name: string): boolean =>
	['', 'any', 'anyelement', 'anyarray', 'unknown', 'record'].includes(
		normalizeType(name),
	);
