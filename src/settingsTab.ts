/**
 * Settings, declared once with Obsidian's declarative settings API (1.13+: native look, settings search),
 * and rendered by a small fallback renderer on older Obsidian versions (minAppVersion 1.7.2).
 * Live rows (model status, Strata Links status, cache stats) update in place; no full re-render.
 */
import { PluginSettingTab, Setting, setIcon, type App, type SettingDefinition, type SettingDefinitionItem, type SettingGroup, type SettingGroupItem } from "obsidian";
import type StrataMindPlugin from "./main";
import { DEFAULT_SETTINGS, type StrataMindSettings } from "./settings";
import { DEFAULT_SYSTEM_PROMPT } from "./ai/extractor";
import { actionable, OllamaError } from "./ollama/errors";

type Key = Extract<keyof StrataMindSettings, string>;
type Item = SettingDefinitionItem<Key>;
type StatusState = "checking" | "ok" | "missing" | "offline" | "off";
/** Declarative settings methods that only exist on newer Obsidian versions (1.13+); probed at runtime. */
type OptionalDeclarativeApi = { refreshDomState?: () => void; update?: () => void };

const kb = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
const LANGUAGES: Record<string, string> = { auto: "Same as the note", English: "English", Français: "Français", Deutsch: "Deutsch", Español: "Español", Italiano: "Italiano", Português: "Português", Nederlands: "Nederlands", 日本語: "日本語", 中文: "中文" };
const KEEP_ALIVE: Record<string, string> = { "5m": "5 minutes", "15m": "15 minutes", "1h": "1 hour", "-1": "Always", "0": "Unload right away" };
/** Passed to render callbacks by the fallback renderer; Strata Mind's rows don't use the group. */
const NO_GROUP = null as unknown as SettingGroup;

export class StrataMindSettingTab extends PluginSettingTab {
	private models: string[] = [];
	private status: { state: StatusState; text: string } = { state: "checking", text: "Checking Ollama…" };
	/** In-place updaters of live rows, called when the Ollama/Strata Links status or cache stats change. */
	private updaters = new Set<() => void>();
	private openSections = new Set<string>();
	private refreshing: Promise<void> | null = null;

	constructor(app: App, private plugin: StrataMindPlugin) {
		super(app, plugin);
	}

	// ---------------------------------------------------------------- declarative API (Obsidian 1.13+)

	getSettingDefinitions(): SettingDefinitionItem[] {
		return this.definitions();
	}

	getControlValue(key: string): unknown {
		return this.plugin.settings[key as Key];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		const s = this.plugin.settings as unknown as Record<string, unknown>;
		s[key] = key === "ollamaUrl" ? (String(value).trim().replace(/\/+$/, "") || DEFAULT_SETTINGS.ollamaUrl) : key === "outputFolder" ? String(value).trim() : value;
		await this.plugin.saveSettings();
		this.plugin.onSettingsChanged();
		if (key === "ollamaUrl") {
			this.plugin.ollama.resetTransport();
			void this.refresh();
		}
		if (key === "model") void this.refresh();
		if (key === "persistentCache" || key === "cacheMaxMB") await this.plugin.applyCacheSettings();
		if (key === "useStrataLinks") {
			await this.plugin.links.refresh();
			this.notify();
		}
		this.refreshVisibility();
	}

	// ---------------------------------------------------------------- definitions (single source of truth)

