/**
 * Type-aware lint, close to the Obsidian community-directory review:
 * unbound methods, unnecessary assertions, misused promises, popout-safe timers, cross-window instanceof.
 * Deprecated APIs are checked by scripts/check-deprecated.mjs.
 */
module.exports = {
	root: true,
	parser: "@typescript-eslint/parser",
	plugins: ["@typescript-eslint"],
	extends: ["eslint:recommended", "plugin:@typescript-eslint/recommended-type-checked"],
	parserOptions: { sourceType: "module", ecmaFeatures: { jsx: true }, project: "./tsconfig.json", tsconfigRootDir: __dirname },
	env: { browser: true, es2021: true },
	rules: {
		"no-unused-vars": "off",
		"@typescript-eslint/no-unused-vars": ["error", { args: "none" }],
		"@typescript-eslint/no-explicit-any": "error",
		"@typescript-eslint/no-non-null-assertion": "off",
		"@typescript-eslint/unbound-method": "error",
		"@typescript-eslint/no-unnecessary-type-assertion": "error",
		"@typescript-eslint/no-misused-promises": "error",
		"@typescript-eslint/no-floating-promises": "error",
		"@typescript-eslint/require-await": "off",
		"no-console": ["error", { allow: ["debug", "warn", "error"] }],
		"no-restricted-globals": ["error",
			{ name: "setTimeout", message: "Use window.setTimeout() (popout windows)." },
			{ name: "clearTimeout", message: "Use window.clearTimeout() (popout windows)." },
			{ name: "setInterval", message: "Use window.setInterval() (popout windows)." },
			{ name: "clearInterval", message: "Use window.clearInterval() (popout windows)." },
		],
		"no-restricted-syntax": ["error",
			{ selector: "BinaryExpression[operator='instanceof'][right.name=/^(HTML[A-Za-z]*|SVG[A-Za-z]*)?Element$|^Node$|^MouseEvent$|^KeyboardEvent$/]", message: "Use node.instanceOf(...) for cross-window safety." },
			{ selector: "TSQualifiedName[left.name='JSX']", message: "Use React.JSX / ReactElement instead of the global JSX namespace." },
		],
	},
	overrides: [
		{ files: ["tests/**"], rules: { "@typescript-eslint/unbound-method": "off", "@typescript-eslint/no-unsafe-assignment": "off", "@typescript-eslint/no-unsafe-member-access": "off", "@typescript-eslint/no-unsafe-call": "off", "@typescript-eslint/no-unsafe-argument": "off", "no-restricted-globals": "off" } },
	],
};
