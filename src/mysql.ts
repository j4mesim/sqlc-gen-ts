import type { Engine, EngineScalar } from './engine.ts';
import { placeMarks } from './place.ts';
import type { Column, Query } from './proto/codegen_pb.ts';
import { Refusal } from './refusal.ts';

/** `bigint unsigned` is what a cast is called. */
function normalizeType(name: string): string {
	const lower = name.toLowerCase();
	if (/^(bool|boolean|tinyint\s*\(1\))$/.test(lower)) return 'bool';
	const bare = lower.replace(/\s*\(.*$/, '').replace(/ (un)?signed$/, '');
	return bare === 'integer' ? 'int' : bare;
}

/** MySQL has no boolean of its own: it makes one a `tinyint(1)`. */
function typeOf({ type, length }: Column): string {
	const name = normalizeType(type?.name ?? '');
	return name === 'tinyint' && length === 1 ? 'bool' : name;
}

const scalar = (
	type: string,
	decode: string,
	encode?: string,
): EngineScalar => ({ type, decode, encode });

function mysqlScalar(name: string): EngineScalar | undefined {
	switch (name) {
		case 'bool':
			return scalar('boolean', 'sqlc.asBoolean');
		case 'tinyint':
		case 'smallint':
		case 'mediumint':
		case 'int':
		case 'year':
			return scalar('number', 'sqlc.asInteger');
		case 'float':
		case 'double':
		case 'double precision':
		case 'real':
			return scalar('number', 'sqlc.asNumber');
		case 'bigint':
			return scalar('string', 'sqlc.asBigInteger');
		case 'decimal':
		case 'dec':
		case 'fixed':
		case 'numeric':
			return scalar('string', 'sqlc.asDecimal');
		case 'char':
		case 'varchar':
		case 'var_string':
		case 'tinytext':
		case 'text':
		case 'mediumtext':
		case 'longtext':
		case 'date':
		case 'datetime':
		case 'timestamp':
		case 'time':
			return scalar('string', 'sqlc.asText');
		case 'json':
			return scalar('unknown', 'sqlc.asJSON', 'sqlc.encodeJSON');
		case 'binary':
		case 'varbinary':
		case 'tinyblob':
		case 'blob':
		case 'mediumblob':
		case 'longblob':
		case 'bit':
			return scalar('Buffer', 'sqlc.asBytes');
		default:
			return undefined;
	}
}

// Strings, quoted names and comments come first, as a ? in them is text.
const marks =
	/'(?:[^'\\]|\\[^])*'|"(?:[^"\\]|\\[^])*"|`[^`]*`|#[^\n]*|--(?=\s)[^\n]*|\/\*SLICE:([^*]*)\*\/\?|\/\*[^]*?\*\/|\?()/g;

/** sqlc lists the parameters in the order of the text, without numbers in it. */
function place({ name, text, params }: Query) {
	const lost = /\bsqlc\.(?:n?arg|slice)\([^)]*\)/.exec(text);
	if (lost) {
		throw new Refusal(
			`${name}: sqlc leaves ${lost[0]} in the SQL, as it does in some places ` +
				'such as `with`; move it, or write a ? there',
		);
	}
	// One in a `between` is listed several times.
	const columns = params
		.filter(
			({ number }, index) =>
				params.findIndex((param) => param.number === number) === index,
		)
		.flatMap(({ column }) => column ?? []);
	let count = 0;
	const placed = placeMarks(text, marks, ({ slice }) => {
		const column = columns[count];
		count += 1;
		if (!column || (slice ?? column.name) !== column.name) {
			throw new Refusal(`${name}: sqlc doesn't list parameter ${count}`);
		}
		return column.isNamedParam ? findNamed(name, columns, column) : column;
	});
	if (count === columns.length) return placed;
	throw new Refusal(
		`${name}: sqlc lists ${columns.length} parameters, but the SQL has ${count}`,
	);
}

/** One name in several places is one parameter. */
function findNamed(query: string, columns: Column[], column: Column): Column {
	const same = columns.filter(
		({ name, isNamedParam }) => isNamedParam && name === column.name,
	);
	const kindOf = (column: Column) => {
		const type = typeOf(column);
		return `${mysqlScalar(type)?.type ?? type} ${column.isSqlcSlice}`;
	};
	if (same.some((other) => kindOf(other) !== kindOf(column))) {
		throw new Refusal(
			`${query}: ${column.name} has several types; ` +
				'give it a name for each, or a cast',
		);
	}
	return same.find(({ notNull }) => notNull) ?? column;
}

export const mysql: Engine = {
	runtime: ['mysql.ts', 'lists.ts', 'enums.ts', 'shared.ts'],
	isSync: false,
	isText: false,
	defaultSchema: 'public',
	castHint: 'cast(... as char)',
	hasSlices: true,
	hasInsertID: true,
	normalizeType,
	typeOf,
	scalar: mysqlScalar,
	refusedArrays: [],
	// The length of an enum is that of its longest value, and the length of a
	// set is that of all its values, in bytes.
	isSet: ({ length }, values) =>
		length > Math.max(...values.map((value) => Buffer.byteLength(value))),
	place,
};
