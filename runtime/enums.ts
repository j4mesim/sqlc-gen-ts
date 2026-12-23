// Part of sqlc.ts where a database has enums.

import type { Value } from './postgres.ts';
import { DecodeError } from './shared.ts';

export const asEnum =
	<T extends string>(name: string, values: readonly T[]) =>
	(text: Value): T => {
		const value = values.find((known) => known === text);
		if (value === undefined) {
			throw new DecodeError(`${JSON.stringify(text)} is not in enum ${name}`);
		}
		return value;
	};