	private definitions(): Item[] {
		const s = this.plugin.settings;
		const dropdown = (name: string, key: Key, options: Record<string, string>, desc?: string): SettingDefinition<Key> => ({ name, desc, control: { type: "dropdown", key, options } });
		const toggle = (name: string, key: Key, desc?: string, visible?: () => boolean): SettingDefinition<Key> => ({ name, desc, visible, control: { type: "toggle", key } });
		const slider = (name: string, key: Key, min: number, max: number, step: number, unit: string, desc?: string, visible?: () => boolean): SettingDefinition<Key> => ({ name, desc, visible, control: { type: "slider", key, min, max, step, displayFormat: (v) => `${v}${unit}` } });
		const page = (name: string, desc: string, items: SettingGroupItem<Key>[]): SettingGroupItem<Key> => ({ type: "page", name, desc, items });

		return [
			{
				type: "group",
				items: [
					{ name: "Model", desc: "The local Ollama model that reads your notes.", aliases: ["ollama", "llm", "ai"], render: (setting) => this.renderModel(setting) },
					{ name: "Setup", desc: "Download another model or change the Ollama address.", aliases: ["install", "download model"], render: (setting) => this.renderSetup(setting) },
					dropdown("Language", "language", { ...LANGUAGES, ...(s.language in LANGUAGES ? {} : { [s.language]: s.language }) }, "Language of labels and summaries."),
				],
			},
			{
				type: "group",
				heading: "Maps",
				items: [
					dropdown("Layout for new maps", "layout", { LR: "Left to right", TB: "Top to bottom", radial: "Radial" }),
					dropdown("Open maps in", "openIn", { split: "Split to the right", tab: "New tab" }),
					toggle("Auto-sync new maps", "autoSyncDefault", "Update a map when you stop editing its note."),
					toggle("Add map preview to notes", "insertPreview", "Insert a live preview at the end of the note when its map is created."),
				],
			},
			{
				type: "group",
				heading: "Strata Links",
				items: [
					{ name: "Use Strata Links items", desc: "People, projects, accounts and your own tables become linked nodes, with the same badges as in Strata Links.", aliases: ["people", "projects", "accounts"], render: (setting) => this.renderStrataLinks(setting) },
					toggle("Always show the note's people, projects and accounts", "ensureItemNodes", "Adds a node for each one the AI left out, under the idea that mentions it.", () => this.plugin.settings.useStrataLinks),
				],
			},
			{
				type: "group",
				heading: "Advanced",
				items: [
					page("Generation", "Size of maps and instructions to the model", [
						slider("Maximum nodes", "maxNodes", 10, 100, 5, "", "Fewer nodes generate faster."),
						slider("Maximum depth", "maxDepth", 1, 6, 1, "", "Levels below the central idea."),
						{ name: "Custom instructions", desc: "Optional. Replaces the default instructions; the output format is always enforced.", control: { type: "textarea", key: "systemPrompt", placeholder: DEFAULT_SYSTEM_PROMPT, rows: 6 } },
						{ name: "Reset instructions", desc: "Go back to the default instructions.", visible: () => Boolean(this.plugin.settings.systemPrompt.trim()), render: (setting) => this.renderResetPrompt(setting) },
					]),
					page("Sync & files", "Auto-sync timing, removed ideas, file location", [
						slider("Auto-sync delay", "debounceSec", 2, 30, 1, "s", "Seconds to wait after you stop typing."),
						dropdown("Ideas removed from the note", "staleMode", { keep: "Keep, marked as stale", delete: "Delete automatically" }, "Edited and pinned nodes are always kept."),
						{ name: "Map folder", desc: "Where .mindmap files are created. Empty = next to the note.", control: { type: "text", key: "outputFolder", placeholder: "Next to the note" } },
						dropdown("Show the header icon on", "headerVisibility", { all: "All notes", linked: "Notes with a map only" }),
					]),
					page("Appearance", "Style, minimap, grid", [
						dropdown("Style", "stylePreset", { figma: "Figma", native: "Native" }, "Figma uses its own palette; Native follows your Obsidian theme."),
						toggle("Minimap", "minimap"),
						toggle("Dot grid", "grid"),
					]),
					page("Cache & history", "Reuse results, keep versions", [
						toggle("Keep results between sessions", "persistentCache", "An unchanged note reuses its previous result instantly, even after a restart."),
						slider("Cache size limit", "cacheMaxMB", 1, 50, 1, " MB", "Oldest results are removed first.", () => this.plugin.settings.persistentCache),
						slider("Versions kept per map", "versionsToKeep", 5, 50, 5, "", "Saved inside each .mindmap file."),
					]),
					page("Connection", "Ollama address and timeouts", [
						{ name: "Ollama address", desc: "Default http://localhost:11434. On mobile, use your computer's network address.", aliases: ["url", "server", "host"], control: { type: "text", key: "ollamaUrl", placeholder: DEFAULT_SETTINGS.ollamaUrl } },
						dropdown("Keep the model loaded", "keepAlive", { ...KEEP_ALIVE, ...(s.keepAlive in KEEP_ALIVE ? {} : { [s.keepAlive]: s.keepAlive }) }, "Longer = no wait before the next generation, but uses memory."),
						slider("Timeout", "timeoutSec", 30, 600, 30, "s", "Maximum time for one model call."),
					]),
					page("Troubleshooting", "Cache reset, debug logs", [
						{ name: "Clear cache", desc: "Forces every map to be generated again.", render: (setting) => this.renderClearCache(setting) },
						toggle("Debug logging", "debug", "Log timings, errors and the items found in each note to the developer console."),
					]),
				],
			},
		];
	}

	// ---------------------------------------------------------------- live rows

