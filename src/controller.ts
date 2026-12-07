/** Orchestration: generate/merge/write maps, stop, open, export, unlink, reveal source, summaries, items, rename. */
import { MarkdownView, Notice, normalizePath, TFile, TFolder, type WorkspaceLeaf } from "obsidian";
import type StrataMindPlugin from "./main";
import { extractBranch, extractGraph, type ExtractOptions, type ExtractProgress } from "./ai/extractor";
import { generateSummary } from "./ai/summary";
import { mergeGraph, withMeasuredSizes, withTreeEdges } from "./model/graph";
import { MindMapParseError, parse, serialize } from "./model/fileFormat";
import { emptyMap, isRoot, type AiGraph, type Anchor, type MindMapFile } from "./model/types";
import { addVersion, snapshot } from "./model/versions";
import { placeNew, relayout } from "./layout/layout";
import { toCanvas } from "./export/canvas";
import { buildNoteBlock, hasWidget, removeBlock, toMarkdownOutline, upsertBlock } from "./export/markdown";
import { actionable, OllamaError, type RunToken } from "./ollama/errors";
import { bodyHash, noteBody, stripFrontmatter } from "./util/text";
import { findAnchorLine, locate, parseHeadings, resolveAnchors, sectionText, type HeadingRef } from "./util/anchor";
import { attachItems, linkNodes, type SLItem } from "./integrations/strataLinks";
import { EXTENSION, MindMapView, VIEW_TYPE } from "./view/MindMapView";
import { ConfirmModal } from "./ui/modals";

export interface GenerateOptions { open?: boolean; quiet?: boolean }

export class Controller {
	constructor(private plugin: StrataMindPlugin) {}

	private get app() { return this.plugin.app; }
	private get s() { return this.plugin.settings; }
	private log(...args: unknown[]): void {
		if (this.s.debug) console.debug("[Strata Mind]", ...args);
	}

	extractOptions(knownItems?: string): ExtractOptions {
		return { maxNodes: this.s.maxNodes, maxDepth: this.s.maxDepth, language: this.s.language, chunkSize: this.s.chunkSize, systemPromptOverride: this.s.systemPrompt, cache: this.plugin.cache, cacheSalt: `${this.s.model}|${this.s.temperature}|${this.s.seed}`, knownItems: knownItems || undefined };
	}

	noteItems(note: TFile, text: string): SLItem[] {
		const catalog = this.plugin.links.catalog;
		if (!catalog || !catalog.size) return [];
		const fm = (this.app.metadataCache.getFileCache(note)?.frontmatter as Record<string, unknown> | undefined) ?? null;
		return catalog.mentioned(stripFrontmatter(text), fm);
	}

	async noteItemIds(note: TFile): Promise<string[]> {
		if (!this.plugin.links.catalog) return [];
		return this.noteItems(note, await this.app.vault.cachedRead(note)).map((i) => i.id);
	}

	private withItemsAi(g: AiGraph, items: SLItem[], body: string, ensure: boolean): AiGraph {
		return attachItems(g, this.plugin.links.catalog, items, body, { ensure: ensure && this.s.ensureItemNodes });
	}

	itemsChanged(): void {
		for (const v of this.mapViews()) void v.itemsChanged();
	}

	private itemName = (id: string): string | null => this.plugin.links.catalog?.items.get(id)?.name ?? null;

	stop(path: string): void {
		if (!this.plugin.sync.isGenerating(path)) return;
		this.plugin.sync.cancel(path);
		new Notice(this.plugin.ollama.canAbort ? "Generation stopped." : "Generation stopped. Ollama may finish the current request in the background.", 2500);
	}

