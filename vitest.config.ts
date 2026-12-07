import { defineConfig } from "vitest/config";
import { fileURLToPath } from "url";
export default defineConfig({
	resolve: { alias: { obsidian: fileURLToPath(new URL("./tests/fixtures/obsidian-stub.ts", import.meta.url)) } },
	test: { environment: "node", include: ["tests/**/*.test.ts"], setupFiles: ["tests/setup.ts"] },
});