	private statusLine(host: HTMLElement): (state: StatusState, text: string) => void {
		const st = host.createDiv({ cls: "sm-set-status" });
		const ic = st.createSpan({ cls: "sm-set-status-ic" });
		const tx = st.createSpan();
		return (state, text) => {
			st.className = `sm-set-status is-${state}`;
			ic.empty();
			setIcon(ic, state === "ok" ? "check-circle-2" : state === "checking" ? "loader" : state === "off" ? "circle-off" : "alert-circle");
			tx.setText(text);
		};
	}

	private live(update: () => void): () => void {
		update();
		this.updaters.add(update);
		return () => this.updaters.delete(update);
	}

	private renderModel(setting: Setting): () => void {
		const s = this.plugin.settings;
		const show = this.statusLine(setting.descEl);
		let select: HTMLSelectElement | null = null;
		setting.addDropdown((d) => {
			select = d.selectEl;
			d.onChange((v) => void this.setControlValue("model", v));
		});
		setting.addExtraButton((b) => b.setIcon("refresh-cw").setTooltip("Check Ollama again").onClick(() => void this.refresh()));
		const off = this.live(() => {
			show(this.status.state, this.status.text);
			if (!select) return;
			const list = this.models.length ? [...this.models] : [];
			if (!list.includes(s.model)) list.unshift(s.model);
			select.empty();
			for (const m of list) select.createEl("option", { value: m, text: m });
			select.value = s.model;
		});
		void this.refresh();
		return off;
	}

	private renderSetup(setting: Setting): () => void {
		let btn: HTMLButtonElement | null = null;
		setting.addButton((b) => {
			btn = b.buttonEl;
			b.setButtonText("Open setup").onClick(() => this.plugin.openOnboarding());
		});
		return this.live(() => {
			const needs = this.status.state === "missing" || this.status.state === "offline";
			setting.setName(needs ? "Finish setup" : "Setup");
			setting.setDesc(needs ? "Install Ollama or download a model — takes a couple of minutes, no terminal needed." : "Download another model or change the Ollama address.");
			btn?.toggleClass("mod-cta", needs);
		});
	}

	private renderStrataLinks(setting: Setting): () => void {
		const show = this.statusLine(setting.descEl);
		setting.addExtraButton((b) => b.setIcon("refresh-cw").setTooltip("Reload Strata Links tables").onClick(() => {
			void this.plugin.links.refresh().then(() => this.notify());
		}));
		setting.addToggle((t) => t.setValue(this.plugin.settings.useStrataLinks).onChange((v) => void this.setControlValue("useStrataLinks", v)));
		return this.live(() => {
			const src = this.plugin.links.source;
			show(src === "live" ? "ok" : src === "file" ? "missing" : src === "off" ? "off" : "offline", this.plugin.links.status());
		});
	}

	private renderResetPrompt(setting: Setting): void {
		setting.addButton((b) => b.setButtonText("Reset to default").onClick(() => {
			void this.setControlValue("systemPrompt", "").then(() => this.rerender());
		}));
	}

	private renderClearCache(setting: Setting): () => void {
		let btn: HTMLButtonElement | null = null;
		setting.addButton((b) => {
			btn = b.buttonEl;
			b.setButtonText("Clear").onClick(() => {
				void this.plugin.cache.clear().then(() => this.notify());
			});
		});
		return this.live(() => {
			const cs = this.plugin.cache.stats();
			const usage = `${cs.entries} saved ${cs.entries === 1 ? "result" : "results"} · ${kb(cs.bytes)}${cs.hits + cs.misses ? ` · ${Math.round((100 * cs.hits) / (cs.hits + cs.misses))}% reused this session` : ""}`;
			setting.setDesc(`Forces every map to be generated again. ${usage}.`);
			if (btn) btn.disabled = cs.entries === 0;
		});
	}

	private notify(): void {
		for (const u of this.updaters) u();
	}

	private async refresh(): Promise<void> {
		if (this.refreshing) return this.refreshing;
		const s = this.plugin.settings;
		this.status = { state: "checking", text: "Checking Ollama…" };
		this.notify();
		this.refreshing = (async () => {
			try {
				const v = await this.plugin.ollama.version();
				const models = await this.plugin.ollama.models();
				this.models = models.map((m) => m.name);
				const found = models.some((m) => m.name === s.model || m.name === `${s.model}:latest`);
				this.status = found ? { state: "ok", text: `Ready · Ollama ${v} · ${models.length} ${models.length === 1 ? "model" : "models"} installed` } : { state: "missing", text: `“${s.model}” isn't installed yet.` };
			} catch (e) {
				this.status = { state: "offline", text: e instanceof OllamaError && e.kind !== "offline" ? actionable(e, s.model) : `Ollama isn't reachable at ${s.ollamaUrl}. Open the Ollama app, or check the address.` };
			}
			await this.plugin.links.refresh();
			this.notify();
		})().finally(() => {
			this.refreshing = null;
		});
		return this.refreshing;
	}

