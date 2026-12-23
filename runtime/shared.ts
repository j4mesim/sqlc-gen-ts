// Part of every sqlc.ts, whatever the database.

import type { Row, Value } from './postgres.ts';

/** The database answered with something the generated types don't allow. */
export class DecodeError extends Error {
	override name = 'DecodeError';
}

export function atMostOne<T>(name: string, rows: T[]): T | undefined {
	if (rows.length > 1) {
		throw new DecodeError(
			`${name} is :one but found ${String(rows.length)} rows`,
		);
	}
	return rows[0];
}

/** Decodes a column that is never null. */
export function read<T>(
	row: Row,
	index: number,
	column: string,
	decode: (value: Value) => T,
): T {
	const value = row[index];
	if (value === null || value === undefined) {
		throw new DecodeError(`${column} is null, but sqlc says it never is`);
	}
	return decode(value);
}

/** Decodes a column that can be null. */
export function readNullable<T>(
	row: Row,
	index: number,
	decode: (value: Value) => T,
): T | null {
	const value = row[index];
	return value === null || value === undefined ? null : decode(value);
}

export const asEnum =
	<T extends string>(name: string, values: readonly T[]) =>
	(text: Value): T => {
		const value = values.find((known) => known === text);
		if (value === undefined) {
			throw new DecodeError(`"${String(text)}" is not in enum ${name}`);
		}
		return value;
	};

export const encodeNullable = <T>(
	value: T | null,
	encode: (value: T) => unknown,
): unknown => (value === null ? null : encode(value));
