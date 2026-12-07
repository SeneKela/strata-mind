/** Ollama HTTP client: abortable streaming chat (requestUrl fallback), `think: false`, `num_ctx` only grows. */
import { requestUrl, type RequestUrlResponse } from "obsidian";
import { FetchBlockedError, OllamaError, type RunToken } from "./errors";
import { streamChat, type FetchLike } from "./stream";
import { contextSize } from "./contextSize";
import type { ChatHints, ChatMessage, ChatTransport } from "../ai/extractor";

export interface OllamaConfig { baseUrl: string; model: string; temperature: number; seed: number; timeoutSec: number; keepAlive: string }
export interface ModelInfo { name: string; size: number }

export class OllamaClient implements ChatTransport {
	private streamingOk: boolean | null = null;
	private noThinkFlag = new Set<string>();
	private ctxFloor = new Map<string, number>();
	onStreamingBlocked: () => void = () => undefined;

	constructor(private cfg: () => OllamaConfig, private fetchFn: FetchLike = (u, i) => window.fetch(u, i)) {}

	get canAbort(): boolean { return this.streamingOk !== false; }
	resetTransport(): void { this.streamingOk = null; }
	private url(path: string): string { return this.cfg().baseUrl.replace(/\/+$/, "") + path; }

	private async request(path: string, method: "GET" | "POST", body: unknown, token?: RunToken, timeoutSec?: number): Promise<RequestUrlResponse> {
		const timeout = (timeoutSec ?? this.cfg().timeoutSec) * 1000;
		let timer: number | undefined;
		const timed = new Promise<never>((_, reject) => {
			timer = window.setTimeout(() => reject(new OllamaError("timeout", "Request timed out")), timeout);
		});
		const cancelled = new Promise<never>((_, reject) => token?.onCancel(() => reject(new OllamaError("cancelled", "Cancelled"))));
		try {
			const res = await Promise.race([requestUrl({ url: this.url(path), method, contentType: "application/json", body: body === undefined ? undefined : JSON.stringify(body), throw: false }), timed, cancelled]);
			if (res.status >= 400) {
				const msg = safeError(res);
				if (res.status === 404 && /not found|pull/i.test(msg)) throw new OllamaError("model-missing", msg);
				throw new OllamaError("http", `${res.status} ${msg}`);
			}
			return res;
		} catch (e) {
			if (e instanceof OllamaError) throw e;
			throw new OllamaError("offline", "Cannot reach Ollama", String(e));
		} finally {
			window.clearTimeout(timer);
		}
	}

	async version(): Promise<string> {
		const res = await this.request("/api/version", "GET", undefined, undefined, 4);
		return String((res.json as { version?: string }).version ?? "unknown");
	}

	async models(): Promise<ModelInfo[]> {
		const res = await this.request("/api/tags", "GET", undefined, undefined, 6);
		return ((res.json as { models?: { name: string; size?: number }[] }).models ?? []).map((m) => ({ name: m.name, size: m.size ?? 0 })).sort((a, b) => a.name.localeCompare(b.name));
	}

	private chatBody(messages: ChatMessage[], format: Record<string, unknown> | null, hints: ChatHints): Record<string, unknown> {
		const c = this.cfg();
		const numCtx = contextSize(messages, hints.maxOutputTokens, this.ctxFloor.get(c.model));
		this.ctxFloor.set(c.model, numCtx);
		return { model: c.model, messages, ...(format ? { format } : {}), ...(this.noThinkFlag.has(c.model) ? {} : { think: false }), keep_alive: c.keepAlive, options: { temperature: c.temperature, seed: c.seed, top_k: 1, num_predict: hints.maxOutputTokens, num_ctx: numCtx } };
	}

	async chat(messages: ChatMessage[], format: Record<string, unknown> | null, token: RunToken, hints: ChatHints): Promise<string> {
		try {
			return await this.chatOnce(messages, format, token, hints);
		} catch (e) {
			const model = this.cfg().model;
			if (e instanceof OllamaError && e.kind === "http" && /think/i.test(e.message) && !this.noThinkFlag.has(model)) {
				this.noThinkFlag.add(model);
				return this.chatOnce(messages, format, token, hints);
			}
			throw e;
		}
	}

	private async chatOnce(messages: ChatMessage[], format: Record<string, unknown> | null, token: RunToken, hints: ChatHints): Promise<string> {
		token.throwIfCancelled();
		const body = this.chatBody(messages, format, hints);
		if (this.streamingOk !== false) {
			try {
				const out = await streamChat(this.fetchFn, this.url("/api/chat"), body, { signal: token.signal, timeoutMs: this.cfg().timeoutSec * 1000, onDelta: hints.onDelta });
				this.streamingOk = true;
				return out;
			} catch (e) {
				if (!(e instanceof FetchBlockedError)) throw e;
				await this.version();
				this.streamingOk = false;
				this.onStreamingBlocked();
			}
		}
		const res = await this.request("/api/chat", "POST", { ...body, stream: false }, token);
		token.throwIfCancelled();
		const content = (res.json as { message?: { content?: string } }).message?.content;
		if (typeof content !== "string") throw new OllamaError("http", "Empty response from Ollama");
		return content;
	}

	async pull(model: string, onProgress: (ratio: number | null, status: string) => void, signal: AbortSignal): Promise<void> {
		try {
			const res = await this.fetchFn(this.url("/api/pull"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, stream: true }), signal });
			if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
			const reader = res.body.getReader();
			const dec = new TextDecoder();
			let buf = "";
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				buf += dec.decode(value, { stream: true });
				const lines = buf.split("\n");
				buf = lines.pop() ?? "";
				for (const line of lines) {
					if (!line.trim()) continue;
					const ev = JSON.parse(line) as { status?: string; total?: number; completed?: number; error?: string };
					if (ev.error) throw new OllamaError("http", ev.error);
					onProgress(ev.total && ev.completed !== undefined ? ev.completed / ev.total : null, ev.status ?? "");
				}
			}
		} catch (e) {
			if (signal.aborted) throw new OllamaError("cancelled", "Download cancelled");
			if (e instanceof OllamaError) throw e;
			onProgress(null, "Downloading…");
			await this.request("/api/pull", "POST", { model, stream: false }, undefined, 3600);
		}
	}
}

function safeError(res: RequestUrlResponse): string {
	try {
		return (res.json as { error?: string }).error ?? res.text;
	} catch {
		return res.text?.slice(0, 200) ?? "";
	}
}
