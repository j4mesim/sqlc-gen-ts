import type { Engine, EngineScalar } from './engine.ts';
import { placeMarks } from './place.ts';
import type { Query } from './proto/codegen_pb.ts';
import { Refusal } from './refusal.ts';

/** `varchar(200)` holds what `varchar` does. */
const normalizeType = (name: string): string =>
	name.toLowerCase().replace(/\s*\(.*$/, '');

/** SQLite takes any name as a type. These are the ones sqlc knows. */
function scalar(name: string): EngineScalar | undefined {
	switch (name) {
		case 'int':
		case 'integer':
		case 'tinyint':
		case 'smallint':
		case 'mediumint':
		case 'int2':
			return {
				type: 'number',
				decode: 'sqlc.asInteger',
				encode: 'sqlc.encodeInteger',
			};
		case 'bigint':
		case 'int8':
		case 'unsignedbigint':
			return {
				type: 'string',
				decode: 'sqlc.asBigInteger',
				encode: 'sqlc.encodeInteger',
			};
		case 'bool':
		case 'boolean':
			return {
				type: 'boolean',
				decode: 'sqlc.asBoolean',
				encode: 'sqlc.encodeBoolean',
			};
		case 'real':
		case 'double':
		case 'double precision':
		case 'doubleprecision':
		case 'float':
		case 'decimal':
		case 'numeric':
			return { type: 'number', decode: 'sqlc.asNumber', encode: undefined };
		case 'blob':
			return { type: 'Buffer', decode: 'sqlc.asBytes', encode: undefined };
		case 'json':
			return {
				type: 'unknown',
				decode: 'sqlc.asJSON',
				encode: 'sqlc.encodeJSON',
			};
		case 'text':
		case 'varchar':
		case 'character':
		case 'char':
		case 'nchar':
		case 'nvarchar':
		case 'varyingcharacter':
		case 'nativecharacter':
		case 'clob':
		case 'date':
		case 'datetime':
		case 'time':
		case 'timestamp':
			return { type: 'string', decode: 'sqlc.asText', encode: undefined };
		default:
			return undefined;
	}
}

// Strings, quoted names and comments come first, as a ? in them is text.
const marks =
	/'[^']*'|"[^"]*"|`[^`]*`|\[[^\]]*\]|--[^\n]*|\/\*SLICE:([^*]*)\*\/\?|\/\*[^]*?\*\/|\?(\d*)|(sqlc\.n?arg\([^)]*\)|(?<!\w)[@:$][a-z_]\w*)/gi;

function place(query: Query) {
	const { name, params } = query;
	const isMixed = params.some(({ column }) => column?.isSqlcSlice);
	let bare = 0;
	return placeMarks(query, marks, ({ slice, number }) => {
		if (slice === undefined && number === undefined && isMixed) {
			throw new Refusal(
				`${name} uses ? beside sqlc.slice; name every parameter, as in @name`,
			);
		}
		bare += slice === undefined && number === undefined ? 1 : 0;
		const column = params.find((param) =>
			slice === undefined ?
				param.number === (number ?? bare)
			:	param.column?.isSqlcSlice && param.column.name === slice,
		)?.column;
		if (column) return column;
		throw new Refusal(`${name}: sqlc loses the parameter ?${number ?? bare}`);
	});
}

export const sqlite: Engine = {
	runtime: ['sqlite.ts', 'lists.ts', 'shared.ts'],
	isSync: true,
	isText: false,
	defaultSchema: 'main',
	castHint: 'cast(... as text)',
	hasSlices: true,
	hasInsertID: false,
	normalizeType,
	typeOf: ({ type }) => normalizeType(type?.name ?? ''),
	scalar,
	isSet: () => false,
	refusedArrays: [],
	place,
};
