import type { Placed } from './engine.ts';
import type { Column } from './proto/codegen_pb.ts';

/** What `sqlc.ts` replaces with a `?` for each item. */
const listMark = '/*LIST*/?';

/** A `?` in SQL: with a number, for a `sqlc.slice`, or neither. */
export type Mark = { number?: number; slice?: string };

/**
 * Gives every parameter a plain `?`, in the order of the text: drivers don't
 * take a number, and a list isn't one parameter. `find` tells a mark's
 * parameter; one that is found again is only passed once.
 */
export function placeMarks(
	text: string,
	pattern: RegExp,
	find: (mark: Mark) => Column,
): Placed {
	const params: Column[] = [];
	const order: number[] = [];
	const placed = text.replace(
		pattern,
		(found, slice: string | undefined, number: string | undefined) => {
			// A string, a quoted name or a comment.
			if (slice === undefined && !found.startsWith('?')) return found;
			const column = find({
				...(slice === undefined ? {} : { slice }),
				...(number ? { number: Number(number) } : {}),
			});
			if (!params.includes(column)) params.push(column);
			order.push(params.indexOf(column));
			return slice === undefined ? '?' : listMark;
		},
	);
	return { text: placed, params, order };
}
