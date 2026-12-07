/**
 * Settings, following Obsidian's guidelines: general settings first without a heading,
 * sections with `setHeading()`, no plugin-name title, sentence case, no "settings" in headings.
 */
import { PluginSettingTab, Setting, setIcon, type App, type ButtonComponent } from "obsidian";
import type StrataMindPlugin from "./main";
import { DEFAULT_SETTINGS } from "./settings";
import { DEFAULT_SYSTEM_PROMPT } from "./ai/extractor";
import { actionable, OllamaError } from "./ollama/errors";

const kb = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
type ModelStatus = { state: "checking" | "ok" | "missing" | "offline"; text: string };
const LANGUAGES: Record<string, string> = { auto: "Same as the note", English: "English", Français: "Français", Deutsch: "Deutsch", Español: "Español", Italiano: "Italiano", Português: "Português", Nederlands: "Nederlands", 日本語: "日本語", 中文: "中文" };
const KEEP_ALIVE: Record<string, string> = { "5m": "5 minutes", "15m": "15 minutes", "1h": "1 hour", "-1": "Always", "0": "Unload right away" };

export class StrataMindSettingTab extends PluginSettingTab {
	private models: string[] = [];
	private status: ModelStatus = { state: "checking", text: "Checking Ollama…" };
	private fetched = false;
	private open = new Set<string>();

	constructor(app: App, private plugin: StrataMindPlugin) {
		super(app, plugin);
	}

	private save = async (): Promise<void> => {
		await this.plugin.saveSettings();
		this.plugin.onSettingsChanged();
	};

