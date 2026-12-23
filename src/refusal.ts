/** Something the plugin won't generate. sqlc shows the message as it is. */
export class Refusal extends Error {
	override name = 'Refusal';
}
