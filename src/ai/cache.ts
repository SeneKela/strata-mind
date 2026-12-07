/** Model-result cache, persisted across restarts (storage injected). LRU, bounded, debounced writes, tolerant reads. */
import type { AiGraph } from "../model/types";
import { CONTRACT_VERSION } from "./schema";

export interface ResultCache { get(key: string): AiGraph | undefined; set(key: string, value: AiGraph): void }
export interface CacheStorage { read(): Promise<string | null>; write(data: string): Promise<void>; remove(): Promise<void> }
export interface CacheOptions { maxEntries: number; maxBytes: number; flushDelayMs: number }
export const CACHE_FILE_VERSION = 1;
interface Entry { graph: AiGraph; bytes: number; usedAt: number }
interface CacheFile { version: number; contract: number; entries: [string, { t: number; g: AiGraph }][] }
export interface CacheStats { entries: number; bytes: number; hits: number; misses: number }

export class PersistentCache implements ResultCache {
	private map = new Map<string, Entry>();
	private bytes = 0;
	private timer: number | null = null;
	private dirty = false;
	private writing: Promise<void> = Promise.resolve();
	private hits = 0;
	private misses = 0;

	constructor(private storage: CacheStorage | null, private opts: CacheOptions) {}

	async load(): Promise<void> {
		if (!this.storage) return;
		let text: string | null = null;
		try {
			text = await this.storage.read();
		} catch {
			return;
		}
		if (!text) return;
		let file: Partial<CacheFile> | null;
		try {
			file = JSON.parse(text) as Partial<CacheFile> | null;
		} catch {
			return;
		}
		if (file?.version !== CACHE_FILE_VERSION || file.contract !== CONTRACT_VERSION || !Array.isArray(file.entries)) return;
		for (const item of file.entries) {
			if (!Array.isArray(item) || typeof item[0] !== "string" || !isGraph(item[1]?.g)) continue;
			this.insert(item[0], item[1].g, typeof item[1].t === "number" ? item[1].t : 0);
		}
		this.evict();
	}

	get(key: string): AiGraph | undefined {
		const e = this.map.get(key);
		if (!e) {
			this.misses++;
			return undefined;
		}
		this.hits++;
		this.map.delete(key);
		e.usedAt = Date.now();
		this.map.set(key, e);
		this.scheduleFlush();
		return e.graph;
	}

	set(key: string, value: AiGraph): void {
		this.insert(key, value, Date.now());
		this.evict();
		this.scheduleFlush();
	}

	private insert(key: string, graph: AiGraph, usedAt: number): void {
		const old = this.map.get(key);
		if (old) {
			this.bytes -= old.bytes;
			this.map.delete(key);
		}
		const bytes = JSON.stringify(graph).length + key.length + 16;
		this.map.set(key, { graph, bytes, usedAt });
		this.bytes += bytes;
	}

	private evict(): void {
		while (this.map.size > this.opts.maxEntries || (this.bytes > this.opts.maxBytes && this.map.size > 1)) {
			const oldest = this.map.keys().next();
			if (oldest.done) break;
			this.bytes -= this.map.get(oldest.value)?.bytes ?? 0;
			this.map.delete(oldest.value);
		}
	}

	setLimits(limits: Partial<CacheOptions>): void {
		this.opts = { ...this.opts, ...limits };
		this.evict();
		this.scheduleFlush();
	}

	async setStorage(storage: CacheStorage | null): Promise<void> {
		const previous = this.storage;
		this.storage = storage;
		if (!storage && previous) {
			this.cancelTimer();
			await this.writing;
			await previous.remove().catch(() => undefined);
		} else if (storage) {
			this.dirty = true;
			await this.flush();
		}
	}

	private scheduleFlush(): void {
		this.dirty = true;
		if (!this.storage || this.timer !== null) return;
		this.timer = window.setTimeout(() => {
			this.timer = null;
			void this.flush();
		}, this.opts.flushDelayMs);
	}

	private cancelTimer(): void {
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = null;
	}

	flush(): Promise<void> {
		this.cancelTimer();
		if (!this.storage || !this.dirty) return this.writing;
		this.dirty = false;
		const storage = this.storage;
		const file: CacheFile = { version: CACHE_FILE_VERSION, contract: CONTRACT_VERSION, entries: [...this.map.entries()].map(([k, e]) => [k, { t: e.usedAt, g: e.graph }]) };
		const data = JSON.stringify(file);
		this.writing = this.writing.then(() => storage.write(data)).catch(() => {
			this.dirty = true;
		});
		return this.writing;
	}

	async clear(): Promise<void> {
		this.map.clear();
		this.bytes = 0;
		this.hits = 0;
		this.misses = 0;
		this.cancelTimer();
		this.dirty = false;
		await this.writing;
		if (this.storage) await this.storage.remove().catch(() => undefined);
	}

	stats(): CacheStats {
		return { entries: this.map.size, bytes: this.bytes, hits: this.hits, misses: this.misses };
	}

	dispose(): void {
		this.cancelTimer();
	}
}

function isGraph(v: unknown): v is AiGraph {
	if (typeof v !== "object" || v === null) return false;
	const g = v as Partial<AiGraph>;
	return typeof g.title === "string" && Array.isArray(g.nodes) && g.nodes.length > 0 && Array.isArray(g.crossLinks);
}
