// Part of sqlc.ts where a `sqlc.slice` is as many parameters as it has items.

/** Writes a `?` for each item of each list. */
export function expandLists(
	text: string,
	values: unknown[],
): { text: string; values: unknown[] } {
	const lengths = values.flatMap((value) =>
		Array.isArray(value) ? [value.length] : [],
	);
	const marks = (length: number) =>
		// `in ()` isn't SQL everywhere. Nothing is in this, and all is not in it.
		length === 0 ?
			'select null where false'
		:	new Array(length).fill('?').join(', ');
	return {
		text: text.replaceAll('/*LIST*/?', () => marks(lengths.shift() ?? 0)),
		values: values.flat(),
	};
}
