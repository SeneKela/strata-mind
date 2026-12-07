import { MarkdownView, Notice, normalizePath, Plugin, TFile, type TAbstractFile } from "obsidian";
import { DEFAULT_SETTINGS, migrateSettings, type StrataMindSettings } from "./settings";
import { StrataMindSettingTab } from "./settingsTab";
import { OllamaClient } from "./ollama/client";
import { PersistentCache, type CacheStorage } from "./ai/cache";
import { SyncManager } from "./sync/syncManager";
import { Controller } from "./controller";
import { HeaderActions } from "./ui/headerAction";
import { OnboardingModal } from "./ui/onboarding";
import { registerPreview } from "./ui/preview";
import { registerIcons } from "./ui/icons";
import { PREVIEW_LANG } from "./export/markdown";
import { StrataLinksBridge, STRATA_LINKS_ID } from "./integrations/strataLinksBridge";
import { EXTENSION, MindMapView, VIEW_TYPE } from "./view/MindMapView";
import type { SettingsSnapshot } from "./model/types";

export default class StrataMindPlugin extends Plugin {
	settings!: StrataMindSettings;
	ollama!: OllamaClient;
	sync!: SyncManager;
	controller!: Controller;
	cache!: PersistentCache;
	links!: StrataLinksBridge;
	private header!: HeaderActions;
	private onboarding: OnboardingModal | null = null;

