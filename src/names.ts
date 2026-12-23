/** Turns SQL names into TypeScript names. */
export type Namer = {
	type: (name: string) => string;
	property: (name: string) => string;
};

/** `initialisms` are the words written in capitals, such as `url`. */
export function createNamer(initialisms: string[]): Namer {
	const capitals = new Set(initialisms.map((word) => word.toLowerCase()));
	const capitalize = (word: string) =>
		capitals.has(word.toLowerCase()) ?
			word.toUpperCase()
		:	word.charAt(0).toUpperCase() + word.slice(1);
	const type = (name: string) => {
		const joined = words(name).map(capitalize).join('');
		return /^[\p{L}_$]/u.test(joined) ? joined : `_${joined}`;
	};
	const property = (name: string) => {
		const [first = '', ...rest] = words(name);
		return lowerFirst(first) + rest.map(capitalize).join('');
	};
	return { type, property };
}

/** `SelectOne` becomes `selectOne`, and `HTTPLog` becomes `httpLog`. */
export function lowerFirst(name: string): string {
	return name.replace(/^\p{Lu}+(?!\p{Ll})|^\p{Lu}/u, (start) =>
		start.toLowerCase(),
	);
}

// A quoted name such as "userId" keeps its capitals.
function words(name: string): string[] {
	const found = name.match(/[\p{L}\p{N}$]+/gu) ?? [];
	return /\p{Ll}/u.test(name) ? found : found.map((w) => w.toLowerCase());
}

/** Numbers repeats: `id`, `id` becomes `id`, `id2`. */
export function numberRepeats(names: string[]): string[] {
	const used = new Set<string>();
	return names.map((name) => {
		let unique = name;
		// A name that is there anyway stays with its own column.
		const isTaken = () =>
			used.has(unique) || (unique !== name && names.includes(unique));
		for (let n = 2; isTaken(); n++) unique = `${name}${n}`;
		used.add(unique);
		return unique;
	});
}

const reserved = new Set(
	(
		'arguments await break case catch class const continue debugger default ' +
		'delete do else enum eval export extends false finally for function if ' +
		'implements import in instanceof interface let new null package private ' +
		'protected public return static super switch this throw true try typeof ' +
		'var void while with yield'
	).split(' '),
);

export const isReserved = (name: string): boolean => reserved.has(name);

export const isIdentifier = (name: string): boolean =>
	/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(name);
