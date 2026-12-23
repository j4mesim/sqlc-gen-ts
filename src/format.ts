import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { SourceFile } from './write.ts';

type Prettier = typeof import('prettier');

/**
 * Formats files that go in `folder` as the project's own `prettier --write`
 * would: with its version, its config and its plugins.
 */
export async function formatFiles(
	folder: string,
	files: SourceFile[],
): Promise<SourceFile[]> {
	const prettier = await loadPrettier(folder);
	const sample = join(folder, 'models.ts');
	const configFile = await prettier.resolveConfigFile(sample);
	// Prettier looks for a config's plugins from the working directory.
	if (configFile) process.chdir(dirname(configFile));
	return Promise.all(
		files.map(async ({ name, text }) => {
			const filepath = join(folder, name);
			const config = await prettier.resolveConfig(filepath, {
				editorconfig: true,
			});
			return {
				name,
				text: await prettier.format(text, { ...config, filepath }),
			};
		}),
	);
}

async function loadPrettier(folder: string): Promise<Prettier> {
	const project = createRequire(join(folder, 'models.ts'));
	try {
		const path = project.resolve('prettier');
		const loaded = await import(pathToFileURL(path).href);
		return loaded.default ?? loaded;
	} catch (error) {
		const code = error instanceof Error && 'code' in error && error.code;
		if (code !== 'MODULE_NOT_FOUND') throw error;
		return import('prettier');
	}
}
