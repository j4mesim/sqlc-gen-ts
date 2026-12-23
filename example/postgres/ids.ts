/** A UUID that is known to be an author's. */
export type AuthorID = string & { readonly kind: 'author' };

export function decodeAuthorID(uuid: string): AuthorID {
	return `author:${uuid}` as AuthorID;
}

export function encodeAuthorID(id: AuthorID): string {
	return id.replace('author:', '');
}
