/** Reads a time that is stored as seconds since 1970. */
export const decodeTime = (seconds: unknown): Date =>
	new Date(Number(seconds) * 1000);

export const encodeTime = (time: Date): bigint =>
	BigInt(Math.floor(time.getTime() / 1000));
