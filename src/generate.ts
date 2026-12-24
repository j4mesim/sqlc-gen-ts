import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import type { Engine } from './engine.ts';
import { formatFiles } from './format.ts';
import { parseOptions } from './options.ts';
import { createPlan } from './plan.ts';
import type { GenerateRequest } from './proto/codegen_pb.ts';
import { Refusal } from './refusal.ts';
import { type SourceFile, writePlan } from './write.ts';

export async function generate(
	request: GenerateRequest,
): Promise<SourceFile[]> {
	const options = parseOptions(new TextDecoder().decode(request.pluginOptions));
	const plan = createPlan(request, options);
	const files = [
		{ name: 'sqlc.ts', text: await readRuntime(plan.engine) },
		...writePlan(plan),
	];
	const { prettier } = options;
	if (!prettier) return files;
	refuseOtherFolder(request);
	const folder = resolve(request.settings?.codegen?.out ?? '.');
	return formatFiles(
		folder,
		files,
		prettier === 'found' ? undefined : resolve(prettier.configFile),
	);
}

/**
 * sqlc starts plugins in its own working directory and doesn't say where its
 * config is. From another folder, paths would lead to the wrong Prettier config.
 */
function refuseOtherFolder({ settings }: GenerateRequest) {
	const paths = [...(settings?.schema ?? []), ...(settings?.queries ?? [])];
	const known = paths.map(beforePattern).filter((path) => path !== '.');
	if (known.length === 0 || known.some((path) => existsSync(path))) return;
	throw new Refusal(
		`no ${known.join(' or ')} in ${process.cwd()}; ` +
			'run sqlc in the folder of its config file, to find that of Prettier',
	);
}

/** `db/*.sql` as `db`, and a path without a pattern as it is. */
function beforePattern(path: string): string {
	const at = path.search(/[*?[\]{}]/);
	return at === -1 ? path : dirname(`${path.slice(0, at)}_`);
}

/** Puts the parts of a runtime in one file, without their imports of each other. */
async function readRuntime({ runtime }: Engine): Promise<string> {
	const parts = await Promise.all(
		runtime.map((name) =>
			readFile(new URL(`../runtime/${name}`, import.meta.url), 'utf8'),
		),
	);
	const [first = '', ...rest] = parts.map((text) =>
		text.replace(/^import .* from '\.\/.*';\n/gm, ''),
	);
	return [first, ...rest.map((text) => text.replace(/^\/\/ .*\n/, ''))].join(
		'\n',
	);
}