	display(): void {
		const el = this.containerEl;
		const s = this.plugin.settings;
		el.empty();
		el.addClass("sm-settings", "sm-scope");

		// General (no heading): model.
		const modelCard = el.createDiv({ cls: "sm-set-card" });
		const model = new Setting(modelCard).setName("Model");
		model.descEl.createDiv({ text: "The local Ollama model that reads your notes." });
		this.statusLine(model.descEl, this.status.state, this.status.text);
		model.addDropdown((d) => {
			const list = this.models.length ? [...this.models] : [s.model];
			if (!list.includes(s.model)) list.unshift(s.model);
			for (const m of list) d.addOption(m, m);
			d.setValue(s.model).onChange(async (v) => {
				s.model = v;
				await this.save();
				void this.refresh();
			});
		});
		model.addExtraButton((b) => b.setIcon("refresh-cw").setTooltip("Check Ollama again").onClick(() => void this.refresh()));
		const needsSetup = this.status.state === "missing" || this.status.state === "offline";
		new Setting(modelCard).setName(needsSetup ? "Finish setup" : "Setup").setDesc(needsSetup ? "Install Ollama or download a model — takes a couple of minutes, no terminal needed." : "Download another model or change the Ollama address.").addButton((b) => (needsSetup ? this.primary(b, "Open setup", () => this.plugin.openOnboarding()) : this.secondary(b, "Open setup", () => this.plugin.openOnboarding())));
		new Setting(modelCard).setName("Language").setDesc("Language of labels and summaries.").addDropdown((d) => {
			const opts = { ...LANGUAGES };
			if (!(s.language in opts)) opts[s.language] = s.language;
			d.addOptions(opts).setValue(s.language).onChange(async (v) => {
				s.language = v;
				await this.save();
			});
		});

		const maps = this.card(el, "Maps");
		new Setting(maps).setName("Layout for new maps").addDropdown((d) => d.addOptions({ LR: "Left to right", TB: "Top to bottom", radial: "Radial" }).setValue(s.layout).onChange(async (v) => {
			s.layout = v as "LR" | "TB" | "radial";
			await this.save();
		}));
		new Setting(maps).setName("Open maps in").addDropdown((d) => d.addOptions({ split: "Split to the right", tab: "New tab" }).setValue(s.openIn).onChange(async (v) => {
			s.openIn = v as "split" | "tab";
			await this.save();
		}));
		this.toggle(maps, "Auto-sync new maps", "Update a map when you stop editing its note.", () => s.autoSyncDefault, (v) => (s.autoSyncDefault = v));
		this.toggle(maps, "Add map preview to notes", "Insert a live preview at the end of the note when its map is created.", () => s.insertPreview, (v) => (s.insertPreview = v));

		const links = this.card(el, "Strata Links");
		const sl = new Setting(links).setName("Use Strata Links items");
		sl.descEl.createDiv({ text: "People, projects, accounts and your own tables become linked nodes, with the same badges as in Strata Links." });
		const src = this.plugin.links.source;
		this.statusLine(sl.descEl, src === "live" ? "ok" : src === "file" ? "missing" : src === "off" ? "off" : "offline", this.plugin.links.status());
		sl.addExtraButton((b) => b.setIcon("refresh-cw").setTooltip("Reload Strata Links tables").onClick(async () => {
			await this.plugin.links.refresh();
			this.display();
		}));
		sl.addToggle((t) => t.setValue(s.useStrataLinks).onChange(async (v) => {
			s.useStrataLinks = v;
			await this.save();
			await this.plugin.links.refresh();
			this.display();
		}));
		if (s.useStrataLinks) this.toggle(links, "Always show the note's people, projects and accounts", "Adds a node for each one the AI left out, under the idea that mentions it.", () => s.ensureItemNodes, (v) => (s.ensureItemNodes = v));

		new Setting(el).setName("Advanced").setHeading();
		this.section(el, "generation", "Generation", "sparkles", "Size of maps and instructions to the model", (c) => {
			this.slider(c, "Maximum nodes", "Fewer nodes generate faster.", () => s.maxNodes, (v) => (s.maxNodes = v), 10, 100, 5);
			this.slider(c, "Maximum depth", "Levels below the central idea.", () => s.maxDepth, (v) => (s.maxDepth = v), 1, 6, 1);
			const prompt = new Setting(c).setName("Custom instructions").setDesc("Optional. Replaces the default instructions; the output format is always enforced.");
			prompt.settingEl.addClass("sm-set-stacked");
			prompt.addTextArea((t) => {
				t.setPlaceholder(DEFAULT_SYSTEM_PROMPT).setValue(s.systemPrompt).onChange(async (v) => {
					s.systemPrompt = v;
					await this.save();
				});
				t.inputEl.rows = 5;
				t.inputEl.addClass("sm-prompt");
			});
			if (s.systemPrompt.trim()) prompt.addButton((b) => this.secondary(b, "Reset to default", async () => {
				s.systemPrompt = "";
				await this.save();
				this.display();
			}));
		});
		this.section(el, "sync", "Sync & files", "refresh-cw", "Auto-sync timing, removed ideas, file location", (c) => {
			this.slider(c, "Auto-sync delay", "Seconds to wait after you stop typing.", () => s.debounceSec, (v) => (s.debounceSec = v), 2, 30, 1, "s");
			new Setting(c).setName("Ideas removed from the note").setDesc("Edited and pinned nodes are always kept.").addDropdown((d) => d.addOptions({ keep: "Keep, marked as stale", delete: "Delete automatically" }).setValue(s.staleMode).onChange(async (v) => {
				s.staleMode = v as "keep" | "delete";
				await this.save();
			}));
			new Setting(c).setName("Map folder").setDesc("Where .mindmap files are created. Empty = next to the note.").addText((t) => t.setPlaceholder("Next to the note").setValue(s.outputFolder).onChange(async (v) => {
				s.outputFolder = v.trim();
				await this.save();
			}));
			new Setting(c).setName("Show the header icon on").addDropdown((d) => d.addOptions({ all: "All notes", linked: "Notes with a map only" }).setValue(s.headerVisibility).onChange(async (v) => {
				s.headerVisibility = v as "all" | "linked";
				await this.save();
			}));
		});
		this.section(el, "appearance", "Appearance", "palette", "Style, minimap, grid", (c) => {
			new Setting(c).setName("Style").setDesc("Figma uses its own palette; Native follows your Obsidian theme.").addDropdown((d) => d.addOptions({ figma: "Figma", native: "Native" }).setValue(s.stylePreset).onChange(async (v) => {
				s.stylePreset = v as "figma" | "native";
				await this.save();
			}));
			this.toggle(c, "Minimap", "", () => s.minimap, (v) => (s.minimap = v));
			this.toggle(c, "Dot grid", "", () => s.grid, (v) => (s.grid = v));
		});
		this.section(el, "history", "Cache & history", "history", "Reuse results, keep versions", (c) => {
			new Setting(c).setName("Keep results between sessions").setDesc("An unchanged note reuses its previous result instantly, even after a restart.").addToggle((t) => t.setValue(s.persistentCache).onChange(async (v) => {
				s.persistentCache = v;
				await this.save();
				await this.plugin.applyCacheSettings();
				this.display();
			}));
			if (s.persistentCache) this.slider(c, "Cache size limit", "Oldest results are removed first.", () => s.cacheMaxMB, (v) => (s.cacheMaxMB = v), 1, 50, 1, " MB", () => this.plugin.applyCacheSettings());
			this.slider(c, "Versions kept per map", "Saved inside each .mindmap file.", () => s.versionsToKeep, (v) => (s.versionsToKeep = v), 5, 50, 5);
		});
		this.section(el, "connection", "Connection", "server-cog", "Ollama address and timeouts", (c) => {
			new Setting(c).setName("Ollama address").setDesc("Default http://localhost:11434. On mobile, use your computer's network address.").addText((t) => t.setPlaceholder(DEFAULT_SETTINGS.ollamaUrl).setValue(s.ollamaUrl).onChange(async (v) => {
				s.ollamaUrl = v.trim().replace(/\/+$/, "") || DEFAULT_SETTINGS.ollamaUrl;
				this.plugin.ollama.resetTransport();
				await this.save();
			}));
			new Setting(c).setName("Keep the model loaded").setDesc("Longer = no wait before the next generation, but uses memory.").addDropdown((d) => {
				const opts = { ...KEEP_ALIVE };
				if (!(s.keepAlive in opts)) opts[s.keepAlive] = s.keepAlive;
				d.addOptions(opts).setValue(s.keepAlive).onChange(async (v) => {
					s.keepAlive = v;
					await this.save();
				});
			});
			this.slider(c, "Timeout", "Maximum time for one model call.", () => s.timeoutSec, (v) => (s.timeoutSec = v), 30, 600, 30, "s");
		});
		this.section(el, "troubleshooting", "Troubleshooting", "life-buoy", "Cache reset, debug logs", (c) => {
			const cs = this.plugin.cache.stats();
			const usage = `${cs.entries} saved ${cs.entries === 1 ? "result" : "results"} · ${kb(cs.bytes)}${cs.hits + cs.misses ? ` · ${Math.round((100 * cs.hits) / (cs.hits + cs.misses))}% reused this session` : ""}`;
			new Setting(c).setName("Clear cache").setDesc(`Forces every map to be generated again. ${usage}.`).addButton((b) => {
				this.secondary(b, "Clear", async () => {
					await this.plugin.cache.clear();
					this.display();
				});
				b.setDisabled(cs.entries === 0);
			});
			this.toggle(c, "Debug logging", "Log timings, errors and the items found in each note to the developer console.", () => s.debug, (v) => (s.debug = v));
		});
		if (!this.fetched) void this.refresh();
	}