	/** Re-evaluate `visible` predicates: in place on 1.13+, by re-rendering on older versions. */
	private refreshVisibility(): void {
		const tab = this as unknown as OptionalDeclarativeApi;
		if (typeof tab.refreshDomState === "function") tab.refreshDomState();
		else if (this.containerEl.hasClass("sm-legacy")) this.renderLegacy();
	}

	private rerender(): void {
		const tab = this as unknown as OptionalDeclarativeApi;
		if (typeof tab.update === "function" && !this.containerEl.hasClass("sm-legacy")) tab.update();
		else this.renderLegacy();
	}

	hide(): void {
		this.updaters.clear();
		super.hide();
	}

	// ---------------------------------------------------------------- fallback renderer (Obsidian < 1.13)

	/** Only called by Obsidian versions without the declarative settings API. */
	display(): void {
		this.renderLegacy();
	}

	private renderLegacy(): void {
		const el = this.containerEl;
		this.updaters.clear();
		el.empty();
		el.addClass("sm-settings", "sm-scope", "sm-legacy");
		for (const item of this.definitions()) this.legacyItem(el, item, true);
	}

	private legacyItem(parent: HTMLElement, item: Item, top: boolean): void {
		if ("type" in item && (item.type === "group" || item.type === "list")) {
			if (!visible(item.visible)) return;
			if (item.heading) new Setting(parent).setName(item.heading).setHeading();
			const card = item.heading === "Advanced" ? parent : parent.createDiv({ cls: "sm-set-card" });
			for (const child of item.items ?? []) this.legacyItem(card, child, false);
			return;
		}
		if ("type" in item && item.type === "page") {
			if (!visible(item.visible)) return;
			const id = item.name;
			const d = parent.createEl("details", { cls: "sm-set-section" });
			d.open = this.openSections.has(id);
			const sum = d.createEl("summary");
			const t = sum.createSpan({ cls: "sm-set-section-text" });
			t.createSpan({ cls: "sm-set-section-title", text: item.name });
			if (typeof item.desc === "string") t.createSpan({ cls: "sm-set-section-hint", text: item.desc });
			setIcon(sum.createSpan({ cls: "sm-set-chevron" }), "chevron-right");
			d.addEventListener("toggle", () => {
				if (d.open) this.openSections.add(id);
				else this.openSections.delete(id);
			});
			const body = d.createDiv({ cls: "sm-set-section-body" });
			for (const child of item.items ?? []) this.legacyItem(body, child, false);
			return;
		}
		const def = item as SettingDefinition<Key>;
		if (!visible(def.visible)) return;
		const row = new Setting(top ? parent.createDiv({ cls: "sm-set-card" }) : parent).setName(def.name);
		if (def.desc) row.setDesc(def.desc);
		if (def.render) {
			def.render(row, NO_GROUP);
			return;
		}
		const c = def.control;
		if (!c) return;
		const value = this.getControlValue(c.key);
		const save = (v: unknown): void => void this.setControlValue(c.key, v);
		switch (c.type) {
			case "toggle":
				row.addToggle((t) => t.setValue(value === true).onChange(save));
				break;
			case "dropdown":
				row.addDropdown((d) => d.addOptions(c.options).setValue(String(value)).onChange(save));
				break;
			case "text":
			case "folder":
				row.addText((t) => t.setPlaceholder("placeholder" in c && c.placeholder ? c.placeholder : "").setValue(String(value ?? "")).onChange(save));
				break;
			case "textarea":
				row.settingEl.addClass("sm-set-stacked");
				row.addTextArea((t) => {
					t.setPlaceholder(c.placeholder ?? "").setValue(String(value ?? "")).onChange(save);
					t.inputEl.rows = c.rows ?? 5;
					t.inputEl.addClass("sm-prompt");
				});
				break;
			case "slider": {
				const label = row.controlEl.createSpan({ cls: "sm-set-value" });
				const fmt = c.displayFormat ?? ((v: number) => String(v));
				const n = typeof value === "number" ? value : c.min;
				label.setText(fmt(n));
				row.addSlider((sl) => sl.setLimits(c.min, c.max, c.step).setValue(n).onChange((v) => {
					label.setText(fmt(v));
					save(v);
				}));
				row.controlEl.appendChild(label);
				break;
			}
			default:
				break;
		}
	}
}

function visible(v: boolean | (() => boolean) | undefined): boolean {
	return typeof v === "function" ? v() : v !== false;
}
