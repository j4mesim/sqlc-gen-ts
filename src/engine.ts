import { mysql } from './mysql.ts';
import { postgres } from './postgres.ts';
import type { Column, Query } from './proto/codegen_pb.ts';
import { Refusal } from './refusal.ts';
import { sqlite } from './sqlite.ts';

/** How a database's type is written in TypeScript, and how it is converted. */
export type EngineScalar = {
	type: string;
	/** Turns what the driver gives into `type`. */
	decode: string;
	/** Turns `type` into what the driver takes, if it doesn't take `type`. */
	encode: string | undefined;
};

/** A parameter's place in the SQL that is sent. */
export type Placed = {
	text: string;
	/** What the caller passes, each once. */
	params: Column[];
	/** What is sent, as indexes in `params`. */
	order: number[];
};

/** All that differs between databases. */
export type Engine = {
	/** The files in `runtime/` that make up `sqlc.ts`. */
	runtime: string[];
	/** Whether the driver answers without a promise. */
	isSync: boolean;
	/** Whether the driver gives every value as its text. */
	isText: boolean;
	defaultSchema: string;
	/** How to give a type to an expression that sqlc can't type. */
	castHint: string;
	/** Whether `sqlc.slice` works; PostgreSQL has arrays. */
	hasSlices: boolean;
	/** Whether a driver tells the id of a new row, for `:execlastid`. */
	hasInsertID: boolean;
	/** One name for each type: sqlc reports what the schema or query wrote. */
	normalizeType: (name: string) => string;
	/** The normalized type of a column. */
	typeOf: (column: Column) => string;
	/** Takes a normalized type. `undefined` for one that has no obvious scalar. */
	scalar: (type: string) => EngineScalar | undefined;
	/** Types whose arrays can't be read. */
	refusedArrays: string[];
	/** Whether what sqlc calls an enum holds any number of its values. */
	isSet: (column: Column, values: string[]) => boolean;
	place: (query: Query) => Placed;
};

export function findEngine(name: string): Engine {
	switch (name) {
		case 'postgresql':
			return postgres;
		case 'mysql':
			return mysql;
		case 'sqlite':
			return sqlite;
		default:
			throw new Refusal(
				`engine ${name} is not supported; use postgresql, mysql or sqlite`,
			);
	}
}
