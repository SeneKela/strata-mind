/** The note-header mind map icon: injection lifecycle + reactive state. */
import { MarkdownView, Menu, type TFile } from "obsidian";
import type StrataMindPlugin from "../main";
import { stripFrontmatter } from "../util/text";

const LONG_PRESS_MS = 550;

export class HeaderActions {
	private injected = new WeakMap<MarkdownView, HTMLElement>();
	private all = new Set<HTMLElement>();

	constructor(private plugin: StrataMindPlugin) {}

	refreshAll(): void {
		for (const leaf of this.plugin.app.workspace.getLeavesOfType("markdown")) if (leaf.view instanceof MarkdownView) this.ensure(leaf.view);
		for (const el of this.all) if (!el.isConnected) this.all.delete(el);
	}

	refreshFor(path: string): void {
		for (const leaf of this.plugin.app.workspace.getLeavesOfType("markdown")) {
			const v = leaf.view;
			if (v instanceof MarkdownView && v.file?.path === path) this.ensure(v);
		}
	}

	private shouldShow(view: MarkdownView, file: TFile): boolean {
		const c = this.plugin.controller;
		if (c.isInOutputFolder(file)) return false;
		if (!stripFrontmatter(view.getViewData()).trim() && !c.linkedMap(file)) return false;
		if (this.plugin.settings.headerVisibility === "linked" && !c.isFlagged(file)) return false;
		return true;
	}

	ensure(view: MarkdownView): void {
		const file = view.file;
		let el = this.injected.get(view);
		if (!file || !this.shouldShow(view, file)) {
			if (el) this.remove(view, el);
			return;
		}
		if (!el || !el.isConnected) {
			if (el) this.remove(view, el);
			el = this.create(view);
		}
		this.update(el, file);
	}

	private create(view: MarkdownView): HTMLElement {
		const el = view.addAction("git-fork", "Mind map", () => {
			const f = view.file;
			if (f) void this.onClick(f);
		});
		el.addClass("mindmap-header-action", "sm-header-action");
		el.setAttr("tabindex", "0");
		el.createSpan({ cls: "sm-hdr-spin", attr: { "aria-hidden": "true" } });
		el.createSpan({ cls: "sm-hdr-stop", attr: { "aria-hidden": "true" } });
		el.addEventListener("contextmenu", (evt) => {
			evt.preventDefault();
			const f = view.file;
			if (f) this.menu(f).showAtMouseEvent(evt);
		});
		let timer: number | undefined;
		const win = el.ownerDocument.defaultView ?? window;
		el.addEventListener("touchstart", (evt) => {
			timer = win.setTimeout(() => {
				const f = view.file;
				const t = evt.touches[0];
				if (f && t) this.menu(f).showAtPosition({ x: t.clientX, y: t.clientY }, el.ownerDocument);
			}, LONG_PRESS_MS);
		}, { passive: true });
		const cancel = (): void => win.clearTimeout(timer);
		el.addEventListener("touchend", cancel);
		el.addEventListener("touchmove", cancel);
		el.addEventListener("keydown", (evt) => {
			if (evt.key === "ContextMenu" || (evt.shiftKey && evt.key === "F10")) {
				evt.preventDefault();
				const f = view.file;
				const r = el.getBoundingClientRect();
				if (f) this.menu(f).showAtPosition({ x: r.left, y: r.bottom }, el.ownerDocument);
			}
		});
		this.injected.set(view, el);
		this.all.add(el);
		return el;
	}

	private remove(view: MarkdownView, el: HTMLElement): void {
		el.remove();
		this.all.delete(el);
		this.injected.delete(view);
	}

	private update(el: HTMLElement, file: TFile): void {
		const p = this.plugin;
		const linked = p.controller.linkedMap(file) !== null;
		const st = p.sync.state(file.path);
		const auto = p.sync.isAutoSync(file.path);
		el.toggleClass("is-linked", linked);
		el.toggleClass("is-busy", st.generating);
		el.toggleClass("has-sync", auto && linked && !st.generating);
		el.toggleClass("has-error", !st.generating && Boolean(st.error));
		if (st.generating) el.setAttr("aria-busy", "true");
		else el.removeAttribute("aria-busy");
		let label = st.generating ? `Stop generation${st.progress ? ` · ${st.progress}` : ""}` : linked ? "Open mind map" : "Mind map";
		if (auto && linked && !st.generating) label += " · auto-sync on";
		if (!st.generating && st.error) label += ` · ${st.error}`;
		el.setAttr("aria-label", label);
	}

	private async onClick(file: TFile): Promise<void> {
		const p = this.plugin;
		if (p.sync.isGenerating(file.path)) p.controller.stop(file.path);
		else if (p.controller.linkedMap(file)) await p.controller.openMap(file);
		else await p.controller.generate(file, { open: true });
	}

	menu(file: TFile): Menu {
		const p = this.plugin;
		const c = p.controller;
		const linked = c.linkedMap(file) !== null;
		const m = new Menu();
		if (p.sync.isGenerating(file.path)) {
			m.addItem((i) => i.setTitle("Stop generation").setIcon("square").onClick(() => c.stop(file.path)));
			m.addSeparator();
		} else m.addItem((i) => i.setTitle(linked ? "Regenerate mind map" : "Generate mind map").setIcon("sparkles").onClick(() => void c.generate(file, { open: !linked })));
		if (linked) {
			m.addItem((i) => i.setTitle("Open to the side").setIcon("separator-vertical").onClick(() => void c.openMap(file, "split")));
			m.addItem((i) => i.setTitle("Open in new tab").setIcon("file-plus").onClick(() => void c.openMap(file, "tab")));
			m.addItem((i) => i.setTitle("Auto-sync").setIcon("refresh-cw").setChecked(p.sync.isAutoSync(file.path)).onClick(() => void p.sync.setAutoSync(file.path, !p.sync.isAutoSync(file.path))));
			m.addItem((i) => i.setTitle("Add preview to note").setIcon("file-input").onClick(() => void c.insertIntoNote(file)));
			m.addItem((i) => i.setTitle("Export as .canvas").setIcon("strata-canvas-export").onClick(() => void c.exportForNote(file)));
			m.addSeparator();
			m.addItem((i) => i.setTitle("Unlink map").setIcon("unlink").onClick(() => c.unlink(file)));
		}
		return m;
	}

	dispose(): void {
		for (const el of this.all) el.remove();
		this.all.clear();
		this.injected = new WeakMap();
	}
}
