import esbuild from "esbuild";
import process from "process";
import { builtinModules } from "node:module";
import { readFileSync, writeFileSync, statSync } from "fs";

const prod = process.argv[2] === "production";

/** styles.css = React Flow's base styles (MIT) + src/styles.css. */
function buildCss() {
	const base = readFileSync("node_modules/@xyflow/react/dist/base.css", "utf8");
	const own = readFileSync("src/styles.css", "utf8");
	writeFileSync("styles.css", `/* Strata Mind — generated from src/styles.css by esbuild.config.mjs. */\n/* React Flow base styles (MIT, https://github.com/xyflow/xyflow) */\n${base}\n${own}`);
}

const ctx = await esbuild.context({
	banner: { js: "/* Strata Mind — bundled with esbuild. Source: https://github.com/<your-account>/strata-mind/tree/main/src */" },
	entryPoints: ["src/main.ts"],
	bundle: true,
	// Node built-ins come from node:module (no extra dependency).
	external: ["obsidian", "electron", "@codemirror/*", "@lezer/*", ...builtinModules, ...builtinModules.map((m) => `node:${m}`)],
	format: "cjs",
	target: "es2020",
	jsx: "automatic",
	logLevel: "info",
	sourcemap: prod ? false : "inline",
	treeShaking: true,
	minify: prod,
	define: { "process.env.NODE_ENV": JSON.stringify(prod ? "production" : "development") },
	outfile: "main.js",
	plugins: [{ name: "css", setup(b) { b.onEnd(() => buildCss()); } }],
});

if (prod) {
	await ctx.rebuild();
	const kb = (f) => (statSync(f).size / 1024).toFixed(1) + " KB";
	console.log(`Bundle: main.js ${kb("main.js")} · styles.css ${kb("styles.css")}`);
	process.exit(0);
} else await ctx.watch();
