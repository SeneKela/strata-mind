module.exports = {
	root: true,
	parser: "@typescript-eslint/parser",
	plugins: ["@typescript-eslint"],
	extends: ["eslint:recommended", "plugin:@typescript-eslint/recommended"],
	parserOptions: { sourceType: "module", ecmaFeatures: { jsx: true } },
	env: { browser: true, es2021: true },
	rules: {
		"no-unused-vars": "off",
		"@typescript-eslint/no-unused-vars": ["error", { args: "none" }],
		"@typescript-eslint/no-explicit-any": "error",
		"@typescript-eslint/ban-ts-comment": "error",
		"@typescript-eslint/no-non-null-assertion": "off",
		"no-console": ["error", { allow: ["debug", "warn", "error"] }],
	},
};
