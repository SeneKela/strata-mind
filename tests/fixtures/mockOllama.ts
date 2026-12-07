import { readFileSync } from "fs";
import { join } from "path";
import type { ChatHints, ChatMessage, ChatTransport } from "../../src/ai/extractor";
import type { RunToken } from "../../src/ollama/errors";

export const fixture = (name: string): string => readFileSync(join(__dirname, name), "utf8");

export class MockOllama implements ChatTransport {
	calls: ChatMessage[][] = [];
	constructor(private responses: (string | ((msgs: ChatMessage[]) => string))[]) {}
	async chat(messages: ChatMessage[], _format: Record<string, unknown> | null, token: RunToken, _hints: ChatHints): Promise<string> {
		this.calls.push(messages);
		token.throwIfCancelled();
		const r = this.responses[Math.min(this.calls.length - 1, this.responses.length - 1)];
		return typeof r === "function" ? r(messages) : r;
	}
}

export class MemoryStorage {
	data: string | null = null;
	async read(): Promise<string | null> { return this.data; }
	async write(d: string): Promise<void> { this.data = d; }
	async remove(): Promise<void> { this.data = null; }
}