	private progressReporter(say: (t: string) => void): (p: ExtractProgress) => void {
		let last = 0;
		return (p) => {
			const now = Date.now();
			if (p.tokens && now - last < 150) return;
			last = now;
			const sec = p.total > 1 ? `Section ${Math.min(p.done + 1, p.total)} of ${p.total}${p.cached ? ` · ${p.cached} unchanged` : ""}` : "";
			const tok = p.tokens ? `${p.tokens} tokens` : "";
			say([sec, tok].filter(Boolean).join(" · ") || `Asking ${this.s.model}…`);
		};
	}

	linkedMap(note: TFile): TFile | null {
		const fm: unknown = this.app.metadataCache.getFileCache(note)?.frontmatter?.mindmap;
		if (typeof fm !== "string") return null;
		const m = /^\s*\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]\s*$/.exec(fm);
		const dest = this.app.metadataCache.getFirstLinkpathDest((m ? m[1] : fm).trim(), note.path);
		return dest && dest.extension === EXTENSION ? dest : null;
	}

	isFlagged(note: TFile): boolean {
		const fm: unknown = this.app.metadataCache.getFileCache(note)?.frontmatter?.mindmap;
		return fm === true || this.linkedMap(note) !== null;
	}

	isInOutputFolder(file: TFile): boolean {
		const folder = normalizePath(this.s.outputFolder.trim());
		return Boolean(this.s.outputFolder.trim()) && (file.path.startsWith(folder + "/") || file.parent?.path === folder);
	}

	mapViews(): MindMapView[] {
		return this.app.workspace.getLeavesOfType(VIEW_TYPE).map((l) => l.view).filter((v): v is MindMapView => v instanceof MindMapView);
	}

	private viewFor(map: TFile): MindMapView | undefined {
		return this.mapViews().find((v) => v.file?.path === map.path);
	}

	private previewer(getView: () => MindMapView | undefined, token: RunToken, scope: Set<string>, scopeId?: string): { push: (g: AiGraph) => void; stop: () => void } {
		let base: MindMapFile | null = null;
		let pending: AiGraph | null = null;
		let timer: number | undefined;
		let last = 0;
		let stopped = false;
		const scopeItems = (): SLItem[] => [...scope].flatMap((id) => {
			const it = this.plugin.links.catalog?.items.get(id);
			return it ? [it] : [];
		});
		const apply = (): void => {
			timer = undefined;
			const view = getView();
			const g = pending;
			pending = null;
			if (stopped || token.cancelled || !view || !g) return;
			base ??= view.store.doc;
			const layout = base.nodes.length ? base.settingsSnapshot.layout : this.s.layout;
			const b: MindMapFile = { ...base, settingsSnapshot: { ...base.settingsSnapshot, layout } };
			const linked = attachItems(g, this.plugin.links.catalog, scopeItems(), "", { ensure: false });
			const res = mergeGraph(b, linked, { staleMode: this.s.staleMode, partial: true, scopeId });
			const sized = withMeasuredSizes(linkNodes(withTreeEdges(res.file), this.plugin.links.catalog, scope), view.store.measured);
			view.store.setPreview(b.nodes.length ? placeNew(sized, layout) : relayout(sized, layout), res.added);
			last = Date.now();
		};
		return {
			push: (g) => {
				pending = g;
				if (timer !== undefined) return;
				timer = window.setTimeout(apply, Math.max(0, 120 - (Date.now() - last)));
			},
			stop: () => {
				stopped = true;
				window.clearTimeout(timer);
				getView()?.store.clearPreview();
			},
		};
	}

	async generate(note: TFile, opts: GenerateOptions = {}): Promise<void> {
		const sync = this.plugin.sync;
		if (sync.isGenerating(note.path)) {
			if (!opts.quiet) new Notice("Already generating this map. Use Stop to cancel it.", 2500);
			return;
		}
		const token = sync.begin(note.path);
		let map: TFile | null = this.linkedMap(note);
		const say = (text: string): void => sync.progress(note.path, token, text);
		const t0 = performance.now();
		let preview: ReturnType<Controller["previewer"]> | null = null;
		try {
			const text = await this.app.vault.read(note);
			const body = noteBody(text).trim();
			if (!body) {
				sync.end(note.path, token);
				if (!opts.quiet) new Notice("This note is empty. Write something first.");
				return;
			}
			if (opts.open) {
				map ??= await this.createMapFile(note);
				await this.linkNote(note, map);
				await this.openMapFile(map);
			}
			await this.plugin.links.refresh();
			const items = this.noteItems(note, text);
			const scope = new Set(items.map((i) => i.id));
			this.log(`Strata Links: ${items.length} items in “${note.basename}”: ${items.map((i) => i.name).join(", ")}`);
			preview = this.previewer(() => (map ? this.viewFor(map) : undefined), token, scope);
			say(`Asking ${this.s.model}…`);
			const known = this.plugin.links.catalog?.promptText(items) ?? "";
			const p = preview;
			const extracted = await extractGraph(this.plugin.ollama, body, note.basename, this.extractOptions(known), token, this.progressReporter(say), (g) => p.push(g));
			token.throwIfCancelled();
			const ai = this.withItemsAi({ ...extracted, nodes: resolveAnchors(extracted.nodes, body) }, items, body, true);

			say("Building map…");
			map ??= await this.createMapFile(note);
			const view = this.viewFor(map);
			const existing = view ? view.store.doc : await this.readMap(map, note.path);
			if (!existing) throw new Error(`“${map.name}” can't be read. It was left untouched; fix or delete it, then regenerate.`);
			const base: MindMapFile = { ...existing, sourceNote: note.path, settingsSnapshot: { ...this.plugin.snapshot(), layout: existing.nodes.length ? existing.settingsSnapshot.layout : this.s.layout } };
			const res = mergeGraph(base, ai, { staleMode: this.s.staleMode });
			const linked = linkNodes(withTreeEdges(res.file), this.plugin.links.catalog, scope);
			const measured = view ? withMeasuredSizes(linked, view.store.measured) : linked;
			const placed = placeNew(measured, base.settingsSnapshot.layout);
			const laid = existing.nodes.length ? addVersion(placed, snapshot(existing, "Before regeneration", "auto"), this.s.versionsToKeep) : placed;
			laid.contentHash = bodyHash(text);
			token.throwIfCancelled();

			preview.stop();
			if (view && view.file?.path === map.path) view.applyMerge(laid, res.added);
			else await this.app.vault.modify(map, serialize(laid));
			await this.linkNote(note, map);
			const firstTime = existing.nodes.length === 0;
			if (firstTime && this.s.autoSyncDefault) await sync.setAutoSync(note.path, true);
			if (firstTime) await this.autoInsertWidget(note);
			sync.end(note.path, token);
			const secs = ((performance.now() - t0) / 1000).toFixed(1);
			this.log(`generated in ${secs}s, ${extracted.cachedCalls}/${extracted.totalCalls} calls cached`);
			if (!opts.quiet && !(view && firstTime)) {
				const linkedCount = laid.nodes.filter((n) => n.item && !n.stale).length;
				const parts = [`${laid.nodes.length} nodes`];
				if (!firstTime) parts.push(`${res.added.length} new`, `${res.updated} updated`);
				if (res.staled) parts.push(`${res.staled} stale`);
				if (linkedCount) parts.push(`${linkedCount} people, projects & accounts`);
				parts.push(extracted.cachedCalls === extracted.totalCalls ? "from cache" : `${secs}s`);
				new Notice(`Mind map ready · ${parts.join(" · ")}`, 3500);
			}
			if (opts.open && !view) await this.openMapFile(map);
		} catch (e) {
			preview?.stop();
			const cancelled = e instanceof OllamaError && e.kind === "cancelled";
			const msg = cancelled ? null : actionable(e, this.s.model);
			sync.end(note.path, token, msg);
			this.log("generate failed", e);
			if (cancelled) return;
			if (e instanceof OllamaError && (e.kind === "offline" || e.kind === "model-missing") && !opts.quiet) {
				this.plugin.openOnboarding(() => void this.generate(note, opts));
				return;
			}
			if (!opts.quiet && msg) new Notice(msg, 8000);
		}
	}

	async syncIfChanged(note: TFile): Promise<void> {
		if (this.plugin.sync.isGenerating(note.path)) return;
		const map = this.linkedMap(note);
		if (!map) return;
		const text = await this.app.vault.read(note);
		const view = this.viewFor(map);
		if (view) void view.itemsChanged();
		const doc = view ? view.store.doc : await this.readMap(map, note.path);
		if (!doc || doc.contentHash === bodyHash(text)) return;
		await this.generate(note, { quiet: true });
	}

	async regenerateBranch(note: TFile, view: MindMapView, nodeId: string): Promise<void> {
		const node = view.store.doc.nodes.find((n) => n.id === nodeId);
		if (!node) return;
		const sync = this.plugin.sync;
		if (sync.isGenerating(note.path)) {
			new Notice("Wait for the current generation to finish, or stop it first.", 2500);
			return;
		}
		const token = sync.begin(note.path);
		const label = `Regenerating “${node.label}”`;
		sync.progress(note.path, token, `${label}…`);
		let preview: ReturnType<Controller["previewer"]> | null = null;
		try {
			const raw = await this.app.vault.read(note);
			const text = noteBody(raw);
			const lines = text.split("\n");
			const section = isRoot(node) ? text : (sectionText(lines, parseHeadings(lines), node.anchor) ?? text);
			await this.plugin.links.refresh();
			const all = this.noteItems(note, raw);
			const allIds = new Set(all.map((i) => i.id));
			const catalog = this.plugin.links.catalog;
			const items = catalog ? all.filter((it) => catalog.mentionLines(section, it, allIds).length) : [];
			preview = this.previewer(() => view, token, allIds, nodeId);
			const p = preview;
			const branch = await extractBranch(this.plugin.ollama, section, note.basename, node.label, this.extractOptions(catalog?.promptText(items) ?? ""), token, {
				onToken: (n) => sync.progress(note.path, token, `${label} · ${n} tokens`),
				onPartial: (g) => p.push(g),
			});
			token.throwIfCancelled();
			const ai = this.withItemsAi({ ...branch, nodes: resolveAnchors(branch.nodes, section) }, items, section, true);
			preview.stop();
			const doc = view.store.doc;
			const res = mergeGraph(doc, ai, { scopeId: nodeId, staleMode: this.s.staleMode });
			const placed = placeNew(withMeasuredSizes(linkNodes(withTreeEdges(res.file), catalog, allIds), view.store.measured), doc.settingsSnapshot.layout);
			view.applyMerge(addVersion(placed, snapshot(doc, `Before regenerating “${node.label}”`, "auto"), this.s.versionsToKeep), res.added);
			sync.end(note.path, token);
			new Notice(`Branch updated · ${res.added.length} new · ${res.staled} stale`, 3000);
		} catch (e) {
			preview?.stop();
			const cancelled = e instanceof OllamaError && e.kind === "cancelled";
			sync.end(note.path, token, cancelled ? null : actionable(e, this.s.model));
			if (!cancelled) new Notice(actionable(e, this.s.model), 8000);
		}
	}

	async summarizeNode(note: TFile, doc: MindMapFile, nodeId: string, token: RunToken, onText: (t: string) => void): Promise<string> {
		const node = doc.nodes.find((n) => n.id === nodeId);
		if (!node) throw new Error("Node not found");
		const byId = new Map(doc.nodes.map((n) => [n.id, n]));
		const path: string[] = [];
		for (let p = node.parentId ? byId.get(node.parentId) : undefined; p && path.length < 12; p = p.parentId ? byId.get(p.parentId) : undefined) path.unshift(p.label);
		const body = noteBody(await this.app.vault.read(note));
		const lines = body.split("\n");
		const headings = parseHeadings(lines);
		let section = isRoot(node) ? null : sectionText(lines, headings, node.anchor);
		if (!section && !isRoot(node)) {
			const line = locate(lines, headings, node.label, node.summary);
			if (line !== null) section = sectionText(lines, headings, { quote: lines[line] });
		}
		const catalog = this.plugin.links.catalog;
		const item = node.item ? catalog?.items.get(node.item) : undefined;
		try {
			return await generateSummary(this.plugin.ollama, { label: node.label, path, source: (section ?? body).slice(0, this.s.chunkSize), noteTitle: note.basename, language: this.s.language, facts: item && catalog ? catalog.facts(item) : undefined }, token, onText);
		} catch (e) {
			if (e instanceof OllamaError && e.kind === "cancelled") throw e;
			throw new Error(actionable(e, this.s.model));
		}
	}

	private async readMap(map: TFile, sourcePath: string): Promise<MindMapFile | null> {
		try {
			return parse(await this.app.vault.read(map), sourcePath);
		} catch (e) {
			if (e instanceof MindMapParseError) return null;
			throw e;
		}
	}

	private async createMapFile(note: TFile): Promise<TFile> {
		const folder = normalizePath(this.s.outputFolder.trim() || note.parent?.path || "/");
		if (folder !== "/" && !(this.app.vault.getAbstractFileByPath(folder) instanceof TFolder)) await this.app.vault.createFolder(folder);
		const prefix = folder === "/" ? "" : folder + "/";
		for (let i = 1; i < 100; i++) {
			const path = normalizePath(`${prefix}${note.basename}${i > 1 ? ` ${i}` : ""}.${EXTENSION}`);
			const existing = this.app.vault.getAbstractFileByPath(path);
			if (!existing) return this.app.vault.create(path, serialize(emptyMap(note.path, this.plugin.snapshot())));
			if (existing instanceof TFile) {
				const doc = await this.readMap(existing, note.path);
				if (doc && doc.sourceNote === note.path) return existing;
			}
		}
		throw new Error("Couldn't find a free file name for the mind map.");
	}

	private async linkNote(note: TFile, map: TFile): Promise<void> {
		const link = `[[${this.app.metadataCache.fileToLinktext(map, note.path, false)}]]`;
		await this.app.fileManager.processFrontMatter(note, (fm: Record<string, unknown>) => {
			if (fm.mindmap !== link) fm.mindmap = link;
		});
	}

	async openMap(note: TFile, mode: "split" | "tab" = this.s.openIn): Promise<void> {
		const map = this.linkedMap(note);
		if (map) await this.openMapFile(map, mode);
	}

	async openMapFile(map: TFile, mode: "split" | "tab" = this.s.openIn): Promise<void> {
		const open = this.app.workspace.getLeavesOfType(VIEW_TYPE).find((l) => l.view instanceof MindMapView && l.view.file?.path === map.path);
		if (open) {
			await this.app.workspace.revealLeaf(open);
			return;
		}
		const leaf = mode === "split" ? this.app.workspace.getLeaf("split", "vertical") : this.app.workspace.getLeaf("tab");
		await leaf.openFile(map, { active: true });
	}

	async revealSource(note: TFile, anchor: Anchor, from?: WorkspaceLeaf, hint?: { label: string; summary: string }): Promise<void> {
		const text = await this.app.vault.cachedRead(note);
		const lines = text.split("\n");
		const cache = this.app.metadataCache.getFileCache(note);
		const headings: HeadingRef[] = cache?.headings?.map((h) => ({ heading: h.heading, level: h.level, line: h.position.start.line })) ?? parseHeadings(lines);
		let line = anchor.heading || anchor.quote ? findAnchorLine(lines, headings, anchor) : null;
		if (line === null && hint) line = locate(lines, headings, hint.label, hint.summary);
		if ((anchor.heading || anchor.quote || hint) && line === null) new Notice("Couldn't find this item in the note (it may have changed).", 3000);
		let leaf = this.app.workspace.getLeavesOfType("markdown").find((l) => l.view instanceof MarkdownView && l.view.file?.path === note.path);
		if (!leaf) {
			leaf = this.app.workspace.getLeavesOfType("markdown").find((l) => l !== from) ?? this.app.workspace.getLeaf("split", "vertical");
			await leaf.openFile(note, { active: false });
		}
		await this.app.workspace.revealLeaf(leaf);
		const view = leaf.view;
		if (line === null || !(view instanceof MarkdownView)) return;
		const target = line;
		if (view.getMode() === "source") {
			const ed = view.editor;
			const a = { line: target, ch: 0 };
			ed.setCursor(a);
			ed.scrollIntoView({ from: a, to: { line: target, ch: ed.getLine(target).length } }, true);
			window.setTimeout(() => this.flashEditorLine(view, target), 60);
		} else {
			view.setEphemeralState({ line: target });
			window.setTimeout(() => this.flashPreviewLine(view, lines[target] ?? ""), 120);
		}
		if (from) this.app.workspace.setActiveLeaf(from, { focus: true });
	}

	/** Highlights the line in the editor. Uses the editor's CodeMirror instance when available; skipped otherwise. */
	private flashEditorLine(view: MarkdownView, line: number): void {
		type CM = { state: { doc: { lines: number; line: (n: number) => { from: number } } }; domAtPos: (pos: number) => { node: Node } };
		const cm = (view.editor as unknown as { cm?: CM }).cm;
		if (!cm || line + 1 > cm.state.doc.lines) return;
		try {
			const { node } = cm.domAtPos(cm.state.doc.line(line + 1).from);
			// Cross-window safe (popouts): Obsidian's Node.instanceOf instead of `instanceof`.
			const el = node.instanceOf(HTMLElement) ? node : node.parentElement;
			this.flash(el?.closest(".cm-line"));
		} catch {
			/* line not rendered: the scroll alone still shows it */
		}
	}

	private flashPreviewLine(view: MarkdownView, raw: string): void {
		const words = raw.replace(/^[#>*\-+\s\d.)[\]x]+/, "").replace(/[*_`~=[\]]/g, "").trim().slice(0, 40);
		if (!words) return;
		for (const b of Array.from(view.containerEl.querySelectorAll<HTMLElement>(".markdown-preview-view li, .markdown-preview-view p, .markdown-preview-view h1, .markdown-preview-view h2, .markdown-preview-view h3, .markdown-preview-view h4, .markdown-preview-view h5, .markdown-preview-view h6, .markdown-preview-view td"))) {
			const own = (b.firstChild?.textContent ?? b.textContent ?? "").trim();
			if (own.startsWith(words.slice(0, 20)) || (b.textContent ?? "").includes(words)) {
				this.flash(b);
				return;
			}
		}
	}

	private flash(el: Element | null | undefined): void {
		if (!el) return;
		el.classList.remove("sm-source-flash");
		void el.getBoundingClientRect();
		el.classList.add("sm-source-flash");
		window.setTimeout(() => el.classList.remove("sm-source-flash"), 1800);
	}

	async exportCanvas(map: TFile, doc: MindMapFile): Promise<void> {
		const json = JSON.stringify(toCanvas(doc, doc.settingsSnapshot.layout, this.itemName), null, 2);
		const path = normalizePath(`${map.parent?.path && map.parent.path !== "/" ? map.parent.path + "/" : ""}${map.basename} (mind map).canvas`);
		const existing = this.app.vault.getAbstractFileByPath(path);
		let file: TFile;
		if (existing instanceof TFile) {
			await this.app.vault.modify(existing, json);
			file = existing;
		} else file = await this.app.vault.create(path, json);
		new Notice(`Exported to ${file.name}`, 3000);
		await this.app.workspace.getLeaf("tab").openFile(file);
	}

	async insertIntoNote(note: TFile, quiet = false): Promise<void> {
		const map = this.linkedMap(note);
		if (!map) {
			if (!quiet) new Notice("This note has no mind map yet.");
			return;
		}
		const block = buildNoteBlock(this.app.metadataCache.fileToLinktext(map, note.path, true));
		let replaced = false;
		await this.app.vault.process(note, (text) => {
			const r = upsertBlock(text, block);
			replaced = r.replaced;
			return r.text;
		});
		if (!quiet) new Notice(replaced ? "Mind map preview updated in the note." : "Mind map preview added at the end of the note.", 3000);
	}

	private async autoInsertWidget(note: TFile): Promise<void> {
		if (!this.s.insertPreview) return;
		if (!hasWidget(await this.app.vault.read(note))) await this.insertIntoNote(note, true);
	}

	/** Only clipboard use in the plugin: WRITES the outline when the user runs "Copy as Markdown outline". Never reads. */
	async copyOutline(note: TFile): Promise<void> {
		const map = this.linkedMap(note);
		const doc = map ? (this.viewFor(map)?.store.doc ?? (await this.readMap(map, note.path))) : null;
		if (!doc) return;
		await navigator.clipboard.writeText(toMarkdownOutline(doc, this.itemName));
		new Notice("Outline copied as Markdown.", 2000);
	}

	async exportForNote(note: TFile): Promise<void> {
		const map = this.linkedMap(note);
		if (!map) return;
		const doc = this.viewFor(map)?.store.doc ?? (await this.readMap(map, note.path));
		if (doc) await this.exportCanvas(map, doc);
		else new Notice("The mind map file can't be read.");
	}

	unlink(note: TFile): void {
		const map = this.linkedMap(note);
		new ConfirmModal(this.app, {
			title: "Unlink mind map",
			body: map ? `Remove the link between “${note.basename}” and “${map.name}”. You can also move the map file to the trash.` : `Remove the mind map link from “${note.basename}”.`,
			actions: [{ label: "Unlink", cta: !map, run: () => this.doUnlink(note, null) }, ...(map ? [{ label: "Unlink and delete map", warning: true, run: () => this.doUnlink(note, map) }] : [])],
		}).open();
	}

	private async doUnlink(note: TFile, deleteMap: TFile | null): Promise<void> {
		this.plugin.sync.cancel(note.path);
		await this.app.fileManager.processFrontMatter(note, (fm: Record<string, unknown>) => {
			delete fm.mindmap;
		});
		await this.app.vault.process(note, removeBlock);
		await this.plugin.sync.setAutoSync(note.path, false);
		if (deleteMap) await this.app.fileManager.trashFile(deleteMap);
		new Notice(deleteMap ? "Map unlinked and moved to trash." : "Map unlinked.");
	}

	async onRename(file: TFile, oldPath: string): Promise<void> {
		if (file.extension !== "md") return;
		this.plugin.sync.rename(oldPath, file.path);
		if (this.s.autoSyncNotes.includes(oldPath)) {
			this.s.autoSyncNotes = this.s.autoSyncNotes.map((p) => (p === oldPath ? file.path : p));
			await this.plugin.saveSettings();
		}
		for (const v of this.mapViews()) {
			if (v.store.doc.sourceNote === oldPath) v.store.patchSilently({ ...v.store.doc, sourceNote: file.path });
			v.render();
		}
		const map = this.linkedMap(file);
		if (map && !this.viewFor(map)) {
			const doc = await this.readMap(map, file.path);
			if (doc && doc.sourceNote === oldPath) await this.app.vault.modify(map, serialize({ ...doc, sourceNote: file.path }));
		}
	}

	onDelete(path: string): void {
		this.plugin.sync.cancel(path);
		for (const v of this.mapViews()) if (v.store.doc.sourceNote === path) v.render();
	}
}