	async onload(): Promise<void> {
		await this.loadSettings();
		registerIcons();
		this.ollama = new OllamaClient(() => ({ baseUrl: this.settings.ollamaUrl, model: this.settings.model, temperature: this.settings.temperature, seed: this.settings.seed, timeoutSec: this.settings.timeoutSec, keepAlive: this.settings.keepAlive }));
		this.ollama.onStreamingBlocked = () => new Notice('Strata Mind: Ollama blocks streaming from Obsidian, so Stop can only discard results. To enable real stopping, allow Obsidian in Ollama (OLLAMA_ORIGINS="app://*,capacitor://*").', 10000);
		this.cache = new PersistentCache(this.settings.persistentCache ? this.cacheStorage() : null, { maxEntries: 500, maxBytes: this.settings.cacheMaxMB * 1024 * 1024, flushDelayMs: 2000 });
		await this.cache.load();
		this.register(() => this.cache.dispose());

		this.controller = new Controller(this);
		this.links = new StrataLinksBridge(this.app, () => this.settings.useStrataLinks);
		this.register(this.links.onChange(() => this.controller.itemsChanged()));
		this.register(() => this.links.dispose());
		this.sync = new SyncManager({
			isAutoSync: (path) => this.settings.autoSyncNotes.includes(path),
			setAutoSyncFlag: async (path, on) => {
				const set = new Set(this.settings.autoSyncNotes);
				if (on) set.add(path);
				else set.delete(path);
				this.settings.autoSyncNotes = [...set];
				await this.saveSettings();
			},
			debounceMs: () => this.settings.debounceSec * 1000,
			syncIfChanged: (file) => this.controller.syncIfChanged(file),
		});
		this.header = new HeaderActions(this);

		this.registerView(VIEW_TYPE, (leaf) => new MindMapView(leaf, this));
		this.registerExtensions([EXTENSION], VIEW_TYPE);
		registerPreview(this, PREVIEW_LANG);
		this.addSettingTab(new StrataMindSettingTab(this.app, this));
		this.registerCommands();

		const refresh = (): void => this.header.refreshAll();
		this.app.workspace.onLayoutReady(() => {
			refresh();
			void this.firstRunCheck();
			void this.links.refresh();
			// Strata Links may finish loading after us: connect again shortly after startup.
			const t = window.setTimeout(() => void this.links.refresh(), 3000);
			this.register(() => window.clearTimeout(t));
		});
		this.registerEvent(this.app.workspace.on("layout-change", refresh));
		this.registerEvent(this.app.workspace.on("active-leaf-change", refresh));
		this.registerEvent(this.app.workspace.on("file-open", refresh));
		this.registerEvent(this.app.workspace.on("window-open", refresh));
		let editTimer: number | undefined;
		this.registerEvent(this.app.workspace.on("editor-change", (_ed, info) => {
			window.clearTimeout(editTimer);
			editTimer = window.setTimeout(() => {
				if (info.file) this.header.refreshFor(info.file.path);
			}, 400);
		}));
		this.register(() => window.clearTimeout(editTimer));
		this.registerEvent(this.app.metadataCache.on("changed", (file) => {
			this.header.refreshFor(file.path);
			for (const v of this.controller.mapViews()) if (v.store.doc.sourceNote === file.path) void v.itemsChanged();
		}));
		this.register(this.sync.on((path) => this.header.refreshFor(path)));
		this.registerEvent(this.app.vault.on("modify", (f: TAbstractFile) => {
			if (!(f instanceof TFile)) return;
			if (f.extension === "md") this.sync.schedule(f);
			else if (f.path.endsWith(`/plugins/${STRATA_LINKS_ID}/data.json`) && this.links.source !== "live") void this.links.refresh();
		}));
		this.registerEvent(this.app.vault.on("rename", (f: TAbstractFile, oldPath: string) => {
			if (f instanceof TFile) void this.controller.onRename(f, oldPath);
		}));
		this.registerEvent(this.app.vault.on("delete", (f: TAbstractFile) => {
			if (f instanceof TFile && f.extension === "md") this.controller.onDelete(f.path);
		}));
		this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
			if (!(file instanceof TFile) || file.extension !== "md") return;
			const c = this.controller;
			const linked = c.linkedMap(file) !== null;
			if (this.sync.isGenerating(file.path)) menu.addItem((i) => i.setSection("action").setTitle("Stop mind map generation").setIcon("square").onClick(() => c.stop(file.path)));
			else menu.addItem((i) => i.setSection("action").setTitle(linked ? "Regenerate mind map" : "Generate mind map").setIcon("git-fork").onClick(() => void c.generate(file, { open: !linked })));
			if (!linked) return;
			menu.addItem((i) => i.setSection("action").setTitle("Open linked mind map").setIcon("git-fork").onClick(() => void c.openMap(file)));
			menu.addItem((i) => i.setSection("action").setTitle(this.sync.isAutoSync(file.path) ? "Turn off mind map auto-sync" : "Turn on mind map auto-sync").setIcon("refresh-cw").onClick(() => void this.sync.setAutoSync(file.path, !this.sync.isAutoSync(file.path))));
			menu.addItem((i) => i.setSection("action").setTitle("Add mind map preview to note").setIcon("file-input").onClick(() => void c.insertIntoNote(file)));
			menu.addItem((i) => i.setSection("action").setTitle("Export mind map as .canvas").setIcon("strata-canvas-export").onClick(() => void c.exportForNote(file)));
			menu.addItem((i) => i.setSection("action").setTitle("Unlink mind map").setIcon("unlink").onClick(() => c.unlink(file)));
		}));
	}

	onunload(): void {
		this.header.dispose();
		this.sync.dispose();
		void this.cache.flush();
		this.onboarding?.close();
	}

	private cacheStorage(): CacheStorage {
		const adapter = this.app.vault.adapter;
		const path = normalizePath(`${this.manifest.dir ?? normalizePath(`${this.app.vault.configDir}/plugins/${this.manifest.id}`)}/cache.json`);
		return {
			read: async () => ((await adapter.exists(path)) ? adapter.read(path) : null),
			write: (data) => adapter.write(path, data),
			remove: async () => {
				if (await adapter.exists(path)) await adapter.remove(path);
			},
		};
	}

	async applyCacheSettings(): Promise<void> {
		this.cache.setLimits({ maxBytes: this.settings.cacheMaxMB * 1024 * 1024 });
		await this.cache.setStorage(this.settings.persistentCache ? this.cacheStorage() : null);
	}

	private activeNote(): TFile | null {
		const map = this.app.workspace.getActiveViewOfType(MindMapView);
		if (map) return map.sourceFile();
		return this.app.workspace.getActiveViewOfType(MarkdownView)?.file ?? null;
	}

	private registerCommands(): void {
		const c = (): Controller => this.controller;
		const withMap = (id: string, name: string, run: (f: TFile) => void): void => {
			this.addCommand({ id, name, checkCallback: (checking) => {
				const f = this.activeNote();
				if (!f || !c().linkedMap(f)) return false;
				if (!checking) run(f);
				return true;
			} });
		};
		this.addCommand({ id: "generate", name: "Generate or regenerate mind map", checkCallback: (checking) => {
			const f = this.activeNote();
			if (!f) return false;
			if (!checking) void c().generate(f, { open: !c().linkedMap(f) });
			return true;
		} });
		withMap("open", "Open linked mind map", (f) => void c().openMap(f));
		withMap("toggle-auto-sync", "Toggle auto-sync for this note", (f) => {
			const on = !this.sync.isAutoSync(f.path);
			void this.sync.setAutoSync(f.path, on).then(() => new Notice(`Auto-sync ${on ? "on" : "off"} for “${f.basename}”`));
		});
		withMap("insert-into-note", "Add mind map preview to note", (f) => void c().insertIntoNote(f));
		withMap("copy-outline", "Copy mind map as Markdown outline", (f) => void c().copyOutline(f));
		withMap("export-canvas", "Export as .canvas", (f) => void c().exportForNote(f));
		this.addCommand({ id: "unlink", name: "Unlink map", checkCallback: (checking) => {
			const f = this.activeNote();
			if (!f || !this.app.metadataCache.getFileCache(f)?.frontmatter?.mindmap) return false;
			if (!checking) c().unlink(f);
			return true;
		} });
		this.addCommand({ id: "stop", name: "Stop generation", checkCallback: (checking) => {
			const f = this.activeNote();
			if (!f || !this.sync.isGenerating(f.path)) return false;
			if (!checking) c().stop(f.path);
			return true;
		} });
		this.addCommand({ id: "reload-strata-links", name: "Reload Strata Links items", callback: () => void this.links.refresh().then(() => new Notice(`Strata Mind: ${this.links.status()}`)) });
		this.addCommand({ id: "clear-cache", name: "Clear result cache", callback: () => void this.cache.clear().then(() => new Notice("Strata Mind cache cleared.")) });
		this.addCommand({ id: "setup", name: "Set up Ollama", callback: () => this.openOnboarding() });
	}

	private async firstRunCheck(): Promise<void> {
		if (this.settings.onboardingDone) return;
		try {
			const models = await this.ollama.models();
			if (models.some((m) => m.name === this.settings.model || m.name === `${this.settings.model}:latest`)) {
				this.settings.onboardingDone = true;
				await this.saveSettings();
				return;
			}
		} catch {
			/* Ollama not running → show setup */
		}
		this.openOnboarding();
	}

	openOnboarding(onReady?: () => void): void {
		this.onboarding?.close();
		this.onboarding = new OnboardingModal(this, onReady);
		this.onboarding.open();
	}

	/**
	 * Opens Strata Mind's settings tab from the map toolbar. `app.setting` isn't part of the public API;
	 * accessed defensively, so nothing happens if it's ever removed.
	 */
	openSettings(): void {
		const setting = (this.app as unknown as { setting?: { open?: () => void; openTabById?: (id: string) => void } }).setting;
		setting?.open?.();
		setting?.openTabById?.(this.manifest.id);
	}

	snapshot(): SettingsSnapshot {
		return { model: this.settings.model, maxNodes: this.settings.maxNodes, maxDepth: this.settings.maxDepth, layout: this.settings.layout };
	}

	onSettingsChanged(): void {
		this.header.refreshAll();
		for (const v of this.controller.mapViews()) v.render();
	}

	async loadSettings(): Promise<void> {
		const saved = (await this.loadData()) as Partial<StrataMindSettings> | null;
		this.settings = migrateSettings(Object.assign({}, DEFAULT_SETTINGS, { settingsVersion: saved ? (saved.settingsVersion ?? 1) : DEFAULT_SETTINGS.settingsVersion }, saved));
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}