	private statusLine(host: HTMLElement, state: string, text: string): void {
		const st = host.createDiv({ cls: `sm-set-status is-${state}` });
		setIcon(st.createSpan({ cls: "sm-set-status-ic" }), state === "ok" ? "check-circle-2" : state === "checking" ? "loader" : state === "off" ? "circle-off" : "alert-circle");
		st.createSpan({ text });
	}
	/** A section heading (Obsidian API) followed by a card. */
	private card(parent: HTMLElement, title: string): HTMLElement {
		new Setting(parent).setName(title).setHeading();
		return parent.createDiv({ cls: "sm-set-card" });
	}
	private section(parent: HTMLElement, id: string, title: string, icon: string, hint: string, build: (el: HTMLElement) => void): void {
		const d = parent.createEl("details", { cls: "sm-set-section" });
		d.open = this.open.has(id);
		const sum = d.createEl("summary");
		setIcon(sum.createSpan({ cls: "sm-set-section-ic" }), icon);
		const t = sum.createSpan({ cls: "sm-set-section-text" });
		t.createSpan({ cls: "sm-set-section-title", text: title });
		t.createSpan({ cls: "sm-set-section-hint", text: hint });
		setIcon(sum.createSpan({ cls: "sm-set-chevron" }), "chevron-right");
		d.addEventListener("toggle", () => (d.open ? this.open.add(id) : this.open.delete(id)));
		build(d.createDiv({ cls: "sm-set-section-body" }));
	}
	private primary(b: ButtonComponent, text: string, onClick: () => void | Promise<void>): ButtonComponent {
		b.setButtonText(text).setCta().onClick(() => void onClick());
		b.buttonEl.addClass("sm-set-btn");
		return b;
	}
	private secondary(b: ButtonComponent, text: string, onClick: () => void | Promise<void>): ButtonComponent {
		b.setButtonText(text).onClick(() => void onClick());
		b.buttonEl.addClass("sm-set-btn", "is-secondary");
		return b;
	}
	private async refresh(): Promise<void> {
		this.fetched = true;
		const s = this.plugin.settings;
		this.status = { state: "checking", text: "Checking Ollama…" };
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
		this.display();
	}
	private slider(el: HTMLElement, name: string, desc: string, get: () => number, set: (v: number) => void, min: number, max: number, step: number, unit = "", after?: () => Promise<void>): void {
		const row = new Setting(el).setName(name).setDesc(desc);
		const value = row.controlEl.createSpan({ cls: "sm-set-value" });
		const show = (v: number): void => value.setText(`${v}${unit}`);
		show(Math.min(max, Math.max(min, get())));
		row.addSlider((sl) => sl.setLimits(min, max, step).setValue(Math.min(max, Math.max(min, get()))).setDynamicTooltip().onChange(async (v) => {
			show(v);
			set(v);
			await this.save();
			await after?.();
		}));
		row.controlEl.appendChild(value);
	}
	private toggle(el: HTMLElement, name: string, desc: string, get: () => boolean, set: (v: boolean) => void): void {
		new Setting(el).setName(name).setDesc(desc).addToggle((t) => t.setValue(get()).onChange(async (v) => {
			set(v);
			await this.save();
		}));
	}
}
