export type Meta = { isbn: string; editions: number[] };

export function parseMeta(value: unknown): Meta {
	if (
		typeof value === 'object' &&
		value !== null &&
		'isbn' in value &&
		typeof value.isbn === 'string' &&
		'editions' in value &&
		Array.isArray(value.editions)
	) {
		return { isbn: value.isbn, editions: value.editions.map(Number) };
	}
	throw new Error('not a Meta');
}

export type Note = { text: string };
