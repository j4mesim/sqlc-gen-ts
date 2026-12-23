import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import simpleImportSort from 'eslint-plugin-simple-import-sort';
import { defineConfig } from 'eslint/config';
import ts from 'typescript-eslint';

const loops = ['ForStatement', 'ForOfStatement', 'ForInStatement'].map(
	(selector) => ({ selector, message: 'Use .forEach() or .map().' }),
);

export default defineConfig(
	{ ignores: ['dist/', 'src/proto/', '*.js'] },
	js.configs.recommended,
	ts.configs.recommended,
	prettier,
	{
		languageOptions: {
			parserOptions: {
				projectService: true,
				tsconfigRootDir: import.meta.dirname,
			},
		},
		linterOptions: { reportUnusedDisableDirectives: 'error' },
		plugins: { 'simple-import-sort': simpleImportSort },
		rules: {
			'simple-import-sort/imports': 'error',
			'simple-import-sort/exports': 'error',
			'@typescript-eslint/no-non-null-assertion': 'error',
			'@typescript-eslint/no-explicit-any': 'error',
			'@typescript-eslint/no-floating-promises': [
				'error',
				{
					allowForKnownSafeCalls: [
						{ from: 'package', name: 'test', package: 'node:test' },
					],
				},
			],
		},
	},
	// Generated code lands in projects whose rules we don't know, so it meets
	// the strictest presets there are.
	{
		files: ['example/generated/**', 'runtime/**'],
		extends: [
			ts.configs.strictTypeChecked,
			ts.configs.stylisticTypeChecked,
			prettier,
		],
		rules: {
			'no-restricted-syntax': [
				'error',
				...loops,
				{
					selector: 'NewExpression[callee.name="Map"]',
					message: 'Use Record.',
				},
			],
			'@typescript-eslint/consistent-type-imports': 'error',
			'@typescript-eslint/consistent-type-exports': 'error',
			'@typescript-eslint/explicit-module-boundary-types': 'error',
			// We write `type`, and an override without a decode asks for an `as`.
			'@typescript-eslint/consistent-type-definitions': 'off',
			'@typescript-eslint/no-unsafe-type-assertion': 'off',
			'@typescript-eslint/strict-boolean-expressions': 'error',
			'@typescript-eslint/switch-exhaustiveness-check': 'error',
			'no-shadow': 'off',
			'@typescript-eslint/no-shadow': 'error',
			eqeqeq: 'error',
			curly: 'error',
		},
	},
);
