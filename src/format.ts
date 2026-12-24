import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { Options } from 'prettier';

import { Refusal } from './refusal.ts';
import type { SourceFile } from './write.ts';

type Prettier = typeof import('prettier');

/**
 * Formats files that go in `folder` as the project's own `prettier --write`
 * would: with its version, its plugins, and `config` or the config it finds.
 */
export async function formatFiles(
	folder: string,
	files: SourceFile[],
	config: string | undefined,
): Promise<SourceFile[]> {
	if (config !== undefined && !existsSync(config)) {
		throw new Refusal(`option prettier: there is no ${config}`);
	}
	const prettier = await loadPrettier(folder);
	const sample = join(folder, 'models.ts');
	const configFile = config ?? (await prettier.resolveConfigFile(sample));
	// Prettier looks for a config's plugins from the working directory.
	if (configFile) process.chdir(dirname(configFile));
	return Promise.all(
		files.map(async ({ name, text }) => {
			const filepath = join(folder, name);
			const options = await prettier.resolveConfig(filepath, {
				editorconfig: true,
				...(config !== undefined && { config }),
			});
			return {
				name,
				text: await formatFully(prettier, text, { ...options, filepath }),
			};
		}),
	);
}

/** Some configs need a second pass before `prettier --check` is satisfied. */
async function formatFully(
	prettier: Prettier,
	text: string,
	options: Options,
	passes = 5,
): Promise<string> {
	const formatted = await prettier.format(text, options);
	return formatted === text || passes === 1 ?
			formatted
		:	formatFully(prettier, formatted, options, passes - 1);
}

async function loadPrettier(folder: string): Promise<Prettier> {
	const { resolve } = createRequire(import.meta.url);
	try {
		// `folder` can be outside the project that runs sqlc.
		const path = resolve('prettier', { paths: [folder, process.cwd()] });
		const loaded = await import(pathToFileURL(path).href);
		return loaded.default ?? loaded;
	} catch (error) {
		const code = error instanceof Error && 'code' in error && error.code;
		if (code !== 'MODULE_NOT_FOUND') throw error;
		throw new Refusal(
			`option prettier: no prettier is installed for ${folder} or ${process.cwd()}`,
		);
	}
}
