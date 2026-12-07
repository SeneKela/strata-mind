/** Guards the Obsidian community-directory review: CSS rules, inline styles, dependencies. */
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
const sources = files(join(root, "src")).filter((f) => /\.tsx?$/.test(f));

describe("store review checks", () => {
	const css = readFileSync(join(root, "src/styles.css"), "utf8");
	const base = readFileSync(join(root, "node_modules/@xyflow/react/dist/base.css"), "utf8");
	it("CSS has no important-flag overrides and no :has()", () => {
		for (const c of [css, base]) {
			expect(c).not.toMatch(/!\s*important/);
			expect(c).not.toMatch(/:has\(/);
		}
	});
	it("all animations respect prefers-reduced-motion", () => {
		expect(css.split("@media (prefers-reduced-motion: no-preference)")[0]).not.toMatch(/\banimation\s*:/);
	});
	it("no direct style writes or HTML injection in source", () => {
		for (const f of sources) expect(readFileSync(f, "utf8"), f).not.toMatch(/\.style\.[a-zA-Z]+\s*=|setAttribute\(\s*["']style["']|innerHTML|outerHTML/);
	});
	it("runtime dependencies: React and React Flow only (no schema library, no builtin-modules)", () => {
		const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
		expect(Object.keys(pkg.dependencies).sort()).toEqual(["@xyflow/react", "react", "react-dom"]);
		expect(pkg.devDependencies["builtin-modules"]).toBeUndefined();
		for (const f of sources) expect(readFileSync(f, "utf8"), f).not.toMatch(/from "zod"/);
	});
	it("manifest, versions and package agree", () => {
		const m = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8")) as { version: string; minAppVersion: string; description: string };
		const v = JSON.parse(readFileSync(join(root, "versions.json"), "utf8")) as Record<string, string>;
		const p = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string };
		expect(p.version).toBe(m.version);
		expect(v[m.version]).toBe(m.minAppVersion);
		expect(m.description.length).toBeLessThanOrEqual(250);
		expect(m.description).not.toMatch(/obsidian/i);
	});
});
