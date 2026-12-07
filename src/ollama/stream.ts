/** Abortable streaming chat against Ollama's /api/chat (NDJSON). Pure: `fetch` is injected. */
import { FetchBlockedError, OllamaError } from "./errors";

export interface StreamResponse { ok: boolean; status: number; body: ReadableStream<Uint8Array> | null; text(): Promise<string> }
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<StreamResponse>;
export interface StreamOptions { signal: AbortSignal; timeoutMs: number; onDelta?: (text: string, count: number) => void }
interface ChatChunk { message?: { content?: string }; done?: boolean; error?: string }

export async function streamChat(fetchFn: FetchLike, url: string, body: Record<string, unknown>, opts: StreamOptions): Promise<string> {
	if (opts.signal.aborted) throw new OllamaError("cancelled", "Cancelled");
	const ctrl = new AbortController();
	let timedOut = false;
	const onAbort = (): void => ctrl.abort();
	opts.signal.addEventListener("abort", onAbort);
	const timer = window.setTimeout(() => {
		timedOut = true;
		ctrl.abort();
	}, opts.timeoutMs);
	const why = (): OllamaError => (timedOut ? new OllamaError("timeout", "Request timed out") : new OllamaError("cancelled", "Cancelled"));
	let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
	try {
		let res: StreamResponse;
		try {
			res = await fetchFn(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, stream: true }), signal: ctrl.signal });
		} catch (e) {
			if (ctrl.signal.aborted) throw why();
			throw new FetchBlockedError(String(e));
		}
		if (!res.ok) {
			const msg = errorText(await res.text().catch(() => ""));
			if (res.status === 404 && /not found|pull/i.test(msg)) throw new OllamaError("model-missing", msg);
			throw new OllamaError("http", `${res.status} ${msg}`);
		}
		if (!res.body) throw new OllamaError("http", "Empty response from Ollama");
		reader = res.body.getReader();
		const r = reader;
		ctrl.signal.addEventListener("abort", () => void r.cancel().catch(() => undefined));
		if (ctrl.signal.aborted) throw why();
		const dec = new TextDecoder();
		let buf = "";
		let content = "";
		let count = 0;
		const handle = (line: string): boolean => {
			if (!line.trim()) return false;
			let ev: ChatChunk;
			try {
				ev = JSON.parse(line) as ChatChunk;
			} catch {
				return false;
			}
			if (ev.error) throw new OllamaError(/not found|pull/i.test(ev.error) ? "model-missing" : "http", ev.error);
			if (ev.message?.content) {
				content += ev.message.content;
				opts.onDelta?.(content, ++count);
			}
			return ev.done === true;
		};
		for (;;) {
			let chunk: ReadableStreamReadResult<Uint8Array>;
			try {
				chunk = await reader.read();
			} catch (e) {
				if (ctrl.signal.aborted) throw why();
				throw new OllamaError("offline", "Connection to Ollama lost", String(e));
			}
			if (chunk.done) break;
			buf += dec.decode(chunk.value, { stream: true });
			const lines = buf.split("\n");
			buf = lines.pop() ?? "";
			let finished = false;
			for (const line of lines) if (handle(line)) finished = true;
			if (finished) break;
		}
		if (buf) handle(buf);
		if (ctrl.signal.aborted) throw why();
		return content;
	} finally {
		window.clearTimeout(timer);
		opts.signal.removeEventListener("abort", onAbort);
		reader?.cancel().catch(() => undefined);
	}
}

function errorText(text: string): string {
	try {
		return (JSON.parse(text) as { error?: string }).error ?? text;
	} catch {
		return text.slice(0, 200);
	}
}
