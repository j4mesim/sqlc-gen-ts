import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { formatFiles } from './format.ts';
import { parseOptions } from './options.ts';
import { createPlan } from './plan.ts';
import type { GenerateRequest } from './proto/codegen_pb.ts';
import { type SourceFile, writePlan } from './write.ts';

const runtime = new URL('../runtime/sqlc.ts', import.meta.url);

export async function generate(
	request: GenerateRequest,
): Promise<SourceFile[]> {
	const options = parseOptions(new TextDecoder().decode(request.pluginOptions));
	const files = [
		{ name: 'sqlc.ts', text: await readFile(runtime, 'utf8') },
		...writePlan(createPlan(request, options)),
	];
	// sqlc runs plugins in the folder it was started in.
	const folder = resolve(request.settings?.codegen?.out ?? '.');
	return formatFiles(folder, files);
}
