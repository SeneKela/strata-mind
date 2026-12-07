/** Typed Ollama failures → actionable messages, and run cancellation. Pure. */
export type OllamaErrorKind = "offline" | "model-missing" | "timeout" | "cancelled" | "http" | "invalid-output" | "empty-summary";

export class OllamaError extends Error {
	constructor(public kind: OllamaErrorKind, message: string, public detail = "") {
		super(message);
	}
}

export class FetchBlockedError extends Error {}

export function actionable(e: unknown, model: string): string {
	if (e instanceof OllamaError) {
		switch (e.kind) {
			case "offline": return "Ollama isn't reachable. Open the Ollama app, then try again.";
			case "model-missing": return `Model “${model}” isn't installed. Download it from Strata Mind's setup, or pick another model in settings.`;
			case "timeout": return "The model took too long. Increase the timeout in settings or use a smaller model.";
			case "cancelled": return "Generation stopped.";
			case "empty-summary": return `“${model}” didn't return a summary. Try again, or pick another model in settings.`;
			case "invalid-output": return "The model returned an unusable mind map after 3 attempts. Try again or use a larger model.";
			default: return `Ollama error: ${e.message}`;
		}
	}
	return `Strata Mind: ${e instanceof Error ? e.message : String(e)}`;
}

export class RunToken {
	private controller = new AbortController();
	private listeners: (() => void)[] = [];
	get signal(): AbortSignal { return this.controller.signal; }
	get cancelled(): boolean { return this.controller.signal.aborted; }
	cancel(): void {
		if (this.cancelled) return;
		this.controller.abort();
		for (const l of this.listeners) l();
	}
	onCancel(fn: () => void): void {
		if (this.cancelled) fn();
		else this.listeners.push(fn);
	}
	throwIfCancelled(): void {
		if (this.cancelled) throw new OllamaError("cancelled", "Cancelled");
	}
}
