/**
 * Live connection to Strata Links (id "strata-links"): reads its tables from the running plugin and
 * follows its `onChange`; if it's disabled, reads its saved data.json. Never writes to it.
 */
import { normalizePath, type App } from "obsidian";
import { Catalog, parseSLData } from "./strataLinks";

export const STRATA_LINKS_ID = "strata-links";
type Source = "live" | "file" | "missing" | "off";

interface SLPluginLike {
	state?: { types?: unknown; items?: unknown };
	store?: { state?: { types?: unknown; items?: unknown } };
	onChange?: (fn: () => void) => () => void;
	revealItem?: (id: string) => unknown;
	manifest?: { version?: string };
}

export class StrataLinksBridge {
	catalog: Catalog | null = null;
	source: Source = "missing";
	version = "";
	private off: (() => void) | null = null;
	private attachedTo: SLPluginLike | null = null;
	private listeners = new Set<() => void>();
	private timer: number | undefined;

	constructor(private app: App, private enabled: () => boolean) {}

	/**
	 * `app.plugins` isn't part of Obsidian's public API; it's the only way to reach another
	 * plugin's public members. Accessed defensively: if it's missing, the integration stays off.
	 */
	private plugin(): SLPluginLike | null {
		const plugins = (this.app as unknown as { plugins?: { getPlugin?: (id: string) => unknown } }).plugins;
		return (plugins?.getPlugin?.(STRATA_LINKS_ID) as SLPluginLike | undefined) ?? null;
	}

	onChange(fn: () => void): () => void {
		this.listeners.add(fn);
		return () => this.listeners.delete(fn);
	}

	async refresh(): Promise<void> {
		const before = this.signature();
		if (!this.enabled()) {
			this.detach();
			this.catalog = null;
			this.source = "off";
		} else {
			const p = this.plugin();
			const state = p?.state ?? p?.store?.state;
			if (p && state && Array.isArray(state.items)) {
				this.catalog = new Catalog(parseSLData(state));
				this.source = "live";
				this.version = p.manifest?.version ?? "";
				this.attach(p);
			} else {
				this.detach();
				const raw = await this.readFile();
				this.catalog = raw ? new Catalog(parseSLData(raw)) : null;
				this.source = raw ? "file" : "missing";
			}
		}
		if (this.signature() !== before) for (const l of this.listeners) l();
	}

	private signature(): string {
		if (!this.catalog) return this.source;
		const d = this.catalog.data;
		return `${this.source}|${d.types.map((t) => `${t.id}:${t.color}:${t.display}:${t.firstNames}`).join(",")}|${d.items.map((i) => `${i.id}:${i.name}:${i.aliases.join("/")}:${i.color}:${i.seed}:${i.short}:${i.photo}`).join(",")}`;
	}

	private attach(p: SLPluginLike): void {
		if (this.attachedTo === p) return;
		this.detach();
		if (typeof p.onChange === "function") {
			this.off = p.onChange(() => {
				window.clearTimeout(this.timer);
				this.timer = window.setTimeout(() => void this.refresh(), 250);
			});
			this.attachedTo = p;
		}
	}

	private detach(): void {
		this.off?.();
		this.off = null;
		this.attachedTo = null;
	}

	/** Read-only access to Strata Links' saved data, used only when Strata Links is installed but disabled. */
	private async readFile(): Promise<unknown> {
		const path = normalizePath(`${this.app.vault.configDir}/plugins/${STRATA_LINKS_ID}/data.json`);
		try {
			if (!(await this.app.vault.adapter.exists(path))) return null;
			return JSON.parse(await this.app.vault.adapter.read(path)) as unknown;
		} catch {
			return null;
		}
	}

	reveal(id: string): boolean {
		const p = this.plugin();
		if (!p || typeof p.revealItem !== "function") return false;
		void p.revealItem(id);
		return true;
	}

	get canReveal(): boolean {
		return typeof this.plugin()?.revealItem === "function";
	}

	status(): string {
		switch (this.source) {
			case "off": return "Turned off.";
			case "missing": return "Strata Links isn't installed in this vault.";
			case "file": return `Strata Links is disabled — using its saved tables (${this.catalog?.counts() || "no items"}).`;
			default: return `Connected${this.version ? ` to Strata Links ${this.version}` : ""} · ${this.catalog?.counts() || "no items yet"}`;
		}
	}

	dispose(): void {
		window.clearTimeout(this.timer);
		this.detach();
		this.listeners.clear();
	}
}
