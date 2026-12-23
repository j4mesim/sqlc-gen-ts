import { buffer } from 'node:stream/consumers';

import { create, fromBinary, toBinary } from '@bufbuild/protobuf';

import { generate } from './generate.ts';
import {
	GenerateRequestSchema,
	GenerateResponseSchema,
} from './proto/codegen_pb.ts';
import { Refusal } from './refusal.ts';

try {
	const input = await buffer(process.stdin);
	const files = await generate(fromBinary(GenerateRequestSchema, input));
	const encoder = new TextEncoder();
	const response = create(GenerateResponseSchema, {
		files: files.map(({ name, text }) => ({
			name,
			contents: encoder.encode(text),
		})),
	});
	process.stdout.write(toBinary(GenerateResponseSchema, response));
} catch (error) {
	if (!(error instanceof Refusal)) throw error;
	process.stderr.write(`${error.message}\n`);
	process.exitCode = 1;
}
