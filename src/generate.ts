import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { formatFiles } from './format.ts';
import { parseOptions } from './options.ts';
import { createPlan } from './plan.ts';
import type { GenerateRequest } from './proto/codegen_pb.ts';
import { Refusal } from './refusal.ts';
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
	refuseOtherFolder(request);
	const folder = resolve(request.settings?.codegen?.out ?? '.');
	return formatFiles(folder, files);
}

/**
 * sqlc starts plugins in its own working directory and doesn't say where its
 * config is. From another folder, `out` would lead to the wrong Prettier config.
 */
function refuseOtherFolder({ settings }: GenerateRequest) {
	const paths = [...(settings?.schema ?? []), ...(settings?.queries ?? [])];
	const plain = paths.filter((path) => !/[*?[\]{}]/.test(path));
	if (plain.length === 0 || plain.some((path) => existsSync(path))) return;
	throw new Refusal(
		`no ${plain.join(' or ')} in ${process.cwd()}; ` +
			'run sqlc in the folder of its config file',
	);
}
