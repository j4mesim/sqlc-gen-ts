import { isIdentifier } from './names.ts';
import { Refusal } from './refusal.ts';

/** Replaces the type of one column, or of every column of a PostgreSQL type. */
export type Override = {
	target: { dbType: string } | { column: string };
	type: string;
	/** Where to import `type`, `decode` and `encode` from, unless built in. */
	from: string | undefined;
	/** Called with what the column would have been without the override. */
	decode: string | undefined;
	encode: string | undefined;
	/** Whether to skip our own conversion, and give `decode` the text itself. */
	raw: boolean;
};

export type ImportExtension = 'none' | 'js' | 'ts';

export type Options = {
	overrides: Override[];
	importExtension: ImportExtension;
	initialisms: string[];
	omitUnusedModels: boolean;
	/** The project's Prettier formats with this config file, or the one it finds. */
	prettier: false | 'found' | { configFile: string };
};

export function parseOptions(json: string): Options {
	const options = fields('options', json === '' ? {} : JSON.parse(json), [
		'overrides',
		'import_extension',
		'initialisms',
		'omit_unused_models',
		'prettier',
	]);
	const extension = options['import_extension'] ?? 'none';
	if (extension !== 'none' && extension !== 'js' && extension !== 'ts') {
		throw new Refusal('option import_extension must be none, js or ts');
	}
	const omitUnusedModels = options['omit_unused_models'] ?? false;
	if (typeof omitUnusedModels !== 'boolean') {
		throw new Refusal('option omit_unused_models must be true or false');
	}
	return {
		omitUnusedModels,
		prettier: parsePrettier(options['prettier'] ?? false),
		overrides: list('overrides', options['overrides']).map(parseOverride),
		importExtension: extension,
		initialisms: list('initialisms', options['initialisms']).map((word) => {
			if (typeof word === 'string') return word;
			throw new Refusal('option initialisms must be a list of words');
		}),
	};
}

function parsePrettier(value: unknown): Options['prettier'] {
	if (typeof value === 'boolean') return value && 'found';
	if (typeof value === 'string' && value !== '') return { configFile: value };
	throw new Refusal('option prettier must be true, false or a config file');
}

/** What generated functions call their own variables. */
const generatedLocals = [
	'client',
	'item',
	'params',
	'row',
	'rows',
	'sqlc',
	'value',
];

function parseOverride(value: unknown): Override {
	const raw = fields('an override', value, [
		'db_type',
		'column',
		'type',
		'from',
		'decode',
		'encode',
		'raw',
	]);
	const { raw: isRaw = false } = raw;
	if (typeof isRaw !== 'boolean') {
		throw new Refusal("an override's raw must be true or false");
	}
	const text = (key: string) => {
		const found = raw[key];
		if (found === undefined) return undefined;
		if (typeof found === 'string' && found !== '') return found;
		throw new Refusal(`an override's ${key} must be a text`);
	};
	const type = text('type');
	if (type === undefined) throw new Refusal('an override needs a type');
	const [dbType, column] = [text('db_type'), text('column')];
	const [from, decode, encode] = [text('from'), text('decode'), text('encode')];
	[...(from === undefined ? [] : [type]), decode, encode].forEach((name) => {
		if (name === undefined || isIdentifier(name)) return;
		throw new Refusal(`override: "${name}" is not a name to import or call`);
	});
	[decode, encode].forEach((name) => {
		if (name === undefined || !generatedLocals.includes(name)) return;
		throw new Refusal(
			`override: generated code uses the name "${name}" itself; rename yours`,
		);
	});
	if (dbType !== undefined && column === undefined) {
		return { target: { dbType }, type, from, decode, encode, raw: isRaw };
	}
	if (column !== undefined && dbType === undefined) {
		return { target: { column }, type, from, decode, encode, raw: isRaw };
	}
	throw new Refusal(`the override to ${type} needs either db_type or column`);
}

function fields(
	what: string,
	value: unknown,
	known: string[],
): Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		throw new Refusal(`${what} must be a mapping`);
	}
	Object.keys(value).forEach((key) => {
		if (known.includes(key)) return;
		throw new Refusal(`${what}: unknown "${key}"; known: ${known.join(', ')}`);
	});
	return { ...value };
}

function list(name: string, value: unknown): unknown[] {
	if (value === undefined || value === null) return [];
	if (Array.isArray(value)) return value;
	throw new Refusal(`option ${name} must be a list`);
}
