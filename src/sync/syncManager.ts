/** Per-note run state: debounce, cancellation, auto-sync flags, events. Never restarts a running generation. */
import type { TFile } from "obsidian";
import { RunToken } from "../ollama/errors";

export interface NoteRunState { generating: boolean; progress: string; error: string | null }
type Listener = (path: string) => void;
export interface SyncHost {
	isAutoSync: (path: string) => boolean;
	setAutoSyncFlag: (path: string, on: boolean) => Promise<void>;
	debounceMs: () => number;
	syncIfChanged: (file: TFile) => Promise<void>;
}

export class SyncManager {
	private runs = new Map<string, { token: RunToken; state: NoteRunState }>();
	private errors = new Map<string, string>();
	private timers = new Map<string, number>();
	private pending = new Map<string, TFile>();
	private listeners = new Set<Listener>();

	constructor(private host: SyncHost) {}

	on(fn: Listener): () => void {
		this.listeners.add(fn);
		return () => this.listeners.delete(fn);
	}
	private emit(path: string): void {
		for (const l of this.listeners) l(path);
	}
	state(path: string): NoteRunState {
		const run = this.runs.get(path);
		return run ? run.state : { generating: false, progress: "", error: this.errors.get(path) ?? null };
	}
	isGenerating(path: string): boolean { return this.runs.has(path); }
	isAutoSync(path: string): boolean { return this.host.isAutoSync(path); }
	async setAutoSync(path: string, on: boolean): Promise<void> {
		await this.host.setAutoSyncFlag(path, on);
		this.emit(path);
	}
	begin(path: string): RunToken {
		this.cancel(path);
		const token = new RunToken();
		this.runs.set(path, { token, state: { generating: true, progress: "Starting…", error: null } });
		this.errors.delete(path);
		this.emit(path);
		return token;
	}
	progress(path: string, token: RunToken, text: string): void {
		const run = this.runs.get(path);
		if (!run || run.token !== token) return;
		run.state = { ...run.state, progress: text };
		this.emit(path);
	}
	end(path: string, token: RunToken, error: string | null = null): void {
		const run = this.runs.get(path);
		if (run?.token !== token) return;
		this.runs.delete(path);
		if (error) this.errors.set(path, error);
		else this.errors.delete(path);
		this.emit(path);
		const queued = this.pending.get(path);
		if (queued) {
			this.pending.delete(path);
			if (!error) window.setTimeout(() => void this.host.syncIfChanged(queued), 0);
		}
	}
	cancel(path: string): void {
		const run = this.runs.get(path);
		if (!run) return;
		run.token.cancel();
		this.runs.delete(path);
		this.emit(path);
	}
	schedule(file: TFile): void {
		if (!this.host.isAutoSync(file.path)) return;
		if (this.runs.has(file.path)) {
			this.pending.set(file.path, file);
			return;
		}
		window.clearTimeout(this.timers.get(file.path));
		this.timers.set(file.path, window.setTimeout(() => {
			this.timers.delete(file.path);
			if (this.runs.has(file.path)) this.pending.set(file.path, file);
			else void this.host.syncIfChanged(file);
		}, this.host.debounceMs()));
	}
	hasPending(path: string): boolean { return this.pending.has(path); }
	rename(oldPath: string, newPath: string): void {
		this.pending.delete(oldPath);
		this.cancel(oldPath);
		const t = this.timers.get(oldPath);
		if (t !== undefined) window.clearTimeout(t);
		this.timers.delete(oldPath);
		this.errors.delete(oldPath);
		this.emit(newPath);
	}
	dispose(): void {
		for (const t of this.timers.values()) window.clearTimeout(t);
		this.timers.clear();
		for (const r of this.runs.values()) r.token.cancel();
		this.runs.clear();
		this.pending.clear();
		this.listeners.clear();
	}
}
