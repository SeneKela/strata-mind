import type { ChatMessage } from "../ai/extractor";

export const BASE_CONTEXT = 8192;
export const MAX_CONTEXT = 32768;

export function neededContext(messages: ChatMessage[], maxOutputTokens: number): number {
	return Math.ceil(messages.reduce((n, m) => n + m.content.length, 0) / 3) + maxOutputTokens + 256;
}

/** Ollama reloads the model when `num_ctx` changes: the value only moves up, in fixed steps, and stays (`floor`). */
export function contextSize(messages: ChatMessage[], maxOutputTokens: number, floor = BASE_CONTEXT): number {
	const need = neededContext(messages, maxOutputTokens);
	let ctx = Math.max(BASE_CONTEXT, floor);
	while (ctx < need && ctx < MAX_CONTEXT) ctx *= 2;
	return Math.min(ctx, MAX_CONTEXT);
}
