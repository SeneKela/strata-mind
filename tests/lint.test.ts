/** Guards the community-directory scan: no important-flag overrides, no :has(), no inline style writes. */
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));

describe("store review checks", () => {
	const css = readFileSync(join(__dirname, "../src/styles.css"), "utf8");
	const base = readFileSync(join(__dirname, "../node_modules/@xyflow/react/dist/base.css"), "utf8");
	it("CSS has no important-flag overrides and no :has()", () => {
		for (const c of [css, base]) {
			expect(c).not.toMatch(/!\s*important/);
			expect(c).not.toMatch(/:has\(/);
		}
	});
	it("all animations respect prefers-reduced-motion", () => {
		const outside = css.split("@media (prefers-reduced-motion: no-preference)")[0];
		expect(outside).not.toMatch(/\banimation\s*:/);
	});
	it("no direct style writes in source", () => {
		for (const f of files(join(__dirname, "../src")).filter((f) => /\.tsx?$/.test(f))) {
			const src = readFileSync(f, "utf8");
			expect(src, f).not.toMatch(/\.style\.[a-zA-Z]+\s*=|setAttribute\(\s*["']style["']|innerHTML|outerHTML/);
		}
	});
});
