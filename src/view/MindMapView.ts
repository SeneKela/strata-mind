import { TextFileView, TFile, type WorkspaceLeaf } from "obsidian";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type StrataMindPlugin from "../main";
import { MindMapParseError, parse, serialize } from "../model/fileFormat";
import { emptyMap, type Anchor, type MindMapFile } from "../model/types";
import { App } from "../ui/App";
import type { PickerData, SummaryRun, ViewHost } from "../ui/host";
import { MindStore } from "../ui/store";
import { RunToken } from "../ollama/errors";
import { linkNodes, type ItemVisual } from "../integrations/strataLinks";

export const VIEW_TYPE = "strata-mind";
export const EXTENSION = "mindmap";

export class MindMapView extends TextFileView implements ViewHost {
	store: MindStore;
	private root: Root | null = null;
	private error: string | null = null;
	private raw = "";
	private lastData = "";
	private unsub: (() => void) | null = null;
	/** Items of the source note (Strata Links): used to settle partial names and to suggest items first. */
	private itemScope = new Set<string>();

	constructor(leaf: WorkspaceLeaf, private plugin: StrataMindPlugin) {
		super(leaf);
		this.store = new MindStore(emptyMap("", plugin.snapshot()));
		this.store.onPersist = () => this.requestSave();
	}

	getViewType(): string { return VIEW_TYPE; }
	getIcon(): string { return "git-fork"; }
	getDisplayText(): string { return this.file?.basename ?? "Mind map"; }

	getViewData(): string {
		if (this.error) return this.raw;
		this.lastData = serialize(this.store.doc);
		return this.lastData;
	}

	setViewData(data: string, clear: boolean): void {
		if (data === this.lastData && !clear) return;
		this.raw = data;
		this.lastData = data;
		try {
			const doc = parse(data, "");
			this.error = null;
			if (clear) this.store.load(doc);
			else this.store.replaceExternal(doc);
			void this.itemsChanged();
		} catch (e) {
			this.error = e instanceof MindMapParseError ? e.message : String(e);
			this.store.load(emptyMap("", this.plugin.snapshot()));
		}
		this.syncRunState();
		this.render();
	}

	clear(): void {
		this.error = null;
		this.raw = "";
		this.lastData = "";
		this.store.load(emptyMap("", this.plugin.snapshot()));
	}

	async onOpen(): Promise<void> {
		await super.onOpen();
		this.contentEl.empty();
		this.contentEl.addClass("sm-view-content");
		const host = this.contentEl.createDiv({ cls: "sm-view sm-scope" });
		this.root = createRoot(host);
		this.unsub = this.plugin.sync.on((path) => {
			if (path === this.store.doc.sourceNote) this.syncRunState();
		});
		this.render();
	}

	async onClose(): Promise<void> {
		this.unsub?.();
		this.unsub = null;
		this.root?.unmount();
		this.root = null;
		await super.onClose();
	}

	render(): void {
		this.root?.render(createElement(App, { host: this }));
	}

	private syncRunState(): void {
		this.store.setRun(this.plugin.sync.state(this.store.doc.sourceNote));
	}

	applyMerge(doc: MindMapFile, added: string[]): void {
		this.store.applyMerge(doc, added);
		this.render();
	}

	async itemsChanged(): Promise<void> {
		const f = this.sourceFile();
		this.itemScope = f ? new Set(await this.plugin.controller.noteItemIds(f)) : new Set();
		if (!this.error) this.store.patchSilently(linkNodes(this.store.doc, this.plugin.links.catalog, this.itemScope));
		this.store.bumpItems();
	}

	sourceFile(): TFile | null {
		const f = this.app.vault.getAbstractFileByPath(this.store.doc.sourceNote);
		return f instanceof TFile ? f : null;
	}

	// ViewHost: arrow properties, safe to pass to React unbound.
	settings = () => this.plugin.settings;
	fileName = (): string => this.file?.basename ?? "Mind map";
	sourceName = (): string => this.sourceFile()?.basename ?? this.store.doc.sourceNote.split("/").pop()?.replace(/\.md$/, "") ?? "";
	sourceExists = (): boolean => this.sourceFile() !== null;
	parseError = (): string | null => this.error;
	rawText = (): string => this.raw;
	revealSource = (anchor: Anchor, hint?: { label: string; summary: string }): void => {
		const f = this.sourceFile();
		if (f) void this.plugin.controller.revealSource(f, anchor, this.leaf, hint);
	};
	openSource = (): void => {
		const f = this.sourceFile();
		if (f) void this.plugin.controller.revealSource(f, {}, this.leaf);
	};
	generate = (): void => {
		const f = this.sourceFile();
		if (f) void this.plugin.controller.generate(f, { open: false });
	};
	cancel = (): void => this.plugin.controller.stop(this.store.doc.sourceNote);
	regenerateBranch = (nodeId: string): void => {
		const f = this.sourceFile();
		if (f) void this.plugin.controller.regenerateBranch(f, this, nodeId);
	};
	exportCanvas = (): void => {
		if (this.file) void this.plugin.controller.exportCanvas(this.file, this.store.doc);
	};
	summarize = (nodeId: string, onText: (partial: string) => void): SummaryRun => {
		const token = new RunToken();
		const f = this.sourceFile();
		const done = f ? this.plugin.controller.summarizeNode(f, this.store.doc, nodeId, token, onText) : Promise.reject(new Error("Source note missing"));
		return { done, cancel: () => token.cancel() };
	};
	openSettings = (): void => this.plugin.openSettings();
	itemVisual = (id: string | null | undefined): ItemVisual | null => this.plugin.links.catalog?.visual(id) ?? null;
	itemPicker = (): PickerData | null => {
		const c = this.plugin.links.catalog;
		if (!c || !c.size) return null;
		const groups = c.grouped();
		const suggested = new Set(this.itemScope);
		for (const n of this.store.doc.nodes) if (n.item) suggested.add(n.item);
		return {
			types: groups.map((g) => ({ id: g.type.id, name: g.type.name, singular: g.type.singular })),
			items: groups.flatMap((g) => g.items.flatMap((i) => {
				const visual = c.visual(i.id);
				return visual ? [{ id: i.id, name: i.name, aliases: i.aliases, type: i.type, meta: c.meta(i), visual }] : [];
			})),
			suggested: [...suggested].filter((id) => c.items.has(id)),
		};
	};
	revealItem = (id: string): boolean => this.plugin.links.reveal(id);
	canRevealItem = (): boolean => this.plugin.links.canReveal;
	matchItem = (label: string): string | null => this.plugin.links.catalog?.match(label, this.itemScope)?.id ?? null;
}
